// ============================================================================
// Apxio HRMS — 7-Role Staffing RBAC Presets, Permission Resolver & Flag Catalog
// ============================================================================
import type {
  BaseLoginRole,
  NavSection,
  PortalMode,
  UserAccount,
  UserPermissions,
  UserRole,
} from '../types/hrms.types';
export const USER_ROLES: UserRole[] = [
  'Super Admin',
  'HR Head',
  'Recruiter',
  'Recruitment Lead',
  'HR Ops',
  'Payroll Maker',
  'Finance Checker',
  'Compliance Officer',
];
export const ROLE_PERMISSION_PRESETS: Record<UserRole, UserPermissions> = {
  'Super Admin': {
    canViewDashboard: true,
    canManageClients: true,
    canManageAssociates: true,
    canRunPayroll: true,
    canLockPayroll: true,
    canManageBilling: true,
    canManageCompliance: true,
    canUseSalaryCalculator: true,
    viewCommercialMargins: true,
    canAccessAts: true,
    canBulkUploadAts: true,
    canConfirmDay1: true,
    canRaiseFlags: true,
    canResolveFlags: true,
    canManageUsers: true,
    canApproveCoreTeam: true,
  },
  'HR Head': {
    canViewDashboard: true,
    canManageClients: true,
    canManageAssociates: true,
    canRunPayroll: true,
    canLockPayroll: true,
    canManageBilling: false,
    canManageCompliance: true,
    canUseSalaryCalculator: true,
    viewCommercialMargins: true,
    canAccessAts: true,
    canBulkUploadAts: true,
    canConfirmDay1: true,
    canRaiseFlags: true,
    canResolveFlags: true,
    canManageUsers: false,
    canApproveCoreTeam: true,
  },
  Recruiter: {
    canViewDashboard: true,
    canManageClients: false,
    canManageAssociates: false,
    canRunPayroll: false,
    canLockPayroll: false,
    canManageBilling: false,
    canManageCompliance: false,
    canUseSalaryCalculator: true,
    viewCommercialMargins: false,
    canAccessAts: true,
    canBulkUploadAts: true,
    canConfirmDay1: false,
    canRaiseFlags: true,
    canResolveFlags: false,
    canManageUsers: false,
    canApproveCoreTeam: false,
  },
  'Recruitment Lead': {
    canViewDashboard: true,
    canManageClients: false,
    canManageAssociates: false,
    canRunPayroll: false,
    canLockPayroll: false,
    canManageBilling: false,
    canManageCompliance: false,
    canUseSalaryCalculator: true,
    viewCommercialMargins: false,
    canAccessAts: true,
    canBulkUploadAts: true,
    canConfirmDay1: true,
    canRaiseFlags: true,
    canResolveFlags: true,
    canManageUsers: false,
    canApproveCoreTeam: false,
  },
  'HR Ops': {
    canViewDashboard: true,
    canManageClients: true,
    canManageAssociates: true,
    canRunPayroll: false,
    canLockPayroll: false,
    canManageBilling: false,
    canManageCompliance: true,
    canUseSalaryCalculator: true,
    viewCommercialMargins: false,
    canAccessAts: true,
    canBulkUploadAts: true,
    canConfirmDay1: true,
    canRaiseFlags: true,
    canResolveFlags: true,
    canManageUsers: false,
    canApproveCoreTeam: false,
  },
  'Payroll Maker': {
    canViewDashboard: true,
    canManageClients: false,
    canManageAssociates: true,
    canRunPayroll: true,
    canLockPayroll: false,
    canManageBilling: false,
    canManageCompliance: true,
    canUseSalaryCalculator: true,
    viewCommercialMargins: true,
    canAccessAts: false,
    canBulkUploadAts: false,
    canConfirmDay1: false,
    canRaiseFlags: true,
    canResolveFlags: true,
    canManageUsers: false,
    canApproveCoreTeam: false,
  },
  'Finance Checker': {
    canViewDashboard: true,
    canManageClients: true,
    canManageAssociates: false,
    canRunPayroll: true,
    canLockPayroll: true,
    canManageBilling: true,
    canManageCompliance: true,
    canUseSalaryCalculator: true,
    viewCommercialMargins: true,
    canAccessAts: false,
    canBulkUploadAts: false,
    canConfirmDay1: false,
    canRaiseFlags: true,
    canResolveFlags: true,
    canManageUsers: false,
    canApproveCoreTeam: false,
  },
  'Compliance Officer': {
    canViewDashboard: true,
    canManageClients: false,
    canManageAssociates: true,
    canRunPayroll: false,
    canLockPayroll: false,
    canManageBilling: false,
    canManageCompliance: true,
    canUseSalaryCalculator: true,
    viewCommercialMargins: false,
    canAccessAts: false,
    canBulkUploadAts: false,
    canConfirmDay1: false,
    canRaiseFlags: true,
    canResolveFlags: true,
    canManageUsers: false,
    canApproveCoreTeam: false,
  },
};
export const PERMISSION_LABELS: { key: keyof UserPermissions; label: string; group: string }[] = [
  { key: 'canAccessAts', label: 'ATS Pipeline Access & Stage Toggle', group: 'Recruitment' },
  { key: 'canBulkUploadAts', label: 'ATS Bulk Candidate CSV Upload', group: 'Recruitment' },
  { key: 'canConfirmDay1', label: 'Confirm Day-1 & Mint Associate ID', group: 'Recruitment' },
  { key: 'canUseSalaryCalculator', label: 'Access Salary Structure Calculator', group: 'Compensation' },
  { key: 'viewCommercialMargins', label: 'View Agency Markup, Bill Rate & Margins', group: 'Compensation' },
  { key: 'canManageClients', label: 'Manage Client 360° & Rate Cards', group: 'Operations' },
  { key: 'canManageAssociates', label: 'Manage Associate 360°, Revisions & Exits', group: 'Operations' },
  { key: 'canRunPayroll', label: 'Run Payroll, Attendance & Advances', group: 'Payroll & Finance' },
  { key: 'canLockPayroll', label: 'Finance Checker: Lock Payroll & NEFT', group: 'Payroll & Finance' },
  { key: 'canManageBilling', label: 'Client Billing, Invoices & CN/DN', group: 'Payroll & Finance' },
  { key: 'canManageCompliance', label: 'Compliance Hub, Min Wages & Portal Exports', group: 'Compliance' },
  { key: 'canRaiseFlags', label: 'Raise Internal Flags (🚩)', group: 'Support & Admin' },
  { key: 'canResolveFlags', label: 'Resolve & Close Escalated Flags', group: 'Support & Admin' },
  { key: 'canManageUsers', label: 'Users & Access Control (Create → Delete)', group: 'Support & Admin' },
  { key: 'canApproveCoreTeam', label: 'Core Team Approvals (Leaves, Expenses, Revisions, F&F, Lock)', group: 'Core Team & Internal HR' },
];
export const INTERNAL_FLAG_CATEGORIES: string[] = [
  'Salary / Budget Exception Needed',
  'Offer Validity Extension Request',
  'Client Interview Feedback Overdue',
  'Pre-Joining KYC / BGV Stuck',
  'Candidate Counter-Offer / Drop Risk',
  'Client PO Exhausted / Expired',
  'Missing Bank A/C or UAN Before Payroll',
  'Client Timesheet Discrepancy',
  'Bulk Automation / Email Dispatch Failed',
  'Absconding / Compliance Escalation',
];
export const ASSOCIATE_TICKET_CATEGORIES: string[] = [
  'Payslip / LOP Query',
  'PF / UAN / ESIC Correction',
  'GMC Insurance E-Card Request',
  'HR Letter / Verification Request',
  'Reimbursement Status Query',
  'F&F / NOC Clearance Follow-Up',
  'Workplace Grievance / POSH',
];
export const SEED_USERS: UserAccount[] = [
  {
    id: 'usr-admin',
    fullName: 'Smith Dhavan',
    email: 'smith@apxio.in',
    mobile: '9820010001',
    role: 'Super Admin',
    dataScope: 'all',
    assignedClientIds: [],
    status: 'Active',
    createdOn: '2026-01-01',
    lastActiveAt: 'Online',
  },
  {
    id: 'usr-hr-head',
    fullName: 'Pooja Gupta',
    email: 'pooja.gupta@apxio.in',
    mobile: '9820010005',
    role: 'HR Head',
    dataScope: 'all',
    assignedClientIds: [],
    status: 'Active',
    createdOn: '2026-01-15',
    lastActiveAt: 'Online',
  },
  {
    id: 'usr-rec-1',
    fullName: 'Anjali Verma',
    email: 'anjali.verma@apxio.in',
    mobile: '9820010002',
    role: 'Recruiter',
    dataScope: 'own',
    assignedClientIds: [],
    status: 'Active',
    createdOn: '2026-02-10',
    lastActiveAt: 'Today',
  },
  {
    id: 'usr-rec-2',
    fullName: 'Rohan Kulkarni',
    email: 'rohan.k@apxio.in',
    mobile: '9820010003',
    role: 'Recruitment Lead',
    dataScope: 'clients',
    assignedClientIds: [],
    status: 'Active',
    createdOn: '2026-02-15',
    lastActiveAt: 'Today',
  },
  {
    id: 'usr-ops-1',
    fullName: 'Priya Nair',
    email: 'priya.nair@apxio.in',
    mobile: '9820010004',
    role: 'HR Ops',
    dataScope: 'all',
    assignedClientIds: [],
    status: 'Active',
    createdOn: '2026-03-01',
    lastActiveAt: 'Today',
  },
];
export const getEffectivePermissions = (user?: UserAccount | null): UserPermissions => {
  if (!user) return ROLE_PERMISSION_PRESETS['Super Admin'];
  return {
    ...ROLE_PERMISSION_PRESETS[user.role],
    ...(user.permissionOverrides ?? {}),
  };
};
export const canAccessNav = (user: UserAccount | null | undefined, nav: NavSection): boolean => {
  const perms = getEffectivePermissions(user);
  if (nav === 'command') return perms.canViewDashboard;
  if (nav === 'mis') return perms.canManageCompliance || perms.canRunPayroll || perms.canManageBilling;
  if (nav === 'integrations') return perms.canManageUsers || perms.canLockPayroll;
  if (nav === 'clients') return perms.canManageClients;
  if (nav === 'associates') return perms.canManageAssociates;
  if (nav === 'coreTeam') return perms.canApproveCoreTeam || perms.canManageUsers || perms.canLockPayroll || perms.canRunPayroll || perms.canManageAssociates;
  if (nav === 'advisors') return perms.canManageUsers || perms.canManageBilling || perms.canLockPayroll;
  if (nav === 'payroll') return perms.canRunPayroll || perms.canLockPayroll;
  if (nav === 'all_attendance') return perms.canRunPayroll || perms.canManageAssociates || perms.canLockPayroll;
  if (nav === 'bank_recon') return perms.canRunPayroll || perms.canManageBilling || perms.canLockPayroll;
  if (nav === 'reimbursements') return perms.canRunPayroll || perms.canManageAssociates || perms.canManageBilling;
  if (nav === 'fnf') return perms.canManageAssociates || perms.canRunPayroll || perms.canLockPayroll;
  if (nav === 'compliance') return perms.canManageCompliance;
  if (nav === 'billing') return perms.canManageBilling;
  if (nav === 'ats') return perms.canAccessAts;
  if (nav === 'support') return perms.canRaiseFlags || perms.canResolveFlags;
  if (nav === 'audit') return perms.canManageUsers || perms.canManageCompliance || perms.canLockPayroll || perms.canManageAssociates;
  if (nav === 'users') return perms.canManageUsers;
  return true;
};
export const isCoreTeamApprover = (user?: UserAccount | null): boolean => {
  if (!user) return true;
  if (user.role === 'Super Admin' || user.role === 'HR Head') return true;
  return Boolean(getEffectivePermissions(user).canApproveCoreTeam);
};
export type ApprovalEntityDomain =
  | 'coreTeam'
  | 'client'
  | 'associate'
  | 'advisor'
  | 'masterRules';
