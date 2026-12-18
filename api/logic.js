"use strict";
const {createHmac, timingSafeEqual} = require("crypto");

/**
 * Pure Paystack logic for the Render webhook server.
 *
 * NOTE: these two functions mirror verifyPaystackSignature and
 * giftRecordingDecision in functions/src/logic.ts. They are copied
 * (not imported) because Render deploys this api/ folder standalone
 * (rootDir: api), so ../functions is not present at runtime.
 * Keep both copies in sync; both have tests.
 */

function verifyPaystackSignature(rawBody, signature, secretKey) {
  if (!signature || !secretKey) return false;
  const expected = createHmac("sha512", secretKey)
    .update(rawBody)
    .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function giftRecordingDecision(existing, incoming) {
  if (!incoming.reference) {
    return {action: "reject", reason: "missing reference"};
  }
  if (!Number.isInteger(incoming.amountKobo) || incoming.amountKobo <= 0) {
    return {action: "reject", reason: "amount must be positive kobo"};
  }
  if (!existing) return {action: "record"};
  const same =
    existing.churchId === incoming.churchId &&
    existing.memberId === incoming.memberId &&
    existing.fundId === incoming.fundId &&
    existing.amountKobo === incoming.amountKobo;
  return same
    ? {action: "alreadyRecorded"}
    : {action: "reject", reason: "reference already used with different details"};
}

module.exports = {verifyPaystackSignature, giftRecordingDecision};
