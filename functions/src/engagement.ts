import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {getMessaging} from "firebase-admin/messaging";
import {logger} from "firebase-functions";
import {onCall, HttpsError} from "firebase-functions/v2/https";
import {onSchedule} from "firebase-functions/v2/scheduler";

import {
  addWeeks,
  buildMonthlyRecap,
  computeStreak,
  ENGAGEMENT_TIME_ZONE,
  isInLagosMonth,
  lagosDate,
  weekKeyForMs,
  type StreakResult,
} from "./engagement-logic";
import {
  churchRef,
  db,
  requireApprovedMember,
  requireRole,
  requireString,
  requireUid,
} from "./shared";
import {FOLLOW_UP_ROLES} from "./types";

/**
 * Engagement mechanics for the member dashboard: weekly attendance
 * and giving streaks, a monthly recap with percentiles and badges,
 * and a streak-broken alert. Rules and exact response shapes are in
 * docs/engagement.md. Everything is own-data only: percentiles are
 * computed here so no member ever sees another member's giving.
 */

interface ServiceInfo {
  startsAtMs: number;
  counted: boolean;
}

function toMs(value: unknown): number | null {
  return value instanceof Timestamp ? value.toMillis() : null;
}

async function loadServices(
  churchId: string,
): Promise<Map<string, ServiceInfo>> {
  const snap = await churchRef(churchId).collection("services").get();
  const services = new Map<string, ServiceInfo>();
  for (const doc of snap.docs) {
    const data = doc.data();
    services.set(doc.id, {
      startsAtMs: toMs(data.startsAt) ?? 0,
      counted: data.countsTowardFollowUp !== false,
    });
  }
  return services;
}

/**
 * Week keys in which each member attended a counted service that has
 * already started. The service start decides the week, not when the
 * mark was synced.
 */
function attendanceWeeksByMember(
  attendanceDocs: Array<{memberId: string; serviceId: string}>,
  services: Map<string, ServiceInfo>,
  nowMs: number,
): Map<string, Set<string>> {
  const byMember = new Map<string, Set<string>>();
  for (const record of attendanceDocs) {
    const service = services.get(record.serviceId);
    if (!service || !service.counted || service.startsAtMs > nowMs) {
      continue;
    }
    if (!byMember.has(record.memberId)) {
      byMember.set(record.memberId, new Set());
    }
    byMember.get(record.memberId)?.add(weekKeyForMs(service.startsAtMs));
  }
  return byMember;
}

/** Week keys in which each member made a completed gift. */
function givingWeeksByMember(
  giftDocs: Array<{memberId: string; createdAtMs: number | null}>,
): Map<string, Set<string>> {
  const byMember = new Map<string, Set<string>>();
  for (const gift of giftDocs) {
    if (gift.createdAtMs === null) continue;
    if (!byMember.has(gift.memberId)) byMember.set(gift.memberId, new Set());
    byMember.get(gift.memberId)?.add(weekKeyForMs(gift.createdAtMs));
  }
  return byMember;
}

async function loadAttendance(churchId: string) {
  const snap = await churchRef(churchId).collection("attendance").get();
  return snap.docs.map((doc) => {
    const data = doc.data();
    return {
      memberId: data.memberId as string,
      serviceId: data.serviceId as string,
      markedAtMs: toMs(data.markedAt),
    };
  });
}

async function loadGifts(churchId: string) {
  const snap = await churchRef(churchId)
    .collection("gifts")
    .where("status", "==", "completed")
    .get();
  return snap.docs.map((doc) => {
    const data = doc.data();
    return {
      memberId: data.memberId as string,
      amountKobo: (data.amountKobo as number) ?? 0,
      createdAtMs: toMs(data.createdAt),
    };
  });
}

function streakPair(
  memberId: string,
  attendanceWeeks: Map<string, Set<string>>,
  givingWeeks: Map<string, Set<string>>,
  nowMs: number,
): {attendance: StreakResult; giving: StreakResult} {
  return {
    attendance: computeStreak(attendanceWeeks.get(memberId) ?? [], nowMs),
    giving: computeStreak(givingWeeks.get(memberId) ?? [], nowMs),
  };
}

/**
 * The signed-in member's own attendance and giving streaks for the
 * dashboard card. See docs/engagement.md for the response shape.
 */
export const getMyStreaks = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  await requireApprovedMember(churchId, uid);
  const nowMs = Date.now();

  const [services, attendanceSnap, giftsSnap] = await Promise.all([
    loadServices(churchId),
    churchRef(churchId)
      .collection("attendance")
      .where("memberId", "==", uid)
      .get(),
    churchRef(churchId)
      .collection("gifts")
      .where("memberId", "==", uid)
      .where("status", "==", "completed")
      .get(),
  ]);

  const attendanceWeeks = attendanceWeeksByMember(
    attendanceSnap.docs.map((doc) => ({
      memberId: uid,
      serviceId: doc.data().serviceId as string,
    })),
    services,
    nowMs,
  );
  const givingWeeks = givingWeeksByMember(
    giftsSnap.docs.map((doc) => ({
      memberId: uid,
      createdAtMs: toMs(doc.data().createdAt),
    })),
  );

  return {
    churchId,
    memberId: uid,
    timezone: ENGAGEMENT_TIME_ZONE,
    weekStartsOn: "Monday",
    ...streakPair(uid, attendanceWeeks, givingWeeks, nowMs),
    generatedAt: new Date(nowMs).toISOString(),
  };
});

