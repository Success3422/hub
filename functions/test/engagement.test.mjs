import assert from "node:assert/strict";
import {describe, it} from "node:test";

import {
  addWeeks,
  buildMonthlyRecap,
  computeStreak,
  formatNaira,
  isInLagosMonth,
  lagosDate,
  rankPercentile,
  startedWeeksInMonth,
  weekKeyForMs,
} from "../lib/logic.js";

// Africa/Lagos is UTC+1 with no daylight saving, so a Lagos wall time
// is one hour ahead of UTC. December 2026 reference points:
// Sundays 6, 13, 20; Mondays 30 Nov, 7, 14, 21; Friday 18.
const lagos = (y, m, d, h = 9, min = 0) =>
  Date.UTC(y, m - 1, d, h - 1, min);

const FRI_18_DEC = lagos(2026, 12, 18, 12);

describe("Lagos week keys", () => {
  it("maps Sunday to the Monday that started its week", () => {
    assert.equal(weekKeyForMs(lagos(2026, 12, 13)), "2026-12-07");
    assert.equal(weekKeyForMs(lagos(2026, 12, 14, 0, 30)), "2026-12-14");
    assert.equal(weekKeyForMs(lagos(2026, 12, 20, 23, 59)), "2026-12-14");
  });

  it("uses Lagos time, not UTC, at the boundary", () => {
    // Sunday 23:30 UTC is already Monday 00:30 in Lagos.
    const ms = Date.UTC(2026, 11, 13, 23, 30);
    assert.deepEqual(lagosDate(ms), {
      year: 2026,
      month: 12,
      day: 14,
      weekdayMon0: 0,
    });
    assert.equal(weekKeyForMs(ms), "2026-12-14");
    // And 22:30 UTC Sunday is still Sunday in Lagos.
    assert.equal(weekKeyForMs(Date.UTC(2026, 11, 13, 22, 30)), "2026-12-07");
  });

  it("shifts week keys across month and year boundaries", () => {
    assert.equal(addWeeks("2026-12-07", -1), "2026-11-30");
    assert.equal(addWeeks("2026-12-28", 1), "2027-01-04");
    assert.equal(addWeeks("2027-01-04", -2), "2026-12-21");
  });
});

describe("weekly streaks", () => {
  // Sundays 22 Nov, 29 Nov, 6 Dec, 13 Dec -> weeks below.
  const fourWeeks = ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"];

  it("counts previous weeks with current-week grace (atRisk)", () => {
    const s = computeStreak(fourWeeks, FRI_18_DEC);
    assert.equal(s.currentWeek, "2026-12-14");
    assert.equal(s.currentStreak, 4);
    assert.equal(s.thisWeekDone, false);
    assert.equal(s.atRisk, true);
    assert.equal(s.broken, false);
    assert.equal(s.longestStreak, 4);
    assert.equal(s.lastDoneWeek, "2026-12-07");
    assert.equal(s.totalWeeks, 4);
  });

  it("includes the current week once done", () => {
    const s = computeStreak([...fourWeeks, "2026-12-14"], FRI_18_DEC);
    assert.equal(s.currentStreak, 5);
    assert.equal(s.thisWeekDone, true);
    assert.equal(s.atRisk, false);
    assert.equal(s.broken, false);
  });

  it("detects a break when last completed week was missed", () => {
    // Done 16, 23, 30 Nov weeks; missed week of 7 Dec (last Sunday).
    const s = computeStreak(fourWeeks.slice(0, 3), FRI_18_DEC);
    assert.equal(s.broken, true);
    assert.equal(s.previousStreak, 3);
    assert.equal(s.currentStreak, 0);
    assert.equal(s.atRisk, false);
    assert.equal(s.lastDoneWeek, "2026-11-30");
    assert.equal(s.longestStreak, 3);
  });

  it("does not keep reporting broken after earlier misses", () => {
    // Last done week of 23 Nov: the break already happened a week ago.
    const s = computeStreak(fourWeeks.slice(0, 2), FRI_18_DEC);
    assert.equal(s.broken, false);
    assert.equal(s.previousStreak, 0);
    assert.equal(s.currentStreak, 0);
    assert.equal(s.longestStreak, 2);
  });

  it("restarting this week after a miss is not broken", () => {
    const s = computeStreak(
      [...fourWeeks.slice(0, 3), "2026-12-14"],
      FRI_18_DEC,
    );
    assert.equal(s.broken, false);
    assert.equal(s.currentStreak, 1);
    assert.equal(s.longestStreak, 3);
  });

  it("a gap resets the current streak but not the longest", () => {
    const s = computeStreak(
      ["2026-11-02", "2026-11-09", "2026-11-16", "2026-12-07"],
      FRI_18_DEC,
    );
    assert.equal(s.currentStreak, 1);
    assert.equal(s.longestStreak, 3);
    assert.equal(s.atRisk, true);
  });

  it("handles no history and ignores future weeks", () => {
    const empty = computeStreak([], FRI_18_DEC);
    assert.deepEqual(empty, {
      currentStreak: 0,
      longestStreak: 0,
      thisWeekDone: false,
      atRisk: false,
      broken: false,
      previousStreak: 0,
      lastDoneWeek: null,
      totalWeeks: 0,
      currentWeek: "2026-12-14",
    });
    const future = computeStreak(["2026-12-21"], FRI_18_DEC);
    assert.equal(future.totalWeeks, 0);
    assert.equal(future.currentStreak, 0);
  });

  it("Sunday service still counts that same Sunday evening", () => {
    const sundayEvening = lagos(2026, 12, 13, 20);
    const s = computeStreak(["2026-12-07"], sundayEvening);
    assert.equal(s.thisWeekDone, true);
    assert.equal(s.currentStreak, 1);
  });
});

