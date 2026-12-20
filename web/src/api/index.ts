import type * as T from '../types';

/**
 * The contract between this front end and the Hub backend.
 * Every screen talks to the backend only through this interface.
 * See docs/API.md for the matching REST endpoints used by the HTTP client.
 */
export interface HubApi {
  auth: {
    signUp(i: { accountType: T.AccountType; name: string; phone: string; email?: string; password: string; contactConsent: boolean }): Promise<void>;
    /** Email OTP: verifyCode submits the 6-digit code, resendCode sends a new one. */
    verifyCode(code: string): Promise<void>;
    resendCode(): Promise<void>;
    login(i: { identifier: string; password: string; roleHint?: T.Role }): Promise<{ role: T.Role; roles?: T.Role[] }>;
    /** Firebase Google provider; profileComplete=false routes to complete-profile. */
    signInWithGoogle(): Promise<T.GoogleResult>;
    completeProfile(i: { name: string; phone: string; accountType: T.AccountType }): Promise<T.GoogleResult>;
    requestReset(identifier: string): Promise<void>;
    resetPassword(i: { identifier: string; code: string; password: string }): Promise<void>;
    logout(): Promise<void>;
  };
  session: { bootstrap(): Promise<T.Bootstrap> };
  churches: {
    search(q: string): Promise<T.ChurchSummary[]>;
    mine(): Promise<T.MyChurch[]>;
    requestJoin(i: T.JoinInput): Promise<void>;
    register(i: T.ChurchProfileInput): Promise<void>;
    uploadProof(file: File): Promise<void>;
    verification(): Promise<T.VerificationInfo>;
    connectPayout(i: T.PayoutInput): Promise<{ accountName: string }>;
    saveFundsDepartments(i: { funds: string[]; departments: string[] }): Promise<void>;
    settings(): Promise<T.ChurchSettings>;
    saveSettings(i: T.ChurchSettings): Promise<void>;
  };
  member: {
    home(): Promise<T.MemberHome>;
    services(kind: 'upcoming' | 'past'): Promise<T.Service[]>;
    announcements(): Promise<T.Announcement[]>;
    notifications(): Promise<T.NotificationItem[]>;
    recap(): Promise<T.Recap | null>;
    profile(): Promise<T.Profile>;
    saveProfile(p: T.ProfilePrefs): Promise<void>;
    /** Edit name + phone; email stays read-only. */
    updateProfile(i: { name: string; phone: string }): Promise<{ name: string; phone: string }>;
    invite(): Promise<T.InviteInfo | null>;
    acceptInvite(id: string): Promise<{ role: T.Role }>;
  };
  attendance: {
    current(): Promise<T.Service | null>;
    verifyLocation(c: { lat: number; lng: number }): Promise<{ ok: boolean }>;
    checkIn(i: { serviceId?: string }): Promise<{ attendanceStreak: number }>;
    session(): Promise<T.AttendanceSession>;
    start(): Promise<T.AttendanceSession>;
    markPresent(walkInId: string): Promise<{ count: number }>;
  };
  giving: {
    funds(): Promise<T.Fund[]>;
    give(i: { fund: string; amount: number }): Promise<T.GiveResult>;
    history(): Promise<T.GiftRecord[]>;
  };
  admin: {
    dashboard(): Promise<T.AdminDashboard>;
    members(): Promise<T.MembersData>;
    decideRequest(id: string, approve: boolean): Promise<void>;
    services(): Promise<T.Service[]>;
    saveService(s: T.ServiceInput): Promise<void>;
    followUps(): Promise<T.FollowUp[]>;
    recordOutcome(id: string, outcome: string): Promise<void>;
    roles(): Promise<T.RolesData>;
    sendInvite(i: { role: string; contact: string }): Promise<void>;
    resendInvite(id: string): Promise<void>;
    removeRole(id: string): Promise<void>;
    publishAnnouncement(i: T.AnnouncementInput): Promise<void>;
    fundsSummary(period: string): Promise<T.FundsSummary>;
  };
  finance: {
    overview(): Promise<T.FinanceOverview>;
    records(): Promise<T.FinanceRecord[]>;
    addRecord(i: T.NewRecordInput): Promise<void>;
    expenses(): Promise<T.Expense[]>;
    decideExpense(id: string, approve: boolean): Promise<void>;
    report(q: T.ReportQuery): Promise<T.Report>;
    exportReport(q: T.ReportQuery & { format: 'pdf' | 'csv' }): Promise<void>;
  };
  platform: {
    queue(): Promise<T.ChurchSubmission[]>;
    submission(id: string): Promise<T.ChurchSubmission | null>;
    decide(id: string, i: { approve: boolean; reason?: string }): Promise<void>;
    churches(): Promise<T.MyChurch[]>;
  };
}
