"use strict";
const {timingSafeEqual} = require("crypto");

/**
 * Weekly streak logic + streak-broken alert decisions for the Render
 * job endpoint (POST /jobs/streak-breaks).
 *
 * NOTE: lagosDate/weekKeyForMs/addWeeks/computeStreak mirror the same
 * functions in functions/src/engagement-logic.ts, and the alert
 * fields/title/body mirror runStreakBreakCheckForChurch in
 * functions/src/engagement.ts. Copied (not imported) because Render
 * deploys this api/ folder standalone (rootDir: api), so ../functions
 * is not present at runtime. Keep both copies in sync; both have
 * tests. Same alert doc ids mean this sweep dedupes against the
 * emulator/manual Cloud Function sweep.
 *
 * Calendar rules: Africa/Lagos, week Monday-Sunday, current week in
 * progress never breaks a streak (atRisk instead); broken = last
 * completed week missed after a run and this week not done yet.
 */

const ENGAGEMENT_TIME_ZONE = "Africa/Lagos";
const DAY_MS = 24 * 60 * 60 * 1000;

const lagosFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: ENGAGEMENT_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
});

const WEEKDAY_MON0 = {Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6};

/** Calendar date of an instant in Africa/Lagos. */
function lagosDate(ms) {
  const parts = lagosFormat.formatToParts(new Date(ms));
  const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    weekdayMon0: WEEKDAY_MON0[get("weekday")] ?? 0,
  };
}

function dayNumber(year, month, day) {
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

function dateKeyFromDayNumber(days) {
  const d = new Date(days * DAY_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dayNumberFromKey(key) {
  const [y, m, d] = key.split("-").map(Number);
  return dayNumber(y, m, d);
}

/** Monday of the Lagos week containing the instant, "YYYY-MM-DD". */
function weekKeyForMs(ms) {
  const {year, month, day, weekdayMon0} = lagosDate(ms);
  return dateKeyFromDayNumber(dayNumber(year, month, day) - weekdayMon0);
}

/** Shift a week key by whole weeks (negative goes back). */
function addWeeks(weekKey, weeks) {
  return dateKeyFromDayNumber(dayNumberFromKey(weekKey) + weeks * 7);
}

/**
 * Weekly streak from done week keys. Mirrors computeStreak in
 * functions/src/engagement-logic.ts exactly.
 */
function computeStreak(doneWeekKeys, nowMs) {
  const currentWeek = weekKeyForMs(nowMs);
  const done = new Set();
  for (const key of doneWeekKeys) {
    if (key <= currentWeek) done.add(key);
  }

  const thisWeekDone = done.has(currentWeek);

  let currentStreak = 0;
  let cursor = thisWeekDone ? currentWeek : addWeeks(currentWeek, -1);
  while (done.has(cursor)) {
    currentStreak++;
    cursor = addWeeks(cursor, -1);
  }

  let broken = false;
  let previousStreak = 0;
  if (!thisWeekDone && !done.has(addWeeks(currentWeek, -1))) {
    let run = 0;
    let c = addWeeks(currentWeek, -2);
    while (done.has(c)) {
      run++;
      c = addWeeks(c, -1);
    }
    if (run > 0) {
      broken = true;
      previousStreak = run;
    }
  }

  let longestStreak = 0;
  for (const key of done) {
    if (done.has(addWeeks(key, -1))) continue;
    let run = 0;
    let c = key;
    while (done.has(c)) {
      run++;
      c = addWeeks(c, 1);
    }
    longestStreak = Math.max(longestStreak, run);
  }

  const sorted = [...done].sort();
  return {
    currentStreak,
    longestStreak,
    thisWeekDone,
    atRisk: !thisWeekDone && currentStreak > 0,
    broken,
    previousStreak,
    lastDoneWeek: sorted.length ? sorted[sorted.length - 1] : null,
    totalWeeks: done.size,
    currentWeek,
  };
}

/**
 * Timing-safe check of the x-job-secret header against JOB_SECRET.
 * False when either is missing/empty.
 */
function verifyJobSecret(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(expected), "utf8");
  const b = Buffer.from(String(provided), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Alert descriptors for one member whose streak(s) just broke.
 * Doc id, title and body match functions/src/engagement.ts so the
 * dashboard sees identical alerts whichever sweep created them, and
 * create() on the deterministic id dedupes across sweeps.
 */
function streakBreakAlertsForMember(
  memberId,
  attendanceWeekKeys,
  givingWeekKeys,
  nowMs,
) {
  const missedWeek = addWeeks(weekKeyForMs(nowMs), -1);
  const streaks = {
    attendance: computeStreak(attendanceWeekKeys, nowMs),
    giving: computeStreak(givingWeekKeys, nowMs),
  };
  const alerts = [];
  for (const kind of ["attendance", "giving"]) {
    const streak = streaks[kind];
    if (!streak.broken) continue;
    alerts.push({
      docId: `streakBroken_${memberId}_${kind}_${missedWeek}`,
      memberId,
      streakKind: kind,
      previousStreak: streak.previousStreak,
      missedWeek,
      title: "Your streak has been broken",
      body:
        kind === "attendance"
          ? `You missed church last week, ending a ` +
            `${streak.previousStreak}-week attendance streak. ` +
            `Start a new one this Sunday.`
          : `You did not give last week, ending a ` +
            `${streak.previousStreak}-week giving streak. ` +
            `Start a new one this week.`,
    });
  }
  return alerts;
}

module.exports = {
  ENGAGEMENT_TIME_ZONE,
  lagosDate,
  weekKeyForMs,
  addWeeks,
  computeStreak,
  verifyJobSecret,
  streakBreakAlertsForMember,
};