export type PortalEntityType = 'coreTeam' | 'associate' | 'advisor';
export interface PortalRoutingPolicy {
  entityType: PortalEntityType;
  assignedToRole: UserRole;
  approverLabel: string;
  linkedModule: NavSection;
  clientFallback: string;
}
/** Strict Super Admin check */
export const isSuperAdmin = (user?: UserAccount | null): boolean =>
  Boolean(user && user.role === 'Super Admin');
/**
 * Strict Platform Deletion Guard:
 * Only Super Admin is permitted to permanently delete records across the HRMS.
 */
export const canDeleteRecord = (user?: UserAccount | null): boolean =>
  isSuperAdmin(user);
/**
 * Universal Approval Matrix:
 * - Super Admin & HR Head can approve ANY domain (Core Team, Client, Associate, Advisor, Master Rules).
 * - Client Portal can approve Client-scoped Associate & Advisor items only.
 * - All other agency roles operate in Maker / View mode.
 */
export const canApproveEntity = (
  user: UserAccount | null | undefined,
  domain: ApprovalEntityDomain,
  portalMode: PortalMode = 'agency'
): boolean => {
  if (portalMode === 'client') {
    return domain === 'associate' || domain === 'advisor';
  }
  if (!user) return false;
  if (user.role === 'Super Admin' || user.role === 'HR Head') return true;
  if (domain === 'coreTeam') {
    return Boolean(getEffectivePermissions(user).canApproveCoreTeam);
  }
  return false;
};
/**
 * Single source of truth for self-service Ticket & Profile/Bank Change routing:
 * - Core Team -> HR Head & Super Admin
 * - Advisor, Associate -> HR Ops / Client
 */
