"use strict";
const {test} = require("node:test");
const assert = require("node:assert");
const {
  isAllowedOrigin, mapRole, demoPersona, streakSide, recapTopPct,
  expenseDecisionCheck, adminMemberRow, validateGiveAmount,
  distanceMeters, parseMultipart, buildCsv, periodRange,
  normalizePhone, profileComplete,
} = require("../rest");
const {weekKeyForMs, addWeeks} = require("../streaks");

// Sunday 2026-12-20 12:00 Africa/Lagos (11:00 UTC).
const NOW = Date.UTC(2026, 11, 20, 11, 0);

test("CORS allows only the frontend origins", () => {
  assert.equal(isAllowedOrigin("https://success3422.github.io"), true);
  assert.equal(isAllowedOrigin("https://devshaydez.github.io"), true);
  assert.equal(isAllowedOrigin("http://localhost:5173"), true);
  assert.equal(isAllowedOrigin("http://127.0.0.1:5173"), true);
  assert.equal(isAllowedOrigin("https://evil.example.com"), false);
  assert.equal(isAllowedOrigin("https://devshaydez.github.io.evil.com"),
    false);
  assert.equal(isAllowedOrigin("https://success3422.github.io.evil.com"),
    false);
  assert.equal(isAllowedOrigin(undefined), false);
});

test("Firestore roles map to frontend roles, super claim wins", () => {
  assert.equal(mapRole("churchAdmin"), "admin");
  assert.equal(mapRole("pastor"), "admin");
  assert.equal(mapRole("generalOverseer"), "admin");
  assert.equal(mapRole("treasurer"), "treasurer");
  assert.equal(mapRole("usher"), "member");
  assert.equal(mapRole("groupLeader"), "member");
  assert.equal(mapRole("member"), "member");
  assert.equal(mapRole(null), "member");
  assert.equal(mapRole("member", true), "super");
  assert.equal(mapRole("churchAdmin", true), "super");
});

test("demo personas resolve from x-hub-role, defaulting to member", () => {
  assert.deepEqual(demoPersona("member"),
    {role: "member", memberId: "demo-member"});
  assert.deepEqual(demoPersona("admin"),
    {role: "admin", memberId: "demo-admin"});
  assert.deepEqual(demoPersona("treasurer"),
    {role: "treasurer", memberId: "demo-treasurer"});
  assert.deepEqual(demoPersona("super"),
    {role: "super", memberId: "demo-admin"});
  assert.deepEqual(demoPersona("bogus"),
    {role: "member", memberId: "demo-member"});
  assert.deepEqual(demoPersona(undefined),
    {role: "member", memberId: "demo-member"});
});

test("streakSide recent is 8 weeks, oldest to current", () => {
  const current = weekKeyForMs(NOW);
  // Done 3 weeks ago, 2 weeks ago, last week; not this week.
  const done = [addWeeks(current, -3), addWeeks(current, -2),
    addWeeks(current, -1)];
  const side = streakSide(done, NOW);
  assert.equal(side.count, 3);
  assert.equal(side.best, 3);
  assert.equal(side.endedAt, null);
  assert.equal(side.doneThisWeek, false);
  assert.deepEqual(side.recent,
    [false, false, false, false, true, true, true, false]);
});

test("streakSide counts current week and keeps best run", () => {
  const current = weekKeyForMs(NOW);
  const done = [addWeeks(current, -6), addWeeks(current, -5),
    addWeeks(current, -4), addWeeks(current, -3), addWeeks(current, -1),
    current];
  const side = streakSide(done, NOW);
  assert.equal(side.count, 2);
  assert.equal(side.best, 4);
  assert.equal(side.doneThisWeek, true);
  assert.deepEqual(side.recent,
    [false, true, true, true, true, false, true, true]);
  assert.deepEqual(streakSide([], NOW), {
    count: 0, best: 0, endedAt: null,
    recent: [false, false, false, false, false, false, false, false],
    doneThisWeek: false,
  });
});

test("recap percentile hides below 20 approved members", () => {
  const scores = Array.from({length: 19}, (_, i) => i);
  assert.equal(recapTopPct(scores, 18, 19), null);
  assert.equal(recapTopPct(scores, 18, 12), null);
  assert.equal(recapTopPct([], 0, 0), null);
});

test("recap percentile ranks with ties sharing best rank at 20+", () => {
  const scores = [5, 5, 3, ...Array(17).fill(0)]; // 20 members
  assert.equal(recapTopPct(scores, 5, 20), 5); // rank 1 -> top 5%
  assert.equal(recapTopPct(scores, 3, 20), 15); // rank 3 -> top 15%
  assert.equal(recapTopPct(scores, 0, 20), 20); // rank 4 -> top 20%
});

