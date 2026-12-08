import { db, FieldValue, messaging, Timestamp } from './firebaseAdmin.js';
import { pruneRecentQuotes } from './quotes.js';
import { sendAndLogNotification } from './sendNotification.js';
import { evaluateSmartReminders, sanitizeDedupeId } from './smartRules.js';
import { loadUserStudyContext } from './taskDataAdapter.js';

const BATCH_LIMIT = Math.max(
  1,
  Math.min(250, Number(process.env.SCHEDULER_BATCH_LIMIT || '100') || 100)
);
const APP_ORIGIN = (process.env.EDUTASKIFY_APP_ORIGIN || 'https://edutaskify.in').trim();
const DRY_RUN = String(process.env.DRY_RUN || 'false').toLowerCase() === 'true';
const NEXT_EVAL_INTERVAL_MS = 15 * 60 * 1000;

function trimLastRuleSentMap(mapObj = {}, keepMax = 40) {
  const entries = Object.entries(mapObj || {}).filter(
    ([, val]) => typeof val === 'string' || typeof val === 'number'
  );
  if (entries.length <= keepMax) {
    return Object.fromEntries(entries);
  }
  entries.sort((a, b) => String(b[1]).localeCompare(String(a[1])));
  return Object.fromEntries(entries.slice(0, keepMax));
}

function trimVariantMap(mapObj = {}, keepMax = 25) {
  const entries = Object.entries(mapObj || {}).filter(
    ([k, val]) => typeof k === 'string' && typeof val === 'number' && Number.isInteger(val)
  );
  return Object.fromEntries(entries.slice(-keepMax));
}