describe("percentiles", () => {
  it("never claims top 1% in a 12-member church", () => {
    const values = [4, 3, 3, 2, 2, 2, 1, 1, 1, 0, 0, 0];
    const top = rankPercentile(values, 4);
    assert.equal(top.rank, 1);
    assert.equal(top.totalMembers, 12);
    assert.equal(top.topPercent, 9); // ceil(1/12*100)
  });

  it("ties share the best rank", () => {
    const values = [5, 5, 5, 1];
    assert.equal(rankPercentile(values, 5).rank, 1);
    assert.equal(rankPercentile(values, 5).topPercent, 25);
    assert.equal(rankPercentile(values, 1).rank, 4);
    assert.equal(rankPercentile(values, 1).topPercent, 100);
  });

  it("small churches stay honest", () => {
    assert.equal(rankPercentile([2], 2).topPercent, 100);
    assert.equal(rankPercentile([2, 0], 2).topPercent, 50);
    assert.equal(rankPercentile([], 0).totalMembers, 1);
  });
});

describe("month helpers", () => {
  it("month membership follows Lagos time", () => {
    // 30 Nov 23:30 UTC = 1 Dec 00:30 Lagos.
    assert.equal(isInLagosMonth(Date.UTC(2026, 10, 30, 23, 30), 2026, 12), true);
    assert.equal(isInLagosMonth(Date.UTC(2026, 10, 30, 22, 30), 2026, 12), false);
  });

  it("started weeks in a month stop at the current week", () => {
    // December 2026 overlaps weeks of 30 Nov, 7, 14, 21, 28 Dec;
    // on Fri 18 Dec only the first three have started.
    assert.deepEqual(startedWeeksInMonth(2026, 12, FRI_18_DEC), [
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
    ]);
    // A past month has all its weeks.
    assert.equal(startedWeeksInMonth(2026, 11, FRI_18_DEC).length, 6);
  });

  it("formats naira from kobo", () => {
    assert.equal(formatNaira(200000), "₦2,000");
    assert.equal(formatNaira(150050), "₦1,500.50");
    assert.equal(formatNaira(0), "₦0");
  });
});

