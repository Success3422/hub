"use strict";
/**
 * Hub API server for Render's free tier.
 *
 * Why this exists: Firebase Spark (free, no card) cannot deploy Cloud
 * Functions, but the Paystack webhook needs a public HTTPS endpoint.
 * This small server is that endpoint. Everything else stays in
 * functions/ (run in the emulator for development/demo).
 *
 * Env vars (set on Render, never committed):
 *   PAYSTACK_SECRET_KEY          Paystack test secret key (sk_test_...)
 *   GOOGLE_APPLICATION_CREDENTIALS_JSON
 *                                Firebase service-account JSON, as one
 *                                string. Without it the server still
 *                                boots and /healthz passes; the webhook
 *                                returns 503 until it is configured.
 *   JOB_SECRET                   Guards POST /jobs/streak-breaks
 *                                (x-job-secret header). Without it
 *                                the job endpoint returns 503.
 *   PORT                         Provided by Render.
 *
 * Jobs: POST /jobs/streak-breaks runs the Monday streak-broken
 * sweep in production (the Cloud Function version only runs in the
 * emulator on Spark). Pinged Mondays 07:00 Africa/Lagos; see
 * docs/engagement.md.
 */
const http = require("http");
const {verifyPaystackSignature, giftRecordingDecision} = require("./logic");
const {verifyJobSecret, weekKeyForMs, streakBreakAlertsForMember} =
  require("./streaks");
const {createRestHandler} = require("./rest");

const PAYSTACK_API = "https://api.paystack.co";
const secretKey = process.env.PAYSTACK_SECRET_KEY || "";
const jobSecret = process.env.JOB_SECRET || "";

let db = null;
let adminApp = null;
let firestoreError = null;
try {
  const raw = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  if (raw) {
    const admin = require("firebase-admin");
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert(JSON.parse(raw)),
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET || undefined,
      });
    }
    adminApp = admin;
    db = admin.firestore();
  }
} catch (error) {
  firestoreError = error.message;
  console.error("Firestore init failed:", error.message);
}

