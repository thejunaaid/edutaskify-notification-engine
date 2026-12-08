import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INSPIRATIONAL_QUOTES,
  QUOTE_THEMES,
  pruneRecentQuotes,
  selectNextQuote,
} from '../src/quotes.js';
import { evaluateSmartReminders, isWithinQuietHours } from '../src/smartRules.js';
import { summarizeStudentActivity } from '../src/taskDataAdapter.js';

function makePrefs(overrides = {}) {
  return {
    enabled: true,
    timezone: 'Asia/Kolkata',
    categories: {
      dailyMotivation: true,
      morningStudyReminders: true,
      pendingTaskReminders: true,
      studySessionReminders: true,
      studyStreakProtection: true,
      studyInactivityReminders: true,
      syllabusProgressReminders: true,
      achievementNotifications: true,
      weeklyStudyReports: true,
      ...(overrides.categories || {}),
    },
    schedule: {
      morningTime: '07:30',
      afternoonTime: '14:30',
      eveningTime: '19:30',
      quietHoursEnabled: true,
      quietHoursStart: '22:30',
      quietHoursEnd: '06:30',
      maxDailyNotifications: 4,
      inactivityHours: 24,
      syllabusStaleDays: 3,
      weeklyReportDay: 0,
      weeklyReportTime: '19:00',
      ...(overrides.schedule || {}),
    },
    personalization: {
      inspirationalQuotes: true,
      includeName: true,
      includeEmojis: true,
      ...(overrides.personalization || {}),
    },
    ...(overrides.root || {}),
  };
}

function assertNoPlaceholders(candidate) {
  assert.ok(candidate, 'Expected a notification candidate');
  assert.equal(/\{[^}]+\}/.test(candidate.title), false, `Placeholder found in title: ${candidate.title}`);
  assert.equal(/\{[^}]+\}/.test(candidate.body), false, `Placeholder found in body: ${candidate.body}`);
}

const EMOJI_REGEX = /\p{Extended_Pictographic}/u;

// ---------------------------------------------------------------------------
// 1. Quiet hours, daily limits, spacing, and deduplication
// ---------------------------------------------------------------------------

test('Quiet hours handles overnight wrap (22:30 to 06:30)', () => {
  const schedule = makePrefs().schedule;
  assert.equal(isWithinQuietHours(23 * 60, schedule), true);
  assert.equal(isWithinQuietHours(2 * 60 + 15, schedule), true);
  assert.equal(isWithinQuietHours(6 * 60 + 29, schedule), true);
  assert.equal(isWithinQuietHours(6 * 60 + 30, schedule), false);
  assert.equal(isWithinQuietHours(15 * 60, schedule), false);
});

test('Quiet hours suppresses notifications at night', () => {
  // 2026-12-08 23:15 IST == 2026-12-08T17:45:00Z
  const now = new Date('2026-12-08T17:45:00.000Z');
  const summary = summarizeStudentActivity({
    profile: { name: 'Aarav' },
    tasksItems: [],
    sessionsItems: [],
    timeZone: 'Asia/Kolkata',
    now,
  });

  const res = evaluateSmartReminders({
    summary,
    preferences: makePrefs(),
    scheduleState: {},
    now,
  });
  assert.equal(res.candidate, null);
  assert.equal(res.reason, 'quiet_hours');
});

test('Daily notification limit blocks further notifications on the same day (default 4 & custom)', () => {
  const now = new Date('2026-12-08T14:30:00.000Z'); // 20:00 IST
  const summary = summarizeStudentActivity({
    profile: { name: 'Aarav' },
    tasksItems: [],
    sessionsItems: [],
    timeZone: 'Asia/Kolkata',
    now,
  });

  const customLimit = evaluateSmartReminders({
    summary,
    preferences: makePrefs({ schedule: { maxDailyNotifications: 2 } }),
    scheduleState: {
      sentTodayDateKey: '2026-12-08',
      sentTodayCount: 2,
    },
    now,
  });
  assert.equal(customLimit.candidate, null);
  assert.equal(customLimit.reason, 'daily_limit_reached');

  const defaultLimit = evaluateSmartReminders({
    summary,
    preferences: makePrefs({ schedule: { maxDailyNotifications: undefined } }),
    scheduleState: {
      sentTodayDateKey: '2026-12-08',
      sentTodayCount: 4,
    },
    now,
  });
  assert.equal(defaultLimit.candidate, null);
  assert.equal(defaultLimit.reason, 'daily_limit_reached');
});