describe("monthly recap and badges", () => {
  const streak4 = computeStreak(
    ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"],
    FRI_18_DEC,
  );
  const streak0 = computeStreak([], FRI_18_DEC);

  const base = {
    year: 2026,
    month: 12,
    nowMs: FRI_18_DEC,
    countedServicesHeld: 2,
    attendanceCountsByMember: [2, 2, 2, 1, 1, 1, 0, 0, 0, 0],
    givingTotalsByMemberKobo: [600000, 500000, 350000, 100000, 0, 0, 0, 0, 0, 0],
    attendanceStreak: streak4,
    givingStreak: streak0,
  };

  it("builds lines, percentiles and badges for an active member", () => {
    const recap = buildMonthlyRecap({
      ...base,
      myAttendance: [
        {serviceId: "s5", startsAtMs: lagos(2026, 12, 6), markedAtMs: lagos(2026, 12, 6, 8, 45)},
        {serviceId: "s6", startsAtMs: lagos(2026, 12, 13), markedAtMs: lagos(2026, 12, 13, 8, 50)},
      ],
      myGifts: [
        {amountKobo: 200000, createdAtMs: lagos(2026, 12, 6)},
        {amountKobo: 200000, createdAtMs: lagos(2026, 12, 13)},
        {amountKobo: 200000, createdAtMs: lagos(2026, 12, 17)},
      ],
    });
    assert.equal(recap.monthLabel, "December 2026");
    assert.equal(recap.servicesAttended, 2);
    assert.equal(recap.giftsCount, 3);
    assert.equal(recap.giftsTotalKobo, 600000);
    assert.equal(recap.givingWeeks, 3);
    assert.equal(recap.attendance.rank, 1);
    assert.equal(recap.attendance.topPercent, 10);
    assert.equal(recap.giving.rank, 1);
    const earned = Object.fromEntries(recap.badges.map((b) => [b.id, b.earned]));
    assert.deepEqual(earned, {
      earlyBird: true, // both check-ins before start
      cheerfulGiver: true, // gave in all 3 started weeks
      faithfulAttender: true, // 2 of 2 held
      streakKeeper: true, // 4-week attendance streak
    });
    assert.ok(recap.lines.includes("You attended church 2 times this month"));
    assert.ok(recap.lines.includes("Top 10% of members for attendance"));
    assert.ok(recap.lines.includes("You gave ₦6,000 across 3 gifts this month"));
    assert.ok(recap.lines.includes("Top 10% of givers this month"));
    assert.ok(recap.lines.includes("Early bird"));
    assert.ok(recap.lines.includes("Cheerful giver"));
  });

  it("withholds badges and percentile lines when not earned", () => {
    const recap = buildMonthlyRecap({
      ...base,
      attendanceStreak: streak0,
      myAttendance: [
        {serviceId: "s6", startsAtMs: lagos(2026, 12, 13), markedAtMs: lagos(2026, 12, 13, 9, 25)},
      ],
      myGifts: [],
    });
    const earned = Object.fromEntries(recap.badges.map((b) => [b.id, b.earned]));
    assert.deepEqual(earned, {
      earlyBird: false, // only one timed check-in, and it was late
      cheerfulGiver: false,
      faithfulAttender: false, // 1 of 2
      streakKeeper: false,
    });
    assert.equal(recap.lines[0], "You attended church 1 time this month");
    // Rank 4 of 10 = top 40%, still shown; no giving lines at all.
    assert.ok(recap.lines.includes("Top 40% of members for attendance"));
    assert.ok(!recap.lines.some((l) => l.includes("givers")));
    assert.ok(!recap.lines.some((l) => l.includes("gave")));
  });

  it("early bird needs a majority, not half", () => {
    const recap = buildMonthlyRecap({
      ...base,
      countedServicesHeld: 4,
      myAttendance: [
        {serviceId: "a", startsAtMs: lagos(2026, 12, 6), markedAtMs: lagos(2026, 12, 6, 8, 55)},
        {serviceId: "b", startsAtMs: lagos(2026, 12, 13), markedAtMs: lagos(2026, 12, 13, 9, 10)},
      ],
      myGifts: [],
    });
    assert.equal(recap.badges.find((b) => b.id === "earlyBird").earned, false);
  });

  it("cheerful giver also earned by 4 gifts in the month", () => {
    const recap = buildMonthlyRecap({
      ...base,
      myAttendance: [],
      myGifts: [1, 2, 3, 4].map((d) => ({
        amountKobo: 10000,
        createdAtMs: lagos(2026, 12, d),
      })),
    });
    assert.equal(recap.givingWeeks, 1); // all in week of 30 Nov
    assert.equal(
      recap.badges.find((b) => b.id === "cheerfulGiver").earned,
      true,
    );
  });

  it("zero activity gets an honest recap", () => {
    const recap = buildMonthlyRecap({
      ...base,
      attendanceStreak: streak0,
      myAttendance: [],
      myGifts: [],
    });
    assert.deepEqual(recap.lines, ["You attended church 0 times this month"]);
    assert.ok(recap.badges.every((b) => !b.earned));
  });
});
