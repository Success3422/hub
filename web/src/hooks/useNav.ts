import { useMemo } from 'react';
import { appPath, flowPath, navigate } from '../router';
import { useToast } from '../state/toast';
import type { Role } from '../types';

export type FlowId =
  | 'acct' | 'rolechoice' | 'signup' | 'verify' | 'login' | 'reset' | 'complete'
  | 'cprof' | 'cver' | 'cpay' | 'cfund'
  | 'find' | 'join' | 'mych' | 'ann' | 'notif' | 'invite' | 'recap' | 'mg'
  | 'svc' | 'att' | 'inv' | 'set' | 'fnd' | 'verification' | 'newann'
  | 'newrec' | 'rev';

export interface Nav {
  go: (id: FlowId) => void;
  tab: (role: Role, slug: string) => void;
  exit: (role: Role, slug: string, message?: string) => void;
  landing: () => void;
}

export function useNav(): Nav {
  const toast = useToast();
  return useMemo<Nav>(() => ({
    go: (id) => navigate(flowPath(id)),
    tab: (role, slug) => navigate(appPath(role, slug)),
    exit: (role, slug, message) => { navigate(appPath(role, slug)); if (message) toast(message); },
    landing: () => navigate('/'),
  }), [toast]);
}
