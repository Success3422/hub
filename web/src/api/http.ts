import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  reload,
  sendPasswordResetEmail,
  signInWithPopup,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import type { HubApi } from './index';
import { auth, isDemoMode, setDemoMode } from '../firebase';
import { DEMO_ENABLED } from '../config';
import type { GiveResult, Role } from '../types';

/**
 * HTTP client for the Hub backend (VITE_API_URL, no cookies).
 *
 * Auth is Firebase: every request carries `Authorization: Bearer <ID token>`.
 * In Explore Demo the user is signed in anonymously and requests also carry
 * `x-hub-demo: 1` and `x-hub-role: <role>` so the backend serves sandbox data
 * for the role picked in the demo switcher. See README "Wiring" for the
 * honest limitations (email required; verification is a 6-digit email
 * OTP from hub-api, password reset still uses Firebase's email link).
 */

const ROLES: Role[] = ['member', 'admin', 'treasurer', 'super'];

/** Role currently selected in the UI session; sent as x-hub-role in demo mode. */
function demoRole(): Role {
  try {
    const s = JSON.parse(sessionStorage.getItem('hub.session') ?? '{}') as { role?: string };
    if (s.role && (ROLES as string[]).includes(s.role)) return s.role as Role;
  } catch { /* storage unavailable */ }
  return 'member';
}

/** Turn Firebase auth errors into messages a person can act on. */
function authError(e: unknown): Error {
  const code = (e as { code?: string } | null)?.code ?? '';
  const messages: Record<string, string> = {
    'auth/email-already-in-use': 'An account with this email already exists. Log in instead.',
    'auth/invalid-email': 'That email address does not look right.',
    'auth/weak-password': 'Choose a longer password (at least 8 characters).',
    'auth/invalid-credential': 'Email or password is not correct.',
    'auth/user-not-found': 'Email or password is not correct.',
    'auth/wrong-password': 'Email or password is not correct.',
    'auth/user-disabled': 'This account has been disabled. Contact your church admin.',
    'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
    'auth/network-request-failed': 'No connection. Check your network and try again.',
    'auth/operation-not-allowed': 'That sign-in method is not enabled for Hub yet. Tell the Hub team.',
    'auth/popup-closed-by-user': 'Google sign-in was closed before it finished.',
    'auth/popup-blocked': 'Your browser blocked the Google popup. Allow popups for this site and try again.',
    'auth/cancelled-popup-request': 'Google sign-in was interrupted. Try again.',
    'auth/account-exists-with-different-credential': 'An account with this email already exists. Log in with your password instead.',
    'auth/unauthorized-domain': 'This site is not authorised for Google sign-in yet. Tell the Hub team.',
  };
  if (messages[code]) return new Error(messages[code]);
  return e instanceof Error ? e : new Error('Something went wrong. Try again.');
}

/** Wait for Firebase to restore any persisted session, then return the user. */
async function currentUser(): Promise<User | null> {
  try { await auth.authStateReady(); } catch { /* fall through to currentUser */ }
  return auth.currentUser;
}

