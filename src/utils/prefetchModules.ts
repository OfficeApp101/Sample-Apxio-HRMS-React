import type { NavSection } from '../types/hrms.types';

const prefetched = new Set<NavSection>();

const PREFETCH_MAP: Record<NavSection, () => Promise<unknown>> = {
  command: () => import('../modules/command/CommandCenterView'),
  mis: () => import('../modules/mis/MisReportsHubView'),
  clients: () => import('../modules/clients/Client360View'),
  associates: () => import('../modules/associates/Associate360View'),
  coreTeam: () => import('../modules/coreTeam/CoreTeamView'),
  advisors: () => import('../modules/advisors/AdvisorsView'),
  payroll: () => import('../modules/payroll/PayrollEngineView'),
  all_attendance: () => import('../modules/payroll/AllStaffAttendanceView'),
  bank_recon: () => import('../modules/payroll/BankReconciliationView'),
  reimbursements: () => import('../modules/reimbursements/ReimbursementsView'),
  fnf: () => import('../modules/fnf/FnfSettlementView'),
  compliance: () => import('../modules/compliance/ComplianceHubView'),
  billing: () => import('../modules/billing/ClientBillingView'),
  ats: () => import('../modules/ats/AtsTrackerView'),
  audit: () => import('../modules/audit/AuditApprovalsView'),
  users: () => import('../modules/users/UsersAccessView'),
  support: () => import('../modules/support/SupportCenterView'),
  integrations: () => import('../modules/integrations/ApiAutomationHubView'),
};

export const prefetchNavModule = (section: NavSection): void => {
  if (prefetched.has(section)) return;
  prefetched.add(section);
  PREFETCH_MAP[section]?.().catch(() => {
    prefetched.delete(section);
  });
};
