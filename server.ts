import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';
import {
  type DayName,
  type ExtractedField,
  type ExtractedScheduleResult,
  type MasterScheduleByDay,
  type MuadzinRotation,
  type PrayerSlotLog,
  type PrayerWindow,
  WEEKLY_CYCLE_DAYS,
} from './src/shared/types.ts';
import {
  sanitizePersonName,
} from './src/shared/evaluation.ts';
import {
  ensureWeekRecord,
  readWorkspaceStore,
  syncWeekScheduledSnapshots,
  writeWorkspaceStore,
} from './server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const ACCESS_PIN = 'TAKM1R';
const COOKIE_NAME = 'takmir_device_auth';
const COOKIE_SECRET = process.env.SESSION_SECRET || 'takmirlog-persistent-device-secret-v1';
const TEN_YEARS_SECONDS = 60 * 60 * 24 * 365 * 10;

function signAuthToken(): string {
  const payload = 'takmir-authorized-device';
  const sig = crypto
    .createHmac('sha256', COOKIE_SECRET)
    .update(payload)
    .digest('hex');
  return `${payload}.${sig}`;
}

function verifyAuthToken(token: string | undefined): boolean {
  if (!token) return false;
  const expected = signAuthToken();
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = decodeURIComponent(part.slice(eqIdx + 1).trim());
    if (key) out[key] = val;
  }
  return out;
}

function isRequestAuthenticated(req: Request): boolean {
  const cookies = parseCookies(req.headers.cookie);
  if (verifyAuthToken(cookies[COOKIE_NAME])) return true;
  const headerToken = String(req.headers['x-takmir-token'] || '').trim();
  return verifyAuthToken(headerToken);
}

