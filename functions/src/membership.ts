import {randomBytes} from "crypto";

import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {onCall, HttpsError} from "firebase-functions/v2/https";

import {hashToken, isInviteUsable} from "./logic";
import {
  churchRef,
  db,
  isSuperAdminToken,
  requireRole,
  requireString,
  requireUid,
  writeAuditLog,
} from "./shared";
import {ADMIN_ROLES, type HubRole} from "./types";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const INVITABLE_ROLES: HubRole[] = [
  "usher",
  "groupLeader",
  "treasurer",
  "pastor",
  "churchAdmin",
  "generalOverseer",
];

/**
 * Register a church. The registrant becomes its first admin and an
 * approved member; the church starts unverified until a Hub super
 * admin approves it (proof of registration uploaded to Storage).
 */
export const registerChurch = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const name = requireString(request.data?.name, "name");
  const city = requireString(request.data?.city, "city");
  const adminName = requireString(request.data?.adminName, "adminName");
  const adminPhone = requireString(request.data?.adminPhone, "adminPhone");

  const church = db.collection("churches").doc();
  const batch = db.batch();
  batch.set(church, {
    name,
    city,
    verified: false,
    verificationStatus: "pending",
    paystackSubaccountCode: null,
    followUpMissThreshold: 2,
    location: null,
    locationRadiusMeters: 300,
    createdBy: uid,
    createdAt: FieldValue.serverTimestamp(),
  });
  batch.set(church.collection("members").doc(uid), {
    churchId: church.id,
    name: adminName,
    phone: adminPhone,
    email: request.auth?.token.email ?? null,
    status: "approved",
    departments: [],
    baptised: false,
    joinedAt: FieldValue.serverTimestamp(),
  });
  batch.set(church.collection("roles").doc(uid), {
    role: "churchAdmin",
    grantedBy: uid,
    grantedAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  await writeAuditLog(church.id, {
    actorUid: uid,
    action: "church.registered",
    summary: `Church "${name}" registered, awaiting verification.`,
  });
  return {churchId: church.id, verificationStatus: "pending"};
});

/** Super-admin church verification (custom claim superAdmin: true). */
export const setChurchVerification = onCall(async (request) => {
  const uid = requireUid(request.auth);
  if (!request.auth || !isSuperAdminToken(request.auth.token)) {
    throw new HttpsError(
      "permission-denied",
      "Only a Hub super admin can verify churches.",
    );
  }
  const churchId = requireString(request.data?.churchId, "churchId");
  const decision = requireString(request.data?.decision, "decision");
  if (decision !== "verified" && decision !== "rejected") {
    throw new HttpsError(
      "invalid-argument",
      "decision must be 'verified' or 'rejected'.",
    );
  }
  const ref = churchRef(churchId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new HttpsError("not-found", "Church not found.");
  }
  await ref.update({
    verified: decision === "verified",
    verificationStatus: decision,
    verifiedBy: uid,
    verifiedAt: FieldValue.serverTimestamp(),
  });
  await writeAuditLog(churchId, {
    actorUid: uid,
    action: `church.${decision}`,
    summary: `Church ${decision} by Hub super admin.`,
  });
  return {churchId, verificationStatus: decision};
});

/** Admin approval (or rejection) of a pending join request. */
export const decideJoinRequest = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  const memberId = requireString(request.data?.memberId, "memberId");
  const approve = request.data?.approve === true;
  await requireRole(churchId, uid, ADMIN_ROLES);

  const memberRef = churchRef(churchId).collection("members").doc(memberId);
  const snap = await memberRef.get();
  if (!snap.exists) {
    throw new HttpsError("not-found", "Join request not found.");
  }
  if (snap.data()?.status !== "pending") {
    throw new HttpsError(
      "failed-precondition",
      "This request has already been decided.",
    );
  }
  if (approve) {
    await memberRef.update({
      status: "approved",
      approvedBy: uid,
      approvedAt: FieldValue.serverTimestamp(),
    });
    // Default role document so rules/role checks always resolve.
    await churchRef(churchId)
      .collection("roles")
      .doc(memberId)
      .set(
        {role: "member", grantedBy: uid, grantedAt: FieldValue.serverTimestamp()},
        {merge: true},
      );
  } else {
    await memberRef.delete();
  }
  await writeAuditLog(churchId, {
    actorUid: uid,
    action: approve ? "member.approved" : "member.rejected",
    targetUid: memberId,
    summary: approve ? "Join request approved." : "Join request rejected.",
  });
  return {memberId, status: approve ? "approved" : "rejected"};
});