test('Minimum 90-minute spacing blocks routine reminders but allows celebratory completion', () => {
  const now = new Date('2026-12-08T10:30:00.000Z'); // 16:00 IST
  const fortyMinsAgo = now.getTime() - 40 * 60 * 1000;

  // Routine reminder blocked during 90-min cooldown
  const pendingSummary = summarizeStudentActivity({
    profile: { name: 'Riya' },
    tasksItems: [
      { id: 't1', title: 'Physics', dueDate: '2026-12-08', recurrence: 'none', completed: false },
      { id: 't2', title: 'Maths', dueDate: '2026-12-08', recurrence: 'none', completed: false },
    ],
    sessionsItems: [{ id: 's1', durationMinutes: 25, date: '2026-12-08', completedAt: '2026-12-08T06:00:00.000Z' }],
    timeZone: 'Asia/Kolkata',
    now,
  });
  const routineRes = evaluateSmartReminders({
    summary: pendingSummary,
    preferences: makePrefs(),
    scheduleState: { lastSentMs: fortyMinsAgo },
    now,
  });
  assert.equal(routineRes.candidate, null);
  assert.equal(routineRes.reason, 'cooldown_spacing');

  // Celebratory daily completion bypasses routine spacing
  const completedSummary = summarizeStudentActivity({
    profile: { name: 'Riya' },
    tasksItems: [
      { id: 't1', title: 'Physics', dueDate: '2026-12-08', recurrence: 'none', completed: true, completedAt: '2026-12-08T09:00:00.000Z' },
    ],
    timeZone: 'Asia/Kolkata',
    now,
  });
  const celebrationRes = evaluateSmartReminders({
    summary: completedSummary,
    preferences: makePrefs(),
    scheduleState: { lastSentMs: fortyMinsAgo },
    now,
  });
  assert.equal(celebrationRes.candidate?.ruleKey, 'daily_completion');
});

// ---------------------------------------------------------------------------
// 2. Personalized messages with real student data
// ---------------------------------------------------------------------------

test('Pending tasks rule personalizes with student first name and exact pending count', () => {
  // 2026-12-08 16:00 IST == 2026-12-08T10:30:00Z
  const now = new Date('2026-12-08T10:30:00.000Z');
  const summary = summarizeStudentActivity({
    profile: { name: 'Aarav Sharma' },
    tasksItems: [
      { id: 't1', title: 'Physics', dueDate: '2026-12-08', recurrence: 'none', completed: true, completedAt: '2026-12-08T05:00:00.000Z' },
      { id: 't2', title: 'Chemistry', dueDate: '2026-12-08', recurrence: 'none', completed: false },
      { id: 't3', title: 'Biology', dueDate: '2026-12-08', recurrence: 'none', completed: false },
    ],
    sessionsItems: [{ id: 's1', durationMinutes: 30, date: '2026-12-08', completedAt: '2026-12-08T06:00:00.000Z' }],
    timeZone: 'Asia/Kolkata',
    now,
  });

  const { candidate } = evaluateSmartReminders({
    summary,
    preferences: makePrefs(),
    scheduleState: {},
    now,
  });

  assertNoPlaceholders(candidate);
  assert.equal(candidate?.ruleKey, 'pending_tasks_two_left');
  assert.equal(candidate?.url, '/daily-tasks');
  assert.match(candidate.body, /Aarav/);
  assert.match(candidate.body, /2/);
});

