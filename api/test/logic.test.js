"use strict";
const {test} = require("node:test");
const assert = require("node:assert");
const {createHmac} = require("crypto");
const {verifyPaystackSignature, giftRecordingDecision} = require("../logic");

const SECRET = "sk_test_dummy";
const body = JSON.stringify({event: "charge.success", data: {reference: "r1"}});
const sign = (b, s = SECRET) =>
  createHmac("sha512", s).update(b).digest("hex");

test("accepts a correctly signed webhook", () => {
  assert.equal(verifyPaystackSignature(body, sign(body), SECRET), true);
});

test("rejects tampered body, wrong secret, missing signature", () => {
  assert.equal(verifyPaystackSignature(body + " ", sign(body), SECRET), false);
  assert.equal(verifyPaystackSignature(body, sign(body, "other"), SECRET), false);
  assert.equal(verifyPaystackSignature(body, undefined, SECRET), false);
  assert.equal(verifyPaystackSignature(body, sign(body), ""), false);
});

const gift = {
  reference: "r1",
  churchId: "c1",
  memberId: "m1",
  fundId: "tithe",
  amountKobo: 500000,
};

test("records a new gift", () => {
  assert.deepEqual(giftRecordingDecision(null, gift), {action: "record"});
});

test("duplicate delivery is alreadyRecorded, not double-recorded", () => {
  assert.deepEqual(giftRecordingDecision({...gift}, gift), {
    action: "alreadyRecorded",
  });
});

test("same reference with different details is rejected", () => {
  const decision = giftRecordingDecision({...gift, amountKobo: 1}, gift);
  assert.equal(decision.action, "reject");
});

test("invalid amounts and missing reference are rejected", () => {
  assert.equal(
    giftRecordingDecision(null, {...gift, amountKobo: 0}).action,
    "reject",
  );
  assert.equal(
    giftRecordingDecision(null, {...gift, amountKobo: 10.5}).action,
    "reject",
  );
  assert.equal(
    giftRecordingDecision(null, {...gift, reference: ""}).action,
    "reject",
  );
});
