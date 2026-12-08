/**
 * Reads a student's real EduTaskify Firestore documents and normalizes them into
 * a timezone-aware snapshot used by smartRules.js.
 *
 * Verified EduTaskify Firestore paths:
 * - users/{uid}
 * - users/{uid}/notificationSettings/preferences
 * - users/{uid}/notificationDevices/{deviceId}
 * - users/{uid}/studyData/tasks      (items: StudyTask[])
 * - users/{uid}/studyData/sessions   (items: StudySession[])
 * - users/{uid}/studyData/subjects   (items: SubjectCourse[], updatedAt)
 * - leaderboard/{uid}                (streak, xp)
 * - bannedUsers/{uid}
 */

export function getLocalDateParts(date, timeZone = 'Asia/Kolkata') {
  let safeTz = typeof timeZone === 'string' && timeZone.trim() ? timeZone.trim() : 'Asia/Kolkata';
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hour12: false,
    });
  } catch {
    safeTz = 'Asia/Kolkata';
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hour12: false,
    });
  }

  const parts = formatter.formatToParts(date);
  const map = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }

  const hour = Number(map.hour === '24' ? '0' : map.hour || '0');
  const minute = Number(map.minute || '0');
  const weekdayLookup = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = weekdayLookup[map.weekday] ?? 0;
  const dateKey = `${map.year}-${map.month}-${map.day}`;

  // ISO week key for weekly report deduplication
  const utcDate = new Date(Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day)));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utcDate - yearStart) / 86400000 + 1) / 7);
  const isoWeekKey = `${utcDate.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;

  return {
    timeZone: safeTz,
    dateKey,
    hour,
    minute,
    minutesOfDay: hour * 60 + minute,
    weekday,
    isoWeekKey,
  };
}

function toTimestampMs(val) {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val === 'object' && typeof val.toMillis === 'function') {
    return val.toMillis();
  }
  if (typeof val === 'object' && typeof val.seconds === 'number') {
    return val.seconds * 1000;
  }
  return 0;
}

export function isTaskScheduledForToday(task, todayDateKey, weekday, timeZone = 'Asia/Kolkata') {
  if (!task || typeof task !== 'object') return false;
  const recurrence = typeof task.recurrence === 'string' ? task.recurrence : 'none';

  if (recurrence === 'daily') return true;
  if (recurrence === 'weekdays') return weekday >= 1 && weekday <= 5;
  if (recurrence === 'weekly') {
    if (typeof task.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate)) {
      const [y, m, d] = task.dueDate.split('-').map(Number);
      const dueDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      return dueDay === weekday;
    }
    return true;
  }
  if (recurrence === 'custom') {
    const customDays = Array.isArray(task.customDays) ? task.customDays : [];
    return customDays.includes(weekday);
  }

  // Non-recurring task: due today or overdue uncompleted
  if (typeof task.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate)) {
    if (task.dueDate === todayDateKey) return true;
    if (task.dueDate < todayDateKey && task.completed !== true) return true;
    return false;
  }

  // Tasks without dueDate count if incomplete or completed today
  if (task.completed !== true) return true;
  const completedMs = toTimestampMs(task.completedAt);
  if (completedMs > 0) {
    return getLocalDateParts(new Date(completedMs), timeZone).dateKey === todayDateKey;
  }
  return false;
}

export function isTaskCompletedToday(task, todayDateKey) {
  if (!task || typeof task !== 'object') return false;
  const recurrence = typeof task.recurrence === 'string' ? task.recurrence : 'none';
  if (recurrence !== 'none') {
    const habitDates = Array.isArray(task.habitDates) ? task.habitDates : [];
    return habitDates.includes(todayDateKey);
  }
  return task.completed === true;
}

export function normalizeStudentName(rawName) {
  if (typeof rawName !== 'string') return { studentName: '', firstName: '' };
  const cleaned = rawName
    .replace(/[{}<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.toLowerCase() === 'student') {
    return { studentName: '', firstName: '' };
  }
  const firstToken = cleaned.split(' ')[0].slice(0, 24);
  return {
    studentName: cleaned.slice(0, 60),
    firstName: firstToken,
  };
}

export function summarizeStudentActivity({
  profile = {},
  tasksItems = [],
  sessionsItems = [],
  subjectsItems = [],
  subjectsUpdatedAt = null,
  leaderboard = {},
  timeZone = 'Asia/Kolkata',
  now = new Date(),
}) {
  const local = getLocalDateParts(now, timeZone);
  const nowMs = now.getTime();

  const tasks = Array.isArray(tasksItems) ? tasksItems : [];
  const todayTasks = tasks.filter((t) =>
    isTaskScheduledForToday(t, local.dateKey, local.weekday, local.timeZone)
  );
  let completedTasksToday = 0;
  let pendingTasksToday = 0;
  let latestActivityMs = 0;

  for (const t of todayTasks) {
    if (isTaskCompletedToday(t, local.dateKey)) {
      completedTasksToday += 1;
      latestActivityMs = Math.max(latestActivityMs, toTimestampMs(t.completedAt));
    } else {
      pendingTasksToday += 1;
    }
  }

  // Also inspect all tasks for latest completion timestamp
  for (const t of tasks) {
    if (t && t.completedAt) {
      latestActivityMs = Math.max(latestActivityMs, toTimestampMs(t.completedAt));
    }
  }

  const sessions = Array.isArray(sessionsItems) ? sessionsItems : [];
  let studiedMinutesToday = 0;
  let sessionsCountToday = 0;

  for (const s of sessions) {
    if (!s || typeof s !== 'object') continue;
    const dur = typeof s.durationMinutes === 'number' && Number.isFinite(s.durationMinutes) ? s.durationMinutes : 0;
    const endedMs = toTimestampMs(s.completedAt) || toTimestampMs(s.startedAt);
    if (endedMs > 0) {
      latestActivityMs = Math.max(latestActivityMs, endedMs);
    }

    const sessionDayKey =
      typeof s.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.date)
        ? s.date
        : endedMs > 0
          ? getLocalDateParts(new Date(endedMs), local.timeZone).dateKey
          : '';

    if (sessionDayKey === local.dateKey && dur > 0) {
      studiedMinutesToday += dur;
      sessionsCountToday += 1;
    }
  }

  const subjects = Array.isArray(subjectsItems) ? subjectsItems : [];
  let totalLectures = 0;
  let completedLectures = 0;
  let latestSyllabusMs = toTimestampMs(subjectsUpdatedAt);

  for (const subj of subjects) {
    if (!subj || typeof subj !== 'object' || !Array.isArray(subj.chapters)) continue;
    for (const ch of subj.chapters) {
      if (!ch || typeof ch !== 'object' || !Array.isArray(ch.lectures)) continue;
      for (const lec of ch.lectures) {
        if (!lec || typeof lec !== 'object') continue;
        totalLectures += 1;
        if (lec.status === 'completed' || lec.status === 'revised') {
          completedLectures += 1;
          latestSyllabusMs = Math.max(latestSyllabusMs, toTimestampMs(lec.completedAt));
        }
      }
    }
  }

  const syllabusPercent = totalLectures > 0 ? Math.round((completedLectures / totalLectures) * 100) : 0;
  const hoursSinceLastStudy =
    latestActivityMs > 0 ? Math.max(0, (nowMs - latestActivityMs) / (1000 * 60 * 60)) : null;
  const daysSinceSyllabusUpdate =
    latestSyllabusMs > 0 ? Math.max(0, (nowMs - latestSyllabusMs) / (1000 * 60 * 60 * 24)) : null;

  const dailyGoalMinutes =
    typeof profile.dailyGoalMinutes === 'number' && profile.dailyGoalMinutes >= 15
      ? profile.dailyGoalMinutes
      : 120;
  const dailyProgressPercent =
    dailyGoalMinutes > 0 && studiedMinutesToday > 0
      ? Math.min(100, Math.round((studiedMinutesToday / dailyGoalMinutes) * 100))
      : 0;
  const { studentName, firstName } = normalizeStudentName(profile.name);

  return {
    local,
    studentName,
    firstName,
    dailyGoalMinutes,
    dailyProgressPercent,
    totalTasksToday: todayTasks.length,
    completedTasksToday,
    pendingTasksToday,
    studiedMinutesToday,
    sessionsCountToday,
    totalLectures,
    completedLectures,
    syllabusPercent,
    hoursSinceLastStudy,
    daysSinceSyllabusUpdate,
    currentStreak: typeof leaderboard.streak === 'number' ? leaderboard.streak : 0,
    totalXp: typeof leaderboard.xp === 'number' ? leaderboard.xp : 0,
  };
}

export async function loadUserStudyContext(db, uid, now = new Date()) {
  const [banSnap, userSnap, prefSnap, devicesSnap, tasksSnap, sessionsSnap, subjectsSnap, lbSnap] =
    await Promise.all([
      db.collection('bannedUsers').doc(uid).get(),
      db.collection('users').doc(uid).get(),
      db.collection('users').doc(uid).collection('notificationSettings').doc('preferences').get(),
      db.collection('users').doc(uid).collection('notificationDevices').where('enabled', '==', true).get(),
      db.collection('users').doc(uid).collection('studyData').doc('tasks').get(),
      db.collection('users').doc(uid).collection('studyData').doc('sessions').get(),
      db.collection('users').doc(uid).collection('studyData').doc('subjects').get(),
      db.collection('leaderboard').doc(uid).get(),
    ]);

  if (banSnap.exists) {
    return { banned: true, devices: [], preferences: null, summary: null };
  }

  const devices = [];
  devicesSnap.forEach((docSnap) => {
    const data = docSnap.data();
    if (data && typeof data.fcmToken === 'string' && data.fcmToken.trim().length >= 20) {
      devices.push({
        deviceId: docSnap.id,
        fcmToken: data.fcmToken.trim(),
        platform: data.platform || 'web',
      });
    }
  });

  const preferences = prefSnap.exists ? prefSnap.data() : null;
  const profile = userSnap.exists ? userSnap.data() : {};
  const tasksData = tasksSnap.exists ? tasksSnap.data() : {};
  const sessionsData = sessionsSnap.exists ? sessionsSnap.data() : {};
  const subjectsData = subjectsSnap.exists ? subjectsSnap.data() : {};
  const leaderboard = lbSnap.exists ? lbSnap.data() : {};

  const timeZone = preferences?.timezone || 'Asia/Kolkata';

  const summary = summarizeStudentActivity({
    profile,
    tasksItems: tasksData?.items || [],
    sessionsItems: sessionsData?.items || [],
    subjectsItems: subjectsData?.items || [],
    subjectsUpdatedAt: subjectsData?.updatedAt || null,
    leaderboard,
    timeZone,
    now,
  });

  return {
    banned: false,
    devices,
    preferences,
    summary,
  };
}
