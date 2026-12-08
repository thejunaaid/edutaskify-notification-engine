/**
 * Condition-based smart reminder evaluation engine for EduTaskify.
 *
 * Delivers friendly, simple, inspirational, and personalized study-coach
 * notifications while preserving:
 * - Quiet hours (default 22:30 -> 06:30, including overnight wrap)
 * - Per-user timezone local time
 * - Daily notification cap (default 4/day)
 * - Minimum spacing between non-celebratory reminders (90 minutes)
 * - Per-rule deduplication (dedupeKey)
 * - Priority ordering & existing deep links
 * - Real student study state (never invents progress or exposes placeholders)
 */

import { formatQuoteNotification, selectNextQuote } from './quotes.js';

const STREAK_MILESTONES = [3, 7, 14, 21, 30, 50, 75, 100, 180, 365];
const SYLLABUS_MILESTONES = [25, 50, 75, 100];
const MIN_SPACING_MS = 90 * 60 * 1000; // 90 minutes between routine reminders

export function parseHHMMToMinutes(timeStr, fallbackMinutes) {
  if (typeof timeStr !== 'string') return fallbackMinutes;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeStr.trim());
  if (!match) return fallbackMinutes;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isWithinQuietHours(minutesOfDay, schedule) {
  if (!schedule || schedule.quietHoursEnabled === false) {
    return false;
  }
  const start = parseHHMMToMinutes(schedule.quietHoursStart, 22 * 60 + 30);
  const end = parseHHMMToMinutes(schedule.quietHoursEnd, 6 * 60 + 30);

  if (start === end) return false;
  if (start < end) {
    return minutesOfDay >= start && minutesOfDay < end;
  }
  // Overnight quiet hours (e.g., 22:30 -> 06:30)
  return minutesOfDay >= start || minutesOfDay < end;
}

export function sanitizeDedupeId(dedupeKey) {
  return String(dedupeKey)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
}

function alreadySent(dedupeKey, lastRuleSentAt = {}) {
  const safeId = sanitizeDedupeId(dedupeKey);
  return Boolean(lastRuleSentAt && (lastRuleSentAt[dedupeKey] || lastRuleSentAt[safeId]));
}

