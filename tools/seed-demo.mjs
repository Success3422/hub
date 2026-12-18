#!/usr/bin/env node
/**
 * Seed (or reset) the Hub demo church in the `demo/` namespace.
 *
 * Made-up data only: sample church, members, services, attendance,
 * gifts, funds and announcements, same shape as real churches
 * (docs/data-model.md) but fully separate and resettable.
 *
 * Run against the emulator (recommended):
 *   firebase emulators:start --only firestore,auth
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-hub \
 *     node tools/seed-demo.mjs --reset
 *
 * Run against a real project (needs Admin credentials):
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json \
 *   GCLOUD_PROJECT=<your-project-id> node tools/seed-demo.mjs --reset
 *
 * Requires firebase-admin: run from functions/ after `npm install`,
 * e.g. `node ../tools/seed-demo.mjs --reset`, or `npm i firebase-admin`
 * at the repo root. Never commit a service-account key.
 */
import {initializeApp, applicationDefault} from "firebase-admin/app";
import {getFirestore, Timestamp} from "firebase-admin/firestore";

const reset = process.argv.includes("--reset");
const projectId = process.env.GCLOUD_PROJECT || "demo-hub";

initializeApp({
  credential: process.env.FIRESTORE_EMULATOR_HOST
    ? undefined
    : applicationDefault(),
  projectId,
});
const db = getFirestore();

const CHURCH_ID = "demo-church";
const churchRef = db.collection("demo").doc(CHURCH_ID);

const now = new Date();
const daysAgo = (days, hour = 9) => {
  const d = new Date(now);
  d.setDate(d.getDate() - days);
  d.setHours(hour, 0, 0, 0);
  return Timestamp.fromDate(d);
};
const hoursFromNow = (hours) =>
  Timestamp.fromMillis(now.getTime() + hours * 60 * 60 * 1000);

