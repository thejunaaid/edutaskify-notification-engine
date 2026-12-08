import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

function loadServiceAccountFromEnv() {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (rawJson && rawJson.trim()) {
    return JSON.parse(rawJson.trim());
  }

  const rawBase64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  if (rawBase64 && rawBase64.trim()) {
    const decoded = Buffer.from(rawBase64.trim(), 'base64').toString('utf8');
    return JSON.parse(decoded);
  }

  throw new Error(
    'Missing FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_SERVICE_ACCOUNT_BASE64) environment secret.'
  );
}

const serviceAccount = loadServiceAccountFromEnv();

const app =
  getApps().length > 0
    ? getApp()
    : initializeApp({
        credential: cert(serviceAccount),
        projectId: serviceAccount.project_id,
      });

const databaseId = (process.env.FIRESTORE_DATABASE_ID || '(default)').trim();
export const db =
  !databaseId || databaseId === '(default)' ? getFirestore(app) : getFirestore(app, databaseId);

export const messaging = getMessaging(app);
export { FieldValue, Timestamp };