function stableHash(input) {
  const str = String(input || '');
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Resolves a clean, natural display name ONLY when personalization allows it
 * and a genuine non-generic student name is present. Returns null otherwise.
 */
export function resolveDisplayName(summary, preferences) {
  const personalization = preferences?.personalization || {};
  if (personalization.includeName === false) {
    return null;
  }
  const raw =
    typeof summary?.firstName === 'string' && summary.firstName.trim()
      ? summary.firstName
      : typeof summary?.studentName === 'string'
        ? summary.studentName
        : '';

  const cleaned = raw
    .replace(/[{}<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.toLowerCase() === 'student') {
    return null;
  }
  return cleaned.split(' ')[0].slice(0, 24);
}

function isEmojisEnabled(preferences) {
  return preferences?.personalization?.includeEmojis !== false;
}

function isInspirationalQuotesEnabled(preferences) {
  return preferences?.personalization?.inspirationalQuotes !== false;
}

function leadEmoji(emoji, enabled) {
  return enabled && emoji ? `${emoji} ` : '';
}

function tailEmoji(emoji, enabled) {
  return enabled && emoji ? ` ${emoji}` : '';
}

/**
 * Picks a message variation deterministically for a rule while avoiding
 * repeating the exact variation index used in the previous send of that rule.
 */
function pickVariant(variants, ruleKey, lastVariantByRule = {}, seed = '') {
  if (!Array.isArray(variants) || variants.length === 0) {
    return { item: null, index: 0 };
  }
  if (variants.length === 1) {
    return { item: variants[0], index: 0 };
  }

  const prevIndex =
    typeof lastVariantByRule?.[ruleKey] === 'number' && Number.isInteger(lastVariantByRule[ruleKey])
      ? lastVariantByRule[ruleKey]
      : -1;

  let chosen = stableHash(`${ruleKey}:${seed}`) % variants.length;
  if (chosen === prevIndex) {
    chosen = (chosen + 1) % variants.length;
  }
  return { item: variants[chosen], index: chosen };
}

function formatStudyDuration(minutes) {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) return '';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hrs = Math.floor(minutes / 60);
  const rem = Math.round(minutes % 60);
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function buildDailyCompletionCopy({ name, summary, emojis, lastVariantByRule, seed }) {
  const count = summary.completedTasksToday;
  const taskLabel = count === 1 ? 'daily task is' : `all ${count} daily tasks are`;
  const studiedStr = formatStudyDuration(summary.studiedMinutesToday);

  const variants = [
    {
      title: `${leadEmoji('🏆', emojis)}All Daily Tasks Completed!`,
      body: name
        ? `${leadEmoji('🏆', emojis)}Fantastic work, ${name}! All your daily tasks are complete. Be proud of yourself!`
        : `${leadEmoji('🏆', emojis)}Fantastic work! All your daily tasks are complete. Be proud of yourself!`,
    },
    {
      title: `${leadEmoji('🎉', emojis)}Target Achieved Today!`,
      body: name
        ? `${leadEmoji('🎉', emojis)}Way to go, ${name}! Today's ${taskLabel} checked off${studiedStr ? ` with ${studiedStr} studied` : ''}. Enjoy a well-earned rest!`
        : `${leadEmoji('🎉', emojis)}Way to go! Today's ${taskLabel} checked off${studiedStr ? ` with ${studiedStr} studied` : ''}. Enjoy a well-earned rest!`,
    },
    {
      title: `${leadEmoji('🌟', emojis)}Daily Mission Complete!`,
      body: name
        ? `${leadEmoji('🌟', emojis)}You showed up and finished strong, ${name}! Every planned task for today is done.${tailEmoji('👏', emojis)}`
        : `${leadEmoji('🌟', emojis)}You showed up and finished strong! Every planned task for today is done.${tailEmoji('👏', emojis)}`,
    },
  ];

  return pickVariant(variants, 'daily_completion', lastVariantByRule, seed);
}

function buildStreakMilestoneCopy({ name, streak, emojis, lastVariantByRule, seed }) {
  const variants = [
    {
      title: `${leadEmoji('🔥', emojis)}${streak}-Day Study Streak!`,
      body: name
        ? `${leadEmoji('🔥', emojis)}Amazing, ${name}! You've maintained a ${streak}-day study streak. Keep your momentum alive!`
        : `${leadEmoji('🔥', emojis)}Amazing! You've maintained a ${streak}-day study streak. Keep your momentum alive!`,
    },
    {
      title: `${leadEmoji('🏅', emojis)}${streak} Days of Consistency!`,
      body: name
        ? `${leadEmoji('🏅', emojis)}What a milestone, ${name}! ${streak} steady days of showing up for your goals. Keep shining!${tailEmoji('✨', emojis)}`
        : `${leadEmoji('🏅', emojis)}What a milestone! ${streak} steady days of showing up for your goals. Keep shining!${tailEmoji('✨', emojis)}`,
    },
    {
      title: `${leadEmoji('🔥', emojis)}Unstoppable ${streak}-Day Streak!`,
      body: name
        ? `${leadEmoji('🔥', emojis)}Proud of your dedication, ${name}! ${streak} days in a row proves your consistency is paying off.`
        : `${leadEmoji('🔥', emojis)}Your consistency is paying off! ${streak} study days in a row—keep going strong!`,
    },
  ];

  return pickVariant(variants, 'achievement_milestone_streak', lastVariantByRule, seed);
}

function buildSyllabusMilestoneCopy({ name, milestone, actualPercent, emojis, lastVariantByRule, seed }) {
  const displayPct = Math.max(milestone, actualPercent);
  const variants = [
    {
      title: `${leadEmoji('🎯', emojis)}${milestone}% Syllabus Completed!`,
      body: name
        ? `${leadEmoji('🎯', emojis)}Well done, ${name}! You've completed ${displayPct}% of your syllabus. Keep moving forward!`
        : `${leadEmoji('🎯', emojis)}Well done! You've completed ${displayPct}% of your syllabus. Keep moving forward!`,
    },
    {
      title: `${leadEmoji('🏆', emojis)}Syllabus Milestone Unlocked!`,
      body: name
        ? `${leadEmoji('🏆', emojis)}Incredible progress, ${name}! Reaching ${displayPct}% of your syllabus is something to celebrate.${tailEmoji('✨', emojis)}`
        : `${leadEmoji('🏆', emojis)}Incredible progress! Reaching ${displayPct}% of your syllabus is something to celebrate.${tailEmoji('✨', emojis)}`,
    },
    {
      title: `${leadEmoji('📚', emojis)}${displayPct}% of Your Syllabus Done!`,
      body: name
        ? `${leadEmoji('📚', emojis)}Look how far you've come, ${name}! ${displayPct}% completed—every lecture brings you closer to exam readiness.`
        : `${leadEmoji('📚', emojis)}Look how far you've come! ${displayPct}% completed—every lecture brings you closer to exam readiness.`,
    },
  ];

  return pickVariant(variants, 'achievement_milestone_syllabus', lastVariantByRule, seed);
}

function buildPendingTwoTasksCopy({ name, summary, emojis, lastVariantByRule, seed }) {
  const pending = summary.pendingTasksToday;
  const completed = summary.completedTasksToday;
  const doneClause = completed > 0 ? `You've already finished ${completed}—` : '';

  const variants = [
    {
      title: `${leadEmoji('📚', emojis)}Almost Done for Today`,
      body: name
        ? `${leadEmoji('📚', emojis)}You're almost there, ${name}! Just ${pending} tasks left. Let's finish strong!${tailEmoji('🎯', emojis)}`
        : `${leadEmoji('📚', emojis)}You're almost there! Just ${pending} tasks left. Let's finish strong!${tailEmoji('🎯', emojis)}`,
    },
    {
      title: `${leadEmoji('🎯', emojis)}Just ${pending} Tasks to Go!`,
      body: name
        ? `${leadEmoji('🎯', emojis)}Great effort so far, ${name}! ${doneClause}only ${pending} tasks remain to complete today's target.`
        : `${leadEmoji('🎯', emojis)}Great effort so far! ${doneClause}only ${pending} tasks remain to complete today's target.`,
    },
    {
      title: `${leadEmoji('✨', emojis)}Final Stretch Today`,
      body: name
        ? `${leadEmoji('✨', emojis)}You're so close to a 100% day, ${name}! Knock out the last ${pending} tasks and celebrate your win.${tailEmoji('💪', emojis)}`
        : `${leadEmoji('✨', emojis)}You're so close to a 100% day! Knock out the last ${pending} tasks and celebrate your win.${tailEmoji('💪', emojis)}`,
    },
  ];

  return pickVariant(variants, 'pending_tasks_two_left', lastVariantByRule, seed);
}

function buildStreakProtectionCopy({ name, summary, emojis, lastVariantByRule, seed }) {
  const hasStreak = typeof summary.currentStreak === 'number' && summary.currentStreak > 0;

  if (hasStreak) {
    const streak = summary.currentStreak;
    const variants = [
      {
        title: `${leadEmoji('🔥', emojis)}Keep Your ${streak}-Day Streak Alive`,
        body: name
          ? `${leadEmoji('🔥', emojis)}Hey ${name}, protect your ${streak}-day study streak! Even 25 focused minutes tonight keeps your momentum going.`
          : `${leadEmoji('🔥', emojis)}Protect your ${streak}-day study streak! Even 25 focused minutes tonight keeps your momentum going.`,
      },
      {
        title: `${leadEmoji('💪', emojis)}Save Your ${streak}-Day Streak`,
        body: name
          ? `${leadEmoji('💪', emojis)}You worked hard for your ${streak}-day streak, ${name}! One short study session tonight keeps it shining.${tailEmoji('✨', emojis)}`
          : `${leadEmoji('💪', emojis)}You worked hard for your ${streak}-day streak! One short study session tonight keeps it shining.${tailEmoji('✨', emojis)}`,
      },
      {
        title: `${leadEmoji('⏱️', emojis)}25 Minutes to Keep Going`,
        body: name
          ? `${leadEmoji('⏱️', emojis)}Still time today, ${name}! A quick 25-minute block keeps your ${streak}-day streak alive and strong.`
          : `${leadEmoji('⏱️', emojis)}Still time today! A quick 25-minute block keeps your ${streak}-day streak alive and strong.`,
      },
    ];
    return pickVariant(variants, 'study_streak_protection', lastVariantByRule, seed);
  }

  const variants = [
    {
      title: `${leadEmoji('🌱', emojis)}Start Your Study Momentum`,
      body: name
        ? `${leadEmoji('🌱', emojis)}Hey ${name}, there's still time to make today count. Even 25 focused minutes can spark a brand-new study streak!${tailEmoji('💪', emojis)}`
        : `${leadEmoji('🌱', emojis)}There's still time to make today count. Even 25 focused minutes can spark a brand-new study streak!${tailEmoji('💪', emojis)}`,
    },
    {
      title: `${leadEmoji('💪', emojis)}A Quick Session Tonight?`,
      body: name
        ? `${leadEmoji('💪', emojis)}You've got this, ${name}! One focused 25-minute session tonight is a great way to end the day proud.`
        : `${leadEmoji('💪', emojis)}You've got this! One focused 25-minute session tonight is a great way to end the day proud.`,
    },
    {
      title: `${leadEmoji('✨', emojis)}Small Steps Count Today`,
      body: name
        ? `${leadEmoji('✨', emojis)}Even a short study block makes a real difference, ${name}. Open one topic and begin your streak tonight!`
        : `${leadEmoji('✨', emojis)}Even a short study block makes a real difference. Open one topic and begin your streak tonight!`,
    },
  ];
  return pickVariant(variants, 'study_streak_protection', lastVariantByRule, seed);
}

function buildWeeklyReportCopy({ name, summary, emojis, lastVariantByRule, seed }) {
  const details = [];
  if (summary.currentStreak > 0) details.push(`${summary.currentStreak}-day streak`);
  if (summary.totalLectures > 0 && summary.syllabusPercent > 0) {
    details.push(`${summary.syllabusPercent}% syllabus progress`);
  }
  const detailText = details.length > 0 ? ` (${details.join(' · ')})` : '';

  const variants = [
    {
      title: `${leadEmoji('📊', emojis)}Weekly Study Report Ready`,
      body: name
        ? `${leadEmoji('📊', emojis)}Nice work this week, ${name}! Your weekly study summary${detailText} is ready—see how far you've grown.${tailEmoji('🌟', emojis)}`
        : `${leadEmoji('📊', emojis)}Your weekly study summary${detailText} is ready—take a moment to celebrate your progress!${tailEmoji('🌟', emojis)}`,
    },
    {
      title: `${leadEmoji('✨', emojis)}Check Your Weekly Progress`,
      body: name
        ? `${leadEmoji('✨', emojis)}Ready to reflect on your week, ${name}? Review your study insights and plan an even stronger week ahead!`
        : `${leadEmoji('✨', emojis)}Ready to reflect on your week? Review your study insights and plan an even stronger week ahead!`,
    },
    {
      title: `${leadEmoji('🎯', emojis)}Your Week in Review`,
      body: name
        ? `${leadEmoji('🎯', emojis)}Every hour you invested counts, ${name}. Open your weekly report to see your highlights and next goals.`
        : `${leadEmoji('🎯', emojis)}Every hour you invested counts. Open your weekly report to see your highlights and next goals.`,
    },
  ];
  return pickVariant(variants, 'weekly_study_report', lastVariantByRule, seed);
}

function buildMorningStudyCopy({ name, summary, emojis, lastVariantByRule, seed }) {
  const isMorning = summary.local.hour < 12;
  const pendingNote =
    summary.pendingTasksToday > 0
      ? ` You have ${summary.pendingTasksToday} ${summary.pendingTasksToday === 1 ? 'task' : 'tasks'} ready today.`
      : '';
  const goalStr = formatStudyDuration(summary.dailyGoalMinutes);

  if (isMorning) {
    const variants = [
      {
        title: `${leadEmoji('🌅', emojis)}Good Morning! Ready to Study?`,
        body: name
          ? `${leadEmoji('🌅', emojis)}Good morning, ${name}! A new day brings a new opportunity. Start small and make today count!${tailEmoji('💪', emojis)}`
          : `${leadEmoji('🌅', emojis)}Good morning! A new day brings a new opportunity. Start small and make today count!${tailEmoji('💪', emojis)}`,
      },
      {
        title: `${leadEmoji('☀️', emojis)}Fresh Start for Your Goals`,
        body: name
          ? `${leadEmoji('☀️', emojis)}Rise and shine, ${name}!${pendingNote} Kick off your first focused session and build early momentum.${tailEmoji('🎯', emojis)}`
          : `${leadEmoji('☀️', emojis)}A fresh study day is waiting!${pendingNote} Kick off your first focused session and build early momentum.${tailEmoji('🎯', emojis)}`,
      },
      {
        title: `${leadEmoji('🎯', emojis)}Begin Your Study Goal`,
        body: name
          ? `${leadEmoji('🎯', emojis)}Good morning, ${name}! Your ${goalStr || 'daily'} study goal starts with one calm, focused block. You've got this!`
          : `${leadEmoji('🎯', emojis)}Good morning! Your ${goalStr || 'daily'} study goal starts with one calm, focused block. You've got this!`,
      },
    ];
    return pickVariant(variants, 'study_target_waiting', lastVariantByRule, seed);
  }

  const variants = [
    {
      title: `${leadEmoji('🎯', emojis)}Time for a Focused Session`,
      body: name
        ? `${leadEmoji('🎯', emojis)}Hey ${name}, your study goal is waiting.${pendingNote} Start one focused session and build great momentum!${tailEmoji('💪', emojis)}`
        : `${leadEmoji('🎯', emojis)}Your study goal is waiting.${pendingNote} Start one focused session and build great momentum!${tailEmoji('💪', emojis)}`,
    },
    {
      title: `${leadEmoji('📚', emojis)}Start Small, Win Big`,
      body: name
        ? `${leadEmoji('📚', emojis)}Ready to dive in, ${name}? Even 25 focused minutes right now moves you closer to your ${goalStr || 'daily'} target.`
        : `${leadEmoji('📚', emojis)}Ready to dive in? Even 25 focused minutes right now moves you closer to your ${goalStr || 'daily'} target.`,
    },
    {
      title: `${leadEmoji('✨', emojis)}Your First Study Block Awaits`,
      body: name
        ? `${leadEmoji('✨', emojis)}One clear topic and a timer is all it takes, ${name}. Let's get your first study session rolling!`
        : `${leadEmoji('✨', emojis)}One clear topic and a timer is all it takes. Let's get your first study session rolling!`,
    },
  ];
  return pickVariant(variants, 'study_target_waiting', lastVariantByRule, seed);
}

function buildInactivityCopy({ name, emojis, lastVariantByRule, seed }) {
  const variants = [
    {
      title: `${leadEmoji('💪', emojis)}Restart Your Momentum`,
      body: name
        ? `${leadEmoji('💪', emojis)}${name}, don't let one quiet day stop your progress. Even 25 focused minutes can restart your momentum.`
        : `${leadEmoji('💪', emojis)}Don't let one quiet day stop your progress. Even 25 focused minutes can restart your momentum.`,
    },
    {
      title: `${leadEmoji('🌱', emojis)}Welcome Back to Your Goals`,
      body: name
        ? `${leadEmoji('🌱', emojis)}Every study journey has pauses, ${name}. Pick one small topic today and ease right back into your flow!${tailEmoji('✨', emojis)}`
        : `${leadEmoji('🌱', emojis)}Every study journey has pauses. Pick one small topic today and ease right back into your flow!${tailEmoji('✨', emojis)}`,
    },
    {
      title: `${leadEmoji('🌅', emojis)}A Fresh Step Forward`,
      body: name
        ? `${leadEmoji('🌅', emojis)}Hey ${name}, your future self will thank you for a short study session today. Start light and keep moving!`
        : `${leadEmoji('🌅', emojis)}Your future self will thank you for a short study session today. Start light and keep moving!`,
    },
  ];
  return pickVariant(variants, 'study_inactivity', lastVariantByRule, seed);
}

function buildSyllabusProgressCopy({ name, summary, emojis, lastVariantByRule, seed }) {
  const hasProgress = summary.totalLectures > 0 && summary.syllabusPercent > 0;

  if (hasProgress) {
    const pct = summary.syllabusPercent;
    const variants = [
      {
        title: `${leadEmoji('🎯', emojis)}Keep Your Syllabus Moving`,
        body: name
          ? `${leadEmoji('🎯', emojis)}Well done, ${name}! You've completed ${pct}% of your syllabus. Keep moving forward with one lecture today!`
          : `${leadEmoji('🎯', emojis)}Well done! You've completed ${pct}% of your syllabus. Keep moving forward with one lecture today!`,
      },
      {
        title: `${leadEmoji('📘', emojis)}Syllabus at ${pct}%—Next Step!`,
        body: name
          ? `${leadEmoji('📘', emojis)}Nice steady progress, ${name}! You're at ${pct}%—completing one more lecture today keeps your momentum strong.${tailEmoji('✨', emojis)}`
          : `${leadEmoji('📘', emojis)}Nice steady progress! You're at ${pct}%—completing one more lecture today keeps your momentum strong.${tailEmoji('✨', emojis)}`,
      },
      {
        title: `${leadEmoji('📚', emojis)}One More Lecture Closer`,
        body: name
          ? `${leadEmoji('📚', emojis)}You've already covered ${pct}% of your syllabus, ${name}! Ready to check off another lecture today?`
          : `${leadEmoji('📚', emojis)}You've already covered ${pct}% of your syllabus! Ready to check off another lecture today?`,
      },
    ];
    return pickVariant(variants, 'syllabus_progress', lastVariantByRule, seed);
  }

  const variants = [
    {
      title: `${leadEmoji('📚', emojis)}Begin Your Syllabus Tracker`,
      body: name
        ? `${leadEmoji('📚', emojis)}Ready to take the first step, ${name}? Completing just one lecture today puts your syllabus in motion!${tailEmoji('🎯', emojis)}`
        : `${leadEmoji('📚', emojis)}Ready to take the first step? Completing just one lecture today puts your syllabus in motion!${tailEmoji('🎯', emojis)}`,
    },
    {
      title: `${leadEmoji('🌱', emojis)}First Lecture Awaits`,
      body: name
        ? `${leadEmoji('🌱', emojis)}Every completed syllabus starts with lecture one, ${name}. Pick a chapter and mark your first win today!`
        : `${leadEmoji('🌱', emojis)}Every completed syllabus starts with lecture one. Pick a chapter and mark your first win today!`,
    },
    {
      title: `${leadEmoji('✨', emojis)}Make Syllabus Progress Today`,
      body: name
        ? `${leadEmoji('✨', emojis)}Your syllabus tracker is ready when you are, ${name}. One small lecture today builds real confidence!`
        : `${leadEmoji('✨', emojis)}Your syllabus tracker is ready when you are. One small lecture today builds real confidence!`,
    },
  ];
  return pickVariant(variants, 'syllabus_progress', lastVariantByRule, seed);
}

function buildDailyMotivationCopy({ name, summary, emojis, lastVariantByRule, seed }) {
  const studiedStr = formatStudyDuration(summary.studiedMinutesToday);
  const progressSnippet =
    studiedStr && summary.dailyProgressPercent > 0
      ? ` You've already logged ${studiedStr} (${summary.dailyProgressPercent}% of today's goal)!`
      : summary.completedTasksToday > 0
        ? ` You've already completed ${summary.completedTasksToday} ${summary.completedTasksToday === 1 ? 'task' : 'tasks'} today!`
        : '';

  const variants = [
    {
      title: `${leadEmoji('✨', emojis)}Daily Study Boost`,
      body: name
        ? `${leadEmoji('✨', emojis)}Keep going, ${name}!${progressSnippet} Small, consistent study blocks build big exam results.`
        : `${leadEmoji('✨', emojis)}Keep going!${progressSnippet} Small, consistent study blocks build big exam results.`,
    },
    {
      title: `${leadEmoji('🌟', emojis)}You're Doing Better Than You Think`,
      body: name
        ? `${leadEmoji('🌟', emojis)}Stay steady today, ${name}!${progressSnippet} Focus on one topic at a time—every minute of effort counts.${tailEmoji('💪', emojis)}`
        : `${leadEmoji('🌟', emojis)}Stay steady today!${progressSnippet} Focus on one topic at a time—every minute of effort counts.${tailEmoji('💪', emojis)}`,
    },
    {
      title: `${leadEmoji('💪', emojis)}Believe in Your Effort`,
      body: name
        ? `${leadEmoji('💪', emojis)}You're building real momentum, ${name}.${progressSnippet} Stay patient, stay focused, and trust your daily routine!`
        : `${leadEmoji('💪', emojis)}You're building real momentum.${progressSnippet} Stay patient, stay focused, and trust your daily routine!`,
    },
  ];
  return pickVariant(variants, 'daily_motivation', lastVariantByRule, seed);
}

/**
 * Evaluates all condition-based rules and returns the single highest-priority due
 * notification (or null if no notification should be sent right now).
 */
export function evaluateSmartReminders({
  summary,
  preferences,
  scheduleState = {},
  now = new Date(),
}) {
  if (!preferences || preferences.enabled !== true || !summary) {
    return { candidate: null, reason: 'disabled' };
  }

  const categories = preferences.categories || {};
  const schedule = preferences.schedule || {};
  const { local } = summary;

  // 1. Respect Quiet Hours
  if (isWithinQuietHours(local.minutesOfDay, schedule)) {
    return { candidate: null, reason: 'quiet_hours' };
  }

  // 2. Respect Daily Notification Limit (default 4/day)
  const maxDaily =
    typeof schedule.maxDailyNotifications === 'number' && schedule.maxDailyNotifications >= 1
      ? Math.min(12, Math.round(schedule.maxDailyNotifications))
      : 4;
  const sentTodayCount =
    scheduleState.sentTodayDateKey === local.dateKey &&
    typeof scheduleState.sentTodayCount === 'number'
      ? scheduleState.sentTodayCount
      : 0;

  if (sentTodayCount >= maxDaily) {
    return { candidate: null, reason: 'daily_limit_reached' };
  }

  const lastRuleSentAt =
    scheduleState.lastRuleSentAt && typeof scheduleState.lastRuleSentAt === 'object'
      ? scheduleState.lastRuleSentAt
      : {};
  const lastVariantByRule =
    scheduleState.lastVariantByRule && typeof scheduleState.lastVariantByRule === 'object'
      ? scheduleState.lastVariantByRule
      : {};

  const lastSentMs =
    typeof scheduleState.lastSentMs === 'number' && Number.isFinite(scheduleState.lastSentMs)
      ? scheduleState.lastSentMs
      : 0;
  const withinCooldown = lastSentMs > 0 && now.getTime() - lastSentMs < MIN_SPACING_MS;

  const morningMin = parseHHMMToMinutes(schedule.morningTime, 7 * 60 + 30);
  const afternoonMin = parseHHMMToMinutes(schedule.afternoonTime, 14 * 60 + 30);
  const eveningMin = parseHHMMToMinutes(schedule.eveningTime, 19 * 60 + 30);
  const weeklyTimeMin = parseHHMMToMinutes(schedule.weeklyReportTime, 19 * 60);
  const weeklyDay =
    typeof schedule.weeklyReportDay === 'number' &&
    schedule.weeklyReportDay >= 0 &&
    schedule.weeklyReportDay <= 6
      ? schedule.weeklyReportDay
      : 0;
  const inactivityHours =
    typeof schedule.inactivityHours === 'number' && schedule.inactivityHours >= 12
      ? schedule.inactivityHours
      : 24;
  const syllabusStaleDays =
    typeof schedule.syllabusStaleDays === 'number' && schedule.syllabusStaleDays >= 1
      ? schedule.syllabusStaleDays
      : 3;

  const displayName = resolveDisplayName(summary, preferences);
  const emojis = isEmojisEnabled(preferences);
  const seed = `${local.dateKey}:${summary.studentName || 'anon'}:${sentTodayCount}`;

  const candidates = [];

  // Rule A: Daily Completion Celebration (immediate, bypasses routine spacing)
  if (
    (categories.pendingTaskReminders !== false || categories.achievementNotifications !== false) &&
    summary.totalTasksToday > 0 &&
    summary.pendingTasksToday === 0 &&
    summary.completedTasksToday === summary.totalTasksToday
  ) {
    const dedupeKey = `daily_completion:${local.dateKey}`;
    if (!alreadySent(dedupeKey, lastRuleSentAt)) {
      const { item, index } = buildDailyCompletionCopy({
        name: displayName,
        summary,
        emojis,
        lastVariantByRule,
        seed,
      });
      candidates.push({
        priority: 100,
        bypassCooldown: true,
        ruleKey: 'daily_completion',
        category: 'achievementNotifications',
        dedupeKey,
        title: item.title,
        body: item.body,
        url: '/dashboard',
        variantIndex: index,
      });
    }
  }

  // Rule B: Achievement Milestone (streak or syllabus milestone reached)
  if (categories.achievementNotifications !== false) {
    if (STREAK_MILESTONES.includes(summary.currentStreak)) {
      const dedupeKey = `achievement:streak:${summary.currentStreak}`;
      if (!alreadySent(dedupeKey, lastRuleSentAt)) {
        const { item, index } = buildStreakMilestoneCopy({
          name: displayName,
          streak: summary.currentStreak,
          emojis,
          lastVariantByRule,
          seed,
        });
        candidates.push({
          priority: 95,
          bypassCooldown: true,
          ruleKey: 'achievement_milestone',
          category: 'achievementNotifications',
          dedupeKey,
          title: item.title,
          body: item.body,
          url: '/analysis',
          variantIndex: index,
          variantRuleKey: 'achievement_milestone_streak',
        });
      }
    }

    const reachedSyllabusMilestone = [...SYLLABUS_MILESTONES]
      .reverse()
      .find((m) => summary.totalLectures > 0 && summary.syllabusPercent >= m);
    if (reachedSyllabusMilestone) {
      const dedupeKey = `achievement:syllabus:${reachedSyllabusMilestone}`;
      if (!alreadySent(dedupeKey, lastRuleSentAt)) {
        const { item, index } = buildSyllabusMilestoneCopy({
          name: displayName,
          milestone: reachedSyllabusMilestone,
          actualPercent: summary.syllabusPercent,
          emojis,
          lastVariantByRule,
          seed,
        });
        candidates.push({
          priority: 92,
          bypassCooldown: true,
          ruleKey: 'achievement_milestone',
          category: 'achievementNotifications',
          dedupeKey,
          title: item.title,
          body: item.body,
          url: '/syllabus',
          variantIndex: index,
          variantRuleKey: 'achievement_milestone_syllabus',
        });
      }
    }
  }

  // Rule C: Pending Tasks (exactly 2 tasks remaining)
  if (
    categories.pendingTaskReminders !== false &&
    summary.pendingTasksToday === 2 &&
    summary.totalTasksToday >= 2 &&
    local.minutesOfDay >= afternoonMin
  ) {
    const dedupeKey = `pending_two_tasks:${local.dateKey}`;
    if (!alreadySent(dedupeKey, lastRuleSentAt)) {
      const { item, index } = buildPendingTwoTasksCopy({
        name: displayName,
        summary,
        emojis,
        lastVariantByRule,
        seed,
      });
      candidates.push({
        priority: 85,
        bypassCooldown: false,
        ruleKey: 'pending_tasks_two_left',
        category: 'pendingTaskReminders',
        dedupeKey,
        title: item.title,
        body: item.body,
        url: '/daily-tasks',
        variantIndex: index,
      });
    }
  }

  // Rule D: Study Streak Protection (evening check when student has not studied yet today)
  if (
    categories.studyStreakProtection !== false &&
    local.minutesOfDay >= eveningMin &&
    summary.studiedMinutesToday === 0 &&
    summary.completedTasksToday === 0
  ) {
    const dedupeKey = `streak_protection:${local.dateKey}`;
    if (!alreadySent(dedupeKey, lastRuleSentAt)) {
      const { item, index } = buildStreakProtectionCopy({
        name: displayName,
        summary,
        emojis,
        lastVariantByRule,
        seed,
      });
      candidates.push({
        priority: 82,
        bypassCooldown: false,
        ruleKey: 'study_streak_protection',
        category: 'studyStreakProtection',
        dedupeKey,
        title: item.title,
        body: item.body,
        url: '/session-timer',
        variantIndex: index,
      });
    }
  }

  // Rule E: Weekly Study Report
  if (
    categories.weeklyStudyReports !== false &&
    local.weekday === weeklyDay &&
    local.minutesOfDay >= weeklyTimeMin
  ) {
    const dedupeKey = `weekly_report:${local.isoWeekKey}`;
    if (!alreadySent(dedupeKey, lastRuleSentAt)) {
      const { item, index } = buildWeeklyReportCopy({
        name: displayName,
        summary,
        emojis,
        lastVariantByRule,
        seed,
      });
      candidates.push({
        priority: 75,
        bypassCooldown: false,
        ruleKey: 'weekly_study_report',
        category: 'weeklyStudyReports',
        dedupeKey,
        title: item.title,
        body: item.body,
        url: '/analysis',
        variantIndex: index,
      });
    }
  }

  // Rule F: Study Target / Morning Session Start
  if (
    (categories.morningStudyReminders !== false || categories.studySessionReminders !== false) &&
    local.minutesOfDay >= morningMin &&
    local.minutesOfDay < eveningMin &&
    summary.studiedMinutesToday === 0
  ) {
    const dedupeKey = `study_target_start:${local.dateKey}`;
    if (!alreadySent(dedupeKey, lastRuleSentAt)) {
      const { item, index } = buildMorningStudyCopy({
        name: displayName,
        summary,
        emojis,
        lastVariantByRule,
        seed,
      });
      candidates.push({
        priority: 70,
        bypassCooldown: false,
        ruleKey: 'study_target_waiting',
        category: 'studySessionReminders',
        dedupeKey,
        title: item.title,
        body: item.body,
        url: '/session-timer',
        variantIndex: index,
      });
    }
  }

  // Rule G: Study Inactivity Reminder
  if (
    categories.studyInactivityReminders !== false &&
    summary.hoursSinceLastStudy !== null &&
    summary.hoursSinceLastStudy >= inactivityHours &&
    local.minutesOfDay >= afternoonMin
  ) {
    const dedupeKey = `inactivity:${local.dateKey}`;
    if (!alreadySent(dedupeKey, lastRuleSentAt)) {
      const { item, index } = buildInactivityCopy({
        name: displayName,
        emojis,
        lastVariantByRule,
        seed,
      });
      candidates.push({
        priority: 65,
        bypassCooldown: false,
        ruleKey: 'study_inactivity',
        category: 'studyInactivityReminders',
        dedupeKey,
        title: item.title,
        body: item.body,
        url: '/session-timer',
        variantIndex: index,
      });
    }
  }

  // Rule H: Syllabus Progress Reminder
  if (
    categories.syllabusProgressReminders !== false &&
    summary.totalLectures > 0 &&
    summary.syllabusPercent < 100 &&
    summary.daysSinceSyllabusUpdate !== null &&
    summary.daysSinceSyllabusUpdate >= syllabusStaleDays &&
    local.minutesOfDay >= afternoonMin
  ) {
    const dedupeKey = `syllabus_progress:${local.dateKey}`;
    if (!alreadySent(dedupeKey, lastRuleSentAt)) {
      const { item, index } = buildSyllabusProgressCopy({
        name: displayName,
        summary,
        emojis,
        lastVariantByRule,
        seed,
      });
      candidates.push({
        priority: 60,
        bypassCooldown: false,
        ruleKey: 'syllabus_progress',
        category: 'syllabusProgressReminders',
        dedupeKey,
        title: item.title,
        body: item.body,
        url: '/syllabus',
        variantIndex: index,
      });
    }
  }

  // Rule I: Daily Motivational Boost (morning window, controlled by dailyMotivation)
  if (
    categories.dailyMotivation !== false &&
    local.minutesOfDay >= morningMin &&
    local.minutesOfDay < afternoonMin
  ) {
    const dedupeKey = `daily_motivation:${local.dateKey}`;
    if (!alreadySent(dedupeKey, lastRuleSentAt)) {
      const { item, index } = buildDailyMotivationCopy({
        name: displayName,
        summary,
        emojis,
        lastVariantByRule,
        seed,
      });
      candidates.push({
        priority: 50,
        bypassCooldown: false,
        ruleKey: 'daily_motivation',
        category: 'dailyMotivation',
        dedupeKey,
        title: item.title,
        body: item.body,
        url: '/dashboard',
        variantIndex: index,
      });
    }
  }

  // Rule J: Daily Inspirational Quote (controlled by personalization.inspirationalQuotes)
  if (
    isInspirationalQuotesEnabled(preferences) &&
    local.minutesOfDay >= morningMin &&
    local.minutesOfDay < eveningMin
  ) {
    const dedupeKey = `inspirational_quote:${local.dateKey}`;
    if (!alreadySent(dedupeKey, lastRuleSentAt)) {
      const quote = selectNextQuote({
        recentQuotes: scheduleState.recentQuotes || {},
        lastQuoteId: scheduleState.lastQuoteId || '',
        now,
        seed,
      });
      if (quote) {
        const prevQuoteVariant =
          typeof lastVariantByRule?.inspirational_quote === 'number'
            ? lastVariantByRule.inspirational_quote
            : -1;
        let nextVariant = stableHash(`inspirational_quote:${seed}:${quote.id}`) % 3;
        if (nextVariant === prevQuoteVariant) {
          nextVariant = (nextVariant + 1) % 3;
        }
        const formatted = formatQuoteNotification({
          quote,
          displayName,
          includeEmojis: emojis,
          variantIndex: nextVariant,
        });
        candidates.push({
          priority: 48,
          bypassCooldown: false,
          ruleKey: 'inspirational_quote',
          category: 'dailyMotivation',
          dedupeKey,
          title: formatted.title,
          body: formatted.body,
          url: '/dashboard',
          quoteId: quote.id,
          quoteTheme: quote.theme,
          variantIndex: formatted.variantIndex,
        });
      }
    }
  }

  if (candidates.length === 0) {
    return { candidate: null, reason: 'no_due_rules' };
  }

  candidates.sort((a, b) => b.priority - a.priority);
  const top = candidates[0];

  if (withinCooldown && !top.bypassCooldown) {
    return { candidate: null, reason: 'cooldown_spacing' };
  }

  return { candidate: top, reason: 'matched' };
}