/**
 * Create a single-use, expiring role invite. Only the token hash is
 * stored; the raw token is returned once for the invite link.
 */
export const createRoleInvite = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  const role = requireString(request.data?.role, "role") as HubRole;
  const invitedContact = requireString(
    request.data?.invitedContact,
    "invitedContact",
  );
  if (!INVITABLE_ROLES.includes(role)) {
    throw new HttpsError("invalid-argument", `Cannot invite role: ${role}`);
  }
  await requireRole(churchId, uid, ADMIN_ROLES);

  const token = randomBytes(32).toString("base64url");
  const inviteRef = churchRef(churchId).collection("invites").doc();
  await inviteRef.set({
    churchId,
    role,
    invitedContact,
    tokenHash: hashToken(token),
    invitedBy: uid,
    acceptedBy: null,
    expiresAt: Timestamp.fromMillis(Date.now() + INVITE_TTL_MS),
    createdAt: FieldValue.serverTimestamp(),
  });
  await writeAuditLog(churchId, {
    actorUid: uid,
    action: "role.inviteCreated",
    summary: `Invite created for role ${role} (${invitedContact}).`,
  });
  return {inviteId: inviteRef.id, token, expiresInDays: 7};
});

/**
 * Accept a role invite. Transactional: the invite is consumed and the
 * role granted atomically, so a link can never be used twice. The
 * accepter must already be an approved member of the church.
 */
export const acceptRoleInvite = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  const inviteId = requireString(request.data?.inviteId, "inviteId");
  const token = requireString(request.data?.token, "token");

  const inviteRef = churchRef(churchId).collection("invites").doc(inviteId);
  const memberRef = churchRef(churchId).collection("members").doc(uid);
  const roleRef = churchRef(churchId).collection("roles").doc(uid);

  const role = await db.runTransaction(async (tx) => {
    const [inviteSnap, memberSnap] = await Promise.all([
      tx.get(inviteRef),
      tx.get(memberRef),
    ]);
    if (!memberSnap.exists || memberSnap.data()?.status !== "approved") {
      throw new HttpsError(
        "permission-denied",
        "Join and be approved by the church before accepting a role.",
      );
    }
    if (!inviteSnap.exists) {
      throw new HttpsError("not-found", "Invite not found.");
    }
    const invite = inviteSnap.data() ?? {};
    if (invite.tokenHash !== hashToken(token)) {
      throw new HttpsError("permission-denied", "Invalid invite link.");
    }
    const expiresAt = invite.expiresAt as Timestamp | undefined;
    if (
      !isInviteUsable(
        {
          expiresAtMs: expiresAt ? expiresAt.toMillis() : 0,
          acceptedBy: (invite.acceptedBy as string | null) ?? null,
        },
        Date.now(),
      )
    ) {
      throw new HttpsError(
        "failed-precondition",
        "This invite has expired or already been used.",
      );
    }
    const grantedRole = invite.role as HubRole;
    tx.update(inviteRef, {
      acceptedBy: uid,
      acceptedAt: FieldValue.serverTimestamp(),
    });
    tx.set(roleRef, {
      role: grantedRole,
      grantedBy: invite.invitedBy ?? "unknown",
      grantedAt: FieldValue.serverTimestamp(),
    });
    return grantedRole;
  });

  await writeAuditLog(churchId, {
    actorUid: uid,
    action: "role.granted",
    targetUid: uid,
    summary: `Role ${role} granted via invite.`,
  });
  return {churchId, role};
});

/** Admin removes/replaces a role; every change is audit-logged. */
export const setMemberRole = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  const memberId = requireString(request.data?.memberId, "memberId");
  const role = requireString(request.data?.role, "role") as HubRole;
  if (role !== "member" && !INVITABLE_ROLES.includes(role)) {
    throw new HttpsError("invalid-argument", `Unknown role: ${role}`);
  }
  await requireRole(churchId, uid, ADMIN_ROLES);
  await churchRef(churchId).collection("roles").doc(memberId).set({
    role,
    grantedBy: uid,
    grantedAt: FieldValue.serverTimestamp(),
  });
  await writeAuditLog(churchId, {
    actorUid: uid,
    action: "role.changed",
    targetUid: memberId,
    summary: `Role set to ${role}.`,
  });
  return {memberId, role};
});