test('Daily completion rule personalizes with student name and celebrates real completion', () => {
  const now = new Date('2026-12-08T11:00:00.000Z'); // 16:30 IST
  const summary = summarizeStudentActivity({
    profile: { name: 'Priya Verma' },
    tasksItems: [
      { id: 't1', title: 'Task 1', dueDate: '2026-12-08', recurrence: 'none', completed: true, completedAt: '2026-12-08T05:00:00.000Z' },
      { id: 'h1', title: 'Daily Habit', recurrence: 'daily', habitDates: ['2026-12-08'] },
    ],
    timeZone: 'Asia/Kolkata',
    now,
  });

  const { candidate } = evaluateSmartReminders({
    summary,
    preferences: makePrefs(),
    scheduleState: {},
    now,
  });

  assertNoPlaceholders(candidate);
  assert.equal(candidate?.ruleKey, 'daily_completion');
  assert.equal(candidate?.url, '/dashboard');
  assert.match(candidate.body, /Priya/);
});

test('Streak milestone and syllabus milestone personalize with exact real stats', () => {
  const now = new Date('2026-12-08T04:00:00.000Z'); // 09:30 IST
  const streakSummary = summarizeStudentActivity({
    profile: { name: 'Kabir' },
    leaderboard: { streak: 14, xp: 600 },
    timeZone: 'Asia/Kolkata',
    now,
  });

  const streakRes = evaluateSmartReminders({
    summary: streakSummary,
    preferences: makePrefs(),
    scheduleState: {},
    now,
  });
  assertNoPlaceholders(streakRes.candidate);
  assert.equal(streakRes.candidate?.ruleKey, 'achievement_milestone');
  assert.equal(streakRes.candidate?.url, '/analysis');
  assert.match(streakRes.candidate.body, /Kabir/);
  assert.match(streakRes.candidate.body, /14/);

  const syllabusSummary = summarizeStudentActivity({
    profile: { name: 'Kabir' },
    subjectsItems: [
      {
        id: 'phy',
        chapters: [
          {
            id: 'ch1',
            lectures: [
              { id: 'l1', status: 'completed' },
              { id: 'l2', status: 'completed' },
              { id: 'l3', status: 'pending' },
              { id: 'l4', status: 'pending' },
            ],
          },
        ],
      },
    ],
    timeZone: 'Asia/Kolkata',
    now,
  });

  const syllabusRes = evaluateSmartReminders({
    summary: syllabusSummary,
    preferences: makePrefs(),
    scheduleState: {},
    now,
  });
  assertNoPlaceholders(syllabusRes.candidate);
  assert.equal(syllabusRes.candidate?.ruleKey, 'achievement_milestone');
  assert.equal(syllabusRes.candidate?.url, '/syllabus');
  assert.match(syllabusRes.candidate.body, /Kabir/);
  assert.match(syllabusRes.candidate.body, /50%/);
});

test('Streak protection fires in evening with real streak, and respects deduplication', () => {
  // 2026-12-08 20:00 IST == 2026-12-08T14:30:00Z
  const now = new Date('2026-12-08T14:30:00.000Z');
  const summary = summarizeStudentActivity({
    profile: { name: 'Meera' },
    tasksItems: [{ id: 't1', title: 'Task 1', dueDate: '2026-12-08', recurrence: 'none', completed: false }],
    sessionsItems: [],
    leaderboard: { streak: 5, xp: 200 },
    timeZone: 'Asia/Kolkata',
    now,
  });

  const first = evaluateSmartReminders({
    summary,
    preferences: makePrefs(),
    scheduleState: {},
    now,
  });
  assertNoPlaceholders(first.candidate);
  assert.equal(first.candidate?.ruleKey, 'study_streak_protection');
  assert.match(first.candidate.body, /Meera/);
  assert.match(first.candidate.body, /5-day/);

  // Re-evaluating after recording dedupeKey must not resend streak_protection
  const second = evaluateSmartReminders({
    summary,
    preferences: makePrefs(),
    scheduleState: {
      sentTodayDateKey: '2026-12-08',
      sentTodayCount: 1,
      lastRuleSentAt: { 'streak_protection:2026-12-08': now.toISOString() },
      lastSentMs: now.getTime(),
    },
    now,
  });
  assert.equal(second.candidate, null);
});

