import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {logger} from "firebase-functions";
import {onCall, HttpsError} from "firebase-functions/v2/https";
import {onSchedule} from "firebase-functions/v2/scheduler";

import {consecutiveMisses, needsFollowUp} from "./logic";
import {
  churchRef,
  db,
  requireRole,
  requireString,
  requireUid,
} from "./shared";
import {FOLLOW_UP_ROLES} from "./types";

/**
 * Check one church for members who missed N consecutive counted
 * services and create follow-up alerts for group leaders. An open
 * alert for the same member is never duplicated.
 */
export async function runFollowUpCheckForChurch(
  churchId: string,
): Promise<{created: number; flaggedMemberIds: string[]}> {
  const churchSnap = await churchRef(churchId).get();
  if (!churchSnap.exists) {
    throw new HttpsError("not-found", "Church not found.");
  }
  const threshold =
    (churchSnap.data()?.followUpMissThreshold as number) ?? 2;
  const nowMs = Date.now();

  const [servicesSnap, membersSnap, attendanceSnap, openSnap] =
    await Promise.all([
      churchRef(churchId).collection("services").get(),
      churchRef(churchId)
        .collection("members")
        .where("status", "==", "approved")
        .get(),
      churchRef(churchId).collection("attendance").get(),
      churchRef(churchId)
        .collection("followUps")
        .where("status", "==", "open")
        .get(),
    ]);

  const services = servicesSnap.docs.map((doc) => {
    const data = doc.data();
    const startsAt = data.startsAt as Timestamp | undefined;
    return {
      id: doc.id,
      startsAtMs: startsAt ? startsAt.toMillis() : 0,
      countsTowardFollowUp: data.countsTowardFollowUp !== false,
    };
  });

  const attendedByMember = new Map<string, Set<string>>();
  for (const doc of attendanceSnap.docs) {
    const data = doc.data();
    const memberId = data.memberId as string;
    if (!attendedByMember.has(memberId)) {
      attendedByMember.set(memberId, new Set());
    }
    attendedByMember.get(memberId)?.add(data.serviceId as string);
  }

  const alreadyOpen = new Set(
    openSnap.docs.map((doc) => doc.data().memberId as string),
  );

  let created = 0;
  const flaggedMemberIds: string[] = [];
  for (const memberDoc of membersSnap.docs) {
    const misses = consecutiveMisses(
      services,
      attendedByMember.get(memberDoc.id) ?? new Set(),
      nowMs,
    );
    if (!needsFollowUp(misses, threshold)) continue;
    flaggedMemberIds.push(memberDoc.id);
    if (alreadyOpen.has(memberDoc.id)) continue;
    await churchRef(churchId).collection("followUps").add({
      churchId,
      memberId: memberDoc.id,
      missedCount: misses,
      status: "open",
      assignedLeaderId: null,
      outcome: null,
      createdAt: FieldValue.serverTimestamp(),
      resolvedAt: null,
    });
    created++;
  }
  return {created, flaggedMemberIds};
}

/** Manual trigger for leaders/admins (also used in the demo). */
export const checkFollowUpsNow = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  await requireRole(churchId, uid, FOLLOW_UP_ROLES);
  return runFollowUpCheckForChurch(churchId);
});

/** Daily sweep across all verified churches. */
export const scheduledFollowUpCheck = onSchedule(
  "every day 06:00",
  async () => {
    const churches = await db
      .collection("churches")
      .where("verified", "==", true)
      .get();
    for (const church of churches.docs) {
      try {
        const result = await runFollowUpCheckForChurch(church.id);
        logger.info("Follow-up check done", {churchId: church.id, ...result});
      } catch (error) {
        logger.error("Follow-up check failed", {
          churchId: church.id,
          error,
        });
      }
    }
  },
);
