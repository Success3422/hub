import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {describe, it} from "node:test";

import {
  consecutiveMisses,
  createAttendanceToken,
  distanceMeters,
  giftRecordingDecision,
  hashToken,
  isInviteUsable,
  ledgerBalances,
  needsFollowUp,
  validateCorrection,
  validateExpenseApproval,
  verifyAttendanceToken,
  verifyPaystackSignature,
} from "../lib/logic.js";

describe("Paystack webhook signature", () => {
  const secret = "sk_test_example";
  const body = JSON.stringify({event: "charge.success", data: {reference: "hub_1"}});
  const signature = createHmac("sha512", secret).update(body).digest("hex");

  it("accepts a correctly signed body", () => {
    assert.equal(verifyPaystackSignature(body, signature, secret), true);
    assert.equal(
      verifyPaystackSignature(Buffer.from(body), signature, secret),
      true,
    );
  });

  it("rejects tampered body, wrong secret and missing signature", () => {
    assert.equal(verifyPaystackSignature(body + " ", signature, secret), false);
    assert.equal(verifyPaystackSignature(body, signature, "sk_test_other"), false);
    assert.equal(verifyPaystackSignature(body, undefined, secret), false);
    assert.equal(verifyPaystackSignature(body, "deadbeef", secret), false);
  });
});

describe("idempotent gift recording", () => {
  const gift = {
    reference: "hub_abc",
    churchId: "c1",
    memberId: "m1",
    fundId: "f1",
    amountKobo: 500000,
  };

  it("records a new reference", () => {
    assert.deepEqual(giftRecordingDecision(null, gift), {action: "record"});
  });

  it("never records the same reference twice", () => {
    assert.deepEqual(giftRecordingDecision(gift, gift), {
      action: "alreadyRecorded",
    });
  });

  it("rejects a reused reference with different details", () => {
    const decision = giftRecordingDecision(gift, {...gift, amountKobo: 1});
    assert.equal(decision.action, "reject");
  });

  it("rejects missing reference and non-positive amounts", () => {
    assert.equal(
      giftRecordingDecision(null, {...gift, reference: ""}).action,
      "reject",
    );
    assert.equal(
      giftRecordingDecision(null, {...gift, amountKobo: 0}).action,
      "reject",
    );
    assert.equal(
      giftRecordingDecision(null, {...gift, amountKobo: 10.5}).action,
      "reject",
    );
  });
});

describe("QR attendance tokens", () => {
  const secret = "qr-secret";
  const payload = {churchId: "c1", serviceId: "s5", expiresAt: 2000};

  it("round-trips a valid token", () => {
    const token = createAttendanceToken(payload, secret);
    const check = verifyAttendanceToken(token, secret, 1000);
    assert.equal(check.valid, true);
    assert.deepEqual(check.payload, payload);
  });

  it("rejects expired tokens", () => {
    const token = createAttendanceToken(payload, secret);
    assert.deepEqual(verifyAttendanceToken(token, secret, 2001), {
      valid: false,
      reason: "expired",
    });
  });

  it("rejects forged or tampered tokens", () => {
    const token = createAttendanceToken(payload, secret);
    assert.equal(verifyAttendanceToken(token, "other-secret", 1000).valid, false);
    const [body, sig] = token.split(".");
    const forgedBody = Buffer.from(
      JSON.stringify({...payload, serviceId: "s99"}),
    ).toString("base64url");
    assert.deepEqual(verifyAttendanceToken(`${forgedBody}.${sig}`, secret, 1000), {
      valid: false,
      reason: "badSignature",
    });
    assert.equal(body.length > 0, true);
  });

  it("rejects malformed tokens", () => {
    assert.deepEqual(verifyAttendanceToken("nonsense", secret, 1000), {
      valid: false,
      reason: "malformed",
    });
  });

  it("measures distance for the location check", () => {
    const church = {lat: 6.5244, lng: 3.3792}; // Lagos
    assert.ok(distanceMeters(church, church) < 1);
    assert.ok(distanceMeters(church, {lat: 6.5344, lng: 3.3792}) > 1000);
  });
});