async function seed() {
  if (reset) {
    await db.recursiveDelete(churchRef);
    console.log(`Reset demo namespace demo/${CHURCH_ID}`);
  }

  const batch = db.batch();
  batch.set(churchRef, {
    name: "Grace Community Church (Demo)",
    city: "Lagos",
    verified: true,
    verificationStatus: "verified",
    paystackSubaccountCode: "ACCT_demo_test_only",
    followUpMissThreshold: 2,
    location: null, // demo skips the location check
    locationRadiusMeters: 300,
    createdBy: "demo-admin",
    createdAt: daysAgo(180),
  });

  const members = [
    ["demo-member", "Adaeze Okafor", "member", "approved", ["Choir"]],
    ["demo-admin", "Pastor Emmanuel Adeyemi", "churchAdmin", "approved", []],
    ["demo-treasurer", "Funke Balogun", "treasurer", "approved", []],
    ["demo-usher", "Tunde Osei", "usher", "approved", ["Ushering"]],
    ["demo-leader", "Grace Nwosu", "groupLeader", "approved", ["Youth"]],
    ["m6", "Chidi Eze", "member", "approved", []],
    ["m7", "Blessing Musa", "member", "approved", ["Choir"]],
    ["m8", "Segun Alabi", "member", "approved", []], // missed 2 -> follow-up
    ["m9", "Halima Yusuf", "member", "approved", []], // missed 3 -> follow-up
    ["m10", "Peter Obi", "member", "approved", []], // missed 1
    ["m11", "Ruth Adebayo", "member", "pending", []],
    ["m12", "John Mensah", "member", "pending", []],
  ];
  for (const [id, name, role, status, departments] of members) {
    batch.set(churchRef.collection("members").doc(id), {
      churchId: CHURCH_ID,
      name,
      phone: "+234 800 000 0000",
      email: `${id}@example.com`,
      status,
      departments,
      baptised: true,
      joinedAt: daysAgo(180),
    });
    batch.set(churchRef.collection("roles").doc(id), {
      role,
      grantedBy: "demo-admin",
      grantedAt: daysAgo(180),
    });
  }

  const services = [
    ["s1", "Sunday Service", daysAgo(21), "Faith that moves", true],
    ["s2", "Sunday Service", daysAgo(14), "The good shepherd", true],
    ["s3", "Sunday Service", daysAgo(7), "Generous hearts", true],
    ["s4", "Midweek Bible Study", daysAgo(3, 18), "Psalm 23", false],
    ["s5", "Sunday Service", hoursFromNow(2), "Every member seen", true],
  ];
  for (const [id, title, startsAt, topic, counts] of services) {
    batch.set(churchRef.collection("services").doc(id), {
      churchId: CHURCH_ID,
      title,
      startsAt,
      topic,
      preacher: "Pastor Emmanuel Adeyemi",
      ushersOnDuty: ["Tunde Osei", "Grace Nwosu"],
      countsTowardFollowUp: counts,
    });
  }

  const present = {
    s1: ["demo-member", "demo-admin", "demo-treasurer", "demo-usher",
      "demo-leader", "m6", "m7", "m8", "m10"],
    s2: ["demo-member", "demo-admin", "demo-treasurer", "demo-usher",
      "demo-leader", "m6", "m7", "m10"],
    s3: ["demo-member", "demo-admin", "demo-treasurer", "demo-usher",
      "demo-leader", "m6", "m7"],
    s4: ["demo-member", "demo-admin", "demo-leader", "m7"],
  };
  for (const [serviceId, memberIds] of Object.entries(present)) {
    for (const memberId of memberIds) {
      batch.set(
        churchRef.collection("attendance").doc(`${serviceId}_${memberId}`),
        {
          churchId: CHURCH_ID,
          serviceId,
          memberId,
          method: "qr",
          markedBy: memberId,
          markedAt: daysAgo(7),
        },
      );
    }
  }

  const funds = [
    ["f1", "Tithe", "tithe", null],
    ["f2", "Sunday Offering", "offering", null],
    ["f3", "Building Project", "project", 500000000],
  ];
  for (const [id, name, type, targetKobo] of funds) {
    batch.set(churchRef.collection("funds").doc(id), {
      churchId: CHURCH_ID,
      name,
      type,
      targetKobo,
    });
  }

  const gifts = [
    ["g1", "demo-member", "f1", 20000, 7],
    ["g2", "m6", "f2", 5000, 7],
    ["g3", "m7", "f3", 50000, 6],
    ["g4", "demo-treasurer", "f1", 35000, 7],
    ["g5", "demo-leader", "f2", 3000, 3],
    ["g6", "demo-admin", "f3", 100000, 2],
  ];
  for (const [id, memberId, fundId, naira, daysBack] of gifts) {
    const reference = `HUB-TEST-${id}`;
    batch.set(churchRef.collection("gifts").doc(reference), {
      churchId: CHURCH_ID,
      memberId,
      fundId,
      amountKobo: naira * 100,
      channel: "paystack",
      reference,
      receiptNumber: `RCPT-${id.toUpperCase()}`,
      status: "completed",
      createdAt: daysAgo(daysBack),
    });
    batch.set(churchRef.collection("ledger").doc(`gift_${reference}`), {
      churchId: CHURCH_ID,
      fundId,
      type: "gift",
      amountKobo: naira * 100,
      description: `Paystack gift RCPT-${id.toUpperCase()}`,
      receiptPhotoUrl: null,
      enteredBy: "system:paystack",
      approvedBy: "system:paystack",
      status: "approved",
      correctsEntryId: null,
      giftReference: reference,
      createdAt: daysAgo(daysBack),
    });
  }

  const announcements = [
    ["a1", "Building project: roof phase",
      "We are raising for the roof phase of the new hall.",
      "Project", true, false, "f3", 2],
    ["a2", "Choir rehearsal moves to Saturday",
      "From this week, choir rehearsal is Saturday 4pm in the main hall.",
      "Choir", false, false, null, 1],
    ["a3", "Midweek Bible study",
      "Wednesday 6:30pm. We continue in Psalm 23.",
      "Service", false, true, null, 4],
  ];
  for (const [id, title, body, category, pinned, urgent, fundId, daysBack]
    of announcements) {
    batch.set(churchRef.collection("announcements").doc(id), {
      churchId: CHURCH_ID,
      title,
      body,
      category,
      pinned,
      urgent,
      fundId,
      createdAt: daysAgo(daysBack),
    });
  }

  await batch.commit();
  console.log(
    `Seeded demo/${CHURCH_ID}: ${members.length} members, ` +
    `${services.length} services, ${gifts.length} gifts, ` +
    `${announcements.length} announcements.`,
  );
}

seed().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
