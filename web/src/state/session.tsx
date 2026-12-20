import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { signInAnonymously, signOut as firebaseSignOut } from 'firebase/auth';
import { auth, isDemoMode, setDemoMode } from '../firebase';
import { API_URL } from '../config';
import type { AccountType, Bootstrap, ChurchSummary, Role } from '../types';

interface Persisted { role: Role; demo: boolean; authed: boolean; accountType: AccountType }
const KEY = 'hub.session';
const initial: Persisted = { role: 'member', demo: false, authed: false, accountType: 'individual' };

function load(): Persisted {
  let saved: Partial<Persisted> = {};
  try { saved = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Partial<Persisted>; } catch { /* storage unavailable */ }
  const merged = { ...initial, ...saved };
  // The demo flag lives in localStorage, so Explore Demo survives a new tab
  // even though the rest of the session is per-tab sessionStorage.
  if (isDemoMode()) return { ...merged, demo: true, authed: true };
  return merged;
}

/** Sign in anonymously for the demo sandbox (the API client retries if this fails). */
function signInDemo(): void {
  if (!API_URL) return; // empty-API mode: no backend, no anonymous user needed
  void (async () => {
    try { await auth.authStateReady(); } catch { /* keep going */ }
    if (!auth.currentUser?.isAnonymous) await signInAnonymously(auth);
  })().catch(() => { /* http client ensures an anonymous user per request */ });
}

function signOutFirebase(): void {
  void firebaseSignOut(auth).catch(() => { /* local session is already cleared */ });
}

interface SessionValue extends Persisted {
  church: ChurchSummary | null; displayName: string; unread: number; roles: Role[];
  setRole: (r: Role) => void; setAccountType: (t: AccountType) => void;
  signIn: (r: Role) => void; startDemo: () => void; exitDemo: () => void; signOut: () => void;
  applyBootstrap: (b: Bootstrap) => void;
}
const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [p, setP] = useState<Persisted>(load);
  const [boot, setBoot] = useState<Bootstrap>({ displayName: '', church: null, unreadNotifications: 0 });
  const update = useCallback((patch: Partial<Persisted>) => {
    setP((prev) => {
      const next = { ...prev, ...patch };
      try { sessionStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  }, []);
  const value = useMemo<SessionValue>(() => ({
    ...p, church: boot.church, displayName: boot.displayName, unread: boot.unreadNotifications,
    roles: boot.roles?.length ? boot.roles : [p.role],
    setRole: (role) => update({ role }),
    setAccountType: (accountType) => update({ accountType }),
    // Demo login chips sign in through the API with the demo flag set, so
    // keep demo on for them; a real login clears the flag before signIn.
    signIn: (role) => update({ role, authed: true, demo: isDemoMode() }),
    startDemo: () => { setDemoMode(true); update({ role: 'member', demo: true, authed: true }); signInDemo(); },
    exitDemo: () => { setDemoMode(false); update({ demo: false, authed: false }); signOutFirebase(); },
    signOut: () => { setDemoMode(false); update({ authed: false, demo: false }); setBoot({ displayName: '', church: null, unreadNotifications: 0 }); signOutFirebase(); },
    applyBootstrap: setBoot,
  }), [p, boot, update]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession must be used inside SessionProvider');
  return v;
}
