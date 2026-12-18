import {initializeApp} from "firebase-admin/app";
import {FieldValue, getFirestore} from "firebase-admin/firestore";
import {HttpsError} from "firebase-functions/v2/https";
import {defineSecret} from "firebase-functions/params";

import type {HubRole} from "./types";

initializeApp();

export const db = getFirestore();

/**
 * Secrets are read from Firebase Secret Manager, never committed.
 * Set them with:
 *   firebase functions:secrets:set PAYSTACK_SECRET_KEY
 *   firebase functions:secrets:set QR_TOKEN_SECRET
 * For the emulator, put them in functions/.secret.local (gitignored).
 */
export const paystackSecretKey = defineSecret("PAYSTACK_SECRET_KEY");
export const qrTokenSecret = defineSecret("QR_TOKEN_SECRET");

export function churchRef(churchId: string) {
  return db.collection("churches").doc(churchId);
}

export function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new HttpsError("invalid-argument", `${field} is required.`);
  }
  return value;
}

export function requireUid(auth: {uid: string} | undefined): string {
  if (!auth) {
    throw new HttpsError("unauthenticated", "Sign in required.");
  }
  return auth.uid;
}

export async function getRole(
  churchId: string,
  uid: string,
): Promise<HubRole | null> {
  const snap = await churchRef(churchId).collection("roles").doc(uid).get();
  return snap.exists ? ((snap.data()?.role as HubRole) ?? null) : null;
}

export async function isApprovedMember(
  churchId: string,
  uid: string,
): Promise<boolean> {
  const snap = await churchRef(churchId).collection("members").doc(uid).get();
  return snap.exists && snap.data()?.status === "approved";
}

/** Throws unless uid is an approved member holding one of `roles`. */
export async function requireRole(
  churchId: string,
  uid: string,
  roles: HubRole[],
): Promise<HubRole> {
  if (!(await isApprovedMember(churchId, uid))) {
    throw new HttpsError(
      "permission-denied",
      "You are not an approved member of this church.",
    );
  }
  const role = (await getRole(churchId, uid)) ?? "member";
  if (!roles.includes(role)) {
    throw new HttpsError(
      "permission-denied",
      `This action requires one of: ${roles.join(", ")}.`,
    );
  }
  return role;
}

export async function requireApprovedMember(
  churchId: string,
  uid: string,
): Promise<void> {
  if (!(await isApprovedMember(churchId, uid))) {
    throw new HttpsError(
      "permission-denied",
      "You are not an approved member of this church.",
    );
  }
}

/** Append to the church audit log. Functions only; rules deny clients. */
export async function writeAuditLog(
  churchId: string,
  entry: {
    actorUid: string;
    action: string;
    targetUid?: string;
    summary: string;
  },
): Promise<void> {
  await churchRef(churchId).collection("auditLog").add({
    ...entry,
    at: FieldValue.serverTimestamp(),
  });
}

export function isSuperAdminToken(token: Record<string, unknown>): boolean {
  return token.superAdmin === true;
}