// ---------------------------------------------------------------------------
// 3. Missing student names & missing progress data (natural fallbacks, no invented data)
// ---------------------------------------------------------------------------

test('Missing or generic student names produce natural fallback without placeholders or "Student"', () => {
  const now = new Date('2026-12-08T03:00:00.000Z'); // 08:30 IST (morning)

  for (const profile of [{}, { name: '' }, { name: '   ' }, { name: 'Student' }]) {
    const summary = summarizeStudentActivity({
      profile,
      tasksItems: [],
      sessionsItems: [],
      timeZone: 'Asia/Kolkata',
      now,
    });

    const { candidate } = evaluateSmartReminders({
      summary,
      preferences: makePrefs(),
      scheduleState: {},
      now,
    });

    assertNoPlaceholders(candidate);
    assert.equal(candidate?.ruleKey, 'study_target_waiting');
    assert.equal(/\bStudent\b/i.test(candidate.body), false, `Generic "Student" leaked: ${candidate.body}`);
    assert.equal(/,\s*!/.test(candidate.body), false, `Broken punctuation in fallback: ${candidate.body}`);
  }
});

test('Missing progress data never invents a streak or syllabus percentage', () => {
  // Evening with 0 streak -> must NOT claim a "0-day streak"
  const eveningNow = new Date('2026-12-08T14:30:00.000Z'); // 20:00 IST
  const zeroStreakSummary = summarizeStudentActivity({
    profile: { name: 'Ananya' },
    tasksItems: [],
    sessionsItems: [],
    leaderboard: { streak: 0, xp: 0 },
    timeZone: 'Asia/Kolkata',
    now: eveningNow,
  });
  const streakProt = evaluateSmartReminders({
    summary: zeroStreakSummary,
    preferences: makePrefs(),
    scheduleState: {},
    now: eveningNow,
  });
  assertNoPlaceholders(streakProt.candidate);
  assert.equal(streakProt.candidate?.ruleKey, 'study_streak_protection');
  assert.equal(/0-day/i.test(streakProt.candidate.body), false);
  assert.equal(/maintained/i.test(streakProt.candidate.body), false);

  // Stale syllabus with 0% completed -> must NOT claim "completed 0%"
  const afternoonNow = new Date('2026-12-08T10:30:00.000Z'); // 16:00 IST
  const fiveDaysAgo = new Date(afternoonNow.getTime() - 5 * 24 * 60 * 60 * 1000).toISOString();
  const zeroSyllabusSummary = summarizeStudentActivity({
    profile: { name: 'Ananya' },
    sessionsItems: [{ id: 's1', durationMinutes: 30, date: '2026-12-08', completedAt: '2026-12-08T06:00:00.000Z' }],
    subjectsItems: [
      {
        id: 'chem',
        chapters: [{ id: 'c1', lectures: [{ id: 'l1', status: 'pending' }] }],
      },
    ],
    subjectsUpdatedAt: fiveDaysAgo,
    timeZone: 'Asia/Kolkata',
    now: afternoonNow,
  });
  const syllabusRes = evaluateSmartReminders({
    summary: zeroSyllabusSummary,
    preferences: makePrefs(),
    scheduleState: {},
    now: afternoonNow,
  });
  assertNoPlaceholders(syllabusRes.candidate);
  assert.equal(syllabusRes.candidate?.ruleKey, 'syllabus_progress');
  assert.equal(/0%/.test(syllabusRes.candidate.body), false);
});

