"use strict";
const {test} = require("node:test");
const assert = require("node:assert");
const {spawn} = require("child_process");
const path = require("path");
const {
  weekKeyForMs,
  addWeeks,
  computeStreak,
  verifyJobSecret,
  streakBreakAlertsForMember,
} = require("../streaks");

// Monday 2026-12-14 07:00 Africa/Lagos (06:00 UTC), the sweep moment.
const MONDAY = Date.UTC(2026, 11, 14, 6, 0);

test("week keys are Lagos Mondays, correct at UTC boundaries", () => {
  // Sunday 23:30 Lagos is still last week; Monday 00:30 Lagos is not,
  // even though both are Sunday in UTC.
  assert.equal(weekKeyForMs(Date.UTC(2026, 11, 13, 22, 30)), "2026-12-07");
  assert.equal(weekKeyForMs(Date.UTC(2026, 11, 13, 23, 30)), "2026-12-14");
  assert.equal(addWeeks("2026-12-14", -1), "2026-12-07");
  assert.equal(addWeeks("2026-12-07", -2), "2026-11-23");
});

test("current week grace: streak alive and at risk, not broken", () => {
  const s = computeStreak(["2026-11-30", "2026-12-07"], MONDAY);
  assert.equal(s.currentStreak, 2);
  assert.equal(s.thisWeekDone, false);
  assert.equal(s.atRisk, true);
  assert.equal(s.broken, false);
});

test("done this week includes current week", () => {
  const s = computeStreak(["2026-12-07", "2026-12-14"], MONDAY);
  assert.equal(s.currentStreak, 2);
  assert.equal(s.thisWeekDone, true);
  assert.equal(s.atRisk, false);
  assert.equal(s.broken, false);
});

test("missed last completed week breaks the run, once", () => {
  const s = computeStreak(["2026-11-23", "2026-11-30"], MONDAY);
  assert.equal(s.broken, true);
  assert.equal(s.previousStreak, 2);
  assert.equal(s.currentStreak, 0);
  // A week later the break is in the past: no repeat alert.
  const later = computeStreak(
    ["2026-11-23", "2026-11-30"],
    MONDAY + 7 * 24 * 60 * 60 * 1000,
  );
  assert.equal(later.broken, false);
});

test("alert descriptors match the Cloud Function ids and wording", () => {
  const alerts = streakBreakAlertsForMember(
    "m1",
    ["2026-11-23", "2026-11-30"], // attendance broken, run of 2
    ["2026-12-07"], // giving alive, at risk
    MONDAY,
  );
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].docId, "streakBroken_m1_attendance_2026-12-07");
  assert.equal(alerts[0].missedWeek, "2026-12-07");
  assert.equal(alerts[0].previousStreak, 2);
  assert.equal(alerts[0].title, "Your streak has been broken");
  assert.match(alerts[0].body, /2-week attendance streak/);

  const giving = streakBreakAlertsForMember(
    "m2",
    ["2026-12-14"],
    ["2026-11-30"],
    MONDAY,
  );
  assert.equal(giving.length, 1);
  assert.equal(giving[0].docId, "streakBroken_m2_giving_2026-12-07");
  assert.match(giving[0].body, /1-week giving streak/);
});

test("no alert for members who did it this week or never started", () => {
  assert.deepEqual(
    streakBreakAlertsForMember("m1", ["2026-12-14"], [], MONDAY),
    [],
  );
  assert.deepEqual(streakBreakAlertsForMember("m1", [], [], MONDAY), []);
});

test("job secret check is exact and fails closed", () => {
  assert.equal(verifyJobSecret("s3cret", "s3cret"), true);
  assert.equal(verifyJobSecret("wrong", "s3cret"), false);
  assert.equal(verifyJobSecret("s3cret-longer", "s3cret"), false);
  assert.equal(verifyJobSecret(undefined, "s3cret"), false);
  assert.equal(verifyJobSecret("s3cret", ""), false);
  assert.equal(verifyJobSecret("", ""), false);
});

async function withServer(env, fn) {
  const port = 18787 + Math.floor(Math.random() * 500);
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: {...process.env, PORT: String(port), ...env},
    stdio: "ignore",
  });
  try {
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 50; i++) {
      try {
        const r = await fetch(`${base}/healthz`);
        if (r.ok) break;
      } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    await fn(base);
  } finally {
    child.kill();
  }
}

test("endpoint rejects missing/wrong secret with 401", async () => {
  await withServer({JOB_SECRET: "test-job-secret"}, async (base) => {
    const noHeader = await fetch(`${base}/jobs/streak-breaks`, {
      method: "POST",
    });
    assert.equal(noHeader.status, 401);
    const wrong = await fetch(`${base}/jobs/streak-breaks`, {
      method: "POST",
      headers: {"x-job-secret": "nope"},
    });
    assert.equal(wrong.status, 401);
  });
});

test("endpoint returns 503 when JOB_SECRET is unset", async () => {
  await withServer({JOB_SECRET: ""}, async (base) => {
    const r = await fetch(`${base}/jobs/streak-breaks`, {
      method: "POST",
      headers: {"x-job-secret": "anything"},
    });
    assert.equal(r.status, 503);
  });
});
