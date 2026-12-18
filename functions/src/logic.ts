import {createHash, createHmac, timingSafeEqual} from "crypto";

// Streaks, monthly recap, percentiles and badges live in their own
// pure module; re-exported here so tests import one place.
export * from "./engagement-logic";

/**
 * Pure backend logic, extracted so it can be unit-tested with plain
 * node (see functions/test/). Nothing here touches Firestore, Paystack
 * or Firebase; callers pass in what they read and act on the decision.
 */

// ---------------------------------------------------------------------
// Paystack webhook signature
// ---------------------------------------------------------------------

/**
 * Paystack signs webhooks with HMAC-SHA512 of the raw request body,
 * keyed by the secret key, sent as `x-paystack-signature`.
 */
export function verifyPaystackSignature(
  rawBody: Buffer | string,
  signature: string | undefined,
  secretKey: string,
): boolean {
  if (!signature || !secretKey) return false;
  const expected = createHmac("sha512", secretKey)
    .update(rawBody)
    .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------
// Idempotent gift recording
// ---------------------------------------------------------------------

export interface IncomingGift {
  reference: string;
  churchId: string;
  memberId: string;
  fundId: string;
  amountKobo: number;
}

export type GiftDecision =
  | {action: "record"}
  | {action: "alreadyRecorded"}
  | {action: "reject"; reason: string};

/**
 * A Paystack reference must be recorded exactly once, however many
 * times the webhook fires or verification is retried. If a gift with
 * the same reference exists but different details, that is a conflict
 * to reject loudly, not silently accept.
 */
export function giftRecordingDecision(
  existing: IncomingGift | null,
  incoming: IncomingGift,
): GiftDecision {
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

// ---------------------------------------------------------------------
// QR attendance tokens
// ---------------------------------------------------------------------

export interface AttendanceTokenPayload {
  churchId: string;
  serviceId: string;
  /** Epoch milliseconds after which the token is invalid. */
  expiresAt: number;
}

function base64UrlEncode(text: string): string {
  return Buffer.from(text, "utf8").toString("base64url");
}

function sign(payloadPart: string, secret: string): string {
  return createHmac("sha256", secret).update(payloadPart).digest("base64url");
}

/** Token format: base64url(JSON payload) + "." + base64url(HMAC). */
export function createAttendanceToken(
  payload: AttendanceTokenPayload,
  secret: string,
): string {
  const payloadPart = base64UrlEncode(JSON.stringify(payload));
  return `${payloadPart}.${sign(payloadPart, secret)}`;
}

export type TokenCheck =
  | {valid: true; payload: AttendanceTokenPayload}
  | {valid: false; reason: "malformed" | "badSignature" | "expired"};

export function verifyAttendanceToken(
  token: string,
  secret: string,
  nowMs: number,
): TokenCheck {
  const parts = token.split(".");
  if (parts.length !== 2) return {valid: false, reason: "malformed"};
  const [payloadPart, signature] = parts;
  const expected = sign(payloadPart, secret);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return {valid: false, reason: "badSignature"};
  }
  let payload: AttendanceTokenPayload;
  try {
    payload = JSON.parse(
      Buffer.from(payloadPart, "base64url").toString("utf8"),
    ) as AttendanceTokenPayload;
  } catch {
    return {valid: false, reason: "malformed"};
  }
  if (
    typeof payload.churchId !== "string" ||
    typeof payload.serviceId !== "string" ||
    typeof payload.expiresAt !== "number"
  ) {
    return {valid: false, reason: "malformed"};
  }
  if (nowMs > payload.expiresAt) return {valid: false, reason: "expired"};
  return {valid: true, payload};
}

/** Great-circle distance in metres, for the optional location check. */
export function distanceMeters(
  a: {lat: number; lng: number},
  b: {lat: number; lng: number},
): number {
  const earthRadius = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.sqrt(h));
}

// ---------------------------------------------------------------------
// Follow-up miss calculation
// ---------------------------------------------------------------------

export interface ServiceForFollowUp {
  id: string;
  startsAtMs: number;
  countsTowardFollowUp: boolean;
}

/**
 * Consecutive counted services (most recent first, past only) the
 * member missed, stopping at the first one they attended.
 * Non-counted services (e.g. midweek study) never break or extend
 * the streak.
 */
export function consecutiveMisses(
  services: ServiceForFollowUp[],
  attendedServiceIds: ReadonlySet<string>,
  nowMs: number,
): number {
  const counted = services
    .filter((s) => s.countsTowardFollowUp && s.startsAtMs < nowMs)
    .sort((a, b) => b.startsAtMs - a.startsAtMs);
  let misses = 0;
  for (const service of counted) {
    if (attendedServiceIds.has(service.id)) break;
    misses++;
  }
  return misses;
}

export function needsFollowUp(misses: number, threshold: number): boolean {
  return threshold > 0 && misses >= threshold;
}

// ---------------------------------------------------------------------
// Ledger rules
// ---------------------------------------------------------------------

export interface LedgerEntryLike {
  fundId: string;
  amountKobo: number;
  status: "approved";
  correctsEntryId: string | null;
}

/** Balance per fund from approved entries only. */
export function ledgerBalances(
  entries: LedgerEntryLike[],
): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const entry of entries) {
    balances[entry.fundId] = (balances[entry.fundId] ?? 0) + entry.amountKobo;
  }
  return balances;
}

export type CorrectionCheck =
  | {ok: true; amountKobo: number}
  | {ok: false; reason: string};

/**
 * Approved entries are immutable. A correction is a new entry that
 * references the original and exactly reverses its amount; anything
 * else (partial reversal, correcting a correction, wrong fund) is
 * rejected so balances always reconcile.
 */
export function validateCorrection(
  original: (LedgerEntryLike & {id: string}) | null,
  proposed: {fundId: string; amountKobo: number},
): CorrectionCheck {
  if (!original) return {ok: false, reason: "original entry not found"};
  if (original.correctsEntryId) {
    return {ok: false, reason: "a correction cannot itself be corrected"};
  }
  if (proposed.fundId !== original.fundId) {
    return {ok: false, reason: "correction must be in the same fund"};
  }
  if (proposed.amountKobo !== -original.amountKobo) {
    return {
      ok: false,
      reason: "correction must exactly reverse the original amount",
    };
  }
  return {ok: true, amountKobo: proposed.amountKobo};
}

export type ExpenseApprovalCheck =
  | {ok: true}
  | {ok: false; reason: string};

/** Second-person rule: the approver must differ from who entered it. */
export function validateExpenseApproval(expense: {
  enteredBy: string;
  status: "pending" | "approved" | "rejected";
  amountKobo: number;
}, approverUid: string): ExpenseApprovalCheck {
  if (expense.status !== "pending") {
    return {ok: false, reason: `expense is already ${expense.status}`};
  }
  if (!Number.isInteger(expense.amountKobo) || expense.amountKobo <= 0) {
    return {ok: false, reason: "amount must be positive kobo"};
  }
  if (expense.enteredBy === approverUid) {
    return {
      ok: false,
      reason: "a second authorised person must approve the expense",
    };
  }
  return {ok: true};
}

// ---------------------------------------------------------------------
// Invite tokens
// ---------------------------------------------------------------------

/** Store only the hash of an invite token, never the token itself. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function isInviteUsable(
  invite: {expiresAtMs: number; acceptedBy: string | null} | null,
  nowMs: number,
): boolean {
  return (
    invite !== null &&
    invite.acceptedBy === null &&
    nowMs <= invite.expiresAtMs
  );
}