// ---------------------------------------------------------------------------
// 4. Personalization toggles (includeName, includeEmojis, inspirationalQuotes, dailyMotivation)
// ---------------------------------------------------------------------------

test('Personalization toggles respect includeName=false and includeEmojis=false', () => {
  const now = new Date('2026-12-08T03:00:00.000Z'); // 08:30 IST
  const summary = summarizeStudentActivity({
    profile: { name: 'Rohan' },
    tasksItems: [],
    sessionsItems: [],
    timeZone: 'Asia/Kolkata',
    now,
  });

  const { candidate } = evaluateSmartReminders({
    summary,
    preferences: makePrefs({
      personalization: {
        includeName: false,
        includeEmojis: false,
      },
    }),
    scheduleState: {},
    now,
  });

  assertNoPlaceholders(candidate);
  assert.equal(candidate.body.includes('Rohan'), false, 'Name should be omitted when includeName=false');
  assert.equal(EMOJI_REGEX.test(candidate.title), false, `Emoji should be omitted in title: ${candidate.title}`);
  assert.equal(EMOJI_REGEX.test(candidate.body), false, `Emoji should be omitted in body: ${candidate.body}`);
});

test('Category preferences independently control motivational reminders vs inspirational quotes', () => {
  const now = new Date('2026-12-08T04:00:00.000Z'); // 09:30 IST
  const summary = summarizeStudentActivity({
    profile: { name: 'Zoya' },
    sessionsItems: [{ id: 's1', durationMinutes: 30, date: '2026-12-08', completedAt: '2026-12-08T03:00:00.000Z' }],
    timeZone: 'Asia/Kolkata',
    now,
  });

  // 1) Motivational ON, Quotes OFF -> daily_motivation fires
  const onlyMotivation = evaluateSmartReminders({
    summary,
    preferences: makePrefs({
      categories: { dailyMotivation: true },
      personalization: { inspirationalQuotes: false },
    }),
    scheduleState: {},
    now,
  });
  assert.equal(onlyMotivation.candidate?.ruleKey, 'daily_motivation');
  assert.equal(onlyMotivation.candidate?.quoteId, undefined);

  // 2) Motivational OFF, Quotes ON -> inspirational_quote fires
  const onlyQuotes = evaluateSmartReminders({
    summary,
    preferences: makePrefs({
      categories: { dailyMotivation: false },
      personalization: { inspirationalQuotes: true },
    }),
    scheduleState: {},
    now,
  });
  assertNoPlaceholders(onlyQuotes.candidate);
  assert.equal(onlyQuotes.candidate?.ruleKey, 'inspirational_quote');
  assert.ok(onlyQuotes.candidate?.quoteId);
  assert.match(onlyQuotes.candidate.body, /Zoya/);

  // 3) Both OFF -> no candidate
  const bothOff = evaluateSmartReminders({
    summary,
    preferences: makePrefs({
      categories: { dailyMotivation: false },
      personalization: { inspirationalQuotes: false },
    }),
    scheduleState: {},
    now,
  });
  assert.equal(bothOff.candidate, null);
  assert.equal(bothOff.reason, 'no_due_rules');
});

test('Variant rotation avoids repeating the exact same message wording consecutively', () => {
  const now = new Date('2026-12-08T03:00:00.000Z'); // 08:30 IST
  const summary = summarizeStudentActivity({
    profile: { name: 'Dev' },
    timeZone: 'Asia/Kolkata',
    now,
  });

  const first = evaluateSmartReminders({
    summary,
    preferences: makePrefs(),
    scheduleState: {},
    now,
  });
  const second = evaluateSmartReminders({
    summary,
    preferences: makePrefs(),
    scheduleState: {
      lastVariantByRule: {
        study_target_waiting: first.candidate.variantIndex,
      },
    },
    now,
  });

  assert.notEqual(second.candidate.variantIndex, first.candidate.variantIndex);
  assert.notEqual(second.candidate.body, first.candidate.body);
});

