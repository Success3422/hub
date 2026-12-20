export type Role = 'member' | 'admin' | 'treasurer' | 'super';
export type AccountType = 'church' | 'individual';
export type Tone = 'ok' | 'w' | 'e';
export type ChurchStatus = 'pending' | 'verified' | 'rejected';

export interface ChurchSummary { id: string; name: string; location?: string; status: ChurchStatus }
export interface Bootstrap {
  displayName: string; church: ChurchSummary | null; unreadNotifications: number;
  phone?: string; email?: string; phoneVerified?: boolean; emailVerified?: boolean;
  name?: string; accountType?: AccountType | null; hasChurch?: boolean; profileComplete?: boolean;
  role?: Role; roles?: Role[];
}
export interface GoogleResult {
  role: Role; profileComplete: boolean; name: string; phone: string;
  accountType: AccountType | null; hasChurch: boolean; roles?: Role[];
}
export interface MyChurch { church: ChurchSummary; membership: 'approved' | 'pending'; since?: string; memberCount?: number }

export interface Leader { id: string; name: string; title: string }
export interface Service {
  id: string; startsAt: string; title: string; topic: string; preacher: string;
  readings: string; classes: string; ushers: string; countsForFollowUp: boolean;
}
export interface Announcement { id: string; title: string; createdAt: string; category: string; pinned: boolean }
export interface NotificationItem {
  id: string; title: string; createdAt: string; tone: Tone; badge: string; action?: 'recap' | 'invite' | 'home';
}
export interface StreakSide { count: number; best: number; endedAt: number | null; recent: boolean[]; doneThisWeek: boolean }
export interface Streaks { attendance: StreakSide; giving: StreakSide }
export interface Recap {
  month: string; attended: number; totalServices: number; gifts: number;
  attendanceTopPct: number | null; givingTopPct: number | null; earlyBirdCount: number; badges: string[];
}
export interface MemberHome {
  firstName: string; nextService: Service | null; notices: Announcement[]; leaders: Leader[];
  streaks: Streaks; recap: Recap | null;
}
export interface Profile {
  name: string; phone: string; email?: string; phoneVerified?: boolean; emailVerified?: boolean; churches: MyChurch[]; contactConsent: boolean; givingReminders: boolean;
}
export interface ProfilePrefs { contactConsent: boolean; givingReminders: boolean }
export interface InviteInfo { id: string; church: string; role: string; sentBy: string; expiresInDays: number }

export interface Fund { id: string; name: string; balance?: number; target?: number }
export interface GiveResult { receiptNo: string; givingStreak: number }
export interface GiftRecord { id: string; fund: string; amount: number; createdAt: string; receiptNo: string; method: string }
export interface Slice { name: string; amount: number }

export interface AttendanceSession {
  serviceId: string | null; title: string; startsAt: string | null; open: boolean;
  count: number; total: number; qrDataUrl: string | null; walkIns: { id: string; name: string; note: string }[];
}
export interface AdminDashboard {
  attendance: { count: number; total: number; trend: number[]; changeVsAverage: number };
  givingThisMonth: number; givingByFund: Slice[]; members: { total: number; growth: number };
  pendingRequests: number; followUps: number;
}
export interface MemberRow {
  id: string; name: string; summary: string; status: 'Pending' | 'Active' | 'Follow up';
  phone: string; department: string; baptism: string; attendance: string;
}
export interface JoinRequest { id: string; name: string; note: string }
export interface MembersData { trend: number[]; total: number; members: MemberRow[]; requests: JoinRequest[] }
export interface FollowUp { id: string; name: string; phone: string; department: string; missed: number; outcome: string | null }
export interface ServiceInput {
  date: string; topic: string; preacher: string; readings: string; classes: string; ushers: string; countsForFollowUp: boolean;
}
export interface RolesData {
  holders: { id: string; name: string; role: string }[];
  invites: { id: string; contact: string; role: string; expiresInDays: number }[];
}
export interface AnnouncementInput { title: string; message: string; category: string; pinned: boolean; urgent: boolean }
export interface FundsSummary { income: Slice[]; expense: Slice[]; funds: Fund[] }
export interface ChurchSettings { name: string; denomination: string; funds: string[]; departments: string[]; alertRule: number }
export interface ChurchProfileInput { name: string; denomination: string; branch: string; address: string; logo?: File }
export interface PayoutInput { kind: 'bank' | 'mobile'; provider: string; accountNumber: string }
export interface JoinInput { churchId: string; name: string; family: string; department: string }
export interface VerificationInfo { status: ChurchStatus; fileName: string | null; reason: string | null }

export interface FinanceRecord {
  id: string; title: string; createdAt: string; fund: string; amount: number; source: string;
  status: 'approved' | 'pending' | 'rejected';
}
export interface FinanceOverview {
  balance: number; monthDelta: number; weeks: { in: number; out: number }[]; funds: Fund[];
  moneyIn: number; moneyOut: number; income: Slice[]; expense: Slice[]; recent: FinanceRecord[];
  payout: { label: string; amount: number; matched: boolean } | null;
}
export interface NewRecordInput {
  kind: 'gift' | 'expense'; fund: string; amount: number; date: string; description: string; receipt?: File;
}
export interface Expense {
  id: string; title: string; fund: string; amount: number; createdAt: string; submittedBy: string;
  submittedByMe: boolean; status: 'pending' | 'approved' | 'rejected';
}
export interface Report { opening: number; moneyIn: number; moneyOut: number; closing: number; byFund: Slice[]; payoutsMatched: boolean }
export interface ReportQuery { period: string; fund: string }
export interface ChurchSubmission {
  id: string; name: string; denomination: string; address: string; submittedAt: string;
  status: ChurchStatus; documents: string[];
}
