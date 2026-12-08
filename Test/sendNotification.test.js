import assert from 'node:assert/strict';
import test from 'node:test';
import { sendAndLogNotification } from '../src/sendNotification.js';

/**
 * Lightweight in-memory Firestore mock covering notificationLogs and notificationDevices
 * used by sendAndLogNotification.
 */
function createMockDb(initialDevices = []) {
  const logs = new Map();
  const devices = new Map(initialDevices.map((d) => [d.deviceId, { ...d }]));
  const deletedDeviceIds = [];

  const db = {
    collection(name) {
      if (name === 'notificationLogs') {
        return {
          doc(uid) {
            return {
              collection(sub) {
                assert.equal(sub, 'items');
                return {
                  doc(dedupeId) {
                    const key = `${uid}/${dedupeId}`;
                    return {
                      async get() {
                        const data = logs.get(key);
                        return {
                          exists: Boolean(data),
                          data: () => (data ? { ...data } : undefined),
                        };
                      },
                      async set(payload, options) {
                        const prev = options?.merge ? logs.get(key) || {} : {};
                        logs.set(key, { ...prev, ...payload });
                      },
                    };
                  },
                };
              },
            };
          },
        };
      }

      if (name === 'users') {
        return {
          doc() {
            return {
              collection(sub) {
                assert.equal(sub, 'notificationDevices');
                return {
                  doc(deviceId) {
                    return {
                      async delete() {
                        devices.delete(deviceId);
                        deletedDeviceIds.push(deviceId);
                      },
                    };
                  },
                };
              },
            };
          },
        };
      }

      throw new Error(`Unexpected collection: ${name}`);
    },
  };

  return { db, logs, devices, deletedDeviceIds };
}

const SAMPLE_NOTIFICATION = {
  ruleKey: 'study_target_waiting',
  category: 'studySessionReminders',
  dedupeKey: 'study_target_start:2026-12-08',
  title: '🌅 Good Morning! Ready to Study?',
  body: '🌅 Good morning, Aarav! A new day brings a new opportunity.',
  url: '/session-timer',
};

test('Failed delivery does NOT create a permanent duplicate lock; retry succeeds and then blocks duplicates', async () => {
  const devices = [{ deviceId: 'dev_1', fcmToken: 'valid_token_12345678901234567890' }];
  const { db, logs } = createMockDb(devices);

  // Attempt 1: FCM returns transient outage on all in-run retries -> status: failed
  const failingMessaging = {
    async sendEachForMulticast(msg) {
      return {
        responses: msg.tokens.map(() => ({
          success: false,
          error: { code: 'messaging/server-unavailable' },
        })),
      };
    },
  };

  const firstRun = await sendAndLogNotification({
    db,
    messaging: failingMessaging,
    uid: 'user_1',
    devices,
    notification: SAMPLE_NOTIFICATION,
    retryDelayMs: 0,
  });

  assert.equal(firstRun.status, 'failed');
  assert.equal(firstRun.successCount, 0);
  assert.equal(firstRun.attemptCount, 1);
  assert.equal(logs.get('user_1/study_target_start_2026-12-08')?.status, 'failed');

  // Attempt 2 (next scheduler run): FCM recovers -> MUST be allowed to retry and succeed!
  const succeedingMessaging = {
    async sendEachForMulticast(msg) {
      return {
        responses: msg.tokens.map(() => ({ success: true })),
      };
    },
  };

  const secondRun = await sendAndLogNotification({
    db,
    messaging: succeedingMessaging,
    uid: 'user_1',
    devices,
    notification: SAMPLE_NOTIFICATION,
    retryDelayMs: 0,
  });

  assert.equal(secondRun.status, 'sent');
  assert.equal(secondRun.successCount, 1);
  assert.equal(secondRun.attemptCount, 2);
  assert.equal(logs.get('user_1/study_target_start_2026-12-08')?.status, 'sent');

  // Attempt 3: Now that delivery succeeded, duplicate send MUST be blocked!
  let thirdCallCount = 0;
  const spyMessaging = {
    async sendEachForMulticast() {
      thirdCallCount += 1;
      return { responses: [{ success: true }] };
    },
  };

  const thirdRun = await sendAndLogNotification({
    db,
    messaging: spyMessaging,
    uid: 'user_1',
    devices,
    notification: SAMPLE_NOTIFICATION,
    retryDelayMs: 0,
  });

  assert.equal(thirdRun.status, 'skipped');
  assert.equal(thirdRun.reason, 'already_logged');
  assert.equal(thirdCallCount, 0);
});

test('Repeated complete failures stop after maxFailedAttempts retry limit', async () => {
  const devices = [{ deviceId: 'dev_1', fcmToken: 'valid_token_12345678901234567890' }];
  const { db } = createMockDb(devices);
  const failingMessaging = {
    async sendEachForMulticast(msg) {
      return {
        responses: msg.tokens.map(() => ({
          success: false,
          error: { code: 'messaging/internal-error' },
        })),
      };
    },
  };

  for (let i = 1; i <= 3; i += 1) {
    const res = await sendAndLogNotification({
      db,
      messaging: failingMessaging,
      uid: 'user_retry_cap',
      devices,
      notification: SAMPLE_NOTIFICATION,
      maxFailedAttempts: 3,
      retryDelayMs: 0,
    });
    assert.equal(res.status, 'failed');
    assert.equal(res.attemptCount, i);
  }

  const fourth = await sendAndLogNotification({
    db,
    messaging: failingMessaging,
    uid: 'user_retry_cap',
    devices,
    notification: SAMPLE_NOTIFICATION,
    maxFailedAttempts: 3,
    retryDelayMs: 0,
  });
  assert.equal(fourth.status, 'skipped');
  assert.equal(fourth.reason, 'retry_limit_reached');
});

test('Only reliably invalid/unregistered FCM tokens are deleted; payload/config errors preserve tokens', async () => {
  const devices = [
    { deviceId: 'dev_unregistered', fcmToken: 'token_unregistered_1234567890123456' },
    { deviceId: 'dev_invalid_token', fcmToken: 'token_invalid_12345678901234567890' },
    { deviceId: 'dev_invalid_arg', fcmToken: 'token_payload_err_12345678901234567' },
    { deviceId: 'dev_mismatch_cred', fcmToken: 'token_config_err_123456789012345678' },
  ];
  const { db, deletedDeviceIds } = createMockDb(devices);

  const mixedErrorMessaging = {
    async sendEachForMulticast() {
      return {
        responses: [
          { success: false, error: { code: 'messaging/registration-token-not-registered' } },
          { success: false, error: { code: 'messaging/invalid-registration-token' } },
          { success: false, error: { code: 'messaging/invalid-argument' } },
          { success: false, error: { code: 'messaging/mismatched-credential' } },
        ],
      };
    },
  };

  const result = await sendAndLogNotification({
    db,
    messaging: mixedErrorMessaging,
    uid: 'user_tokens',
    devices,
    notification: SAMPLE_NOTIFICATION,
    retryDelayMs: 0,
  });

  assert.equal(result.status, 'failed');
  assert.deepEqual(result.removedDeviceIds.sort(), ['dev_invalid_token', 'dev_unregistered']);
  assert.deepEqual(deletedDeviceIds.sort(), ['dev_invalid_token', 'dev_unregistered']);
});
