import type { HubApi } from './index';
import type { StreakSide } from '../types';

const noStreak: StreakSide = { count: 0, best: 0, endedAt: null, recent: [false, false, false, false, false, false, false], doneThisWeek: false };
const ok = async () => {};
const emptySession = { serviceId: null, title: 'Service', startsAt: null, open: false, count: 0, total: 0, qrDataUrl: null, walkIns: [] };

/**
 * Used when VITE_API_URL is not set. It holds no data: every list is empty and every
 * action succeeds, so the whole UI can be explored before the backend is connected.
 */
export const emptyApi: HubApi = {
  auth: {
    signUp: ok, verifyCode: ok, resendCode: ok, requestReset: ok, resetPassword: ok, logout: ok,
    login: async ({ roleHint }) => ({ role: roleHint ?? 'member' }),
    signInWithGoogle: async () => ({ role: 'member' as const, profileComplete: true, name: '', phone: '', accountType: null, hasChurch: false }),
    completeProfile: async (i) => ({ role: 'member' as const, profileComplete: true, name: i.name, phone: i.phone, accountType: i.accountType, hasChurch: false }),
  },
  session: { bootstrap: async () => ({ displayName: '', church: null, unreadNotifications: 0 }) },
  churches: {
    search: async () => [], mine: async () => [], requestJoin: ok, register: ok, uploadProof: ok,
    verification: async () => ({ status: 'pending', fileName: null, reason: null }),
    connectPayout: async () => ({ accountName: '' }), saveFundsDepartments: ok,
    settings: async () => ({ name: '', denomination: '', funds: [], departments: [], alertRule: 2 }),
    saveSettings: ok,
  },
  member: {
    home: async () => ({ firstName: '', nextService: null, notices: [], leaders: [], streaks: { attendance: noStreak, giving: noStreak }, recap: null }),
    services: async () => [], announcements: async () => [], notifications: async () => [], recap: async () => null,
    profile: async () => ({ name: '', phone: '', churches: [], contactConsent: true, givingReminders: false }),
    saveProfile: ok, updateProfile: async (i) => i, invite: async () => null, acceptInvite: async () => ({ role: 'treasurer' }),
  },
  attendance: {
    current: async () => null, verifyLocation: async () => ({ ok: true }), checkIn: async () => ({ attendanceStreak: 0 }),
    session: async () => emptySession, start: async () => ({ ...emptySession, open: true }), markPresent: async () => ({ count: 0 }),
  },
  giving: { funds: async () => [], give: async () => ({ receiptNo: '', givingStreak: 0 }), history: async () => [] },
  admin: {
    dashboard: async () => ({ attendance: { count: 0, total: 0, trend: [], changeVsAverage: 0 }, givingThisMonth: 0, givingByFund: [], members: { total: 0, growth: 0 }, pendingRequests: 0, followUps: 0 }),
    members: async () => ({ trend: [], total: 0, members: [], requests: [] }),
    decideRequest: ok, services: async () => [], saveService: ok, followUps: async () => [], recordOutcome: ok,
    roles: async () => ({ holders: [], invites: [] }), sendInvite: ok, resendInvite: ok, removeRole: ok, publishAnnouncement: ok,
    fundsSummary: async () => ({ income: [], expense: [], funds: [] }),
  },
  finance: {
    overview: async () => ({ balance: 0, monthDelta: 0, weeks: [], funds: [], moneyIn: 0, moneyOut: 0, income: [], expense: [], recent: [], payout: null }),
    records: async () => [], addRecord: ok, expenses: async () => [], decideExpense: ok,
    report: async () => ({ opening: 0, moneyIn: 0, moneyOut: 0, closing: 0, byFund: [], payoutsMatched: true }),
    exportReport: ok,
  },
  platform: { queue: async () => [], submission: async () => null, decide: ok, churches: async () => [] },
};
