// ============================================================================
// Apxio HRMS — Consolidated Domain Store (approvals.store.ts)
// Unified from: salaryRevisionApprovals.store.ts, profileChangeRequests.store.ts, nameApproval.store.ts, leaveRequests.store.ts
// ============================================================================

import { getTodayIso } from '../config/statutory.config';
import { mintId } from '../engine/idGenerator';
import type { UserRole } from '../types/hrms.types';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { useEffect, useState } from 'react';
import { storageRepo } from './storageRepository';

// ============================================================================
// SECTION: salaryRevisionApprovals.store.ts
// ============================================================================

export type SalaryRevisionApprovalStatus =
  | 'Pending Client Approval'
  | 'Client Approved'
  | 'Client Rejected';

export interface PendingSalaryRevision {
  id: string;
  clientId: string;
  clientName: string;
  associateId: string;
  empCode: string;
  associateName: string;
  state: string;
  skillLevel: string;
  effectiveCycle: string;
  modeLabel: string;
  reason: string;
  requestedAt: string;
  requestedBy: string;
  oldBasic: number;
  oldHra: number;
  oldSpecial: number;
  oldGross: number;
  oldBillRate: number;
  newBasic: number;
  newHra: number;
  newSpecial: number;
  newGross: number;
  newBillRate: number;
  billRateDelta: number;
  status: SalaryRevisionApprovalStatus;
  reviewedAt?: string;
  reviewedBy?: string;
  clientRemarks?: string;
}

export const SALARY_REV_APPROVALS_KEY = 'apxio_salary_rev_approvals_v1';
const SAL_REV_EVENT = 'apxio-salary-rev-approvals-changed';