/**
 * The signed-in member's monthly recap: services attended, gifts,
 * attendance/giving percentiles against approved members of the same
 * church, badges and ready-to-render lines. Defaults to the current
 * Lagos month. Other members' amounts are never returned.
 */
export const getMyMonthlyRecap = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  await requireApprovedMember(churchId, uid);
  const nowMs = Date.now();
  const today = lagosDate(nowMs);

  const year = request.data?.year ?? today.year;
  const month = request.data?.month ?? today.month;
  if (
    !Number.isInteger(year) || year < 2000 || year > 2100 ||
    !Number.isInteger(month) || month < 1 || month > 12
  ) {
    throw new HttpsError(
      "invalid-argument",
      "year must be 2000-2100 and month 1-12.",
    );
  }

  const [services, attendance, gifts, membersSnap] = await Promise.all([
    loadServices(churchId),
    loadAttendance(churchId),
    loadGifts(churchId),
    churchRef(churchId)
      .collection("members")
      .where("status", "==", "approved")
      .get(),
  ]);
  const approvedIds = membersSnap.docs.map((doc) => doc.id);

  // Counted services held in the month (future services excluded, so
  // a mid-month recap is not blocked by services still to come).
  let countedServicesHeld = 0;
  for (const service of services.values()) {
    if (
      service.counted &&
      service.startsAtMs <= nowMs &&
      isInLagosMonth(service.startsAtMs, year, month)
    ) {
      countedServicesHeld++;
    }
  }

  const attendedThisMonth = new Map<string, Set<string>>();
  const myAttendance: Array<{
    serviceId: string;
    startsAtMs: number;
    markedAtMs: number | null;
  }> = [];
  for (const record of attendance) {
    const service = services.get(record.serviceId);
    if (
      !service || !service.counted || service.startsAtMs > nowMs ||
      !isInLagosMonth(service.startsAtMs, year, month)
    ) {
      continue;
    }
    if (!attendedThisMonth.has(record.memberId)) {
      attendedThisMonth.set(record.memberId, new Set());
    }
    attendedThisMonth.get(record.memberId)?.add(record.serviceId);
    if (record.memberId === uid) {
      myAttendance.push({
        serviceId: record.serviceId,
        startsAtMs: service.startsAtMs,
        markedAtMs: record.markedAtMs,
      });
    }
  }

  const givingTotals = new Map<string, number>();
  const myGifts: Array<{amountKobo: number; createdAtMs: number}> = [];
  for (const gift of gifts) {
    if (
      gift.createdAtMs === null ||
      !isInLagosMonth(gift.createdAtMs, year, month)
    ) {
      continue;
    }
    givingTotals.set(
      gift.memberId,
      (givingTotals.get(gift.memberId) ?? 0) + gift.amountKobo,
    );
    if (gift.memberId === uid) {
      myGifts.push({
        amountKobo: gift.amountKobo,
        createdAtMs: gift.createdAtMs,
      });
    }
  }

  const streaks = streakPair(
    uid,
    attendanceWeeksByMember(attendance, services, nowMs),
    givingWeeksByMember(gifts),
    nowMs,
  );

  const recap = buildMonthlyRecap({
    year,
    month,
    nowMs,
    myAttendance,
    countedServicesHeld,
    myGifts,
    attendanceCountsByMember: approvedIds.map(
      (id) => attendedThisMonth.get(id)?.size ?? 0,
    ),
    givingTotalsByMemberKobo: approvedIds.map(
      (id) => givingTotals.get(id) ?? 0,
    ),
    attendanceStreak: streaks.attendance,
    givingStreak: streaks.giving,
  });

  return {
    churchId,
    memberId: uid,
    timezone: ENGAGEMENT_TIME_ZONE,
    ...recap,
    streaks,
    generatedAt: new Date(nowMs).toISOString(),
  };
});

// ---------------------------------------------------------------------
// Streak-broken alerts
// ---------------------------------------------------------------------

export interface StreakBreakAlert {
  memberId: string;
  streakKind: "attendance" | "giving";
  previousStreak: number;
  missedWeek: string;
}

/**
 * Per-user push tokens, if the app has stored any. The current
 * notifications pattern is topic-only (subscribeToChurchTopic stores
 * nothing), so usually there are none and the alert doc is the
 * delivery mechanism; the dashboard reads memberAlerts. If the app
 * later saves fcmToken/fcmTokens on the member or user doc, pushes
 * start working with no backend change.
 */
