import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {onCall, HttpsError} from "firebase-functions/v2/https";

import {
  createAttendanceToken,
  distanceMeters,
  verifyAttendanceToken,
} from "./logic";
import {
  churchRef,
  qrTokenSecret,
  requireApprovedMember,
  requireRole,
  requireString,
  requireUid,
} from "./shared";
import {ATTENDANCE_ROLES, type AttendanceMethod} from "./types";

const TOKEN_TTL_MS = 3 * 60 * 60 * 1000; // covers a long service

async function recordAttendanceOnce(input: {
  churchId: string;
  serviceId: string;
  memberId: string;
  method: AttendanceMethod;
  markedBy: string;
}): Promise<{alreadyRecorded: boolean}> {
  // Deterministic id deduplicates QR scans, manual marks and offline
  // syncs of the same member at the same service.
  const ref = churchRef(input.churchId)
    .collection("attendance")
    .doc(`${input.serviceId}_${input.memberId}`);
  const existing = await ref.get();
  if (existing.exists) return {alreadyRecorded: true};
  await ref.set({
    churchId: input.churchId,
    serviceId: input.serviceId,
    memberId: input.memberId,
    method: input.method,
    markedBy: input.markedBy,
    markedAt: FieldValue.serverTimestamp(),
  });
  return {alreadyRecorded: false};
}

/**
 * Issue the signed, expiring QR token for a service. Ushers/admins
 * display it; members scan it. The token proves church + service +
 * expiry and cannot be forged without QR_TOKEN_SECRET.
 */
export const createAttendanceTokenFn = onCall(
  {secrets: [qrTokenSecret]},
  async (request) => {
    const uid = requireUid(request.auth);
    const churchId = requireString(request.data?.churchId, "churchId");
    const serviceId = requireString(request.data?.serviceId, "serviceId");
    await requireRole(churchId, uid, ATTENDANCE_ROLES);

    const serviceSnap = await churchRef(churchId)
      .collection("services")
      .doc(serviceId)
      .get();
    if (!serviceSnap.exists) {
      throw new HttpsError("not-found", "Service not found.");
    }
    const expiresAt = Date.now() + TOKEN_TTL_MS;
    const token = createAttendanceToken(
      {churchId, serviceId, expiresAt},
      qrTokenSecret.value(),
    );
    return {token, expiresAt};
  },
);

/**
 * Validate a member's QR scan: signature, expiry, approved membership,
 * and (when the church has coordinates and the client sends a
 * location) distance from the church. The demo church can skip the
 * location check by having no coordinates set.
 */
export const validateAttendanceScan = onCall(
  {secrets: [qrTokenSecret]},
  async (request) => {
    const uid = requireUid(request.auth);
    const token = requireString(request.data?.token, "token");
    const check = verifyAttendanceToken(
      token,
      qrTokenSecret.value(),
      Date.now(),
    );
    if (!check.valid) {
      throw new HttpsError(
        "failed-precondition",
        `Attendance code is ${check.reason}. Ask an usher for a fresh code.`,
      );
    }
    const {churchId, serviceId} = check.payload;
    await requireApprovedMember(churchId, uid);

    const churchSnap = await churchRef(churchId).get();
    const location = churchSnap.data()?.location as
      | {lat: number; lng: number}
      | null
      | undefined;
    const clientLocation = request.data?.location as
      | {lat: number; lng: number}
      | undefined;
    if (location && clientLocation) {
      const radius =
        (churchSnap.data()?.locationRadiusMeters as number) ?? 300;
      if (distanceMeters(location, clientLocation) > radius) {
        throw new HttpsError(
          "failed-precondition",
          "You appear to be too far from the church to check in.",
        );
      }
    }

    const result = await recordAttendanceOnce({
      churchId,
      serviceId,
      memberId: uid,
      method: "qr",
      markedBy: uid,
    });
    return {churchId, serviceId, ...result};
  },
);

/** Usher/admin manual marking for people without phones. */
export const markAttendanceManually = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  const serviceId = requireString(request.data?.serviceId, "serviceId");
  const memberId = requireString(request.data?.memberId, "memberId");
  await requireRole(churchId, uid, ATTENDANCE_ROLES);
  await requireApprovedMember(churchId, memberId);
  return recordAttendanceOnce({
    churchId,
    serviceId,
    memberId,
    method: "manual",
    markedBy: uid,
  });
});

/**
 * Offline sync: the client queues marks made without connectivity and
 * sends them in a batch. Server deduplication (deterministic ids)
 * makes re-sending the same batch safe. Members may sync only their
 * own marks; ushers/admins may sync marks for others.
 */
export const syncOfflineAttendance = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  const marks = request.data?.marks as
    | Array<{serviceId: string; memberId: string; markedAtMs?: number}>
    | undefined;
  if (!Array.isArray(marks) || marks.length === 0 || marks.length > 500) {
    throw new HttpsError(
      "invalid-argument",
      "marks must be an array of 1-500 attendance marks.",
    );
  }
  await requireApprovedMember(churchId, uid);
  const markingOthers = marks.some((m) => m.memberId !== uid);
  if (markingOthers) {
    await requireRole(churchId, uid, ATTENDANCE_ROLES);
  }

  let recorded = 0;
  let duplicates = 0;
  for (const mark of marks) {
    if (!mark.serviceId || !mark.memberId) continue;
    const ref = churchRef(churchId)
      .collection("attendance")
      .doc(`${mark.serviceId}_${mark.memberId}`);
    const existing = await ref.get();
    if (existing.exists) {
      duplicates++;
      continue;
    }
    await ref.set({
      churchId,
      serviceId: mark.serviceId,
      memberId: mark.memberId,
      method: "offlineSync",
      markedBy: uid,
      markedAt: mark.markedAtMs
        ? Timestamp.fromMillis(mark.markedAtMs)
        : FieldValue.serverTimestamp(),
      syncedAt: FieldValue.serverTimestamp(),
    });
    recorded++;
  }
  return {recorded, duplicates};
});
