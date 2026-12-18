import {randomUUID} from "crypto";

import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {logger} from "firebase-functions";
import {onRequest} from "firebase-functions/v2/https";
import {onCall, HttpsError} from "firebase-functions/v2/https";

import {
  giftRecordingDecision,
  verifyPaystackSignature,
  type IncomingGift,
} from "./logic";
import {
  churchRef,
  db,
  paystackSecretKey,
  requireApprovedMember,
  requireString,
  requireUid,
  writeAuditLog,
} from "./shared";

const PAYSTACK_API = "https://api.paystack.co";

interface PaystackTransaction {
  status: string;
  reference: string;
  amount: number;
  currency: string;
  metadata?: Record<string, string>;
}

async function paystackRequest<T>(
  path: string,
  secretKey: string,
  init?: {method: string; body: unknown},
): Promise<T> {
  const response = await fetch(`${PAYSTACK_API}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: init ? JSON.stringify(init.body) : undefined,
  });
  const json = (await response.json()) as {
    status: boolean;
    message: string;
    data: T;
  };
  if (!response.ok || !json.status) {
    throw new HttpsError(
      "internal",
      `Paystack request failed: ${json.message ?? response.status}`,
    );
  }
  return json.data;
}

/**
 * Start a gift: creates a Paystack transaction against the church's
 * own subaccount (money settles to the church, Hub never holds it)
 * and stores a pendingGift so the webhook can reconcile. The client
 * opens the returned authorizationUrl in Paystack checkout.
 * Test mode: use a Paystack test secret key and test subaccount.
 */
export const initialiseGiving = onCall(
  {secrets: [paystackSecretKey]},
  async (request) => {
    const uid = requireUid(request.auth);
    const churchId = requireString(request.data?.churchId, "churchId");
    const fundId = requireString(request.data?.fundId, "fundId");
    const email = requireString(request.data?.email, "email");
    const amountKobo = request.data?.amountKobo;
    if (!Number.isInteger(amountKobo) || amountKobo <= 0) {
      throw new HttpsError(
        "invalid-argument",
        "amountKobo must be a positive integer.",
      );
    }
    await requireApprovedMember(churchId, uid);

    const churchSnap = await churchRef(churchId).get();
    if (!churchSnap.exists) {
      throw new HttpsError("not-found", "Church not found.");
    }
    const subaccount = churchSnap.data()?.paystackSubaccountCode as
      | string
      | null;
    if (!subaccount) {
      throw new HttpsError(
        "failed-precondition",
        "This church has not connected a Paystack subaccount yet.",
      );
    }
    const fundSnap = await churchRef(churchId)
      .collection("funds")
      .doc(fundId)
      .get();
    if (!fundSnap.exists) {
      throw new HttpsError("not-found", "Fund not found.");
    }

    const reference = `hub_${randomUUID().replace(/-/g, "")}`;
    const data = await paystackRequest<{
      authorization_url: string;
      access_code: string;
      reference: string;
    }>("/transaction/initialize", paystackSecretKey.value(), {
      method: "POST",
      body: {
        email,
        amount: amountKobo,
        reference,
        subaccount,
        metadata: {churchId, fundId, memberId: uid},
      },
    });

    await churchRef(churchId).collection("pendingGifts").doc(reference).set({
      churchId,
      memberId: uid,
      fundId,
      amountKobo,
      reference,
      status: "pending",
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      authorizationUrl: data.authorization_url,
      accessCode: data.access_code,
      reference,
    };
  },
);

/**
 * Record a verified gift exactly once. The gift document id IS the
 * Paystack reference, and the read-check-write runs in a transaction,
 * so duplicate webhooks/retries can never double-record. Also writes
 * the matching approved ledger entry and returns the receipt number.
 */
export async function recordVerifiedGift(
  incoming: IncomingGift,
): Promise<{receiptNumber: string; alreadyRecorded: boolean}> {
  const giftRef = churchRef(incoming.churchId)
    .collection("gifts")
    .doc(incoming.reference);
  const ledgerRef = churchRef(incoming.churchId)
    .collection("ledger")
    .doc(`gift_${incoming.reference}`);
  const pendingRef = churchRef(incoming.churchId)
    .collection("pendingGifts")
    .doc(incoming.reference);

  return db.runTransaction(async (tx) => {
    const existingSnap = await tx.get(giftRef);
    const existing = existingSnap.exists
      ? {
          reference: incoming.reference,
          churchId: existingSnap.data()?.churchId as string,
          memberId: existingSnap.data()?.memberId as string,
          fundId: existingSnap.data()?.fundId as string,
          amountKobo: existingSnap.data()?.amountKobo as number,
        }
      : null;
    const decision = giftRecordingDecision(existing, incoming);
    if (decision.action === "reject") {
      throw new HttpsError("failed-precondition", decision.reason);
    }
    if (decision.action === "alreadyRecorded") {
      return {
        receiptNumber: existingSnap.data()?.receiptNumber as string,
        alreadyRecorded: true,
      };
    }

    const receiptNumber = `RCPT-${incoming.reference.slice(-10).toUpperCase()}`;
    tx.set(giftRef, {
      ...incoming,
      channel: "paystack",
      receiptNumber,
      status: "completed",
      createdAt: Timestamp.now(),
    });
    tx.set(ledgerRef, {
      churchId: incoming.churchId,
      fundId: incoming.fundId,
      type: "gift",
      amountKobo: incoming.amountKobo,
      description: `Paystack gift ${receiptNumber}`,
      receiptPhotoUrl: null,
      enteredBy: "system:paystack",
      approvedBy: "system:paystack",
      status: "approved",
      correctsEntryId: null,
      giftReference: incoming.reference,
      createdAt: Timestamp.now(),
    });
    tx.set(
      pendingRef,
      {status: "completed", receiptNumber},
      {merge: true},
    );
    return {receiptNumber, alreadyRecorded: false};
  });
}

/**
 * Paystack webhook. Verifies the HMAC signature over the raw body,
 * then re-verifies the transaction with Paystack server-side before
 * recording anything: the webhook payload alone is never trusted.
 * Configure this function's URL in the Paystack dashboard.
 */
export const paystackWebhook = onRequest(
  {secrets: [paystackSecretKey]},
  async (req, res) => {
    const signature = req.get("x-paystack-signature");
    const rawBody = (req as unknown as {rawBody: Buffer}).rawBody;
    if (
      !rawBody ||
      !verifyPaystackSignature(rawBody, signature, paystackSecretKey.value())
    ) {
      logger.warn("Paystack webhook rejected: bad signature");
      res.status(401).send("Invalid signature");
      return;
    }

    const event = req.body as {
      event?: string;
      data?: {reference?: string};
    };
    if (event.event !== "charge.success" || !event.data?.reference) {
      res.status(200).send("Ignored");
      return;
    }
    const reference = event.data.reference;

    try {
      const transaction = await paystackRequest<PaystackTransaction>(
        `/transaction/verify/${encodeURIComponent(reference)}`,
        paystackSecretKey.value(),
      );
      if (transaction.status !== "success") {
        res.status(200).send("Not successful");
        return;
      }
      const metadata = transaction.metadata ?? {};
      const incoming: IncomingGift = {
        reference,
        churchId: metadata.churchId ?? "",
        memberId: metadata.memberId ?? "",
        fundId: metadata.fundId ?? "",
        amountKobo: transaction.amount,
      };
      if (!incoming.churchId || !incoming.memberId || !incoming.fundId) {
        logger.error("Verified transaction missing Hub metadata", {reference});
        res.status(200).send("Missing metadata");
        return;
      }
      const result = await recordVerifiedGift(incoming);
      if (!result.alreadyRecorded) {
        await writeAuditLog(incoming.churchId, {
          actorUid: "system:paystack",
          action: "gift.recorded",
          targetUid: incoming.memberId,
          summary: `Gift ${result.receiptNumber} recorded for fund ${incoming.fundId}.`,
        });
      }
      res.status(200).send("OK");
    } catch (error) {
      logger.error("Paystack webhook processing failed", {reference, error});
      // Non-200 makes Paystack retry; recording is idempotent.
      res.status(500).send("Processing failed");
    }
  },
);