test("expense submitter cannot approve their own expense", () => {
  const expense = {status: "pending", enteredBy: "treasurer-1"};
  const own = expenseDecisionCheck(expense, "treasurer-1", true);
  assert.equal(own.ok, false);
  assert.equal(own.status, 403);
  assert.equal(expenseDecisionCheck(expense, "admin-1", true).ok, true);
  // Rejecting your own submission is a withdrawal, allowed.
  assert.equal(expenseDecisionCheck(expense, "treasurer-1", false).ok,
    true);
  assert.equal(expenseDecisionCheck(
    {status: "approved", enteredBy: "a"}, "b", true).status, 409);
  assert.equal(expenseDecisionCheck(null, "b", true).status, 404);
});

test("admin member row carries no giving fields", () => {
  const row = adminMemberRow({
    id: "m1", name: "Adaeze Okafor", phone: "+234 800 000 0000",
    departments: ["Choir"], baptised: true,
    // Poison fields that must never pass through:
    givingTotal: 500000, gifts: [{amount: 2000}], tithe: 2000,
    amountKobo: 200000, lastGiftAt: "2026-12-13",
  }, {summary: "Choir", status: "Active", attendance: "4/6"});
  assert.deepEqual(Object.keys(row).sort(), [
    "attendance", "baptism", "department", "id", "name", "phone",
    "status", "summary",
  ]);
  assert.equal(row.department, "Choir");
  assert.equal(row.baptism, "Baptised");
  assert.equal(JSON.stringify(row).includes("giving"), false);
  assert.equal(JSON.stringify(row).includes("tithe"), false);
});

test("giving amount validation rejects zero, negative and junk", () => {
  assert.deepEqual(validateGiveAmount(2000),
    {ok: true, amountKobo: 200000});
  assert.deepEqual(validateGiveAmount("500.50"),
    {ok: true, amountKobo: 50050});
  for (const bad of [0, -100, "abc", "", null, undefined, NaN, Infinity]) {
    assert.equal(validateGiveAmount(bad).ok, false, String(bad));
  }
});

test("multipart parser extracts fields and file metadata", () => {
  const boundary = "----hubtestboundary";
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; ` +
      `name="kind"\r\n\r\nexpense\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; ` +
      `name="amount"\r\n\r\n1500\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; ` +
      `name="receipt"; filename="receipt.png"\r\n` +
      `Content-Type: image/png\r\n\r\n`),
    Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const {fields, files} = parseMultipart(body,
    `multipart/form-data; boundary=${boundary}`);
  assert.equal(fields.kind, "expense");
  assert.equal(fields.amount, "1500");
  assert.equal(files.receipt.filename, "receipt.png");
  assert.equal(files.receipt.contentType, "image/png");
  assert.equal(files.receipt.size, 4);
  assert.deepEqual([...files.receipt.buffer], [0x89, 0x50, 0x4e, 0x47]);
});

test("distance and period helpers behave", () => {
  assert.equal(Math.round(distanceMeters(
    {lat: 6.5244, lng: 3.3792}, {lat: 6.5244, lng: 3.3792})), 0);
  const far = distanceMeters(
    {lat: 6.5244, lng: 3.3792}, {lat: 6.6018, lng: 3.3515});
  assert.ok(far > 8000 && far < 10000, String(far));
  const month = periodRange("month", NOW);
  // December 2026 in Lagos starts 2026-11-30T23:00Z.
  assert.equal(new Date(month.startMs).toISOString(),
    "2026-11-30T23:00:00.000Z");
  assert.equal(new Date(month.endMs).toISOString(),
    "2026-12-31T23:00:00.000Z");
  assert.equal(buildCsv([["a", 'b,"c"']]), 'a,"b,""c"""\n');
});

test("normalizePhone accepts loose NG formats, rejects junk", () => {
  assert.equal(normalizePhone("0803 000 0000"), "+2348030000000");
  assert.equal(normalizePhone("+234 803 000 0000"), "+2348030000000");
  assert.equal(normalizePhone("2348030000000"), "+2348030000000");
  assert.equal(normalizePhone("+23408030000000"), "+2348030000000");
  assert.equal(normalizePhone("12345"), null);
  assert.equal(normalizePhone(""), null);
  assert.equal(normalizePhone(undefined), null);
});

test("profileComplete needs a name and a usable phone", () => {
  assert.equal(profileComplete("Adaeze Okafor", "0803 000 0000"), true);
  assert.equal(profileComplete("", "0803 000 0000"), false);
  assert.equal(profileComplete("Adaeze", ""), false);
  assert.equal(profileComplete(null, null), false);
});
