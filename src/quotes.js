/**
 * Curated inspirational & motivational quote collection for EduTaskify's
 * friendly study-coach notifications.
 *
 * Guidelines enforced:
 * - At least 40 short, mobile-push-friendly quotes across 6 study themes.
 * - Attributions are included ONLY when reliably verified; original/general
 *   coaching wisdom is labeled "EduTaskify Inspiration".
 * - Intelligent rotation avoids repeating any quote for the same student within
 *   30 days and never repeats the same quote in consecutive notifications.
 */

export const QUOTE_REPEAT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const QUOTE_HISTORY_RETENTION_MS = 35 * 24 * 60 * 60 * 1000; // 35 days

export const QUOTE_THEMES = [
  'discipline',
  'determination',
  'persistence',
  'learning',
  'goals',
  'resilience',
];

export const INSPIRATIONAL_QUOTES = [
  // 1. Discipline and consistency (8 quotes)
  {
    id: 'disc_01',
    theme: 'discipline',
    text: 'Discipline is the bridge between goals and accomplishment.',
    author: 'Jim Rohn',
    emoji: '✨',
  },
  {
    id: 'disc_02',
    theme: 'discipline',
    text: 'Success is the sum of small efforts, repeated day in and day out.',
    author: 'Robert Collier',
    emoji: '🌟',
  },
  {
    id: 'disc_03',
    theme: 'discipline',
    text: 'Small daily habits quietly build extraordinary results.',
    author: 'EduTaskify Inspiration',
    emoji: '✨',
  },
  {
    id: 'disc_04',
    theme: 'discipline',
    text: 'Consistency beats intensity when building lasting mastery.',
    author: 'EduTaskify Inspiration',
    emoji: '🎯',
  },
  {
    id: 'disc_05',
    theme: 'discipline',
    text: 'Show up for 25 focused minutes today; momentum will handle the rest.',
    author: 'EduTaskify Inspiration',
    emoji: '⏱️',
  },
  {
    id: 'disc_06',
    theme: 'discipline',
    text: 'What you practice every day shapes who you become tomorrow.',
    author: 'EduTaskify Inspiration',
    emoji: '🌱',
  },
  {
    id: 'disc_07',
    theme: 'discipline',
    text: 'A calm routine turns big exam goals into simple daily steps.',
    author: 'EduTaskify Inspiration',
    emoji: '📘',
  },
  {
    id: 'disc_08',
    theme: 'discipline',
    text: 'Order your day around your priorities, and progress becomes natural.',
    author: 'EduTaskify Inspiration',
    emoji: '🧭',
  },

  // 2. Hard work and determination (8 quotes)
  {
    id: 'det_01',
    theme: 'determination',
    text: 'Nothing will work unless you do.',
    author: 'Maya Angelou',
    emoji: '💪',
  },
  {
    id: 'det_02',
    theme: 'determination',
    text: 'Genius is one percent inspiration and ninety-nine percent perspiration.',
    author: 'Thomas A. Edison',
    emoji: '🔥',
  },
  {
    id: 'det_03',
    theme: 'determination',
    text: 'Start where you are. Use what you have. Do what you can.',
    author: 'Arthur Ashe',
    emoji: '🚀',
  },
  {
    id: 'det_04',
    theme: 'determination',
    text: 'The successful warrior is the average person, with laser-like focus.',
    author: 'Bruce Lee',
    emoji: '🎯',
  },
  {
    id: 'det_05',
    theme: 'determination',
    text: 'Focused effort today creates the confidence you will carry into exam day.',
    author: 'EduTaskify Inspiration',
    emoji: '💪',
  },
  {
    id: 'det_06',
    theme: 'determination',
    text: 'Hard chapters feel easier the moment you stop avoiding them and begin.',
    author: 'EduTaskify Inspiration',
    emoji: '⚡',
  },
  {
    id: 'det_07',
    theme: 'determination',
    text: 'Dedication turns ordinary study hours into remarkable breakthroughs.',
    author: 'EduTaskify Inspiration',
    emoji: '✨',
  },
  {
    id: 'det_08',
    theme: 'determination',
    text: 'Give your best attention to one page at a time.',
    author: 'EduTaskify Inspiration',
    emoji: '📖',
  },

  // 3. Patience and persistence (8 quotes)
  {
    id: 'pers_01',
    theme: 'persistence',
    text: 'A journey of a thousand miles begins with a single step.',
    author: 'Lao Tzu',
    emoji: '👣',
  },
  {
    id: 'pers_02',
    theme: 'persistence',
    text: "It always seems impossible until it's done.",
    author: 'Nelson Mandela',
    emoji: '🌟',
  },
  {
    id: 'pers_03',
    theme: 'persistence',
    text: 'Steady progress, even on slow days, still moves you forward.',
    author: 'EduTaskify Inspiration',
    emoji: '🌱',
  },
  {
    id: 'pers_04',
    theme: 'persistence',
    text: 'Rivers cut through rock not by force, but by persistence.',
    author: 'EduTaskify Inspiration',
    emoji: '🌊',
  },
  {
    id: 'pers_05',
    theme: 'persistence',
    text: 'Be patient with your progress and stubborn with your goals.',
    author: 'EduTaskify Inspiration',
    emoji: '✨',
  },
  {
    id: 'pers_06',
    theme: 'persistence',
    text: 'Deep understanding takes time; trust the process and stay with it.',
    author: 'EduTaskify Inspiration',
    emoji: '⏳',
  },
  {
    id: 'pers_07',
    theme: 'persistence',
    text: 'One chapter finished patiently is better than ten rushed in panic.',
    author: 'EduTaskify Inspiration',
    emoji: '📚',
  },
  {
    id: 'pers_08',
    theme: 'persistence',
    text: 'Keep showing up—your future self is cheering for every page you finish.',
    author: 'EduTaskify Inspiration',
    emoji: '💛',
  },

  // 4. Learning and knowledge (8 quotes)
  {
    id: 'learn_01',
    theme: 'learning',
    text: 'An investment in knowledge pays the best interest.',
    author: 'Benjamin Franklin',
    emoji: '📚',
  },
  {
    id: 'learn_02',
    theme: 'learning',
    text: 'Education is the most powerful weapon which you can use to change the world.',
    author: 'Nelson Mandela',
    emoji: '🌍',
  },
  {
    id: 'learn_03',
    theme: 'learning',
    text: 'Nothing in life is to be feared, it is only to be understood.',
    author: 'Marie Curie',
    emoji: '🔬',
  },
  {
    id: 'learn_04',
    theme: 'learning',
    text: "Real knowledge is to know the extent of one's ignorance.",
    author: 'Confucius',
    emoji: '💡',
  },
  {
    id: 'learn_05',
    theme: 'learning',
    text: 'The roots of education are bitter, but the fruit is sweet.',
    author: 'Aristotle',
    emoji: '🌿',
  },
  {
    id: 'learn_06',
    theme: 'learning',
    text: 'Curiosity turns studying from a chore into a discovery.',
    author: 'EduTaskify Inspiration',
    emoji: '✨',
  },
  {
    id: 'learn_07',
    theme: 'learning',
    text: 'Every question you ask brings a confusing topic one step closer to clarity.',
    author: 'EduTaskify Inspiration',
    emoji: '💡',
  },
  {
    id: 'learn_08',
    theme: 'learning',
    text: 'Understanding one concept deeply beats memorizing ten blindly.',
    author: 'EduTaskify Inspiration',
    emoji: '🧠',
  },

  // 5. Success and goals (8 quotes)
  {
    id: 'goal_01',
    theme: 'goals',
    text: "Believe you can and you're halfway there.",
    author: 'Theodore Roosevelt',
    emoji: '🎯',
  },
  {
    id: 'goal_02',
    theme: 'goals',
    text: 'The future belongs to those who believe in the beauty of their dreams.',
    author: 'Eleanor Roosevelt',
    emoji: '✨',
  },
  {
    id: 'goal_03',
    theme: 'goals',
    text: 'Optimism is the faith that leads to achievement.',
    author: 'Helen Keller',
    emoji: '🌅',
  },
  {
    id: 'goal_04',
    theme: 'goals',
    text: 'If we chase perfection, we can catch excellence.',
    author: 'Vince Lombardi',
    emoji: '🏆',
  },
  {
    id: 'goal_05',
    theme: 'goals',
    text: 'Big dreams become real when you give them a small deadline today.',
    author: 'EduTaskify Inspiration',
    emoji: '🎯',
  },
  {
    id: 'goal_06',
    theme: 'goals',
    text: 'Measure progress by how much you grew today, not by how far others are.',
    author: 'EduTaskify Inspiration',
    emoji: '🌟',
  },
  {
    id: 'goal_07',
    theme: 'goals',
    text: 'Clarity of purpose makes every study session feel lighter.',
    author: 'EduTaskify Inspiration',
    emoji: '🧭',
  },
  {
    id: 'goal_08',
    theme: 'goals',
    text: 'Each completed task is proof that your goal is within reach.',
    author: 'EduTaskify Inspiration',
    emoji: '🏆',
  },

  // 6. Overcoming failure (8 quotes)
  {
    id: 'res_01',
    theme: 'resilience',
    text: 'Difficulties strengthen the mind, as labor does the body.',
    author: 'Seneca',
    emoji: '💪',
  },
  {
    id: 'res_02',
    theme: 'resilience',
    text: 'Every mistake you review today is one fewer surprise on exam day.',
    author: 'EduTaskify Inspiration',
    emoji: '🔄',
  },
  {
    id: 'res_03',
    theme: 'resilience',
    text: 'A tough test score is feedback, never a final verdict on your potential.',
    author: 'EduTaskify Inspiration',
    emoji: '🌱',
  },
  {
    id: 'res_04',
    theme: 'resilience',
    text: 'Setbacks are simply stepping stones when you learn what they teach.',
    author: 'EduTaskify Inspiration',
    emoji: '✨',
  },
  {
    id: 'res_05',
    theme: 'resilience',
    text: 'Missing one day does not erase your effort—starting again keeps your story going.',
    author: 'EduTaskify Inspiration',
    emoji: '🌅',
  },
  {
    id: 'res_06',
    theme: 'resilience',
    text: 'Courage in studying means returning to the problem that stumped you yesterday.',
    author: 'EduTaskify Inspiration',
    emoji: '💪',
  },
  {
    id: 'res_07',
    theme: 'resilience',
    text: 'Struggling with a new topic is the exact sound of your brain growing stronger.',
    author: 'EduTaskify Inspiration',
    emoji: '🧠',
  },
  {
    id: 'res_08',
    theme: 'resilience',
    text: 'When a chapter feels overwhelming, shrink the step until it feels doable.',
    author: 'EduTaskify Inspiration',
    emoji: '🪜',
  },
];

function parseUsedTimestampMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value && typeof value.toMillis === 'function') {
    return value.toMillis();
  }
  return 0;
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
 * Prunes recentQuotes history to entries within the retention window (35 days)
 * and caps the map size so the Firestore schedule document remains compact.
 */
export function pruneRecentQuotes(recentQuotes = {}, now = new Date(), maxEntries = 60) {
  const nowMs = now instanceof Date ? now.getTime() : Date.now();
  const cutoffMs = nowMs - QUOTE_HISTORY_RETENTION_MS;

  const entries = Object.entries(recentQuotes || {})
    .map(([id, rawTs]) => [id, parseUsedTimestampMs(rawTs)])
    .filter(([id, ts]) => typeof id === 'string' && id.length > 0 && ts >= cutoffMs);

  entries.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(
    entries.slice(0, maxEntries).map(([id, ts]) => [id, new Date(ts).toISOString()])
  );
}

/**
 * Selects the next quote for a student while enforcing:
 * 1. No quote repeated within the last 30 days.
 * 2. Never repeats the immediately preceding quote (`lastQuoteId`).
 * 3. Prefers rotating across themes for fresh variety.
 */
export function selectNextQuote({
  recentQuotes = {},
  lastQuoteId = '',
  now = new Date(),
  seed = '',
  quotes = INSPIRATIONAL_QUOTES,
} = {}) {
  if (!Array.isArray(quotes) || quotes.length === 0) {
    return null;
  }

  const nowMs = now instanceof Date ? now.getTime() : Date.now();
  const usedAtById = new Map();
  for (const [id, rawVal] of Object.entries(recentQuotes || {})) {
    const ms = parseUsedTimestampMs(rawVal);
    if (ms > 0) {
      usedAtById.set(id, ms);
    }
  }

  const lastQuote = quotes.find((q) => q.id === lastQuoteId) || null;

  // Step 1: Exclude quotes used within 30 days AND exclude the consecutive lastQuoteId
  const eligible = quotes.filter((q) => {
    if (lastQuoteId && q.id === lastQuoteId) return false;
    const usedMs = usedAtById.get(q.id) || 0;
    if (usedMs > 0 && nowMs - usedMs < QUOTE_REPEAT_WINDOW_MS) {
      return false;
    }
    return true;
  });

  if (eligible.length > 0) {
    // Prefer a different theme than the previous quote when available
    const themeFresh = lastQuote
      ? eligible.filter((q) => q.theme !== lastQuote.theme)
      : eligible;
    const pool = themeFresh.length > 0 ? themeFresh : eligible;
    const idx = stableHash(`${seed}:${usedAtById.size}:${lastQuoteId}`) % pool.length;
    return pool[idx];
  }

  // Fallback if every quote in the catalog was used inside 30 days:
  // still strictly avoid repeating lastQuoteId, picking the oldest-used quote.
  const nonConsecutive = quotes.filter((q) => q.id !== lastQuoteId);
  const fallbackPool = nonConsecutive.length > 0 ? nonConsecutive : quotes;
  const sortedByOldest = [...fallbackPool].sort(
    (a, b) => (usedAtById.get(a.id) || 0) - (usedAtById.get(b.id) || 0)
  );
  return sortedByOldest[0];
}

