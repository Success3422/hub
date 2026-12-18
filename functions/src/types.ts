/**
 * Shared types mirroring docs/data-model.md.
 * Money is always integer kobo. Dates in Firestore are Timestamps;
 * in pure logic they are epoch milliseconds / ISO strings.
 */

export type HubRole =
  | "member"
  | "usher"
  | "groupLeader"
  | "treasurer"
  | "pastor"
  | "churchAdmin"
  | "generalOverseer";

export const ADMIN_ROLES: HubRole[] = [
  "churchAdmin",
  "pastor",
  "generalOverseer",
];
export const FINANCE_ROLES: HubRole[] = ["treasurer", ...ADMIN_ROLES];
export const ATTENDANCE_ROLES: HubRole[] = ["usher", ...ADMIN_ROLES];
export const FOLLOW_UP_ROLES: HubRole[] = ["groupLeader", ...ADMIN_ROLES];

export type MembershipStatus = "pending" | "approved";
export type VerificationStatus = "pending" | "verified" | "rejected";
export type FundType = "tithe" | "offering" | "project";
export type GiftChannel = "paystack" | "cash";
export type AttendanceMethod = "qr" | "manual" | "offlineSync";

export interface ChurchDoc {
  name: string;
  city: string;
  verified: boolean;
  verificationStatus: VerificationStatus;
  paystackSubaccountCode: string | null;
  followUpMissThreshold: number;
  /** Optional church coordinates for the attendance location check. */
  location: {lat: number; lng: number} | null;
  locationRadiusMeters: number;
  createdBy: string;
  createdAt: unknown;
}

export interface MemberDoc {
  churchId: string;
  name: string;
  phone: string;
  email: string | null;
  status: MembershipStatus;
  departments: string[];
  baptised: boolean;
  joinedAt: unknown;
}

export interface RoleDoc {
  role: HubRole;
  grantedBy: string;
  grantedAt: unknown;
}

export interface ServiceDoc {
  churchId: string;
  title: string;
  startsAt: unknown;
  topic: string;
  preacher: string;
  ushersOnDuty: string[];
  countsTowardFollowUp: boolean;
}

export interface GiftDoc {
  churchId: string;
  memberId: string;
  fundId: string;
  amountKobo: number;
  channel: GiftChannel;
  reference: string;
  receiptNumber: string;
  status: "completed";
  createdAt: unknown;
}

export type LedgerEntryType = "gift" | "cashGift" | "expense" | "correction";

export interface LedgerEntryDoc {
  churchId: string;
  fundId: string;
  type: LedgerEntryType;
  /** Signed kobo: money in positive, money out negative. */
  amountKobo: number;
  description: string;
  receiptPhotoUrl: string | null;
  enteredBy: string;
  approvedBy: string | null;
  status: "approved";
  correctsEntryId: string | null;
  giftReference: string | null;
  createdAt: unknown;
}

export type StreakKind = "attendance" | "giving";

/**
 * Personal alert for one member (e.g. streak broken), written by
 * functions only and readable only by that member. Doc id is
 * deterministic per event so re-running a sweep never duplicates.
 */
export interface MemberAlertDoc {
  churchId: string;
  memberId: string;
  type: "streakBroken";
  streakKind: StreakKind;
  previousStreak: number;
  /** Monday of the missed week, "YYYY-MM-DD" (Africa/Lagos). */
  missedWeek: string;
  title: string;
  body: string;
  status: "unread" | "read";
  pushSent: boolean;
  createdAt: unknown;
  readAt: unknown;
}

export interface ExpenseDoc {
  churchId: string;
  fundId: string;
  amountKobo: number;
  description: string;
  receiptPhotoUrl: string | null;
  enteredBy: string;
  status: "pending" | "approved" | "rejected";
  approvedBy: string | null;
  ledgerEntryId: string | null;
  createdAt: unknown;
}
