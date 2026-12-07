import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import {
  type MasterScheduleByDay,
  type MuadzinRotation,
  type PrayerSlotLog,
  type PrayerWindow,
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

const ACCESS_PIN = (process.env.ACCESS_PIN || 'TAKM1R').trim();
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


  return app;
}
