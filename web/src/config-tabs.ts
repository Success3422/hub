import type { IconName } from './components/ui/Icon';
import type { Role } from './types';

export interface TabDef { slug: string; label: string; icon: IconName }
export const TABS: Record<Role, TabDef[]> = {
  member: [
    { slug: 'home', label: 'Home', icon: 'home' }, { slug: 'services', label: 'Services', icon: 'cal' },
    { slug: 'scan', label: 'Scan', icon: 'scan' }, { slug: 'give', label: 'Give', icon: 'give' },
    { slug: 'profile', label: 'Profile', icon: 'user' },
  ],
  admin: [
    { slug: 'dashboard', label: 'Dashboard', icon: 'grid' }, { slug: 'members', label: 'Members', icon: 'users' },
    { slug: 'services', label: 'Services', icon: 'cal' }, { slug: 'alerts', label: 'Alerts', icon: 'bell' },
    { slug: 'more', label: 'More', icon: 'more' },
  ],
  treasurer: [
    { slug: 'overview', label: 'Overview', icon: 'grid' }, { slug: 'records', label: 'Records', icon: 'list' },
    { slug: 'approvals', label: 'Approvals', icon: 'check' }, { slug: 'reports', label: 'Reports', icon: 'file' },
    { slug: 'profile', label: 'Profile', icon: 'user' },
  ],
  super: [
    { slug: 'queue', label: 'Queue', icon: 'shield' }, { slug: 'churches', label: 'Churches', icon: 'church' },
    { slug: 'profile', label: 'Profile', icon: 'user' },
  ],
};
export const ROLE_LABEL: Record<Role, string> = { member: 'Member', admin: 'Church admin', treasurer: 'Treasurer', super: 'Hub super admin' };
export const ROLE_SHORT: Record<Role, string> = { member: 'Member', admin: 'Admin', treasurer: 'Treasurer', super: 'Super' };
export const ROLES: Role[] = ['member', 'admin', 'treasurer', 'super'];
