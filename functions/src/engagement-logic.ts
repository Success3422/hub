/**
 * Pure engagement logic: weekly attendance/giving streaks, monthly
 * recap, percentiles and badges. No Firestore/Firebase here; callers
 * pass in what they read (see engagement.ts) and tests exercise this
 * directly (functions/test/engagement.test.mjs).
 *
 * Calendar rules (documented for the frontend in docs/engagement.md):
 * - Timezone is Africa/Lagos for every week/month boundary, whatever
 *   timezone the server or phone is in.
 * - A week runs Monday to Sunday. A week "counts" for attendance if
 *   the member attended at least one counted service starting that
 *   week, and for giving if they made at least one completed gift
 *   that week.
 * - The current week is still in progress: not having done it yet
 *   never breaks a streak. It is reported as atRisk instead, and the
 *   streak counts the consecutive completed weeks before it. Once
 *   done, the current week is included in the streak.
 * - A streak is "broken" when the last completed week was missed
 *   after a run of done weeks and the current week is not done yet.
 *   That is the moment the "your streak has been broken" alert fires
 *   (once, deduped per missed week). If the member already missed
 *   earlier weeks too, the break was in the past: broken is false
 *   again so the alert does not repeat every week.
 */

export const ENGAGEMENT_TIME_ZONE = "Africa/Lagos";

const DAY_MS = 24 * 60 * 60 * 1000;

const lagosFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: ENGAGEMENT_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
});

export interface LagosDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  /** 0 = Monday ... 6 = Sunday. */
  weekdayMon0: number;
}

const WEEKDAY_MON0: Record<string, number> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
};

/** Calendar date of an instant in Africa/Lagos. */
export function lagosDate(ms: number): LagosDate {
  const parts = lagosFormat.formatToParts(new Date(ms));
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    weekdayMon0: WEEKDAY_MON0[get("weekday")] ?? 0,
  };
}

