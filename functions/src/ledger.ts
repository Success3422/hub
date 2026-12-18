import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {onCall, HttpsError} from "firebase-functions/v2/https";

import {
  ledgerBalances,
  validateCorrection,
  validateExpenseApproval,
} from "./logic";
import {
  churchRef,
  db,
  requireRole,
  requireString,
  requireUid,
  writeAuditLog,
} from "./shared";
import {FINANCE_ROLES} from "./types";

function requirePositiveKobo(value: unknown): number {
  if (!Number.isInteger(value) || (value as number) <= 0) {
    throw new HttpsError(
      "invalid-argument",
      "amountKobo must be a positive integer.",
    );
  }
  return value as number;
}

/** Treasurer records a cash gift; recorded once, receipt issued. */
export const recordCashGift = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  const memberId = requireString(request.data?.memberId, "memberId");
  const fundId = requireString(request.data?.fundId, "fundId");
  const amountKobo = requirePositiveKobo(request.data?.amountKobo);
  await requireRole(churchId, uid, FINANCE_ROLES);

  const giftRef = churchRef(churchId).collection("gifts").doc();
  const receiptNumber = `RCPT-CASH-${giftRef.id.slice(0, 8).toUpperCase()}`;
  const batch = db.batch();
  batch.set(giftRef, {
    churchId,
    memberId,
    fundId,
    amountKobo,
    channel: "cash",
    reference: `cash_${giftRef.id}`,
    receiptNumber,
    status: "completed",
    recordedBy: uid,
    createdAt: FieldValue.serverTimestamp(),
  });
  batch.set(churchRef(churchId).collection("ledger").doc(), {
    churchId,
    fundId,
    type: "cashGift",
    amountKobo,
    description: `Cash gift ${receiptNumber}`,
    receiptPhotoUrl: null,
    enteredBy: uid,
    approvedBy: uid,
    status: "approved",
    correctsEntryId: null,
    giftReference: `cash_${giftRef.id}`,
    createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return {giftId: giftRef.id, receiptNumber};
});

/** Enter an expense for second-person approval. */
export const createExpense = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  const fundId = requireString(request.data?.fundId, "fundId");
  const description = requireString(request.data?.description, "description");
  const amountKobo = requirePositiveKobo(request.data?.amountKobo);
  const receiptPhotoUrl =
    typeof request.data?.receiptPhotoUrl === "string"
      ? request.data.receiptPhotoUrl
      : null;
  await requireRole(churchId, uid, FINANCE_ROLES);

  const ref = churchRef(churchId).collection("expenses").doc();
  await ref.set({
    churchId,
    fundId,
    amountKobo,
    description,
    receiptPhotoUrl,
    enteredBy: uid,
    status: "pending",
    approvedBy: null,
    ledgerEntryId: null,
    createdAt: FieldValue.serverTimestamp(),
  });
  return {expenseId: ref.id, status: "pending"};
});

/**
 * Approve/reject an expense. The approver must be a second authorised
 * person (never who entered it). Approval writes the immutable ledger
 * entry (money out, negative) in the same transaction.
 */
export const decideExpense = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  const expenseId = requireString(request.data?.expenseId, "expenseId");
  const approve = request.data?.approve === true;
  await requireRole(churchId, uid, FINANCE_ROLES);

  const expenseRef = churchRef(churchId).collection("expenses").doc(expenseId);
  const ledgerRef = churchRef(churchId).collection("ledger").doc();

  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(expenseRef);
    if (!snap.exists) {
      throw new HttpsError("not-found", "Expense not found.");
    }
    const expense = snap.data() ?? {};
    const check = validateExpenseApproval(
      {
        enteredBy: expense.enteredBy as string,
        status: expense.status as "pending" | "approved" | "rejected",
        amountKobo: expense.amountKobo as number,
      },
      uid,
    );
    if (!check.ok) {
      throw new HttpsError("failed-precondition", check.reason);
    }
    if (!approve) {
      tx.update(expenseRef, {
        status: "rejected",
        approvedBy: uid,
        decidedAt: FieldValue.serverTimestamp(),
      });
      return {status: "rejected", ledgerEntryId: null};
    }
    tx.set(ledgerRef, {
      churchId,
      fundId: expense.fundId,
      type: "expense",
      amountKobo: -(expense.amountKobo as number),
      description: expense.description,
      receiptPhotoUrl: expense.receiptPhotoUrl ?? null,
      enteredBy: expense.enteredBy,
      approvedBy: uid,
      status: "approved",
      correctsEntryId: null,
      giftReference: null,
      createdAt: Timestamp.now(),
    });
    tx.update(expenseRef, {
      status: "approved",
      approvedBy: uid,
      ledgerEntryId: ledgerRef.id,
      decidedAt: FieldValue.serverTimestamp(),
    });
    return {status: "approved", ledgerEntryId: ledgerRef.id};
  });

  await writeAuditLog(churchId, {
    actorUid: uid,
    action: `expense.${result.status}`,
    summary: `Expense ${expenseId} ${result.status}.`,
  });
  return result;
});

