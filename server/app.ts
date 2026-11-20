import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  type DayName,
  type ExtractedField,
  type ExtractedScheduleResult,
  type MasterScheduleByDay,
  type MuadzinRotation,
  type PrayerSlotLog,
  type PrayerWindow,
  WEEKLY_CYCLE_DAYS,
} from '../src/shared/types.ts';
import { getFirebaseTargetInfo } from './firebaseAdmin.ts';
import {
  applyMasterSchedule,
  readWorkspaceStore,
  savePrayerSlotLog,
  selectOrInitWeek,
  updateWorkspaceSettings,
} from './store.ts';

dotenv.config();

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

function setPersistentCookie(
  res: Response,
  req: Request,
  value: string,
  maxAgeSeconds: number,
): void {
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

function sanitizeExtractedField(
  raw: string | Partial<ExtractedField> | undefined,
  uncertainNote?: string,
): ExtractedField {
  const isObj = raw !== null && typeof raw === 'object';
  const rawVal = String(isObj ? raw.value ?? '' : raw ?? '').trim();
  const isBlank =
    !rawVal ||
    rawVal === '-' ||
    rawVal === '—' ||
    rawVal.toLowerCase() === 'missing' ||
    rawVal.toLowerCase() === 'kosong';

  if (isBlank) {
    return {
      value: '',
      confidence: 'missing',
      note:
        (isObj ? raw.note : undefined) ||
        uncertainNote ||
        'Kosong atau tidak terisi pada jadwal.',
    };
  }

  const hasAmbiguity = Boolean(uncertainNote) || rawVal.includes('?') || rawVal.split('/').length >= 3;
  const conf =
    (isObj ? raw.confidence : undefined) ||
    (hasAmbiguity ? 'low' : 'high');

  return {
    value: rawVal,
    confidence: conf,
    note: (isObj ? raw.note : undefined) || uncertainNote,
  };
}

function normalizeExtractedSchedule(raw: Record<string, unknown>): ExtractedScheduleResult {
  const daysInput = (raw.days ?? {}) as Record<string, any>;
  const normalizedDays = {} as ExtractedScheduleResult['days'];

  const uncertainMap = new Map<string, string>();
  if (Array.isArray(raw.uncertainCells)) {
    for (const item of raw.uncertainCells as Array<{ day?: string; slot?: string; reason?: string }>) {
      if (item?.day && item?.slot) {
        uncertainMap.set(`${item.day.toLowerCase()}::${item.slot.toLowerCase()}`, String(item.reason || 'Perlu verifikasi admin.'));
      }
    }
  }

  const getUncertain = (day: DayName, slotKey: string) =>
    uncertainMap.get(`${day.toLowerCase()}::${slotKey.toLowerCase()}`);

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
      return arr.map((item) => {
        if (typeof item === 'string') {
          return { label: '', field: sanitizeExtractedField(item) };
        }
        return {
          label: String(item?.label ?? '').trim(),
          field: sanitizeExtractedField(item?.field ?? item?.name ?? item),
        };
      });
    };

    normalizedDays[day] = {
      Subuh: {
        muadzinK1: sanitizeExtractedField(subuh.muadzinK1, getUncertain(day, 'Subuh.muadzinK1')),
        muadzinK2: sanitizeExtractedField(subuh.muadzinK2, getUncertain(day, 'Subuh.muadzinK2')),
        imam: sanitizeExtractedField(subuh.imam, getUncertain(day, 'Subuh.imam')),
        badal: sanitizeExtractedField(subuh.badal, getUncertain(day, 'Subuh.badal')),
      },
      Dzuhur: {
        muadzin: sanitizeExtractedField(dzuhur.muadzin, getUncertain(day, 'Dzuhur.muadzin')),
        imam: sanitizeExtractedField(dzuhur.imam, getUncertain(day, 'Dzuhur.imam')),
        badal: sanitizeExtractedField(dzuhur.badal, getUncertain(day, 'Dzuhur.badal')),
      },
      Ashar: {
        muadzin: sanitizeExtractedField(ashar.muadzin, getUncertain(day, 'Ashar.muadzin')),
        imam: sanitizeExtractedField(ashar.imam, getUncertain(day, 'Ashar.imam')),
        badal: sanitizeExtractedField(ashar.badal, getUncertain(day, 'Ashar.badal')),
      },
      Maghrib: {
        muadzin: sanitizeExtractedField(maghrib.muadzin, getUncertain(day, 'Maghrib.muadzin')),
        imam: sanitizeExtractedField(maghrib.imam, getUncertain(day, 'Maghrib.imam')),
        badal: sanitizeExtractedField(maghrib.badal, getUncertain(day, 'Maghrib.badal')),
      },
      Isya: {
        muadzin: sanitizeExtractedField(isya.muadzin, getUncertain(day, 'Isya.muadzin')),
        imam: sanitizeExtractedField(isya.imam, getUncertain(day, 'Isya.imam')),
        badal: sanitizeExtractedField(isya.badal, getUncertain(day, 'Isya.badal')),
      },
      extraTasks: {
        haditsSubuh: sanitizeExtractedField(extra.haditsSubuh, getUncertain(day, 'extraTasks.haditsSubuh')),
        mc: normalizeTagList(extra.mc),
        poster: normalizeTagList(extra.poster),
        streamer: normalizeTagList(extra.streamer),
        piket: sanitizeExtractedField(extra.piket, getUncertain(day, 'extraTasks.piket')),
      },
    };
  }

  const rotationHint =
    raw.detectedRotationHint === 'K1' || raw.detectedRotationHint === 'K2'
      ? raw.detectedRotationHint
      : 'unknown';

  const rawPeriod = String(raw.detectedPeriodLabel || '').trim();
  const periodLabel =
    !rawPeriod || rawPeriod.toLowerCase() === 'missing' || rawPeriod.toLowerCase() === 'none'
      ? 'Jadwal Mingguan Masjid'
      : rawPeriod;

  return {
    detectedPeriodLabel: periodLabel,
    detectedDates: Array.isArray(raw.detectedDates) ? raw.detectedDates.map(String) : [],
    detectedRotationHint: rotationHint,
    warnings: Array.isArray(raw.warnings) ? raw.warnings.map(String) : [],
    days: normalizedDays,
  };
}