// ---------------------------------------------------------------------------
// 5. Curated quote catalog & 30-day rotation prevention
// ---------------------------------------------------------------------------

test('Quote collection has >= 40 short unique quotes covering all 6 required themes', () => {
  assert.ok(INSPIRATIONAL_QUOTES.length >= 40, `Expected >= 40 quotes, got ${INSPIRATIONAL_QUOTES.length}`);

  const ids = new Set();
  const themesPresent = new Set();
  for (const q of INSPIRATIONAL_QUOTES) {
    assert.ok(q.id && !ids.has(q.id), `Duplicate or missing quote id: ${q.id}`);
    ids.add(q.id);
    themesPresent.add(q.theme);
    assert.ok(q.text.length >= 15 && q.text.length <= 130, `Quote length out of mobile push range: ${q.id}`);
    assert.ok(typeof q.author === 'string' && q.author.length > 0);
  }

  for (const theme of QUOTE_THEMES) {
    assert.ok(themesPresent.has(theme), `Missing required quote theme: ${theme}`);
  }
});

test('Quote rotation avoids repeating any quote within 30 days and never repeats consecutively', () => {
  const recentQuotes = {};
  let lastQuoteId = '';
  const pickedIds = [];
  const startMs = Date.parse('2026-11-01T08:00:00.000Z');

  // Simulate 30 consecutive daily quote deliveries
  for (let day = 0; day < 30; day += 1) {
    const now = new Date(startMs + day * 24 * 60 * 60 * 1000);
    const quote = selectNextQuote({
      recentQuotes,
      lastQuoteId,
      now,
      seed: `student_1:day_${day}`,
    });
    assert.ok(quote, `Expected quote on day ${day}`);
    assert.notEqual(quote.id, lastQuoteId, `Consecutive quote repeat on day ${day}`);
    assert.equal(pickedIds.includes(quote.id), false, `Quote repeated within 30 days: ${quote.id}`);

    pickedIds.push(quote.id);
    recentQuotes[quote.id] = now.toISOString();
    lastQuoteId = quote.id;
  }

  assert.equal(new Set(pickedIds).size, 30);

  // Verify boundary: quote used 29 days ago stays excluded; quote used 31 days ago is eligible
  const baseNow = new Date('2026-12-10T08:00:00.000Z');
  const twentyNineDaysAgo = new Date(baseNow.getTime() - 29 * 24 * 60 * 60 * 1000).toISOString();
  const thirtyOneDaysAgo = new Date(baseNow.getTime() - 31 * 24 * 60 * 60 * 1000).toISOString();
  const miniCatalog = [
    { id: 'q1', theme: 'discipline', text: 'Quote one', author: 'EduTaskify Inspiration', emoji: '✨' },
    { id: 'q2', theme: 'goals', text: 'Quote two', author: 'EduTaskify Inspiration', emoji: '🎯' },
  ];

  const chosen = selectNextQuote({
    recentQuotes: { q1: twentyNineDaysAgo, q2: thirtyOneDaysAgo },
    lastQuoteId: 'q1',
    now: baseNow,
    quotes: miniCatalog,
  });
  assert.equal(chosen.id, 'q2');

  // Exhaustion fallback: even if every quote was used within 30 days, never repeat lastQuoteId
  const exhaustionChoice = selectNextQuote({
    recentQuotes: { q1: twentyNineDaysAgo, q2: twentyNineDaysAgo },
    lastQuoteId: 'q2',
    now: baseNow,
    quotes: miniCatalog,
  });
  assert.equal(exhaustionChoice.id, 'q1');

  // Pruning drops entries older than 35 days
  const fortyDaysAgo = new Date(baseNow.getTime() - 40 * 24 * 60 * 60 * 1000).toISOString();
  const pruned = pruneRecentQuotes({ old_q: fortyDaysAgo, fresh_q: twentyNineDaysAgo }, baseNow);
  assert.equal('old_q' in pruned, false);
  assert.equal('fresh_q' in pruned, true);
});
