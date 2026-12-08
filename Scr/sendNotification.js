import { FieldValue } from 'firebase-admin/firestore';
import { sanitizeDedupeId } from './smartRules.js';

/**
 * Only delete a stored device token when FCM explicitly confirms the token
 * itself is invalid or unregistered. Never delete tokens for generic payload
 * errors (e.g. messaging/invalid-argument) or server credential/config issues
 * (e.g. messaging/mismatched-credential).
 */
export const PERMANENT_INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

export const TRANSIENT_ERROR_CODES = new Set([
  'messaging/internal-error',
  'messaging/server-unavailable',
  'messaging/quota-exceeded',
  'messaging/unknown-error',
]);

function sleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildMulticastMessage(tokens, notification, appOrigin) {
  const safePath = notification.url && notification.url.startsWith('/') ? notification.url : '/dashboard';
  const absoluteLink = `${appOrigin.replace(/\/+$/, '')}${safePath}`;
  const tag = sanitizeDedupeId(notification.dedupeKey);

  // Send data-only WebPush payload so EduTaskify's unified Service Worker displays
  // exactly ONE branded notification with tag deduplication and deep-link click routing.
  return {
    tokens,
    data: {
      title: String(notification.title).slice(0, 140),
      body: String(notification.body).slice(0, 400),
      url: safePath,
      tag,
      notificationId: tag,
      category: String(notification.category || 'general'),
      ruleKey: String(notification.ruleKey || 'reminder'),
    },
    webpush: {
      headers: {
        Urgency: 'normal',
        TTL: '3600',
      },
      fcmOptions: {
        link: absoluteLink,
      },
    },
  };
}

function isSuccessfulDeliveryLog(data) {
  if (!data || typeof data !== 'object') return false;
  if (data.status === 'sent' || data.status === 'partial') return true;
  if (typeof data.successCount === 'number' && data.successCount > 0) return true;
  return false;
}

/**
 * Sends a notification to all active registered FCM tokens for a user via Firebase Admin SDK,
 * retries transient FCM errors with exponential backoff, deletes ONLY reliably invalid/unregistered
 * tokens, and records delivery attempts in notificationLogs/{uid}/items/{dedupeId}.
 *
 * Reliability guarantee:
 * - Already-delivered logs (`sent` or `partial` or `successCount > 0`) strictly block duplicates.
 * - Previously failed logs (`status === 'failed'` and `successCount === 0`) remain eligible for
 *   retry up to `maxFailedAttempts` (default 3) so a transient failure never permanently blocks
 *   delivery.
 */
export async function sendAndLogNotification({
  db,
  messaging,
  uid,
  devices,
  notification,
  appOrigin = 'https://edutaskify.in',
  dryRun = false,
  maxFailedAttempts = 3,
  retryDelayMs = 1500,
}) {
  const dedupeId = sanitizeDedupeId(notification.dedupeKey);
  const logRef = db.collection('notificationLogs').doc(uid).collection('items').doc(dedupeId);

  // Idempotency guard: block duplicates ONLY when already successfully delivered,
  // while permitting bounded retries for previous complete failures.
  const existingLog = await logRef.get();
  let previousAttemptCount = 0;
  let existingCreatedAt = null;

  if (existingLog.exists) {
    const prevData = existingLog.data() || {};
    if (isSuccessfulDeliveryLog(prevData)) {
      return {
        status: 'skipped',
        reason: 'already_logged',
        successCount: 0,
        failureCount: 0,
        removedDeviceIds: [],
      };
    }

    previousAttemptCount =
      typeof prevData.attemptCount === 'number' && prevData.attemptCount >= 1
        ? prevData.attemptCount
        : 1;
    existingCreatedAt = prevData.createdAt || null;

    if (previousAttemptCount >= maxFailedAttempts) {
      return {
        status: 'skipped',
        reason: 'retry_limit_reached',
        successCount: 0,
        failureCount: 0,
        removedDeviceIds: [],
      };
    }
  }

  if (!Array.isArray(devices) || devices.length === 0) {
    return {
      status: 'skipped',
      reason: 'no_devices',
      successCount: 0,
      failureCount: 0,
      removedDeviceIds: [],
    };
  }

  if (dryRun) {
    return {
      status: 'dry_run',
      reason: 'dry_run',
      successCount: devices.length,
      failureCount: 0,
      removedDeviceIds: [],
    };
  }

  let pendingDevices = [...devices];
  let totalSuccess = 0;
  let totalFailure = 0;
  const invalidDeviceIds = new Set();

  for (let attempt = 0; attempt < 3 && pendingDevices.length > 0; attempt += 1) {
    if (attempt > 0) {
      await sleep(attempt * retryDelayMs);
    }

    const tokens = pendingDevices.map((d) => d.fcmToken);
    const multicast = buildMulticastMessage(tokens, notification, appOrigin);
    const response = await messaging.sendEachForMulticast(multicast);

    const retryNext = [];
    response.responses.forEach((res, index) => {
      const device = pendingDevices[index];
      if (res.success) {
        totalSuccess += 1;
        return;
      }

      const code = res.error?.code || 'unknown';
      if (PERMANENT_INVALID_TOKEN_CODES.has(code)) {
        invalidDeviceIds.add(device.deviceId);
        totalFailure += 1;
      } else if (TRANSIENT_ERROR_CODES.has(code) && attempt < 2) {
        retryNext.push(device);
      } else {
        totalFailure += 1;
      }
    });

    pendingDevices = retryNext;
  }

  // Any devices still pending after max in-run retries count as failed
  totalFailure += pendingDevices.length;

  // Clean up ONLY reliably invalid/unregistered FCM tokens from Firestore
  const removedDeviceIds = [...invalidDeviceIds];
  if (removedDeviceIds.length > 0) {
    await Promise.all(
      removedDeviceIds.map((deviceId) =>
        db
          .collection('users')
          .doc(uid)
          .collection('notificationDevices')
          .doc(deviceId)
          .delete()
          .catch(() => {})
      )
    );
  }

  const status =
    totalSuccess > 0 && totalFailure === 0
      ? 'sent'
      : totalSuccess > 0 && totalFailure > 0
        ? 'partial'
        : 'failed';

  const attemptCount = previousAttemptCount + 1;

  await logRef.set(
    {
      ownerId: uid,
      ruleKey: notification.ruleKey,
      dedupeKey: notification.dedupeKey,
      title: notification.title,
      body: notification.body,
      url: notification.url,
      status,
      successCount: totalSuccess,
      failureCount: totalFailure,
      attemptCount,
      lastAttemptAt: FieldValue.serverTimestamp(),
      createdAt: existingCreatedAt || FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return {
    status,
    successCount: totalSuccess,
    failureCount: totalFailure,
    attemptCount,
    removedDeviceIds,
  };
}
