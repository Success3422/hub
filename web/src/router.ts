import { useSyncExternalStore } from 'react';
import type { Role } from './types';

const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
if (typeof window !== 'undefined') window.addEventListener('popstate', emit);

/**
 * Base path the app is served from (Vite `base`, set from VITE_BASE).
 * '/' locally, '/hub/' on GitHub Pages. Routes are written without the
 * prefix (`/app/member/home`); the prefix is added when navigating and
 * stripped when parsing, so `/hub/app/member/home` works on Pages.
 */
const BASE_PREFIX = (import.meta.env.BASE_URL ?? '/').replace(/\/+$/, '');

function withBase(to: string): string {
  if (!BASE_PREFIX || !to.startsWith('/')) return to;
  if (to === BASE_PREFIX || to.startsWith(BASE_PREFIX + '/')) return to;
  return BASE_PREFIX + to;
}

function stripBase(path: string): string {
  if (!BASE_PREFIX) return path;
  if (path === BASE_PREFIX) return '/';
  if (path.startsWith(BASE_PREFIX + '/')) return path.slice(BASE_PREFIX.length);
  return path;
}

export function navigate(to: string, replace = false): void {
  const target = withBase(to);
  if (target === window.location.pathname) return;
  if (replace) window.history.replaceState(null, '', target);
  else window.history.pushState(null, '', target);
  emit();
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const usePath = (): string => useSyncExternalStore(subscribe, () => window.location.pathname);

export type Route =
  | { kind: 'landing' }
  | { kind: 'flow'; id: string }
  | { kind: 'app'; role: Role; tab: string };

const ROLES: Role[] = ['member', 'admin', 'treasurer', 'super'];

export function parseRoute(path: string): Route {
  const [a, b, c] = stripBase(path).split('/').filter(Boolean);
  if (a === 'flow' && b) return { kind: 'flow', id: b };
  if (a === 'app' && b && c && (ROLES as string[]).includes(b)) return { kind: 'app', role: b as Role, tab: c };
  return { kind: 'landing' };
}
export const flowPath = (id: string): string => withBase(`/flow/${id}`);
export const appPath = (role: Role, tab: string): string => withBase(`/app/${role}/${tab}`);