/** Record a verified gift exactly once (same scheme as functions/). */
async function recordVerifiedGift(incoming) {
  const {Timestamp} = require("firebase-admin/firestore");
  const churchRef = db.collection("churches").doc(incoming.churchId);
  const giftRef = churchRef.collection("gifts").doc(incoming.reference);
  const ledgerRef = churchRef
    .collection("ledger")
    .doc(`gift_${incoming.reference}`);
  const pendingRef = churchRef
    .collection("pendingGifts")
    .doc(incoming.reference);

  return db.runTransaction(async (tx) => {
    const existingSnap = await tx.get(giftRef);
    const existing = existingSnap.exists
      ? {
          reference: incoming.reference,
          churchId: existingSnap.data().churchId,
          memberId: existingSnap.data().memberId,
          fundId: existingSnap.data().fundId,
          amountKobo: existingSnap.data().amountKobo,
        }
      : null;
    const decision = giftRecordingDecision(existing, incoming);
    if (decision.action === "reject") {
      const error = new Error(decision.reason);
      error.code = "gift-rejected";
      throw error;
    }
    if (decision.action === "alreadyRecorded") {
      return {
        receiptNumber: existingSnap.data().receiptNumber,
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
    tx.set(pendingRef, {status: "completed", receiptNumber}, {merge: true});
    return {receiptNumber, alreadyRecorded: false};
  });
}

async function handleWebhook(req, res, rawBody) {
  // Signature first, always, when a secret is configured.
  if (secretKey) {
    const signature = req.headers["x-paystack-signature"];
    if (!verifyPaystackSignature(rawBody, signature, secretKey)) {
      return send(res, 401, "Invalid signature");
    }
  }
  if (!secretKey || !db) {
    return send(
      res,
      503,
      "Webhook not configured: set PAYSTACK_SECRET_KEY and " +
        "GOOGLE_APPLICATION_CREDENTIALS_JSON on Render." +
        (firestoreError ? ` Firestore init error: ${firestoreError}` : ""),
    );
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return send(res, 400, "Invalid JSON");
  }
  if (event.event !== "charge.success" || !event.data?.reference) {
    return send(res, 200, "Ignored");
  }
  const reference = event.data.reference;

  try {
    // Never trust the payload alone: re-verify with Paystack.
    const verifyRes = await fetch(
      `${PAYSTACK_API}/transaction/verify/${encodeURIComponent(reference)}`,
      {headers: {Authorization: `Bearer ${secretKey}`}},
    );
    const json = await verifyRes.json();
    if (!verifyRes.ok || !json.status) {
      return send(res, 500, "Verification failed");
    }
    const transaction = json.data;
    if (transaction.status !== "success") {
      return send(res, 200, "Not successful");
    }
    const metadata = transaction.metadata ?? {};
    const incoming = {
      reference,
      churchId: metadata.churchId ?? "",
      memberId: metadata.memberId ?? "",
      fundId: metadata.fundId ?? "",
      amountKobo: transaction.amount,
    };
    if (!incoming.churchId || !incoming.memberId || !incoming.fundId) {
      console.error("Verified transaction missing Hub metadata", reference);
      return send(res, 200, "Missing metadata");
    }
    const result = await recordVerifiedGift(incoming);
    console.log(
      `Gift ${result.receiptNumber} ${
        result.alreadyRecorded ? "already recorded" : "recorded"
      }`,
    );
    return send(res, 200, "OK");
  } catch (error) {
    console.error("Webhook processing failed", reference, error.message);
    // Non-200 makes Paystack retry; recording is idempotent.
    return send(res, 500, "Processing failed");
  }
}

/**
 * Streak-broken sweep for one church. Mirrors
 * runStreakBreakCheckForChurch in functions/src/engagement.ts:
 * approved members only, attendance weeks from counted services that
 * have started (service start decides the week), giving weeks from
 * completed gifts, deterministic alert doc ids created with create()
 * so re-runs (or the emulator sweep) never double-alert.
 * Returns {created, skipped} where skipped counts alerts that
 * already existed.
 */
async function runStreakBreakSweepForChurch(churchId, nowMs) {
  const {FieldValue, Timestamp} = require("firebase-admin/firestore");
  const toMs = (value) =>
    value instanceof Timestamp ? value.toMillis() : null;
  const churchRef = db.collection("churches").doc(churchId);

  const [servicesSnap, attendanceSnap, giftsSnap, membersSnap] =
    await Promise.all([
      churchRef.collection("services").get(),
      churchRef.collection("attendance").get(),
      churchRef.collection("gifts").where("status", "==", "completed").get(),
      churchRef.collection("members").where("status", "==", "approved").get(),
    ]);

  const services = new Map();
  for (const doc of servicesSnap.docs) {
    const data = doc.data();
    services.set(doc.id, {
      startsAtMs: toMs(data.startsAt) ?? 0,
      counted: data.countsTowardFollowUp !== false,
    });
  }

  const attendanceWeeks = new Map();
  for (const doc of attendanceSnap.docs) {
    const data = doc.data();
    const service = services.get(data.serviceId);
    if (!service || !service.counted || service.startsAtMs > nowMs) continue;
    if (!attendanceWeeks.has(data.memberId)) {
      attendanceWeeks.set(data.memberId, new Set());
    }
    attendanceWeeks.get(data.memberId).add(weekKeyForMs(service.startsAtMs));
  }

  const givingWeeks = new Map();
  for (const doc of giftsSnap.docs) {
    const data = doc.data();
    const createdAtMs = toMs(data.createdAt);
    if (createdAtMs === null) continue;
    if (!givingWeeks.has(data.memberId)) {
      givingWeeks.set(data.memberId, new Set());
    }
    givingWeeks.get(data.memberId).add(weekKeyForMs(createdAtMs));
  }

  let created = 0;
  let skipped = 0;
  for (const memberDoc of membersSnap.docs) {
    const memberId = memberDoc.id;
    const alerts = streakBreakAlertsForMember(
      memberId,
      attendanceWeeks.get(memberId) ?? [],
      givingWeeks.get(memberId) ?? [],
      nowMs,
    );
    for (const alert of alerts) {
      const ref = churchRef.collection("memberAlerts").doc(alert.docId);
      try {
        await ref.create({
          churchId,
          memberId,
          type: "streakBroken",
          streakKind: alert.streakKind,
          previousStreak: alert.previousStreak,
          missedWeek: alert.missedWeek,
          title: alert.title,
          body: alert.body,
          status: "unread",
          pushSent: false,
          createdAt: FieldValue.serverTimestamp(),
          readAt: null,
        });
        created++;
      } catch (error) {
        // Already alerted for this missed week; dedupe working.
        if (error.code === 6) {
          skipped++;
          continue;
        }
        throw error;
      }
    }
  }
  return {created, skipped};
}

/** Sweep every verified church. One church failing does not stop others. */
async function handleStreakBreakJob(req, res) {
  if (!jobSecret) {
    return send(res, 503, "Job not configured: set JOB_SECRET on Render.");
  }
  if (!verifyJobSecret(req.headers["x-job-secret"], jobSecret)) {
    return send(res, 401, "Invalid job secret");
  }
  if (!db) {
    return send(
      res,
      503,
      "Firestore not configured: set " +
        "GOOGLE_APPLICATION_CREDENTIALS_JSON on Render." +
        (firestoreError ? ` Firestore init error: ${firestoreError}` : ""),
    );
  }
  const nowMs = Date.now();
  const churchesSnap = await db
    .collection("churches")
    .where("verified", "==", true)
    .get();
  let created = 0;
  let skipped = 0;
  let failed = 0;
  for (const church of churchesSnap.docs) {
    try {
      const result = await runStreakBreakSweepForChurch(church.id, nowMs);
      created += result.created;
      skipped += result.skipped;
    } catch (error) {
      failed++;
      console.error("Streak-break sweep failed", church.id, error.message);
    }
  }
  console.log(
    `Streak-break sweep: ${churchesSnap.size} churches, ` +
      `${created} created, ${skipped} skipped, ${failed} failed`,
  );
  res.writeHead(failed > 0 ? 500 : 200, {
    "Content-Type": "application/json",
  });
  return res.end(
    JSON.stringify({churches: churchesSnap.size, created, skipped, failed}),
  );
}

function send(res, status, body) {
  res.writeHead(status, {"Content-Type": "text/plain"});
  res.end(body);
}

const restHandler = createRestHandler({
  getAdmin: () => adminApp,
  getDb: () => db,
  paystackSecret: secretKey,
});

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/healthz") {
    res.writeHead(200, {"Content-Type": "application/json"});
    return res.end(
      JSON.stringify({
        ok: true,
        service: "hub-api",
        paystackConfigured: Boolean(secretKey),
        firestoreConfigured: Boolean(db),
        emailOtpConfigured: Boolean(
          process.env.RESEND_API_KEY ||
          (process.env.SMTP_HOST && process.env.SMTP_USER &&
            process.env.SMTP_PASS)),
      }),
    );
  }
  if (req.method === "POST" && req.url === "/paystack/webhook") {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () =>
      handleWebhook(req, res, Buffer.concat(chunks)).catch((error) => {
        console.error(error);
        send(res, 500, "Processing failed");
      }),
    );
    return;
  }
  if (req.method === "POST" && req.url === "/jobs/streak-breaks") {
    req.resume(); // drain any body; the job takes no input
    handleStreakBreakJob(req, res).catch((error) => {
      console.error(error);
      send(res, 500, "Job failed");
    });
    return;
  }
  // Everything else is the REST API (see rest.js). Webhook, job and
  // healthz above keep their exact existing behaviour.
  restHandler(req, res).catch((error) => {
    console.error(error);
    if (!res.headersSent) {
      res.writeHead(500, {"Content-Type": "application/json"});
      res.end(JSON.stringify({message: "Something went wrong. Try again"}));
    }
  });
});


if (require.main === module) {
  const port = process.env.PORT || 3000;
  server.listen(port, () => console.log(`hub-api listening on ${port}`));
}

module.exports = {server, recordVerifiedGift};