/**
 * Formats a selected quote into a concise, warm mobile push notification.
 */
export function formatQuoteNotification({
  quote,
  displayName = null,
  includeEmojis = true,
  variantIndex = 0,
}) {
  if (!quote) return null;
  const emoji = includeEmojis ? `${quote.emoji || '✨'} ` : '';
  const attribution = quote.author ? ` — ${quote.author}` : '';

  const titleVariants = [
    `${emoji}Daily Inspiration`,
    `${emoji}Study Spark for Today`,
    `${emoji}A Thought to Keep You Going`,
  ];

  const bodyVariants = displayName
    ? [
        `${emoji}Remember, ${displayName}: "${quote.text}"${attribution}`,
        `${emoji}For your study session, ${displayName}: "${quote.text}"${attribution}`,
        `${emoji}Keep this close today, ${displayName}: "${quote.text}"${attribution}`,
      ]
    : [
        `${emoji}Remember: "${quote.text}"${attribution}`,
        `${emoji}Today's study spark: "${quote.text}"${attribution}`,
        `${emoji}Keep this close today: "${quote.text}"${attribution}`,
      ];

  const idx = Math.abs(variantIndex) % bodyVariants.length;
  return {
    title: titleVariants[idx % titleVariants.length].trim(),
    body: bodyVariants[idx].trim(),
    variantIndex: idx,
  };
}