/**
 * Correct an approved ledger entry. The original is never edited or
 * deleted; a new entry exactly reversing it is created instead.
 */
export const createCorrectionEntry = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  const entryId = requireString(request.data?.entryId, "entryId");
  const reason = requireString(request.data?.reason, "reason");
  await requireRole(churchId, uid, FINANCE_ROLES);

  const originalRef = churchRef(churchId).collection("ledger").doc(entryId);
  const snap = await originalRef.get();
  if (!snap.exists) {
    throw new HttpsError("not-found", "Ledger entry not found.");
  }
  const original = snap.data() ?? {};
  const check = validateCorrection(
    {
      id: entryId,
      fundId: original.fundId as string,
      amountKobo: original.amountKobo as number,
      status: "approved",
      correctsEntryId: (original.correctsEntryId as string | null) ?? null,
    },
    {
      fundId: original.fundId as string,
      amountKobo: -(original.amountKobo as number),
    },
  );
  if (!check.ok) {
    throw new HttpsError("failed-precondition", check.reason);
  }
  const ref = churchRef(churchId).collection("ledger").doc();
  await ref.set({
    churchId,
    fundId: original.fundId,
    type: "correction",
    amountKobo: check.amountKobo,
    description: `Correction of ${entryId}: ${reason}`,
    receiptPhotoUrl: null,
    enteredBy: uid,
    approvedBy: uid,
    status: "approved",
    correctsEntryId: entryId,
    giftReference: original.giftReference ?? null,
    createdAt: FieldValue.serverTimestamp(),
  });
  await writeAuditLog(churchId, {
    actorUid: uid,
    action: "ledger.corrected",
    summary: `Ledger entry ${entryId} corrected: ${reason}`,
  });
  return {correctionEntryId: ref.id};
});

/**
 * Monthly report per fund: money in, money out, net, and running
 * balance, aggregated from approved ledger entries.
 */
export const monthlyReport = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  const year = request.data?.year;
  const month = request.data?.month; // 1-12
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    throw new HttpsError("invalid-argument", "year and month (1-12) required.");
  }
  await requireRole(churchId, uid, FINANCE_ROLES);

  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 1));
  const [monthSnap, allSnap, fundsSnap] = await Promise.all([
    churchRef(churchId)
      .collection("ledger")
      .where("createdAt", ">=", Timestamp.fromDate(start))
      .where("createdAt", "<", Timestamp.fromDate(end))
      .get(),
    churchRef(churchId).collection("ledger").get(),
    churchRef(churchId).collection("funds").get(),
  ]);

  const fundNames = new Map(
    fundsSnap.docs.map((doc) => [doc.id, doc.data().name as string]),
  );
  const balances = ledgerBalances(
    allSnap.docs.map((doc) => ({
      fundId: doc.data().fundId as string,
      amountKobo: doc.data().amountKobo as number,
      status: "approved" as const,
      correctsEntryId:
        (doc.data().correctsEntryId as string | null) ?? null,
    })),
  );

  const perFund = new Map<
    string,
    {fundId: string; fundName: string; inKobo: number; outKobo: number}
  >();
  for (const doc of monthSnap.docs) {
    const data = doc.data();
    const fundId = data.fundId as string;
    const amount = data.amountKobo as number;
    const row = perFund.get(fundId) ?? {
      fundId,
      fundName: fundNames.get(fundId) ?? fundId,
      inKobo: 0,
      outKobo: 0,
    };
    if (amount >= 0) row.inKobo += amount;
    else row.outKobo += -amount;
    perFund.set(fundId, row);
  }

  return {
    churchId,
    year,
    month,
    funds: [...perFund.values()].map((row) => ({
      ...row,
      netKobo: row.inKobo - row.outKobo,
      balanceKobo: balances[row.fundId] ?? 0,
    })),
  };
});