export const readSalaryRevisionApprovals = (): PendingSalaryRevision[] => {
  try {
    const raw = storageRepo.getItem(SALARY_REV_APPROVALS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PendingSalaryRevision[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeSalaryRevisionApprovals = (items: PendingSalaryRevision[]): void => {
  try {
    storageRepo.setItem(SALARY_REV_APPROVALS_KEY, JSON.stringify(items));
    notifyAuxStoreChanged(SALARY_REV_APPROVALS_KEY);
    window.dispatchEvent(new Event(SAL_REV_EVENT));
  } catch {
    // Ignore quota issues
  }
};

export const enqueueSalaryRevisions = (
  incoming: Omit<PendingSalaryRevision, 'id' | 'requestedAt' | 'status'>[]
): PendingSalaryRevision[] => {
  if (incoming.length === 0) return [];
  const prev = readSalaryRevisionApprovals();
  const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const created: PendingSalaryRevision[] = incoming.map((item, idx) => ({
    ...item,
    id: `salrev-${Date.now()}-${idx}`,
    requestedAt: nowStr,
    status: 'Pending Client Approval',
  }));
  // Replace any earlier pending request for the exact same associate + cycle so queue stays deduplicated
  const incomingKeys = new Set(created.map((c) => `${c.associateId}::${c.effectiveCycle}`));
  const kept = prev.filter(
    (p) =>
      !(
        p.status === 'Pending Client Approval' &&
        incomingKeys.has(`${p.associateId}::${p.effectiveCycle}`)
      )
  );
  writeSalaryRevisionApprovals([...created, ...kept]);
  return created;
};

export const decideSalaryRevision = (
  id: string,
  decision: 'Client Approved' | 'Client Rejected',
  reviewedBy: string,
  clientRemarks?: string
): PendingSalaryRevision | null => {
  const prev = readSalaryRevisionApprovals();
  const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
  let updatedItem: PendingSalaryRevision | null = null;
  const next = prev.map((item) => {
    if (item.id !== id) return item;
    updatedItem = {
      ...item,
      status: decision,
      reviewedAt: nowStr,
      reviewedBy,
      clientRemarks: clientRemarks?.trim() || undefined,
    };
    return updatedItem;
  });
  writeSalaryRevisionApprovals(next);
  return updatedItem;
};

export const useSalaryRevisionApprovals = () => {
  const [revisions, setRevisions] = useState<PendingSalaryRevision[]>(
    readSalaryRevisionApprovals
  );

  useEffect(() => {
    const sync = (): void => setRevisions(readSalaryRevisionApprovals());
    window.addEventListener(SAL_REV_EVENT, sync);
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => {
      window.removeEventListener(SAL_REV_EVENT, sync);
      window.removeEventListener(AUX_UPDATED_EVENT, sync);
    };
  }, []);

  return { revisions, enqueueSalaryRevisions, decideSalaryRevision };
};

// ============================================================================
// SECTION: profileChangeRequests.store.ts
// ============================================================================

// ============================================================================
// Apxio HRMS — Unified Self-Service Profile & Bank Change Requests Store
// Stores Associate & Advisor self-service profile/bank requests in
// `apxio_profile_change_requests_v1` (bundled into every JSON Backup).
// Auto-routed to HR Ops / Client (Associates & Advisors).
// ============================================================================


export const PROFILE_CHANGE_STORAGE_KEY = 'apxio_profile_change_requests_v1';

export type ProfileChangeField =
  | 'bankAccount'
  | 'fullName'
  | 'mobileNumber'
  | 'residentialAddress';

export interface UnifiedProfileChangeRequest {
  id: string;
  entityType: 'associate' | 'advisor';
  entityId: string;
  empCode: string;
  entityName: string;
  clientId?: string;
  clientName?: string;
  assignedToRole: UserRole;
  field: ProfileChangeField;
  oldValue: string;
  newValue: string;
  newIfsc?: string;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  requestedOn: string;
  reviewedBy?: string;
  reviewedOn?: string;
}

export const readProfileChangeRequests = (): UnifiedProfileChangeRequest[] => {
  try {
    const raw = storageRepo.getItem(PROFILE_CHANGE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as UnifiedProfileChangeRequest[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const writeProfileChangeRequests = (
  items: UnifiedProfileChangeRequest[]
): void => {
  try {
    storageRepo.setItem(PROFILE_CHANGE_STORAGE_KEY, JSON.stringify(items));
    notifyAuxStoreChanged(PROFILE_CHANGE_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors
  }
};

export const createProfileChangeRequest = (
  draft: Omit<UnifiedProfileChangeRequest, 'id' | 'status' | 'requestedOn'>
): UnifiedProfileChangeRequest => {
  const created: UnifiedProfileChangeRequest = {
    ...draft,
    id: mintId('pcr'),
    status: 'Pending',
    requestedOn: getTodayIso(),
  };
  const next = [created, ...readProfileChangeRequests()];
  writeProfileChangeRequests(next);
  return created;
};

export const decideProfileChangeRequests = (
  ids: string[],
  decision: 'Approved' | 'Rejected',
  reviewer: string
): UnifiedProfileChangeRequest[] => {
  const idSet = new Set(ids);
  const today = getTodayIso();
  const prev = readProfileChangeRequests();
  const decided: UnifiedProfileChangeRequest[] = [];
  const next = prev.map((r) => {
    if (!idSet.has(r.id) || r.status !== 'Pending') return r;
    const updated: UnifiedProfileChangeRequest = {
      ...r,
      status: decision,
      reviewedBy: reviewer,
      reviewedOn: today,
    };
    decided.push(updated);
    return updated;
  });
  writeProfileChangeRequests(next);
  return decided;
};

export const useProfileChangeRequests = () => {
  const [requests, setRequests] = useState<UnifiedProfileChangeRequest[]>(() =>
    readProfileChangeRequests()
  );

  useEffect(() => {
    const onAux = (e: Event) => {
      const detail = (e as CustomEvent<{ key?: string }>).detail;
      if (
        !detail?.key ||
        detail.key === PROFILE_CHANGE_STORAGE_KEY ||
        detail.key === 'restore' ||
        detail.key === 'clear'
      ) {
        setRequests(readProfileChangeRequests());
      }
    };
    window.addEventListener(AUX_UPDATED_EVENT, onAux);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, onAux);
  }, []);

  const submitRequest = (
    draft: Omit<UnifiedProfileChangeRequest, 'id' | 'status' | 'requestedOn'>
  ): UnifiedProfileChangeRequest => {
    const created = createProfileChangeRequest(draft);
    setRequests(readProfileChangeRequests());
    return created;
  };

  const decideRequests = (
    ids: string[],
    decision: 'Approved' | 'Rejected',
    reviewer: string
  ): UnifiedProfileChangeRequest[] => {
    const decided = decideProfileChangeRequests(ids, decision, reviewer);
    setRequests(readProfileChangeRequests());
    return decided;
  };

  return { requests, submitRequest, decideRequests };
};

// ============================================================================
// SECTION: nameApproval.store.ts
// ============================================================================

// ============================================================================
// Apxio HRMS — Structured Name Parts (First / Middle / Last) & Super Admin
// Name Exception Approval Gate (`apxio_name_approvals_v1`)
// ============================================================================


export const NAME_APPROVAL_KEY = 'apxio_name_approvals_v1';

export interface NameParts {
  firstName: string;
  middleName: string;
  lastName: string;
}

export interface NameApprovalRecord extends NameParts {
  associateId: string;
  superAdminApproved: boolean;
  approvedBy?: string;
  approvedOn?: string;
  requestedOn?: string;
  linkedFlagTicketNo?: string;
  note?: string;
}

export const splitFullName = (fullName?: string): NameParts => {
  const tokens = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { firstName: '', middleName: '', lastName: '' };
  if (tokens.length === 1) return { firstName: tokens[0], middleName: '', lastName: '' };
  if (tokens.length === 2) return { firstName: tokens[0], middleName: '', lastName: tokens[1] };
  return {
    firstName: tokens[0],
    middleName: tokens.slice(1, -1).join(' '),
    lastName: tokens[tokens.length - 1],
  };
};

export const composeFullName = (parts: NameParts): string =>
  [parts.firstName.trim(), parts.middleName.trim(), parts.lastName.trim()]
    .filter(Boolean)
    .join(' ');

/**
 * Policy: If Middle Name OR Last Name is absent, Super Admin approval is required
 * before completing onboarding (Confirm Day-1 Joining / direct Confirmed save).
 */
export const requiresSuperAdminNameApproval = (parts: NameParts): boolean =>
  !parts.middleName.trim() || !parts.lastName.trim();

export const loadNameApprovals = (): Record<string, NameApprovalRecord> => {
  try {
    const raw = storageRepo.getItem(NAME_APPROVAL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, NameApprovalRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const persistNameApprovals = (map: Record<string, NameApprovalRecord>): void => {
  try {
    storageRepo.setItem(NAME_APPROVAL_KEY, JSON.stringify(map));
    notifyAuxStoreChanged(NAME_APPROVAL_KEY);
  } catch {
    // ignore quota issues
  }
};

export const useNameApprovals = () => {
  const [map, setMap] = useState<Record<string, NameApprovalRecord>>(loadNameApprovals);

  useEffect(() => {
    const sync = (): void => setMap(loadNameApprovals());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const getPartsForAssociate = (associateId: string, fallbackFullName: string): NameParts => {
    const rec = map[associateId];
    if (rec && rec.firstName.trim()) {
      return {
        firstName: rec.firstName,
        middleName: rec.middleName,
        lastName: rec.lastName,
      };
    }
    return splitFullName(fallbackFullName);
  };

  const getRecord = (associateId: string): NameApprovalRecord | undefined => map[associateId];

  const isOnboardingBlockedByName = (associateId: string, fallbackFullName: string): boolean => {
    const parts = getPartsForAssociate(associateId, fallbackFullName);
    if (!requiresSuperAdminNameApproval(parts)) return false;
    return !map[associateId]?.superAdminApproved;
  };

  const saveNameParts = (associateId: string, parts: NameParts): void => {
    const cur = loadNameApprovals();
    const prev = cur[associateId];
    const stillNeeds = requiresSuperAdminNameApproval(parts);
    const next: Record<string, NameApprovalRecord> = {
      ...cur,
      [associateId]: {
        associateId,
        firstName: parts.firstName.trim(),
        middleName: parts.middleName.trim(),
        lastName: parts.lastName.trim(),
        superAdminApproved: stillNeeds ? Boolean(prev?.superAdminApproved) : false,
        approvedBy: stillNeeds ? prev?.approvedBy : undefined,
        approvedOn: stillNeeds ? prev?.approvedOn : undefined,
        requestedOn: stillNeeds ? prev?.requestedOn : undefined,
        linkedFlagTicketNo: stillNeeds ? prev?.linkedFlagTicketNo : undefined,
        note: stillNeeds ? prev?.note : undefined,
      },
    };
    setMap(next);
    persistNameApprovals(next);
  };

  const markNameExceptionRequested = (
    associateId: string,
    parts: NameParts,
    ticketNo: string,
    requestedOn: string
  ): void => {
    const cur = loadNameApprovals();
    const prev = cur[associateId];
    const next: Record<string, NameApprovalRecord> = {
      ...cur,
      [associateId]: {
        associateId,
        firstName: parts.firstName.trim(),
        middleName: parts.middleName.trim(),
        lastName: parts.lastName.trim(),
        superAdminApproved: Boolean(prev?.superAdminApproved),
        approvedBy: prev?.approvedBy,
        approvedOn: prev?.approvedOn,
        requestedOn,
        linkedFlagTicketNo: ticketNo,
        note: 'Pending Super Admin name exception approval',
      },
    };
    setMap(next);
    persistNameApprovals(next);
  };

  const approveNameException = (
    associateId: string,
    parts: NameParts,
    approvedBy: string,
    approvedOn: string
  ): void => {
    const cur = loadNameApprovals();
    const prev = cur[associateId];
    const next: Record<string, NameApprovalRecord> = {
      ...cur,
      [associateId]: {
        associateId,
        firstName: parts.firstName.trim(),
        middleName: parts.middleName.trim(),
        lastName: parts.lastName.trim(),
        superAdminApproved: true,
        approvedBy,
        approvedOn,
        requestedOn: prev?.requestedOn,
        linkedFlagTicketNo: prev?.linkedFlagTicketNo,
        note: `Approved by Super Admin (${approvedBy})`,
      },
    };
    setMap(next);
    persistNameApprovals(next);
  };

  return {
    nameApprovals: map,
    getPartsForAssociate,
    getRecord,
    isOnboardingBlockedByName,
    saveNameParts,
    markNameExceptionRequested,
    approveNameException,
  };
};

// ============================================================================
// SECTION: leaveRequests.store.ts
// ============================================================================

// ============================================================================
// Apxio HRMS — Multi-Day Leave Applications Store (ESS -> Client Approval Lock)
// Supports CL, SL, EL, Comp-Off (CO), Maternity (ML), Paternity (PTL),
// Unpaid/LOP (LOP), and Other Paid Leave (OTHER_PAID — strict client approval).
// Persisted in `apxio_leave_requests_v1` (bundled automatically in JSON Backup)
// ============================================================================


export type LeaveCategory =
  | 'CL'
  | 'SL'
  | 'EL'
  | 'CO'
  | 'ML'
  | 'PTL'
  | 'LOP'
  | 'OTHER_PAID';

export type LeaveRequestStatus = 'Pending' | 'Approved' | 'Rejected' | 'Withdrawn';

export interface LeaveTypeMeta {
  code: LeaveCategory;
  label: string;
  shortTag: string;
  paid: boolean;
  attendanceStatus: 'L' | 'A';
  requiresExplanation: boolean;
  strictClientApproval: boolean;
  genderOnly?: 'Female' | 'Male';
  defaultMaxDays?: number;
  badgeCls: string;
}

export const LEAVE_TYPE_META: Record<LeaveCategory, LeaveTypeMeta> = {
  CL: {
    code: 'CL',
    label: 'Casual Leave (CL)',
    shortTag: 'CL',
    paid: true,
    attendanceStatus: 'L',
    requiresExplanation: false,
    strictClientApproval: false,
    badgeCls: 'bg-cyan-500/15 text-cyan-300',
  },
  SL: {
    code: 'SL',
    label: 'Sick Leave (SL)',
    shortTag: 'SL',
    paid: true,
    attendanceStatus: 'L',
    requiresExplanation: false,
    strictClientApproval: false,
    badgeCls: 'bg-amber-500/15 text-amber-300',
  },
  EL: {
    code: 'EL',
    label: 'Earned / Privilege Leave (EL)',
    shortTag: 'EL',
    paid: true,
    attendanceStatus: 'L',
    requiresExplanation: false,
    strictClientApproval: false,
    badgeCls: 'bg-indigo-500/15 text-indigo-300',
  },
  CO: {
    code: 'CO',
    label: 'Compensatory Off (Comp-Off)',
    shortTag: 'CO',
    paid: true,
    attendanceStatus: 'L',
    requiresExplanation: false,
    strictClientApproval: true,
    badgeCls: 'bg-teal-500/15 text-teal-300',
  },
  ML: {
    code: 'ML',
    label: 'Maternity Leave (26 Weeks Statutory)',
    shortTag: 'ML',
    paid: true,
    attendanceStatus: 'L',
    requiresExplanation: false,
    strictClientApproval: true,
    genderOnly: 'Female',
    defaultMaxDays: 182,
    badgeCls: 'bg-fuchsia-500/15 text-fuchsia-300',
  },
  PTL: {
    code: 'PTL',
    label: 'Paternity Leave',
    shortTag: 'PTL',
    paid: true,
    attendanceStatus: 'L',
    requiresExplanation: false,
    strictClientApproval: true,
    genderOnly: 'Male',
    defaultMaxDays: 15,
    badgeCls: 'bg-sky-500/15 text-sky-300',
  },
  LOP: {
    code: 'LOP',
    label: 'Unpaid Leave / LOP (LWP)',
    shortTag: 'LOP',
    paid: false,
    attendanceStatus: 'A',
    requiresExplanation: true,
    strictClientApproval: false,
    badgeCls: 'bg-rose-500/15 text-rose-300',
  },
  OTHER_PAID: {
    code: 'OTHER_PAID',
    label: 'Other Paid Leave (Special / Bereavement)',
    shortTag: 'OPL',
    paid: true,
    attendanceStatus: 'L',
    requiresExplanation: true,
    strictClientApproval: true,
    badgeCls: 'bg-violet-500/15 text-violet-300',
  },
};

export const getLeaveTypeMeta = (code: string): LeaveTypeMeta => {
  const key = code.toUpperCase() as LeaveCategory;
  return LEAVE_TYPE_META[key] ?? LEAVE_TYPE_META.EL;
};

/**
 * Returns applicable leave categories for an associate based on gender,
 * client leave policy quotas, and earned Comp-Off balance.
 */
export const getApplicableLeaveTypes = (params: {
  gender?: string;
  clQuota?: number;
  slQuota?: number;
  elQuota?: number;
  compOffBalance?: number;
}): LeaveTypeMeta[] => {
  const g = (params.gender ?? '').trim().toLowerCase();
  const isFemale = g === 'female' || g === 'f';
  const isMale = g === 'male' || g === 'm';

  const list: LeaveTypeMeta[] = [];
  if ((params.clQuota ?? 1) > 0) list.push(LEAVE_TYPE_META.CL);
  if ((params.slQuota ?? 1) > 0) list.push(LEAVE_TYPE_META.SL);
  if ((params.elQuota ?? 1) > 0) list.push(LEAVE_TYPE_META.EL);
  if ((params.compOffBalance ?? 0) > 0) list.push(LEAVE_TYPE_META.CO);
  if (isFemale) list.push(LEAVE_TYPE_META.ML);
  if (isMale) list.push(LEAVE_TYPE_META.PTL);
  list.push(LEAVE_TYPE_META.OTHER_PAID);
  list.push(LEAVE_TYPE_META.LOP);
  return list;
};

export interface LeaveApplication {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  clientId: string;
  clientName: string;
  leaveType: LeaveCategory;
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
  halfDay: boolean;
  days: number;
  reason: string;
  /** Mandatory detailed justification for Other Paid Leave */
  customExplanation?: string;
  strictClientApproval?: boolean;
  status: LeaveRequestStatus;
  appliedOn: string;
  reviewedBy?: string;
  reviewedOn?: string;
  reviewRemark?: string;
  /** True once approved by Client Portal — 1 genuine correction allowed, then Super Admin only */
  lockedByClientApproval?: boolean;
  /** Tracks 1-time genuine-mistake re-edit (0 = 1 edit allowed; >= 1 = Super Admin only) */
  revisionCount?: number;
}

export const LEAVE_REQUESTS_KEY = 'apxio_leave_requests_v1';

export const calculateLeaveDays = (
  fromIso: string,
  toIso: string,
  halfDay: boolean
): number => {
  if (!fromIso) return 0;
  const effectiveTo = toIso && toIso >= fromIso ? toIso : fromIso;
  const start = new Date(`${fromIso}T00:00:00`).getTime();
  const end = new Date(`${effectiveTo}T00:00:00`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  const inclusiveDays = Math.round((end - start) / 86_400_000) + 1;
  if (halfDay && inclusiveDays === 1) return 0.5;
  return inclusiveDays;
};

export const loadLeaveRequests = (): LeaveApplication[] => {
  try {
    const raw = storageRepo.getItem(LEAVE_REQUESTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LeaveApplication[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const persistLeaveRequests = (list: LeaveApplication[]): void => {
  try {
    storageRepo.setItem(LEAVE_REQUESTS_KEY, JSON.stringify(list));
    notifyAuxStoreChanged(LEAVE_REQUESTS_KEY);
  } catch {
    // Ignore storage quota issues
  }
};

/** Shared reactive hook so Associate ESS, Client Portal & Agency Ops stay in sync live */
export const useLeaveRequests = () => {
  const [requests, setRequestsState] = useState<LeaveApplication[]>(loadLeaveRequests);

  useEffect(() => {
    const sync = (): void => setRequestsState(loadLeaveRequests());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const updateRequests = (
    updater: (prev: LeaveApplication[]) => LeaveApplication[]
  ): void => {
    const next = updater(loadLeaveRequests());
    setRequestsState(next);
    persistLeaveRequests(next);
  };

  return {
    requests,
    updateRequests,
  };
};