/** Day number (days since epoch) of a Lagos calendar date. */
function dayNumber(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

function dateKeyFromDayNumber(days: number): string {
  const d = new Date(days * DAY_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dayNumberFromKey(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return dayNumber(y, m, d);
}

/**
 * Week key: the Monday of the Lagos week containing the instant,
 * as "YYYY-MM-DD". Week keys sort chronologically as strings.
 */
export function weekKeyForMs(ms: number): string {
  const {year, month, day, weekdayMon0} = lagosDate(ms);
  return dateKeyFromDayNumber(dayNumber(year, month, day) - weekdayMon0);
}

/** Shift a week key by whole weeks (negative goes back). */
export function addWeeks(weekKey: string, weeks: number): string {
  return dateKeyFromDayNumber(dayNumberFromKey(weekKey) + weeks * 7);
}

// ---------------------------------------------------------------------
// Weekly streaks
// ---------------------------------------------------------------------

export interface StreakResult {
  /** Consecutive done weeks, including this week if already done. */
  currentStreak: number;
  /** Longest run of consecutive done weeks ever (up to now). */
  longestStreak: number;
  /** Done in the current (in-progress) week. */
  thisWeekDone: boolean;
  /**
   * Not done yet this week but a streak is alive to lose: the UI
   * shows "keep your streak going" rather than a break.
   */
  atRisk: boolean;
  /**
   * The last completed week was missed after a run, and this week is
   * not done yet. Fires the streak-broken alert exactly once.
   */
  broken: boolean;
  /** Length of the run that just broke; 0 unless broken. */
  previousStreak: number;
  /** Week key of the most recent done week, or null if never. */
  lastDoneWeek: string | null;
  /** Total distinct done weeks up to and including this week. */
  totalWeeks: number;
  /** Week key of the current week. */
  currentWeek: string;
}

/**
 * Compute a weekly streak from the set of week keys in which the
 * member did the thing (attended a counted service / gave).
 * Future weeks in the input are ignored.
 */
export function computeStreak(
  doneWeekKeys: Iterable<string>,
  nowMs: number,
): StreakResult {
  const currentWeek = weekKeyForMs(nowMs);
  const done = new Set<string>();
  for (const key of doneWeekKeys) {
    if (key <= currentWeek) done.add(key);
  }

  const thisWeekDone = done.has(currentWeek);

  // Current streak: walk back from this week if done, else from last
  // week (current week still has grace).
  let currentStreak = 0;
  let cursor = thisWeekDone ? currentWeek : addWeeks(currentWeek, -1);
  while (done.has(cursor)) {
    currentStreak++;
    cursor = addWeeks(cursor, -1);
  }

  // Broken: this week not done, last completed week missed, and the
  // week before that ended a run. previousStreak is that run.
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

  // Longest run anywhere in history.
  let longestStreak = 0;
  for (const key of done) {
    if (done.has(addWeeks(key, -1))) continue; // not a run start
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

// ---------------------------------------------------------------------
// Percentiles
// ---------------------------------------------------------------------

export interface PercentileResult {
  /** 1 = highest. Ties share the best (lowest) rank. */
  rank: number;
  /** Approved members compared, including this member. */
  totalMembers: number;
  /**
   * Honest "top X%": ceil(rank / totalMembers * 100). In a
   * 12-member church the best possible is top 9%, never top 1%.
   */
  topPercent: number;
}

/**
 * Rank one member's value against every approved member's value
 * (including their own, and including zeros: showing up at all puts
 * you ahead of members who did not). Computed server-side so other
 * members' giving amounts are never exposed.
 */
export function rankPercentile(
  values: number[],
  mine: number,
): PercentileResult {
  const totalMembers = Math.max(values.length, 1);
  const rank = 1 + values.filter((v) => v > mine).length;
  const topPercent = Math.min(
    100,
    Math.max(1, Math.ceil((rank / totalMembers) * 100)),
  );
  return {rank, totalMembers, topPercent};
}

// ---------------------------------------------------------------------
// Monthly recap and badges
// ---------------------------------------------------------------------

export type BadgeId =
  | "earlyBird"
  | "cheerfulGiver"
  | "faithfulAttender"
  | "streakKeeper";

export interface Badge {
  id: BadgeId;
  label: string;
  earned: boolean;
}

export const BADGE_LABELS: Record<BadgeId, string> = {
  earlyBird: "Early bird",
  cheerfulGiver: "Cheerful giver",
  faithfulAttender: "Faithful attender",
  streakKeeper: "Streak keeper",
};

export interface RecapAttendance {
  serviceId: string;
  startsAtMs: number;
  /** When the member checked in (attendance.markedAt), if known. */
  markedAtMs: number | null;
}

export interface RecapGift {
  amountKobo: number;
  createdAtMs: number;
}

export interface MonthlyRecapInput {
  year: number;
  month: number; // 1-12, Lagos calendar month
  nowMs: number;
  /** Counted services the member attended that started this month. */
  myAttendance: RecapAttendance[];
  /**
   * Counted services held this month (started, not future), for the
   * faithful-attender badge and "x of y services" line.
   */
  countedServicesHeld: number;
  /** Completed gifts the member made this month. */
  myGifts: RecapGift[];
  /** Services attended this month, one entry per approved member. */
  attendanceCountsByMember: number[];
  /** Total kobo given this month, one entry per approved member. */
  givingTotalsByMemberKobo: number[];
  attendanceStreak: StreakResult;
  givingStreak: StreakResult;
}

export interface MonthlyRecap {
  year: number;
  month: number;
  monthLabel: string; // e.g. "December 2026"
  servicesAttended: number;
  countedServicesHeld: number;
  giftsCount: number;
  giftsTotalKobo: number;
  /** Distinct Lagos weeks this month in which the member gave. */
  givingWeeks: number;
  attendance: PercentileResult;
  giving: PercentileResult;
  badges: Badge[];
  /** Ready-to-render dashboard lines, best first. */
  lines: string[];
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * Lagos weeks overlapping a month that have already started (for a
 * past month: all of them). Used for the cheerful-giver badge:
 * giving in every one of those weeks counts as giving every week.
 */
export function startedWeeksInMonth(
  year: number,
  month: number,
  nowMs: number,
): string[] {
  const firstDay = dayNumber(year, month, 1);
  const lastDay =
    month === 12
      ? dayNumber(year + 1, 1, 1) - 1
      : dayNumber(year, month + 1, 1) - 1;
  // Monday of the week containing the 1st. Day number 0 (1970-01-01)
  // was a Thursday, so weekdayMon0 = (days + 3) mod 7.
  const firstMonday = firstDay - (((firstDay + 3) % 7 + 7) % 7);
  const currentWeek = weekKeyForMs(nowMs);
  const weeks: string[] = [];
  for (let d = firstMonday; d <= lastDay; d += 7) {
    const key = dateKeyFromDayNumber(d);
    if (key <= currentWeek) weeks.push(key);
  }
  return weeks;
}

/** True if the instant falls in the given Lagos calendar month. */
export function isInLagosMonth(
  ms: number,
  year: number,
  month: number,
): boolean {
  const d = lagosDate(ms);
  return d.year === year && d.month === month;
}

/** Format integer kobo as naira for display lines, e.g. ₦2,000. */
export function formatNaira(kobo: number): string {
  const naira = kobo / 100;
  const text = Number.isInteger(naira)
    ? naira.toLocaleString("en-NG")
    : naira.toLocaleString("en-NG", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  return `₦${text}`;
}

/**
 * Build one member's monthly recap. Badge rules:
 * - earlyBird: at least 2 check-ins with a known markedAt this
 *   month, and a majority of them at or before the service start.
 * - cheerfulGiver: gave in every started week of the month, or made
 *   at least 4 gifts in the month.
 * - faithfulAttender: attended every counted service held this
 *   month (and at least one was held).
 * - streakKeeper: current attendance or giving streak is 4+ weeks.
 *
 * Percentile lines are only shown when the member actually did the
 * thing and is in the top half; the raw rank/topPercent fields are
 * always returned for the UI to use or ignore.
 */
export function buildMonthlyRecap(input: MonthlyRecapInput): MonthlyRecap {
  const {year, month, nowMs} = input;
  const servicesAttended = new Set(
    input.myAttendance.map((a) => a.serviceId),
  ).size;
  const giftsCount = input.myGifts.length;
  const giftsTotalKobo = input.myGifts.reduce(
    (sum, g) => sum + g.amountKobo,
    0,
  );
  const givingWeeks = new Set(
    input.myGifts.map((g) => weekKeyForMs(g.createdAtMs)),
  ).size;

  const attendance = rankPercentile(
    input.attendanceCountsByMember,
    servicesAttended,
  );
  const giving = rankPercentile(
    input.givingTotalsByMemberKobo,
    giftsTotalKobo,
  );

  const timed = input.myAttendance.filter((a) => a.markedAtMs !== null);
  const early = timed.filter(
    (a) => (a.markedAtMs as number) <= a.startsAtMs,
  ).length;
  const earlyBird = timed.length >= 2 && early * 2 > timed.length;

  const weeksStarted = startedWeeksInMonth(year, month, nowMs).length;
  const cheerfulGiver =
    giftsCount >= 4 || (weeksStarted > 0 && givingWeeks >= weeksStarted);

  const faithfulAttender =
    input.countedServicesHeld > 0 &&
    servicesAttended >= input.countedServicesHeld;

  const streakKeeper =
    input.attendanceStreak.currentStreak >= 4 ||
    input.givingStreak.currentStreak >= 4;

  const earned: Record<BadgeId, boolean> = {
    earlyBird,
    cheerfulGiver,
    faithfulAttender,
    streakKeeper,
  };
  const badges = (Object.keys(BADGE_LABELS) as BadgeId[]).map((id) => ({
    id,
    label: BADGE_LABELS[id],
    earned: earned[id],
  }));

  const lines: string[] = [];
  lines.push(
    servicesAttended === 1
      ? "You attended church 1 time this month"
      : `You attended church ${servicesAttended} times this month`,
  );
  if (servicesAttended > 0 && attendance.topPercent <= 50) {
    lines.push(`Top ${attendance.topPercent}% of members for attendance`);
  }
  if (giftsCount > 0) {
    lines.push(
      giftsCount === 1
        ? `You gave ${formatNaira(giftsTotalKobo)} in 1 gift this month`
        : `You gave ${formatNaira(giftsTotalKobo)} across ` +
          `${giftsCount} gifts this month`,
    );
    if (giving.topPercent <= 50) {
      lines.push(`Top ${giving.topPercent}% of givers this month`);
    }
  }
  for (const badge of badges) {
    if (badge.earned) lines.push(badge.label);
  }

  return {
    year,
    month,
    monthLabel: `${MONTH_NAMES[month - 1]} ${year}`,
    servicesAttended,
    countedServicesHeld: input.countedServicesHeld,
    giftsCount,
    giftsTotalKobo,
    givingWeeks,
    attendance,
    giving,
    badges,
    lines,
  };
}