describe("follow-up miss calculation", () => {
  const now = 100 * 24 * 60 * 60 * 1000;
  const day = 24 * 60 * 60 * 1000;
  const services = [
    {id: "s1", startsAtMs: now - 21 * day, countsTowardFollowUp: true},
    {id: "s2", startsAtMs: now - 14 * day, countsTowardFollowUp: true},
    {id: "s3", startsAtMs: now - 7 * day, countsTowardFollowUp: true},
    {id: "midweek", startsAtMs: now - 3 * day, countsTowardFollowUp: false},
    {id: "future", startsAtMs: now + day, countsTowardFollowUp: true},
  ];

  it("counts consecutive misses, ignoring non-counted and future services", () => {
    assert.equal(consecutiveMisses(services, new Set(["s1"]), now), 2);
    assert.equal(consecutiveMisses(services, new Set(), now), 3);
    assert.equal(
      consecutiveMisses(services, new Set(["s3", "midweek"]), now),
      0,
    );
  });

  it("flags at the church threshold", () => {
    assert.equal(needsFollowUp(2, 2), true);
    assert.equal(needsFollowUp(1, 2), false);
    assert.equal(needsFollowUp(5, 0), false);
  });
});

describe("ledger rules", () => {
  const entries = [
    {fundId: "f1", amountKobo: 2000000, status: "approved", correctsEntryId: null},
    {fundId: "f1", amountKobo: -500000, status: "approved", correctsEntryId: null},
    {fundId: "f3", amountKobo: 15000000, status: "approved", correctsEntryId: null},
  ];

  it("balances per fund", () => {
    assert.deepEqual(ledgerBalances(entries), {f1: 1500000, f3: 15000000});
  });

  it("correction must exactly reverse the original in the same fund", () => {
    const original = {id: "e1", ...entries[0]};
    assert.deepEqual(
      validateCorrection(original, {fundId: "f1", amountKobo: -2000000}),
      {ok: true, amountKobo: -2000000},
    );
    assert.equal(
      validateCorrection(original, {fundId: "f1", amountKobo: -100}).ok,
      false,
    );
    assert.equal(
      validateCorrection(original, {fundId: "f3", amountKobo: -2000000}).ok,
      false,
    );
    assert.equal(validateCorrection(null, {fundId: "f1", amountKobo: 1}).ok, false);
  });

  it("a correction cannot itself be corrected", () => {
    const correction = {
      id: "e2",
      fundId: "f1",
      amountKobo: -2000000,
      status: "approved",
      correctsEntryId: "e1",
    };
    assert.equal(
      validateCorrection(correction, {fundId: "f1", amountKobo: 2000000}).ok,
      false,
    );
  });

  it("expense approval needs a second person and pending status", () => {
    const expense = {enteredBy: "treasurer1", status: "pending", amountKobo: 1000};
    assert.deepEqual(validateExpenseApproval(expense, "admin1"), {ok: true});
    assert.equal(validateExpenseApproval(expense, "treasurer1").ok, false);
    assert.equal(
      validateExpenseApproval({...expense, status: "approved"}, "admin1").ok,
      false,
    );
  });
});

describe("role invites", () => {
  it("hashes tokens deterministically without storing the token", () => {
    assert.equal(hashToken("abc"), hashToken("abc"));
    assert.notEqual(hashToken("abc"), "abc");
    assert.equal(hashToken("abc").length, 64);
  });

  it("single-use and expiring", () => {
    assert.equal(
      isInviteUsable({expiresAtMs: 2000, acceptedBy: null}, 1000),
      true,
    );
    assert.equal(
      isInviteUsable({expiresAtMs: 2000, acceptedBy: "m1"}, 1000),
      false,
    );
    assert.equal(
      isInviteUsable({expiresAtMs: 2000, acceptedBy: null}, 2001),
      false,
    );
    assert.equal(isInviteUsable(null, 1000), false);
  });
});