function handleApiError(res: Response, err: unknown, fallbackMessage: string): void {
  const rawMessage = err instanceof Error ? err.message : String(err || fallbackMessage);
  if (rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('7 PERMISSION_DENIED')) {
    res.status(403).json({
      error:
        'Akses Firestore ditolak (PERMISSION_DENIED). Pastikan service account memiliki role Cloud Datastore User (roles/datastore.user) atau env FIREBASE_CLIENT_EMAIL & FIREBASE_PRIVATE_KEY terpasang dengan benar.',
    });
    return;
  }
  res.status(500).json({ error: rawMessage || fallbackMessage });
}

export function createApiApp(): Express {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    try {
      const target = getFirebaseTargetInfo();
      res.json({
        ok: true,
        storage: 'firestore',
        projectId: target.projectId,
        databaseId: target.databaseId,
      });
    } catch (err: unknown) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Firebase belum terkonfigurasi.',
      });
    }
  });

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
  app.get('/api/workspace', requirePinAuth, async (req: Request, res: Response) => {
    try {
      const requestedWeekId = typeof req.query.weekId === 'string' ? req.query.weekId : '';
      const data = await readWorkspaceStore(requestedWeekId || undefined);
      res.json(data);
    } catch (err: unknown) {
      handleApiError(res, err, 'Gagal memuat workspace dari Firestore.');
    }
  });

  // Switch or initialize week + rotation (K1/K2)
  app.put('/api/weeks/select', requirePinAuth, async (req: Request, res: Response) => {
    try {
      const weekId = String(req.body?.weekId || '').trim();
      const rotation = req.body?.rotation as MuadzinRotation | undefined;
      if (!weekId) {
        res.status(400).json({ error: 'weekId wajib diisi.' });
        return;
      }
      const data = await selectOrInitWeek(weekId, rotation);
      res.json(data);
    } catch (err: unknown) {
      handleApiError(res, err, 'Gagal mengganti pekan pada Firestore.');
    }
  });

  // Save a single prayer slot execution log
  app.put('/api/logs/slot', requirePinAuth, async (req: Request, res: Response) => {
    try {
      const weekId = String(req.body?.weekId || '').trim();
      const slot = req.body?.slot as PrayerSlotLog | undefined;
      if (!weekId || !slot || !slot.day || !slot.prayer) {
        res.status(400).json({ error: 'Data slot sholat tidak lengkap.' });
        return;
      }
      const data = await savePrayerSlotLog(weekId, slot);
      res.json(data);
    } catch (err: unknown) {
      handleApiError(res, err, 'Gagal menyimpan log sholat ke Firestore.');
    }
  });

  // Update settings (prayer windows, takmir/guest rosters)
  app.put('/api/settings', requirePinAuth, async (req: Request, res: Response) => {
    try {
      const { prayerWindows, guestList, takmirList } = req.body as {
        prayerWindows?: PrayerWindow[];
        guestList?: string[];
        takmirList?: string[];
      };
      const data = await updateWorkspaceSettings({ prayerWindows, guestList, takmirList });
      res.json(data);
    } catch (err: unknown) {
      handleApiError(res, err, 'Gagal menyimpan pengaturan ke Firestore.');
    }
  });

  // Apply reviewed master schedule
  app.put('/api/schedule/apply', requirePinAuth, async (req: Request, res: Response) => {
    try {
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
      const data = await applyMasterSchedule({ masterSchedule, periodLabel, rotation, weekId });
      res.json(data);
    } catch (err: unknown) {
      handleApiError(res, err, 'Gagal menerapkan jadwal baru ke Firestore.');
    }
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

      const jsonPrompt = `${prompt}

Kembalikan HANYA objek JSON ringkas (string langsung per sel agar cepat, tanpa objek bersarang untuk confidence di tiap sel):
{
  "detectedPeriodLabel": "Jadwal Mingguan Masjid (atau teks periode jika tertera di foto)",
  "detectedDates": ["tanggal jika tertera, atau []"],
  "detectedRotationHint": "K1" | "K2" | "unknown",
  "warnings": ["daftar peringatan sel buram/terpotong/kosong/tanpa tanggal"],
  "uncertainCells": [{"day":"Rabu","slot":"extraTasks.streamer","reason":"singkatan meragukan"}],
  "days": {
    "Senin": {
      "Subuh": {"muadzinK1":"","muadzinK2":"","imam":"","badal":""},
      "Dzuhur": {"muadzin":"","imam":"","badal":""},
      "Ashar": {"muadzin":"","imam":"","badal":""},
      "Maghrib": {"muadzin":"","imam":"","badal":""},
      "Isya": {"muadzin":"","imam":"","badal":""},
      "extraTasks": {
        "haditsSubuh": "",
        "mc": [{"label":"s","name":""}],
        "poster": [{"label":"","name":""}],
        "streamer": [{"label":"m","name":""}],
        "piket": "Nama1 | Nama2"
      }
    },
    "Selasa": { "...struktur sama..." },
    "Rabu": { "...struktur sama..." },
    "Kamis": { "...struktur sama..." },
    "Jumat": { "...struktur sama..." },
    "Sabtu": { "...struktur sama..." },
    "Ahad": { "...struktur sama..." }
  }
}
Gunakan "" untuk sel yang kosong atau "-". Pastikan seluruh 7 hari (Senin..Ahad) terisi.`;

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const extractErrorInfo = (err: unknown): { status: number; message: string } => {
        const raw = err instanceof Error ? err.message : String(err || 'Gagal mengekstrak foto jadwal.');
        let parsedMsg = raw;
        let code = 500;
        try {
          const obj = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
          if (obj?.error) {
            code = obj.error.code || 500;
            parsedMsg = obj.error.message || raw;
          }
        } catch {
          if (raw.includes('503') || raw.includes('UNAVAILABLE')) code = 503;
          else if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) code = 429;
          else if (raw.includes('403') || raw.includes('PERMISSION_DENIED')) code = 403;
          else if (raw.includes('400') || raw.includes('API_KEY_INVALID')) code = 400;
        }
        if (code === 503) {
          return {
            status: 503,
            message: 'Server AI Gemini sedang mengalami lonjakan trafik sementara (503). Silakan klik ulang scan beberapa detik lagi.',
          };
        }
        if (code === 429) {
          return {
            status: 429,
            message: 'Kuota permintaan AI sementara terlampaui (429). Tunggu sebentar atau periksa kuota GEMINI_API_KEY.',
          };
        }
        if (code === 403 || (code === 400 && (raw.includes('API_KEY_INVALID') || parsedMsg.toLowerCase().includes('api key')))) {
          return {
            status: code,
            message: `Konfigurasi GEMINI_API_KEY ditolak (${code}): ${parsedMsg}`,
          };
        }
        return { status: code, message: parsedMsg };
      };

      const attempts: Array<{ model: string; thinkingLevel?: ThinkingLevel; delayMs: number }> = [
        { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, delayMs: 0 },
        { model: 'gemini-3.1-flash-lite', delayMs: 250 },
      ];

      let responseText = '';
      let lastError: unknown = null;

      for (const attempt of attempts) {
        if (attempt.delayMs > 0) {
          await sleep(attempt.delayMs);
        }
        try {
          const response = await ai.models.generateContent({
            model: attempt.model,
            contents: {
              parts: [
                { inlineData: { mimeType, data: cleanBase64 } },
                { text: jsonPrompt },
              ],
            },
            config: {
              ...(attempt.thinkingLevel
                ? { thinkingConfig: { thinkingLevel: attempt.thinkingLevel } }
                : {}),
              responseMimeType: 'application/json',
              abortSignal: AbortSignal.timeout(15000),
            },
          });
          responseText = (response.text || '{}')
            .trim()
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();
          lastError = null;
          break;
        } catch (err: unknown) {
          lastError = err;
          const info = extractErrorInfo(err);
          if (
            info.status !== 503 &&
            info.status !== 429 &&
            info.status < 500 &&
            !(err instanceof Error && err.name === 'TimeoutError')
          ) {
            break;
          }
        }
      }

      if (lastError) {
        const info = extractErrorInfo(lastError);
        res.status(info.status).json({ error: info.message });
        return;
      }

      const parsed = JSON.parse(responseText || '{}') as Record<string, unknown>;
      const normalized = normalizeExtractedSchedule(parsed);
      res.json(normalized);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Gagal mengekstrak foto jadwal.';
      res.status(500).json({ error: message });
    }
  });

  return app;
}