export const getPortalRoutingPolicy = (
  entityType: PortalEntityType,
  hasClientMapping = false
): PortalRoutingPolicy => {
  if (entityType === 'coreTeam') {
    return {
      entityType,
      assignedToRole: 'HR Head',
      approverLabel: 'HR Head & Super Admin',
      linkedModule: 'coreTeam',
      clientFallback: 'Apxio Internal',
    };
  }
  if (entityType === 'advisor') {
    return {
      entityType,
      assignedToRole: 'HR Ops',
      approverLabel: hasClientMapping ? 'HR Ops / Client' : 'HR Ops / HR Head',
      linkedModule: 'advisors',
      clientFallback: 'Apxio Advisory',
    };
  }
  return {
    entityType,
    assignedToRole: 'HR Ops',
    approverLabel: 'HR Ops / Client',
    linkedModule: 'associates',
    clientFallback: 'Client Deployment',
  };
};

// ============================================================================
// Phase 0: Strict 2-Role Login Architecture Bridge (super_admin | general_user)
// All granular access resolves from capability flags & scopes — never login roles
// ============================================================================
export const resolveBaseLoginRole = (user?: UserAccount | null): BaseLoginRole => {
  if (!user) return 'general_user';
  if (user.baseRole === 'super_admin' || user.role === 'Super Admin') {
    return 'super_admin';
  }
  return 'general_user';
};

export const isAccessExpired = (user?: UserAccount | null, nowIso = new Date().toISOString()): boolean => {
  if (!user?.accessExpiresAt) return false;
  return user.accessExpiresAt < nowIso;
};

/** Read-only time-boxed capability template for External CA / GST / Legal Auditors inside Agency Ops */
export const EXTERNAL_AUDITOR_CAPABILITIES: UserPermissions = {
  canViewDashboard: true,
  canManageClients: false,
  canManageAssociates: false,
  canRunPayroll: false,
  canLockPayroll: false,
  canManageBilling: false,
  canManageCompliance: true,
  canUseSalaryCalculator: false,
  viewCommercialMargins: false,
  canAccessAts: false,
  canBulkUploadAts: false,
  canConfirmDay1: false,
  canRaiseFlags: true,
  canResolveFlags: false,
  canManageUsers: false,
  canApproveCoreTeam: false,
};
