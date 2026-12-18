#!/usr/bin/env node
/**
 * Seed (or reset) the Hub demo church in the `demo/` namespace.
 *
 * Made-up data only: sample church, members, services, attendance,
 * gifts, funds, announcements and streak alerts, same shape as real
 * churches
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

// Services are anchored to real Sundays 09:00 Africa/Lagos (UTC+1, no
// daylight saving) so streaks/recap behave the same whenever the seed
// runs: the six most recent Sundays before today, plus next Sunday.
const lagosNow = new Date(now.getTime() + 60 * 60 * 1000);
const lagosTodayUtc = Date.UTC(
  lagosNow.getUTCFullYear(), lagosNow.getUTCMonth(), lagosNow.getUTCDate());
const daysSinceSunday = new Date(lagosTodayUtc).getUTCDay(); // 0 = Sunday
const lastSundayUtc = lagosTodayUtc -
  (daysSinceSunday === 0 ? 7 : daysSinceSunday) * 24 * 60 * 60 * 1000;
const sundayAt = (weeksFromLast, hour = 9, minute = 0) =>
  Timestamp.fromMillis(
    lastSundayUtc + weeksFromLast * 7 * 24 * 60 * 60 * 1000 +
    (hour - 1) * 60 * 60 * 1000 + minute * 60 * 1000);
const weekKeyOf = (timestamp) => {
  // Monday (YYYY-MM-DD, Lagos) of the week containing the timestamp.
  const lagos = new Date(timestamp.toMillis() + 60 * 60 * 1000);
  const monday = Date.UTC(
    lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate()) -
    ((lagos.getUTCDay() + 6) % 7) * 24 * 60 * 60 * 1000;
  return new Date(monday).toISOString().slice(0, 10);
};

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
    // Adaeze: 4-week attendance + giving streaks, early bird.
    ["demo-member", "Adaeze Okafor", "member", "approved", ["Choir"]],
    ["demo-admin", "Pastor Emmanuel Adeyemi", "churchAdmin", "approved", []],
    ["demo-treasurer", "Funke Balogun", "treasurer", "approved", []],
    ["demo-usher", "Tunde Osei", "usher", "approved", ["Ushering"]],
    ["demo-leader", "Grace Nwosu", "groupLeader", "approved", ["Youth"]],
    ["m6", "Chidi Eze", "member", "approved", []],
    ["m7", "Blessing Musa", "member", "approved", ["Choir"]],
    ["m8", "Segun Alabi", "member", "approved", []], // missed 2 -> follow-up
    ["m9", "Halima Yusuf", "member", "approved", []], // missed 3 -> follow-up
    ["m10", "Peter Obi", "member", "approved", []], // streak just broken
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

  // Six past Sundays (s1 oldest, s6 most recent), a midweek study
  // last Wednesday, and next Sunday still to come.
  const topics = [
    "Faith that moves", "The good shepherd", "Generous hearts",
    "Every member seen", "The cheerful giver", "Faithful in little",
  ];
  const services = topics.map((topic, i) => [
    `s${i + 1}`, "Sunday Service", sundayAt(i - 5), topic, true,
  ]);
  services.push(
    ["s7", "Midweek Bible Study", sundayAt(0, 18, 30), "Psalm 23", false],
    ["s8", "Sunday Service", sundayAt(1), "New mercies", true],
  );
  // Midweek is the Wednesday after the most recent Sunday.
  services[6][2] = Timestamp.fromMillis(
    services[6][2].toMillis() + 3 * 24 * 60 * 60 * 1000);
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
  const serviceStart = Object.fromEntries(
    services.map(([id, , startsAt]) => [id, startsAt]));

  // Attendance by Sunday index (0 = six Sundays ago, 5 = last Sunday).
  // Segun missed the last 2 and Halima the last 3 (follow-ups);
  // Peter attended 3 straight then missed last Sunday, so his
  // attendance streak just broke. markedAt offsets feed early bird:
  // Adaeze always checks in before the start, Chidi always late.
  const attendedSundays = {
    "demo-member": [2, 3, 4, 5],
    "demo-admin": [0, 1, 2, 3, 4, 5],
    "demo-treasurer": [1, 2, 3, 4, 5],
    "demo-usher": [0, 1, 2, 3, 4, 5],
    "demo-leader": [0, 2, 3, 4, 5],
    "m6": [2, 3, 4, 5],
    "m7": [0, 1, 3, 4, 5],
    "m8": [0, 1, 2, 3],
    "m9": [0, 1, 2],
    "m10": [2, 3, 4],
  };
  const checkInOffsetMinutes = {
    "demo-member": -15,
    "demo-usher": -20,
    "m6": 25,
  };
  let attendanceCount = 0;
  const markPresent = (serviceId, memberId) => {
    const offset = (checkInOffsetMinutes[memberId] ?? 5) * 60 * 1000;
    batch.set(
      churchRef.collection("attendance").doc(`${serviceId}_${memberId}`),
      {
        churchId: CHURCH_ID,
        serviceId,
        memberId,
        method: "qr",
        markedBy: memberId,
        markedAt: Timestamp.fromMillis(
          serviceStart[serviceId].toMillis() + offset),
      },
    );
    attendanceCount++;
  };
  for (const [memberId, sundays] of Object.entries(attendedSundays)) {
    for (const i of sundays) markPresent(`s${i + 1}`, memberId);
  }
  for (const memberId of ["demo-member", "demo-admin", "demo-leader", "m7"]) {
    markPresent("s7", memberId); // midweek, does not count for streaks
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

  // Gifts on Sundays (index as above) so giving streaks line up with
  // attendance: Adaeze gave the last 4 Sundays and again this week,
  // Peter gave 3 straight then missed last Sunday (broken streak).
  const giftPlan = [
    // [memberId, fundId, naira, sundayIndex | "thisWeek" | "midweek"]
    ["demo-member", "f1", 2000, 2],
    ["demo-member", "f1", 2000, 3],
    ["demo-member", "f1", 2000, 4],
    ["demo-member", "f1", 2000, 5],
    ["demo-member", "f2", 1000, "thisWeek"],
    ["demo-admin", "f3", 10000, 3],
    ["demo-admin", "f3", 10000, 5],
    ["demo-treasurer", "f1", 3500, 4],
    ["demo-treasurer", "f1", 3500, 5],
    ["demo-leader", "f2", 300, "midweek"],
    ["demo-leader", "f2", 500, 5],
    ["m6", "f2", 500, 3],
    ["m6", "f2", 500, 4],
    ["m6", "f2", 500, 5],
    ["m7", "f2", 1000, 4],
    ["m7", "f3", 5000, 5],
    ["m8", "f2", 500, 1],
    ["m9", "f2", 500, 1],
    ["m10", "f2", 1000, 2],
    ["m10", "f2", 1000, 3],
    ["m10", "f2", 1000, 4],
  ];
  const gifts = giftPlan.map(([memberId, fundId, naira, when], i) => {
    const at = when === "thisWeek"
      ? daysAgo(1)
      : when === "midweek"
        ? serviceStart.s7
        : sundayAt(when - 5, 10);
    return [`g${i + 1}`, memberId, fundId, naira, at];
  });
  for (const [id, memberId, fundId, naira, at] of gifts) {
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
      createdAt: at,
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
      createdAt: at,
    });
  }

  // Peter's streak-broken alerts, exactly as checkStreakBreaksNow
  // would write them (same deterministic ids), so the demo dashboard
  // has an alert to show.
  const missedWeek = weekKeyOf(serviceStart.s6);
  for (const kind of ["attendance", "giving"]) {
    batch.set(
      churchRef.collection("memberAlerts")
        .doc(`streakBroken_m10_${kind}_${missedWeek}`),
      {
        churchId: CHURCH_ID,
        memberId: "m10",
        type: "streakBroken",
        streakKind: kind,
        previousStreak: 3,
        missedWeek,
        title: "Your streak has been broken",
        body: kind === "attendance"
          ? "You missed church last week, ending a 3-week " +
            "attendance streak. Start a new one this Sunday."
          : "You did not give last week, ending a 3-week giving " +
            "streak. Start a new one this week.",
        status: "unread",
        pushSent: false,
        createdAt: daysAgo(1),
        readAt: null,
      },
    );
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
    `${services.length} services, ${attendanceCount} attendance, ` +
    `${gifts.length} gifts, ${announcements.length} announcements, ` +
    `2 streak alerts.`,
  );
}

seed().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