async function memberPushTokens(
  churchId: string,
  memberId: string,
): Promise<string[]> {
  const [memberSnap, userSnap] = await Promise.all([
    churchRef(churchId).collection("members").doc(memberId).get(),
    db.collection("users").doc(memberId).get(),
  ]);
  const tokens = new Set<string>();
  for (const data of [memberSnap.data(), userSnap.data()]) {
    if (!data) continue;
    if (typeof data.fcmToken === "string" && data.fcmToken) {
      tokens.add(data.fcmToken);
    }
    if (Array.isArray(data.fcmTokens)) {
      for (const token of data.fcmTokens) {
        if (typeof token === "string" && token) tokens.add(token);
      }
    }
  }
  return [...tokens];
}

/**
 * Write a streak-broken alert for every approved member whose
 * attendance or giving streak just broke. Deterministic doc ids
 * (one per member, kind and missed week) make re-runs safe: an
 * alert is created at most once however often this runs.
 */
export async function runStreakBreakCheckForChurch(
  churchId: string,
  nowMs: number = Date.now(),
): Promise<{created: number; alerts: StreakBreakAlert[]}> {
  const churchSnap = await churchRef(churchId).get();
  if (!churchSnap.exists) {
    throw new HttpsError("not-found", "Church not found.");
  }

  const [services, attendance, gifts, membersSnap] = await Promise.all([
    loadServices(churchId),
    loadAttendance(churchId),
    loadGifts(churchId),
    churchRef(churchId)
      .collection("members")
      .where("status", "==", "approved")
      .get(),
  ]);
  const attendanceWeeks = attendanceWeeksByMember(
    attendance,
    services,
    nowMs,
  );
  const givingWeeks = givingWeeksByMember(gifts);
  const missedWeek = addWeeks(weekKeyForMs(nowMs), -1);

  const alerts: StreakBreakAlert[] = [];
  for (const memberDoc of membersSnap.docs) {
    const memberId = memberDoc.id;
    const streaks = streakPair(
      memberId,
      attendanceWeeks,
      givingWeeks,
      nowMs,
    );
    for (const kind of ["attendance", "giving"] as const) {
      const streak = streaks[kind];
      if (!streak.broken) continue;
      const alert: StreakBreakAlert = {
        memberId,
        streakKind: kind,
        previousStreak: streak.previousStreak,
        missedWeek,
      };
      const title = "Your streak has been broken";
      const body =
        kind === "attendance"
          ? `You missed church last week, ending a ` +
            `${streak.previousStreak}-week attendance streak. ` +
            `Start a new one this Sunday.`
          : `You did not give last week, ending a ` +
            `${streak.previousStreak}-week giving streak. ` +
            `Start a new one this week.`;
      const ref = churchRef(churchId)
        .collection("memberAlerts")
        .doc(`streakBroken_${memberId}_${kind}_${missedWeek}`);
      try {
        await ref.create({
          churchId,
          memberId,
          type: "streakBroken",
          streakKind: kind,
          previousStreak: streak.previousStreak,
          missedWeek,
          title,
          body,
          status: "unread",
          pushSent: false,
          createdAt: FieldValue.serverTimestamp(),
          readAt: null,
        });
      } catch (error) {
        // Already alerted for this missed week; dedupe working.
        if ((error as {code?: number}).code === 6) continue;
        throw error;
      }
      alerts.push(alert);

      const tokens = await memberPushTokens(churchId, memberId);
      if (tokens.length > 0) {
        try {
          await getMessaging().sendEachForMulticast({
            tokens,
            notification: {title, body},
            data: {churchId, type: "streakBroken", streakKind: kind},
          });
          await ref.update({pushSent: true});
        } catch (error) {
          logger.error("Streak-broken push failed", {
            churchId,
            memberId,
            error,
          });
        }
      }
    }
  }
  return {created: alerts.length, alerts};
}

/** Manual trigger for leaders/admins (also used in the demo). */
export const checkStreakBreaksNow = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  await requireRole(churchId, uid, FOLLOW_UP_ROLES);
  return runStreakBreakCheckForChurch(churchId);
});

/**
 * Weekly sweep: Monday 07:00 Lagos, just after the week rolls over,
 * so a member who missed last week hears about it promptly.
 */
export const scheduledStreakBreakCheck = onSchedule(
  {schedule: "every monday 07:00", timeZone: ENGAGEMENT_TIME_ZONE},
  async () => {
    const churches = await db
      .collection("churches")
      .where("verified", "==", true)
      .get();
    for (const church of churches.docs) {
      try {
        const result = await runStreakBreakCheckForChurch(church.id);
        logger.info("Streak-break check done", {
          churchId: church.id,
          ...result,
        });
      } catch (error) {
        logger.error("Streak-break check failed", {
          churchId: church.id,
          error,
        });
      }
    }
  },
);
