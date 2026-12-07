import { cert, getApp, getApps, initializeApp, type AppOptions } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

interface ServiceAccountEnv {
  project_id?: string;
  client_email?: string;
  private_key?: string;
}

let cachedDb: Firestore | null = null;

function parseServiceAccountJson(): ServiceAccountEnv | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!rawJson) return null;
  try {
    return JSON.parse(rawJson) as ServiceAccountEnv;
  } catch {
    throw new Error('Format FIREBASE_SERVICE_ACCOUNT_JSON tidak valid (harus JSON utuh).');
  }
}

export function getFirebaseTargetInfo(): { projectId: string; databaseId: string } {
  const serviceAccount = parseServiceAccountJson();
  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    serviceAccount?.project_id ||
    ''
  ).trim();
  const databaseId = (process.env.FIREBASE_DATABASE_ID || '(default)').trim();

  if (!projectId) {
    throw new Error(
      'Firebase projectId belum terkonfigurasi. Pastikan FIREBASE_PROJECT_ID (atau FIREBASE_SERVICE_ACCOUNT_JSON) sudah diatur di environment variable.',
    );
  }

  return { projectId, databaseId };
}

function buildAppOptions(projectId: string): AppOptions {
  const serviceAccount = parseServiceAccountJson();
  if (serviceAccount) {
    return {
      credential: cert({
        projectId: serviceAccount.project_id || projectId,
        clientEmail: serviceAccount.client_email,
        privateKey: serviceAccount.private_key?.replace(/\\n/g, '\n'),
      }),
      projectId: serviceAccount.project_id || projectId,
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

  // Fallback to Application Default Credentials when running on Google Cloud.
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