function setPersistentCookie(res: Response, req: Request, value: string, maxAgeSeconds: number): void {
  const origin = String(req.headers.origin || '').toLowerCase();
  const referer = String(req.headers.referer || '').toLowerCase();
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const isHttps =
    req.secure ||
    proto.includes('https') ||
    origin.startsWith('https://') ||
    referer.startsWith('https://');
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
  ];
  if (isHttps) {
    attrs.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function requirePinAuth(req: Request, res: Response, next: NextFunction): void {
  if (!isRequestAuthenticated(req)) {
    res.status(401).json({ error: 'PIN perangkat belum terverifikasi.' });
    return;
  }
  next();
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi pada server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeExtractedField(raw: Partial<ExtractedField> | undefined, fallbackNote?: string): ExtractedField {
  const rawVal = (raw?.value ?? '').trim();
  if (!rawVal || rawVal === '-' || rawVal === '—') {
    return {
      value: '',
      confidence: raw?.confidence === 'missing' ? 'missing' : (raw?.confidence ?? 'missing'),
      note: raw?.note || fallbackNote || 'Kosong atau tidak terisi pada jadwal.',
    };
  }
  return {
    value: rawVal,
    confidence: raw?.confidence ?? 'medium',
    note: raw?.note,
  };
}

function normalizeExtractedSchedule(raw: Record<string, unknown>): ExtractedScheduleResult {
  const daysInput = (raw.days ?? {}) as Record<string, any>;
  const normalizedDays = {} as ExtractedScheduleResult['days'];

  const findDayEntry = (day: DayName): any => {
    const candidates =
      day === 'Jumat'
        ? ['Jumat', "Jum'at", 'jumat', "jum'at"]
        : day === 'Ahad'
          ? ['Ahad', 'Minggu', 'ahad', 'minggu']
          : [day, day.toLowerCase()];
    for (const key of candidates) {
      if (daysInput[key]) return daysInput[key];
    }
    return {};
  };

  for (const day of WEEKLY_CYCLE_DAYS) {
    const entry = findDayEntry(day);
    const subuh = entry.Subuh || entry.subuh || {};
    const dzuhur = entry.Dzuhur || entry.dzuhur || {};
    const ashar = entry.Ashar || entry.ashar || {};
    const maghrib = entry.Maghrib || entry.maghrib || {};
    const isya = entry.Isya || entry.isya || {};
    const extra = entry.extraTasks || entry.extra || {};

    const normalizeTagList = (arr: any): { label: string; field: ExtractedField }[] => {
      if (!Array.isArray(arr)) return [];
      return arr.map((item) => ({
        label: String(item?.label ?? '').trim(),
        field: sanitizeExtractedField(item?.field ?? item),
      }));
    };

    normalizedDays[day] = {
      Subuh: {
        muadzinK1: sanitizeExtractedField(subuh.muadzinK1),
        muadzinK2: sanitizeExtractedField(subuh.muadzinK2),
        imam: sanitizeExtractedField(subuh.imam),
        badal: sanitizeExtractedField(subuh.badal),
      },
      Dzuhur: {
        muadzin: sanitizeExtractedField(dzuhur.muadzin),
        imam: sanitizeExtractedField(dzuhur.imam),
        badal: sanitizeExtractedField(dzuhur.badal),
      },
      Ashar: {
        muadzin: sanitizeExtractedField(ashar.muadzin),
        imam: sanitizeExtractedField(ashar.imam),
        badal: sanitizeExtractedField(ashar.badal),
      },
      Maghrib: {
        muadzin: sanitizeExtractedField(maghrib.muadzin),
        imam: sanitizeExtractedField(maghrib.imam),
        badal: sanitizeExtractedField(maghrib.badal),
      },
      Isya: {
        muadzin: sanitizeExtractedField(isya.muadzin),
        imam: sanitizeExtractedField(isya.imam),
        badal: sanitizeExtractedField(isya.badal),
      },
      extraTasks: {
        haditsSubuh: sanitizeExtractedField(extra.haditsSubuh),
        mc: normalizeTagList(extra.mc),
        poster: normalizeTagList(extra.poster),
        streamer: normalizeTagList(extra.streamer),
        piket: sanitizeExtractedField(extra.piket),
      },
    };
  }

  const rotationHint =
    raw.detectedRotationHint === 'K1' || raw.detectedRotationHint === 'K2'
      ? raw.detectedRotationHint
      : 'unknown';

  return {
    detectedPeriodLabel: String(raw.detectedPeriodLabel || 'Jadwal Mingguan Masjid'),
    detectedDates: Array.isArray(raw.detectedDates) ? raw.detectedDates.map(String) : [],
    detectedRotationHint: rotationHint,
    warnings: Array.isArray(raw.warnings) ? raw.warnings.map(String) : [],
    days: normalizedDays,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Auth endpoints
  app.get('/api/auth/session', (req: Request, res: Response) => {
    res.json({ authenticated: isRequestAuthenticated(req) });
  });

  app.post('/api/auth/verify', (req: Request, res: Response) => {
    const pin = String(req.body?.pin ?? '').trim();
    if (pin !== ACCESS_PIN) {
      res.status(401).json({
        authenticated: false,
        error: 'PIN tidak sesuai. Periksa kembali PIN Ketua Takmir.',
      });
      return;
    }
    const token = signAuthToken();
    setPersistentCookie(res, req, token, TEN_YEARS_SECONDS);
    res.json({ authenticated: true, token });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    setPersistentCookie(res, req, '', 0);
    res.json({ authenticated: false });
  });

  // Workspace read
  app.get('/api/workspace', requirePinAuth, (req: Request, res: Response) => {
    const data = readWorkspaceStore();
    const requestedWeekId = typeof req.query.weekId === 'string' ? req.query.weekId : '';
    if (requestedWeekId) {
      ensureWeekRecord(data, requestedWeekId);
      writeWorkspaceStore(data);
    }
    res.json(data);
  });

  // Switch or initialize week + rotation (K1/K2)
  app.put('/api/weeks/select', requirePinAuth, (req: Request, res: Response) => {
    const weekId = String(req.body?.weekId || '').trim();
    const rotation = req.body?.rotation as MuadzinRotation | undefined;
    if (!weekId) {
      res.status(400).json({ error: 'weekId wajib diisi.' });
      return;
    }
    const data = readWorkspaceStore();
    const week = ensureWeekRecord(data, weekId);
    if (rotation === 'K1' || rotation === 'K2') {
      week.rotation = rotation;
      syncWeekScheduledSnapshots(data, weekId);
    }
    data.activeWeekId = weekId;
    writeWorkspaceStore(data);
    res.json(data);
  });

  // Save a single prayer slot execution log
  app.put('/api/logs/slot', requirePinAuth, (req: Request, res: Response) => {
    const weekId = String(req.body?.weekId || '').trim();
    const slot = req.body?.slot as PrayerSlotLog | undefined;
    if (!weekId || !slot || !slot.day || !slot.prayer) {
      res.status(400).json({ error: 'Data slot sholat tidak lengkap.' });
      return;
    }

    const data = readWorkspaceStore();
    const week = ensureWeekRecord(data, weekId);
    const key = `${slot.day}::${slot.prayer}`;

    const sanitizeMuadzin = (entry: PrayerSlotLog['muadzin']) => ({
      ...entry,
      scheduledName: sanitizePersonName(entry.scheduledName),
      actualName: sanitizePersonName(entry.actualName),
      actualAdzan: sanitizePersonName(entry.actualAdzan),
      actualIqomah: sanitizePersonName(entry.actualIqomah),
    });

    const sanitizeImamSholat = (entry: PrayerSlotLog['imamSholat']) => ({
      ...entry,
      scheduledImamUtama: sanitizePersonName(entry.scheduledImamUtama),
      scheduledBadal: sanitizePersonName(entry.scheduledBadal),
      actualName: sanitizePersonName(entry.actualName),
    });

    week.slots[key] = {
      ...slot,
      muadzin: sanitizeMuadzin(slot.muadzin),
      imamSholat: sanitizeImamSholat(slot.imamSholat),
      updatedAt: new Date().toISOString(),
    };

    writeWorkspaceStore(data);
    res.json(data);
  });

  // Update settings (prayer windows, takmir/guest rosters)
  app.put('/api/settings', requirePinAuth, (req: Request, res: Response) => {
    const data = readWorkspaceStore();
    const { prayerWindows, guestList, takmirList } = req.body as {
      prayerWindows?: PrayerWindow[];
      guestList?: string[];
      takmirList?: string[];
    };

    if (Array.isArray(prayerWindows) && prayerWindows.length === 5) {
      data.prayerWindows = prayerWindows;
    }
    if (Array.isArray(guestList)) {
      data.guestList = Array.from(
        new Set(guestList.map((n) => sanitizePersonName(n)).filter(Boolean)),
      );
    }
    if (Array.isArray(takmirList) && takmirList.length > 0) {
      data.takmirList = Array.from(
        new Set(takmirList.map((n) => sanitizePersonName(n)).filter(Boolean)),
      );
    }

    writeWorkspaceStore(data);
    res.json(data);
  });

  // Apply reviewed master schedule
  app.put('/api/schedule/apply', requirePinAuth, (req: Request, res: Response) => {
    const { masterSchedule, periodLabel, rotation, weekId } = req.body as {
      masterSchedule?: MasterScheduleByDay;
      periodLabel?: string;
      rotation?: MuadzinRotation;
      weekId?: string;
    };

    if (!masterSchedule) {
      res.status(400).json({ error: 'masterSchedule wajib disertakan.' });
      return;
    }

    const data = readWorkspaceStore();
    data.masterSchedule = masterSchedule;
    data.scheduleLastUpdatedAt = new Date().toISOString();
    if (periodLabel) {
      data.schedulePeriodLabel = periodLabel.trim();
    }

    const targetWeekId = weekId || data.activeWeekId;
    const week = ensureWeekRecord(data, targetWeekId);
    if (rotation === 'K1' || rotation === 'K2') {
      week.rotation = rotation;
    }
    syncWeekScheduledSnapshots(data, targetWeekId);

    // Collect any newly introduced guest names (excluding core takmir and banned names)
    const coreSet = new Set(data.takmirList.map((n) => n.toLowerCase()));
    const guestSet = new Set(data.guestList);
    for (const day of WEEKLY_CYCLE_DAYS) {
      const ds = data.masterSchedule[day];
      if (!ds) continue;
      const candidates = [
        ds.Subuh.muadzinK1,
        ds.Subuh.muadzinK2,
        ds.Subuh.imam,
        ds.Subuh.badal,
        ...(['Dzuhur', 'Ashar', 'Maghrib', 'Isya'] as const).flatMap((p) => [
          ds[p].muadzin,
          ds[p].imam,
          ds[p].badal,
        ]),
      ];
      for (const raw of candidates) {
        const clean = sanitizePersonName(raw);
        if (clean && !coreSet.has(clean.toLowerCase())) {
          guestSet.add(clean);
        }
      }
    }
    data.guestList = Array.from(guestSet);

    writeWorkspaceStore(data);
    res.json(data);
  });

  // AI Photo Schedule Extraction endpoint
  app.post('/api/schedule/extract', requirePinAuth, async (req: Request, res: Response) => {
    try {
      const imageBase64 = String(req.body?.imageBase64 || '');
      const mimeType = String(req.body?.mimeType || 'image/jpeg');
      if (!imageBase64) {
        res.status(400).json({ error: 'File foto jadwal tidak ditemukan.' });
        return;
      }

      const cleanBase64 = imageBase64.includes(',')
        ? imageBase64.split(',')[1]
        : imageBase64;

      const ai = createGeminiClient();

      const fieldSchema = {
        type: Type.OBJECT,
        properties: {
          value: { type: Type.STRING },
          confidence: {
            type: Type.STRING,
            description: 'high, medium, low, or missing',
          },
          note: { type: Type.STRING },
        },
        required: ['value', 'confidence'],
      };

      const taggedFieldSchema = {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING, description: 'Shift tag e.g. s, m, j, p or empty' },
          field: fieldSchema,
        },
        required: ['label', 'field'],
      };

      const regularPrayerSchema = {
        type: Type.OBJECT,
        properties: {
          muadzin: fieldSchema,
          imam: fieldSchema,
          badal: fieldSchema,
        },
        required: ['muadzin', 'imam', 'badal'],
      };

      const daySchema = {
        type: Type.OBJECT,
        properties: {
          Subuh: {
            type: Type.OBJECT,
            properties: {
              muadzinK1: fieldSchema,
              muadzinK2: fieldSchema,
              imam: fieldSchema,
              badal: fieldSchema,
            },
            required: ['muadzinK1', 'muadzinK2', 'imam', 'badal'],
          },
          Dzuhur: regularPrayerSchema,
          Ashar: regularPrayerSchema,
          Maghrib: regularPrayerSchema,
          Isya: regularPrayerSchema,
          extraTasks: {
            type: Type.OBJECT,
            properties: {
              haditsSubuh: fieldSchema,
              mc: { type: Type.ARRAY, items: taggedFieldSchema },
              poster: { type: Type.ARRAY, items: taggedFieldSchema },
              streamer: { type: Type.ARRAY, items: taggedFieldSchema },
              piket: fieldSchema,
            },
            required: ['haditsSubuh', 'mc', 'poster', 'streamer', 'piket'],
          },
        },
        required: ['Subuh', 'Dzuhur', 'Ashar', 'Maghrib', 'Isya', 'extraTasks'],
      };

      const prompt = `Anda adalah sistem ekstraksi jadwal ibadah masjid yang sangat teliti.
Baca foto tabel jadwal cetak ini sesuai panduan visual berikut:
1. Kolom hari biasanya berisi Senin, Selasa, Rabu, Kamis, Jum'at (Jumat), Sabtu, Ahad (Minggu). Petakan ke kunci: Senin, Selasa, Rabu, Kamis, Jumat, Sabtu, Ahad.
2. Untuk WAKTU SUBUH:
   - Kolom kiri atas (warna ungu / Adzan Subuh K1) -> muadzinK1
   - Kolom kiri bawah (warna kuning / Adzan Subuh K2) -> muadzinK2
   - Kolom kanan atas (warna biru tua / IMAM) -> imam
   - Kolom kanan bawah (warna biru muda / BADAL) -> badal
3. Untuk WAKTU DZUHUR, ASHAR, MAGHRIB, ISYA:
   - Kolom kiri (warna biru muda / Adzan) -> muadzin
   - Kolom kanan atas (warna biru tua / IMAM) -> imam (sering tertulis "Bpk-bpk" atau "Khatib" pada hari Jumat Dzuhur).
   - Kolom kanan bawah (warna biru muda / BADAL) -> badal
4. Untuk TUGAS TAMBAHAN di bagian bawah:
   - Hadits Subuh -> haditsSubuh
   - MC, Poster, Streamer -> array item dengan label tag di sebelah nama seperti "s", "m", "j", "p" (jika tidak ada tag, label "").
   - Piket -> piket (gabungkan dengan " | " jika lebih dari satu nama, mis. "Fadel | Raihan").
5. PENANGANAN DATA TIDAK JELAS / HILANG:
   - Jika sel berisi "-", kosong, terpotong di tepi foto, buram, atau berisi singkatan meragukan (mis. "AAW/Arga/Nabil"), wajib beri confidence "low" atau "missing" dan jelaskan alasannya di field note, serta cantumkan ringkasannya di array warnings.
   - Jika tanggal atau periode cetak terlihat di foto, isi detectedDates dan detectedPeriodLabel; jika tidak ada tanggal tercetak di foto, beri warnings bahwa tanggal tidak tertera pada foto.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            { inlineData: { mimeType, data: cleanBase64 } },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedPeriodLabel: { type: Type.STRING },
              detectedDates: { type: Type.ARRAY, items: { type: Type.STRING } },
              detectedRotationHint: {
                type: Type.STRING,
                description: 'K1, K2, or unknown',
              },
              warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
              days: {
                type: Type.OBJECT,
                properties: {
                  Senin: daySchema,
                  Selasa: daySchema,
                  Rabu: daySchema,
                  Kamis: daySchema,
                  Jumat: daySchema,
                  Sabtu: daySchema,
                  Ahad: daySchema,
                },
                required: ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Ahad'],
              },
            },
            required: [
              'detectedPeriodLabel',
              'detectedDates',
              'detectedRotationHint',
              'warnings',
              'days',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim()) as Record<string, unknown>;
      const normalized = normalizeExtractedSchedule(parsed);
      res.json(normalized);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Gagal mengekstrak foto jadwal.';
      res.status(500).json({ error: message });
    }
  });

  // Vite dev middleware vs static production bundle
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TakmirLog server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TakmirLog server:', err);
  process.exit(1);
});
