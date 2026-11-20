import fs from 'fs';
import path from 'path';
import { cert, getApp, getApps, initializeApp, type AppOptions } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

interface AppletFirebaseConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

let cachedDb: Firestore | null = null;

function readAppletFirebaseConfig(): AppletFirebaseConfig {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf-8')) as AppletFirebaseConfig;
    }
  } catch {
    // Fallback to environment variables if file is unavailable
  }
  return {};
}

export function getFirebaseTargetInfo(): { projectId: string; databaseId: string } {
  const fileConfig = readAppletFirebaseConfig();
  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    fileConfig.projectId ||
    ''
  ).trim();
  const databaseId = (
    process.env.FIREBASE_DATABASE_ID ||
    fileConfig.firestoreDatabaseId ||
    '(default)'
  ).trim();

  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error(
      'Firebase projectId belum terkonfigurasi. Pastikan FIREBASE_PROJECT_ID atau firebase-applet-config.json tersedia.',
    );
  }

  return { projectId, databaseId };
}

function buildAppOptions(projectId: string): AppOptions {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    const parsed = JSON.parse(rawJson) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    return {
      credential: cert({
        projectId: parsed.project_id || projectId,
        clientEmail: parsed.client_email,
        privateKey: parsed.private_key?.replace(/\\n/g, '\n'),
      }),
      projectId: parsed.project_id || projectId,
    };
  }

  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();
  if (clientEmail && privateKey) {
    return {
      credential: cert({
        projectId,
        clientEmail,
        privateKey: privateKey.replace(/\\n/g, '\n'),
      }),
      projectId,
    };
  }

  // On Google Cloud / AI Studio runtime, Application Default Credentials are used automatically.
  return { projectId };
}

export function getAdminFirestore(): Firestore {
  if (cachedDb) return cachedDb;

  const { projectId, databaseId } = getFirebaseTargetInfo();
  const app = getApps().length ? getApp() : initializeApp(buildAppOptions(projectId));

  const db =
    databaseId && databaseId !== '(default)'
      ? getFirestore(app, databaseId)
      : getFirestore(app);

  db.settings({ ignoreUndefinedProperties: true });
  cachedDb = db;
  return cachedDb;
}