async function processDueScheduleDoc(scheduleDoc, now) {
  const uid = scheduleDoc.id;
  const scheduleData = scheduleDoc.data() || {};
  const nextEvalTimestamp = Timestamp.fromMillis(now.getTime() + NEXT_EVAL_INTERVAL_MS);

  const context = await loadUserStudyContext(db, uid, now);

  if (context.banned || !context.preferences || context.preferences.enabled !== true) {
    if (!DRY_RUN) {
      await scheduleDoc.ref.update({
        enabled: false,
        lastEvaluatedAt: FieldValue.serverTimestamp(),
        nextEvaluationAt: nextEvalTimestamp,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    return { uid, outcome: 'disabled_or_banned' };
  }

  if (context.devices.length === 0) {
    if (!DRY_RUN) {
      await scheduleDoc.ref.update({
        hasActiveDevice: false,
        lastEvaluatedAt: FieldValue.serverTimestamp(),
        nextEvaluationAt: nextEvalTimestamp,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    return { uid, outcome: 'no_active_devices' };
  }

  const lastSentMs =
    scheduleData.lastSentAt && typeof scheduleData.lastSentAt.toMillis === 'function'
      ? scheduleData.lastSentAt.toMillis()
      : 0;

  const { candidate, reason } = evaluateSmartReminders({
    summary: context.summary,
    preferences: context.preferences,
    scheduleState: {
      sentTodayCount: scheduleData.sentTodayCount || 0,
      sentTodayDateKey: scheduleData.sentTodayDateKey || '',
      lastRuleSentAt: scheduleData.lastRuleSentAt || {},
      lastSentMs,
      recentQuotes: scheduleData.recentQuotes || {},
      lastQuoteId: scheduleData.lastQuoteId || '',
      lastVariantByRule: scheduleData.lastVariantByRule || {},
    },
    now,
  });

  if (!candidate) {
    if (!DRY_RUN) {
      await scheduleDoc.ref.update({
        lastEvaluatedAt: FieldValue.serverTimestamp(),
        nextEvaluationAt: nextEvalTimestamp,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    return { uid, outcome: `skipped:${reason}` };
  }

  const delivery = await sendAndLogNotification({
    db,
    messaging,
    uid,
    devices: context.devices,
    notification: candidate,
    appOrigin: APP_ORIGIN,
    dryRun: DRY_RUN,
  });

  if (!DRY_RUN) {
    const todayKey = context.summary.local.dateKey;
    const prevCount =
      scheduleData.sentTodayDateKey === todayKey && typeof scheduleData.sentTodayCount === 'number'
        ? scheduleData.sentTodayCount
        : 0;
    const remainingDevices = context.devices.length - delivery.removedDeviceIds.length;

    const schedulePatch = {
      hasActiveDevice: remainingDevices > 0,
      lastEvaluatedAt: FieldValue.serverTimestamp(),
      nextEvaluationAt: nextEvalTimestamp,
      updatedAt: FieldValue.serverTimestamp(),
    };

    // Only advance deduplication, daily counters, quote rotation history, and variant
    // history after at least one device received the notification successfully.
    if (delivery.successCount > 0) {
      schedulePatch.lastSentAt = FieldValue.serverTimestamp();
      schedulePatch.sentTodayDateKey = todayKey;
      schedulePatch.sentTodayCount = prevCount + 1;
      schedulePatch.lastRuleSentAt = trimLastRuleSentMap({
        ...(scheduleData.lastRuleSentAt || {}),
        [sanitizeDedupeId(candidate.dedupeKey)]: now.toISOString(),
      });

      if (typeof candidate.variantIndex === 'number') {
        const variantKey = candidate.variantRuleKey || candidate.ruleKey;
        schedulePatch.lastVariantByRule = trimVariantMap({
          ...(scheduleData.lastVariantByRule || {}),
          [variantKey]: candidate.variantIndex,
        });
      }

      if (candidate.quoteId) {
        schedulePatch.recentQuotes = pruneRecentQuotes(
          {
            ...(scheduleData.recentQuotes || {}),
            [candidate.quoteId]: now.toISOString(),
          },
          now
        );
        schedulePatch.lastQuoteId = candidate.quoteId;
      }
    }

    await scheduleDoc.ref.update(schedulePatch);
  }

  return {
    uid,
    outcome: delivery.status,
    ruleKey: candidate.ruleKey,
    quoteId: candidate.quoteId || null,
    successCount: delivery.successCount,
    failureCount: delivery.failureCount,
    removedTokens: delivery.removedDeviceIds.length,
  };
}

async function runScheduler() {
  const now = new Date();
  console.log(
    `[EduTaskify Scheduler] Starting run at ${now.toISOString()} (batchLimit=${BATCH_LIMIT}, dryRun=${DRY_RUN})`
  );

  // Query ONLY due notification schedules instead of scanning all historical user activity.
  const dueSnap = await db
    .collection('notificationSchedules')
    .where('enabled', '==', true)
    .where('hasActiveDevice', '==', true)
    .where('nextEvaluationAt', '<=', Timestamp.fromDate(now))
    .orderBy('nextEvaluationAt', 'asc')
    .limit(BATCH_LIMIT)
    .get();

  console.log(`[EduTaskify Scheduler] Found ${dueSnap.size} due schedule(s).`);

  let sentUsers = 0;
  let skippedUsers = 0;
  let errorUsers = 0;

  for (const docSnap of dueSnap.docs) {
    try {
      const result = await processDueScheduleDoc(docSnap, now);
      if (result.outcome === 'sent' || result.outcome === 'partial' || result.outcome === 'dry_run') {
        sentUsers += 1;
      } else {
        skippedUsers += 1;
      }
      console.log('[EduTaskify Scheduler] Result:', JSON.stringify(result));
    } catch (err) {
      errorUsers += 1;
      console.error(`[EduTaskify Scheduler] Error processing uid=${docSnap.id}:`, err);
    }
  }

  console.log(
    `[EduTaskify Scheduler] Completed. sent=${sentUsers}, skipped=${skippedUsers}, errors=${errorUsers}`
  );
}

runScheduler().catch((err) => {
  console.error('[EduTaskify Scheduler] Fatal error:', err);
  process.exit(1);
});
