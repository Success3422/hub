import type { ComponentType } from 'react';
import type { FlowId } from '../hooks/useNav';
import type { Role } from '../types';
import { AccountTypeScreen, CompleteProfileScreen, LoginScreen, ResetScreen, RoleChoiceScreen, SignUpScreen, VerifyScreen } from './auth/Auth';
import { ChurchProfileScreen, FundsDepartmentsScreen, PayoutScreen, VerifyChurchScreen } from './setup/Setup';
import { FindChurchScreen, JoinScreen, MyChurchesScreen } from './member/Join';
import { MemberHome } from './member/Home';
import { MemberScan, MemberServices } from './member/ServicesScan';
import { MemberGive } from './member/Give';
import { AnnouncementsScreen, InviteScreen, MemberProfile, MyGivingScreen, NotificationsScreen, RecapScreen } from './member/Misc';
import { AdminAlerts, AdminDashboard, AdminMembers, AdminMore, AdminServices } from './admin/Admin';
import { AttendanceScreen, FundsScreen, InvitesRolesScreen, ManageServiceScreen, NewAnnouncementScreen, SettingsScreen } from './admin/AdminFlows';
import { NewRecordScreen, TreasurerApprovals, TreasurerOverview, TreasurerRecords, TreasurerReports } from './treasurer/Treasurer';
import { ReviewChurchScreen, SuperChurches, SuperQueue } from './super/Super';

/** Tab screens, keyed by role and tab slug (see config-tabs.ts). */
export const APP_SCREENS: Record<Role, Record<string, ComponentType>> = {
  member: { home: MemberHome, services: MemberServices, scan: MemberScan, give: MemberGive, profile: MemberProfile },
  admin: { dashboard: AdminDashboard, members: AdminMembers, services: AdminServices, alerts: AdminAlerts, more: AdminMore },
  treasurer: { overview: TreasurerOverview, records: TreasurerRecords, approvals: TreasurerApprovals, reports: TreasurerReports, profile: MemberProfile },
  super: { queue: SuperQueue, churches: SuperChurches, profile: MemberProfile },
};

/** Full-screen flows opened from anywhere with `nav.go(id)`. */
export const FLOWS: Record<FlowId, ComponentType> = {
  acct: AccountTypeScreen, rolechoice: RoleChoiceScreen, signup: SignUpScreen, verify: VerifyScreen, login: LoginScreen, reset: ResetScreen, complete: CompleteProfileScreen,
  cprof: ChurchProfileScreen, cver: () => <VerifyChurchScreen mode="setup" />, cpay: PayoutScreen, cfund: FundsDepartmentsScreen,
  find: FindChurchScreen, join: JoinScreen, mych: MyChurchesScreen, ann: AnnouncementsScreen, notif: NotificationsScreen,
  invite: InviteScreen, recap: RecapScreen, mg: MyGivingScreen,
  svc: ManageServiceScreen, att: AttendanceScreen, inv: InvitesRolesScreen, set: SettingsScreen, fnd: FundsScreen,
  verification: () => <VerifyChurchScreen mode="status" />, newann: NewAnnouncementScreen, newrec: NewRecordScreen, rev: ReviewChurchScreen,
};
