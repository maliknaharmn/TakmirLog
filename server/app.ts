import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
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

function getPythonOcrUrl(): string {
  return String(process.env.PYTHON_OCR_URL || '').trim().replace(/\/+$/, '');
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
        pythonOcrConfigured: Boolean(getPythonOcrUrl()),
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

  // Optional Python FastAPI (cv2 + numpy + easyocr + Counter) Schedule Extraction Proxy
  app.post('/api/schedule/extract', requirePinAuth, async (req: Request, res: Response) => {
    try {
      const pythonUrl = getPythonOcrUrl();
      if (!pythonUrl) {
        res.status(501).json({
          error:
            'Backend Python FastAPI (PYTHON_OCR_URL) belum dikonfigurasi. Gunakan ekstraksi CV & OCR langsung di browser atau impor hasil JSON dari python/extract_schedule.py.',
        });
        return;
      }

      const imageBase64 = String(req.body?.imageBase64 || '');
      if (!imageBase64) {
        res.status(400).json({ error: 'File foto jadwal tidak ditemukan.' });
        return;
      }

      const roster = Array.isArray(req.body?.roster)
        ? req.body.roster.map((item: unknown) => String(item).trim()).filter(Boolean)
        : undefined;

      const upstream = await fetch(`${pythonUrl}/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, roster }),
        signal: AbortSignal.timeout(55000),
      });

      const text = await upstream.text();
      if (!upstream.ok) {
        res.status(upstream.status).json({
          error: `Layanan Python FastAPI OCR mengembalikan status ${upstream.status}: ${text.slice(0, 200)}`,
        });
        return;
      }

      const parsed = JSON.parse(text || '{}') as Record<string, unknown>;
      const normalized = normalizeExtractedSchedule(parsed);
      res.json(normalized);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Gagal menghubungi layanan Python FastAPI OCR.';
      res.status(500).json({ error: message });
    }
  });

  return app;
}