/** Demo mode runs as an anonymous Firebase user; make sure one exists. */
async function ensureAnonymous(): Promise<User> {
  const user = await currentUser();
  if (user?.isAnonymous) return user;
  const cred = await signInAnonymously(auth);
  return cred.user;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface GiveResponse extends Partial<GiveResult> {
  authorizationUrl?: string;
  authorization_url?: string;
  reference?: string;
  status?: string;
}

export function createHttpApi(base: string): HubApi {
  const root = base.replace(/\/+$/, '');

  const call = async <R>(method: string, path: string, body?: unknown): Promise<R> => {
    const isForm = body instanceof FormData;
    const headers: Record<string, string> = {};
    if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';

    if (isDemoMode()) {
      const user = await ensureAnonymous();
      headers.Authorization = `Bearer ${await user.getIdToken()}`;
      headers['x-hub-demo'] = '1';
      headers['x-hub-role'] = demoRole();
    } else {
      const user = await currentUser();
      if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
      // No signed-in user: still call, so the backend's 401 message surfaces.
    }

    let res: Response;
    try {
      res = await fetch(root + path, {
        method,
        headers,
        body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      });
    } catch {
      throw new Error('No connection. Check your network and try again');
    }
    const text = res.status === 204 ? '' : await res.text();
    const data: unknown = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      const d = data as { message?: string; error?: string } | undefined;
      throw new Error(d?.message ?? d?.error ?? res.statusText ?? 'Something went wrong');
    }
    return data as R;
  };
  const get = <R>(p: string) => call<R>('GET', p);
  const post = <R = void>(p: string, b?: unknown) => call<R>('POST', p, b);
  const put = <R = void>(p: string, b?: unknown) => call<R>('PUT', p, b);
  const q = (o: Record<string, string>) => '?' + new URLSearchParams(o).toString();
  const form = (file: File, extra?: Record<string, string>) => {
    const f = new FormData(); f.append('file', file);
    Object.entries(extra ?? {}).forEach(([k, v]) => f.append(k, v));
    return f;
  };

  /** Poll the backend until a Paystack payment is confirmed (or 3 minutes pass). */
  const awaitPayment = async (reference: string, popup: Window | null): Promise<GiveResult> => {
    const deadline = Date.now() + 3 * 60 * 1000;
    for (;;) {
      await sleep(3000);
      try {
        const s = await get<GiveResponse>(`/giving/status/${encodeURIComponent(reference)}`);
        if (s.status === 'completed') {
          try { popup?.close(); } catch { /* popup already gone */ }
          return { receiptNo: s.receiptNo ?? '', givingStreak: s.givingStreak ?? 0 };
        }
        if (s.status === 'failed' || s.status === 'cancelled' || s.status === 'canceled' || s.status === 'abandoned') {
          try { popup?.close(); } catch { /* popup already gone */ }
          throw new Error('Payment was not completed, so no gift was recorded.');
        }
      } catch (e) {
        if (e instanceof Error && e.message.startsWith('Payment was not completed')) throw e;
        // Transient poll failure (network, not-yet-known reference): keep polling.
      }
      if (Date.now() >= deadline) throw new Error('Payment not confirmed yet - check My Giving');
    }
  };

  return {
    auth: {
      signUp: async (i) => {
        const email = i.email?.trim();
        if (!email) throw new Error('Add your email to create an account');
        setDemoMode(false);
        try {
          const cred = await createUserWithEmailAndPassword(auth, email, i.password);
          await updateProfile(cred.user, { displayName: i.name });
          // No Firebase verification link: the verify screen requests a
          // 6-digit email OTP from hub-api instead.
        } catch (e) { throw authError(e); }
        await post('/auth/profile', {
          name: i.name, phone: i.phone, accountType: i.accountType, contactConsent: i.contactConsent,
        });
      },
      // Email OTP: hub-api emails a 6-digit code (hashed at rest, 10-min
      // expiry, 5 attempts) and marks the Firebase user emailVerified.
      verifyCode: async (code) => {
        await post('/auth/email-otp/verify', { code: code.trim() });
        const user = await currentUser();
        if (user) { try { await reload(user); await user.getIdToken(true); } catch { /* token refreshes on next call */ } }
      },
      resendCode: async () => {
        await post('/auth/email-otp/request', {});
      },
      login: async (i) => {
        // Demo account chips: no password + a picked role starts the demo
        // sandbox as that role instead of a real sign-in.
        if (!i.password && i.roleHint && DEMO_ENABLED) {
          setDemoMode(true);
          try {
            const prev = JSON.parse(sessionStorage.getItem('hub.session') ?? '{}') as Record<string, unknown>;
            sessionStorage.setItem('hub.session', JSON.stringify({ ...prev, role: i.roleHint, demo: true, authed: true }));
          } catch { /* storage unavailable */ }
          try { await ensureAnonymous(); } catch (e) { throw authError(e); }
          return { role: i.roleHint };
        }
        const identifier = i.identifier.trim();
        if (!identifier.includes('@')) throw new Error('Log in with your email');
        setDemoMode(false);
        try {
          await signInWithEmailAndPassword(auth, identifier, i.password);
        } catch (e) { throw authError(e); }
        const r = await post<{ role: Role; roles?: Role[] }>('/auth/login-role', {});
        return { role: (ROLES as string[]).includes(r.role) ? r.role : 'member', roles: r.roles };
      },
      signInWithGoogle: async () => {
        setDemoMode(false);
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        try {
          await signInWithPopup(auth, provider);
        } catch (e) { throw authError(e); }
        const [{ role, roles }, boot] = await Promise.all([
          post<{ role: Role; roles?: Role[] }>('/auth/login-role', {}),
          get<{ name?: string; phone?: string; profileComplete?: boolean; accountType?: 'church' | 'individual' | null; hasChurch?: boolean }>('/session'),
        ]);
        return {
          role: (ROLES as string[]).includes(role) ? role : 'member',
          profileComplete: Boolean(boot.profileComplete),
          name: boot.name ?? '', phone: boot.phone ?? '',
          accountType: boot.accountType ?? null,
          hasChurch: Boolean(boot.hasChurch), roles,
        };
      },
      completeProfile: async (i) => {
        const r = await put<{ role: Role; roles?: Role[]; name: string; phone: string; accountType: 'church' | 'individual' | null; hasChurch: boolean }>('/me/profile', i);
        return {
          role: (ROLES as string[]).includes(r.role) ? r.role : 'member',
          profileComplete: true, name: r.name, phone: r.phone,
          accountType: r.accountType, hasChurch: Boolean(r.hasChurch), roles: r.roles,
        };
      },
      requestReset: async (identifier) => {
        const email = identifier.trim();
        if (!email.includes('@')) throw new Error('Enter your email to reset your password');
        try { await sendPasswordResetEmail(auth, email); } catch (e) { throw authError(e); }
      },
      resetPassword: async () => {
        throw new Error('Use the reset link sent to your email to set a new password');
      },
      logout: async () => {
        setDemoMode(false);
        try { await signOut(auth); } finally { setDemoMode(false); }
      },
    },
    session: { bootstrap: () => get('/session') },
    churches: {
      search: (s) => get('/churches' + q({ q: s })), mine: () => get('/me/churches'),
      requestJoin: (i) => post('/churches/join-requests', i),
      register: (i) => {
        const { logo, ...rest } = i;
        if (!logo) return post('/churches', rest);
        const f = new FormData();
        Object.entries(rest).forEach(([k, v]) => f.append(k, v));
        f.append('logo', logo);
        return post('/churches', f);
      },
      uploadProof: (file) => post('/churches/current/verification', form(file)),
      verification: () => get('/churches/current/verification'),
      connectPayout: (i) => post('/churches/current/payout', i),
      saveFundsDepartments: (i) => put('/churches/current/funds-departments', i),
      settings: () => get('/churches/current/settings'), saveSettings: (i) => put('/churches/current/settings', i),
    },
    member: {
      home: () => get('/member/home'), services: (kind) => get('/member/services' + q({ kind })),
      announcements: () => get('/member/announcements'), notifications: () => get('/member/notifications'),
      recap: () => get('/member/recap'), profile: () => get('/member/profile'),
      saveProfile: (p) => put('/member/profile', p),
      updateProfile: (i) => put('/me/profile', i), invite: () => get('/member/invite'),
      acceptInvite: (id) => post(`/invites/${id}/accept`),
    },
    attendance: {
      current: () => get('/attendance/current'), verifyLocation: (c) => post('/attendance/verify-location', c),
      checkIn: (i) => post('/attendance/check-in', i), session: () => get('/attendance/session'),
      start: () => post('/attendance/session/start'), markPresent: (id) => post(`/attendance/walk-ins/${id}/present`),
    },
    giving: {
      funds: () => get('/giving/funds'),
      give: async (i) => {
        const res = await post<GiveResponse>('/giving', i);
        const url = res.authorizationUrl ?? res.authorization_url;
        if (url && res.reference) {
          // Real gift: Paystack authorisation in a popup, then poll until the
          // backend confirms. Demo gifts return a receipt directly (below).
          const popup = window.open(url, 'paystack', 'width=480,height=720');
          if (!popup) {
            throw new Error(`Payment popup was blocked. Allow popups, or open this link to pay: ${url}`);
          }
          return awaitPayment(res.reference, popup);
        }
        return { receiptNo: res.receiptNo ?? '', givingStreak: res.givingStreak ?? 0 };
      },
      history: () => get('/giving/history'),
    },
    admin: {
      dashboard: () => get('/admin/dashboard'), members: () => get('/admin/members'),
      decideRequest: (id, approve) => post(`/admin/join-requests/${id}`, { approve }),
      services: () => get('/admin/services'), saveService: (s) => post('/admin/services', s),
      followUps: () => get('/admin/follow-ups'), recordOutcome: (id, outcome) => post(`/admin/follow-ups/${id}/outcome`, { outcome }),
      roles: () => get('/admin/roles'), sendInvite: (i) => post('/admin/invites', i),
      resendInvite: (id) => post(`/admin/invites/${id}/resend`), removeRole: (id) => call('DELETE', `/admin/roles/${id}`),
      publishAnnouncement: (i) => post('/admin/announcements', i),
      fundsSummary: (period) => get('/admin/funds' + q({ period })),
    },
    finance: {
      overview: () => get('/finance/overview'), records: () => get('/finance/records'),
      addRecord: (i) => {
        const { receipt, ...rest } = i;
        const f = new FormData();
        Object.entries(rest).forEach(([k, v]) => f.append(k, String(v)));
        if (receipt) f.append('receipt', receipt);
        return post('/finance/records', f);
      },
      expenses: () => get('/finance/expenses'), decideExpense: (id, approve) => post(`/finance/expenses/${id}`, { approve }),
      report: (r) => get('/finance/report' + q({ period: r.period, fund: r.fund })),
      exportReport: (r) => post('/finance/report/export', r),
    },
    platform: {
      queue: () => get('/platform/queue'), submission: (id) => get(`/platform/submissions/${id}`),
      decide: (id, i) => post(`/platform/submissions/${id}`, i), churches: () => get('/platform/churches'),
    },
  };
}
