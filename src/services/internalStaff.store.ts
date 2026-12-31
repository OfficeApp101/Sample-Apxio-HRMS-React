// ============================================================================
// Apxio HRMS — Isolated Internal Staff (Core Team) Store (v51)
// Stored separately in `apxio_internal_staff_v1` (bundled in JSON Backup).
// Zero cross-leak into External Associates, Client Portal, or Client Billing.
// Approvals mapped strictly to Super Admin & HR Head (`canApproveCoreTeam`).
// v51 Adds: HQ Insurance Policy, State-wise / Custom HQ Leave Policy
// (Max LE, Max CF, Monthly Caps per leave, PTL/ML, Optional OPT, OPL),
// and HQ / Branch Holiday Calendar synced to Core Team ESS & Attendance.
// ============================================================================

import { useEffect, useState } from 'react';
import type {
  AnyLetterKey,
  Associate,
  AssociateLeaveRecord,
  CycleOverridesMap,
  FnfRecord,
  IndianState,
  LetterTemplateKey,
  PayrollCycleStatus,
  SalaryAdvance,
} from '../types/hrms.types';
import type { DailyAttendanceEntry } from '../engine/attendanceAndLeave.engine';
import type { TaxDeclaration } from '../engine/tax.engine';
import type { AbscondingCase } from './ops.store';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';

export const INTERNAL_STAFF_STORAGE_KEY = 'apxio_internal_staff_v1';

export interface CoreMemberLeavePolicy {
  clApplicable: boolean;
  casualLeaves: number;
  slApplicable: boolean;
  sickLeaves: number;
  elApplicable: boolean;
  earnedLeaves: number;
  /** Optional / Restricted Holidays leave quota provision */
  optApplicable?: boolean;
  optionalLeaves?: number;
  /** Other Paid Leave (OPL) provision */
  oplApplicable?: boolean;
  otherPaidLeaves?: number;
  coApplicable: boolean;
  mlApplicable: boolean;
  maternityWeeks: number;
  ptlApplicable: boolean;
  paternityLeaves: number;
  maxCarryForwardEl: number;
  /** Maximum Leave Encashment (LE) days */
  maxEncashmentDays: number;
  /** Per-leave monthly capping (0 = unlimited) */
  maxClPerMonth?: number;
  maxSlPerMonth?: number;
  maxElPerMonth?: number;
  maxOptPerMonth?: number;
  maxCoPerMonth?: number;
  maxOplPerMonth?: number;
  maxConsecutiveCl?: number;
  minNoticeDaysEl?: number;
  slMedicalCertAfterDays?: number;
  encashmentMode?: 'EXIT_ONLY' | 'JANUARY_PAYROLL';
  sandwichRuleEnabled: boolean;
}

export interface CoreCompanyLeavePolicy {
  mode: 'State S&E Act' | 'Custom Company Policy';
  defaultPolicy: CoreMemberLeavePolicy;
  stateOverrides: Partial<Record<IndianState, Partial<CoreMemberLeavePolicy>>>;
}

export interface CoreHolidayEntry {
  id: string;
  dateIso: string;
  name: string;
  type: 'Mandatory' | 'Optional';
  /** 'ALL' for company-wide holiday or exact AgencyOffice.officeLabel */
  officeScope: string;
  state?: IndianState;
}

export interface CoreMemberInsuranceConfig {
  gmcEnabled: boolean;
  gmcSumInsured: string;
  gmcCoverageType: 'Self Only' | 'Family Floater';
  gmcPremium: number;
  gpaEnabled: boolean;
  gpaPremium: number;
  ecEnabled: boolean;
  ecPremium: number;
  gtlEnabled: boolean;
  gtlPremium: number;
}

export interface InternalExpenseClaim {
  id: string;
  staffId: string;
  staffName: string;
  department: string;
  category: 'Travel' | 'Meals' | 'Software / Internet' | 'Office Supplies' | 'Other';
  billDate: string;
  amount: number;
  notes: string;
  receiptRef?: string;
  status: 'Pending' | 'Approved' | 'Paid' | 'Rejected';
  approvedBy?: string;
  approvedOn?: string;
  paidOn?: string;
  decisionNote?: string;
}

export type CoreLeaveTypeCode = 'CL' | 'SL' | 'EL' | 'OPT' | 'CO' | 'ML' | 'PTL' | 'OPL' | 'LOP';

export interface InternalLeaveEntry {
  id: string;
  staffId: string;
  staffName: string;
  leaveType: CoreLeaveTypeCode;
  fromDate: string;
  toDate: string;
  days: number;
  isHalfDay?: boolean;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  appliedOn: string;
  approvedBy?: string;
  approvedOn?: string;
  decisionNote?: string;
}

export interface InternalAttendanceReg {
  id: string;
  staffId: string;
  staffName: string;
  cycle: string;
  dateIso: string;
  requestedStatus: 'P' | 'HD' | 'OT';
  otHours?: number;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  appliedOn: string;
  approvedBy?: string;
  approvedOn?: string;
}

export interface InternalSalaryAdvance extends SalaryAdvance {
  approvalStatus?: 'Pending' | 'Approved' | 'Rejected';
  requestedBy?: string;
  approvedBy?: string;
  approvedOn?: string;
}

export interface InternalSalaryRevision {
  id: string;
  staffId: string;
  empCode: string;
  staffName: string;
  department: string;
  effectiveDate: string;
  modeLabel?: string;
  previousGross: number;
  revisedGross: number;
  previousBasic?: number;
  revisedBasic?: number;
  previousHra?: number;
  revisedHra?: number;
  previousSpecial?: number;
  revisedSpecial?: number;
  previousCtc?: number;
  revisedCtc?: number;
  basicPctOfCtc?: number;
  customComponents?: Array<{ id: string; name: string; amount: number }>;
  hikePercent: number;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  requestedBy: string;
  requestedOn: string;
  approvedBy?: string;
  approvedOn?: string;
}

export interface InternalResignation {
  id: string;
  staffId: string;
  empCode: string;
  staffName: string;
  department: string;
  resignDate: string;
  requestedLwd: string;
  approvedLwd?: string;
  reason: string;
  status: 'Pending' | 'Accepted' | 'Retained' | 'Rejected';
  approvedBy?: string;
  approvedOn?: string;
  decisionNote?: string;
}

export interface InternalAsset {
  id: string;
  staffId: string;
  empCode: string;
  staffName: string;
  assetType: 'Laptop' | 'Mobile' | 'ID Card' | 'Access Card' | 'Monitor' | 'Headset' | 'Other';
  serialNumber: string;
  issuedOn: string;
  returnedOn?: string;
  conditionNote?: string;
  status: 'Issued' | 'Returned' | 'Damaged / Lost';
}

export interface InternalMaternityCase {
  id: string;
  staffId: string;
  empCode: string;
  staffName: string;
  expectedDeliveryDate: string;
  leaveStartDate: string;
  leaveEndDate: string;
  weeksGranted: number;
  status: 'Active' | 'Completed';
  notes?: string;
}

export type CoreLetterWorkflowStatus =
  | 'Issued'
  | 'Updated - Action Required'
  | 'Accepted'
  | 'Discrepancy Flagged'
  | 'Rejected';

export interface CoreCustomLetterTemplate {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  body: string;
  requiresAcceptance: boolean;
  createdOn: string;
}

export interface InternalLetterRelease {
  id: string;
  staffId: string;
  empCode: string;
  staffName: string;
  letterKey: AnyLetterKey;
  title: string;
  customSubtitle?: string;
  customCode?: string;
  cycle: string;
  occurrenceNo: number;
  version: number;
  status: CoreLetterWorkflowStatus;
  issuedText: string;
  releasedOn: string;
  releasedBy: string;
  requiresAcceptance: boolean;
  signedAtIso?: string;
  signerName?: string;
  auditHash?: string;
  associateNote?: string;
  respondedOn?: string;
}

export interface InternalProfileChangeRequest {
  id: string;
  staffId: string;
  empCode: string;
  staffName: string;
  field: 'fullName' | 'bankAccount' | 'mobileNumber' | 'residentialAddress';
  oldValue: string;
  newValue: string;
  newIfsc?: string;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  requestedOn: string;
  approvedBy?: string;
  approvedOn?: string;
}

export interface InternalDpdpConsent {
  acceptedAt: string;
  version: string;
}

export interface InternalStaffBundle {
  staff: Associate[];
  leavesMap: Record<string, AssociateLeaveRecord>;
  memberLeavePolicies: Record<string, CoreMemberLeavePolicy>;
  memberInsuranceMap: Record<string, CoreMemberInsuranceConfig>;
  hqInsurancePolicy?: CoreMemberInsuranceConfig;
  hqLeavePolicy?: CoreCompanyLeavePolicy;
  hqHolidays: CoreHolidayEntry[];
  leaveEntries: InternalLeaveEntry[];
  claims: InternalExpenseClaim[];
  cycleOverrides: CycleOverridesMap;
  cycleStatusMap: Record<string, PayrollCycleStatus>;
  /** cycle -> staffId -> dateIso -> DailyAttendanceEntry */
  attendanceMap: Record<string, Record<string, Record<string, DailyAttendanceEntry>>>;
  regularizations: InternalAttendanceReg[];
  advances: InternalSalaryAdvance[];
  salaryRevisions: InternalSalaryRevision[];
  resignations: InternalResignation[];
  fnfs: FnfRecord[];
  assets: InternalAsset[];
  maternityCases: InternalMaternityCase[];
  abscondingCases: AbscondingCase[];
  taxDeclarations: Record<string, TaxDeclaration>;
  letterReleases: InternalLetterRelease[];
  coreLetterTemplates: Partial<Record<LetterTemplateKey, string>>;
  coreCustomLetters: CoreCustomLetterTemplate[];
  profileChangeRequests: InternalProfileChangeRequest[];
  dpdpConsents: Record<string, InternalDpdpConsent>;
}

const EMPTY_BUNDLE: InternalStaffBundle = {
  staff: [],
  leavesMap: {},
  memberLeavePolicies: {},
  memberInsuranceMap: {},
  hqHolidays: [],
  leaveEntries: [],
  claims: [],
  cycleOverrides: {},
  cycleStatusMap: {},
  attendanceMap: {},
  regularizations: [],
  advances: [],
  salaryRevisions: [],
  resignations: [],
  fnfs: [],
  assets: [],
  maternityCases: [],
  abscondingCases: [],
  taxDeclarations: {},
  letterReleases: [],
  coreLetterTemplates: {},
  coreCustomLetters: [],
  profileChangeRequests: [],
  dpdpConsents: {},
};

const dedupeById = <T extends { id: string }>(arr: T[]): T[] => {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of arr) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
};

const dedupeStaff = (arr: Associate[]): Associate[] => {
  const byId = dedupeById(arr);
  const seenKey = new Set<string>();
  const out: Associate[] = [];
  for (const s of byId) {
    const key = s.empCode?.trim()
      ? `code:${s.empCode.trim().toLowerCase()}`
      : `id:${s.id}`;
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    out.push(s);
  }
  return out;
};

const normalizeLetterRelease = (raw: Partial<InternalLetterRelease>): InternalLetterRelease => ({
  id: raw.id || `cltr-${Date.now()}`,
  staffId: raw.staffId || '',
  empCode: raw.empCode || '',
  staffName: raw.staffName || '',
  letterKey: (raw.letterKey || 'offer') as AnyLetterKey,
  title: raw.title || 'HR Letter',
  customSubtitle: raw.customSubtitle,
  customCode: raw.customCode,
  cycle: raw.cycle || 'Dec 2026',
  occurrenceNo: Math.max(1, raw.occurrenceNo ?? 1),
  version: Math.max(1, raw.version ?? 1),
  status: raw.status ?? (raw.signedAtIso ? 'Accepted' : 'Issued'),
  issuedText: raw.issuedText || '',
  releasedOn: raw.releasedOn || '',
  releasedBy: raw.releasedBy || '',
  requiresAcceptance: Boolean(raw.requiresAcceptance),
  signedAtIso: raw.signedAtIso,
  signerName: raw.signerName,
  auditHash: raw.auditHash,
  associateNote: raw.associateNote,
  respondedOn: raw.respondedOn,
});

const sanitizeBundle = (parsed: Partial<InternalStaffBundle>): InternalStaffBundle => ({
  staff: Array.isArray(parsed.staff) ? dedupeStaff(parsed.staff) : [],
  leavesMap: parsed.leavesMap && typeof parsed.leavesMap === 'object' ? parsed.leavesMap : {},
  memberLeavePolicies:
    parsed.memberLeavePolicies && typeof parsed.memberLeavePolicies === 'object'
      ? parsed.memberLeavePolicies
      : {},
  memberInsuranceMap:
    parsed.memberInsuranceMap && typeof parsed.memberInsuranceMap === 'object'
      ? parsed.memberInsuranceMap
      : {},
  hqInsurancePolicy:
    parsed.hqInsurancePolicy && typeof parsed.hqInsurancePolicy === 'object'
      ? parsed.hqInsurancePolicy
      : undefined,
  hqLeavePolicy:
    parsed.hqLeavePolicy && typeof parsed.hqLeavePolicy === 'object' && parsed.hqLeavePolicy.defaultPolicy
      ? {
          mode: parsed.hqLeavePolicy.mode === 'Custom Company Policy' ? 'Custom Company Policy' : 'State S&E Act',
          defaultPolicy: parsed.hqLeavePolicy.defaultPolicy,
          stateOverrides:
            parsed.hqLeavePolicy.stateOverrides && typeof parsed.hqLeavePolicy.stateOverrides === 'object'
              ? parsed.hqLeavePolicy.stateOverrides
              : {},
        }
      : undefined,
  hqHolidays: Array.isArray(parsed.hqHolidays)
    ? dedupeById(parsed.hqHolidays).sort((a, b) => a.dateIso.localeCompare(b.dateIso))
    : [],
  leaveEntries: Array.isArray(parsed.leaveEntries) ? dedupeById(parsed.leaveEntries) : [],
  claims: Array.isArray(parsed.claims) ? dedupeById(parsed.claims) : [],
  cycleOverrides:
    parsed.cycleOverrides && typeof parsed.cycleOverrides === 'object'
      ? parsed.cycleOverrides
      : {},
  cycleStatusMap:
    parsed.cycleStatusMap && typeof parsed.cycleStatusMap === 'object'
      ? parsed.cycleStatusMap
      : {},
  attendanceMap:
    parsed.attendanceMap && typeof parsed.attendanceMap === 'object'
      ? parsed.attendanceMap
      : {},
  regularizations: Array.isArray(parsed.regularizations) ? dedupeById(parsed.regularizations) : [],
  advances: Array.isArray(parsed.advances) ? dedupeById(parsed.advances) : [],
  salaryRevisions: Array.isArray(parsed.salaryRevisions) ? dedupeById(parsed.salaryRevisions) : [],
  resignations: Array.isArray(parsed.resignations) ? dedupeById(parsed.resignations) : [],
  fnfs: Array.isArray(parsed.fnfs) ? dedupeById(parsed.fnfs) : [],
  assets: Array.isArray(parsed.assets) ? dedupeById(parsed.assets) : [],
  maternityCases: Array.isArray(parsed.maternityCases) ? dedupeById(parsed.maternityCases) : [],
  abscondingCases: Array.isArray(parsed.abscondingCases) ? dedupeById(parsed.abscondingCases) : [],
  taxDeclarations:
    parsed.taxDeclarations && typeof parsed.taxDeclarations === 'object'
      ? parsed.taxDeclarations
      : {},
  letterReleases: Array.isArray(parsed.letterReleases)
    ? dedupeById(parsed.letterReleases.map((r) => normalizeLetterRelease(r)))
    : [],
  coreLetterTemplates:
    parsed.coreLetterTemplates && typeof parsed.coreLetterTemplates === 'object'
      ? parsed.coreLetterTemplates
      : {},
  coreCustomLetters: Array.isArray(parsed.coreCustomLetters)
    ? dedupeById(parsed.coreCustomLetters)
    : [],
  profileChangeRequests: Array.isArray(parsed.profileChangeRequests)
    ? dedupeById(parsed.profileChangeRequests)
    : [],
  dpdpConsents:
    parsed.dpdpConsents && typeof parsed.dpdpConsents === 'object'
      ? parsed.dpdpConsents
      : {},
});

export const readInternalStaffBundle = (): InternalStaffBundle => {
  try {
    const raw = storageRepo.getItem(INTERNAL_STAFF_STORAGE_KEY);
    if (!raw) return { ...EMPTY_BUNDLE };
    const parsed = JSON.parse(raw) as Partial<InternalStaffBundle>;
    return sanitizeBundle(parsed);
  } catch {
    return { ...EMPTY_BUNDLE };
  }
};

export const writeInternalStaffBundle = (bundle: InternalStaffBundle): void => {
  try {
    const clean = sanitizeBundle(bundle);
    storageRepo.setItem(INTERNAL_STAFF_STORAGE_KEY, JSON.stringify(clean));
    notifyAuxStoreChanged(INTERNAL_STAFF_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors
  }
};

export const useInternalStaff = () => {
  const [bundle, setBundle] = useState<InternalStaffBundle>(() => readInternalStaffBundle());

  useEffect(() => {
    const onAux = (e: Event) => {
      const detail = (e as CustomEvent<{ key?: string }>).detail;
      if (!detail?.key || detail.key === INTERNAL_STAFF_STORAGE_KEY || detail.key === 'restore') {
        setBundle(readInternalStaffBundle());
      }
    };
    window.addEventListener(AUX_UPDATED_EVENT, onAux);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, onAux);
  }, []);

  /**
   * StrictMode-safe atomic updater: reads latest localStorage state once, computes next
   * state cleanly OUTSIDE React's state-updater callback, persists, and syncs React state.
   */
  const updateBundle = (updater: (prev: InternalStaffBundle) => InternalStaffBundle): void => {
    const current = readInternalStaffBundle();
    const next = sanitizeBundle(updater(current));
    writeInternalStaffBundle(next);
    setBundle(next);
  };

  return {
    bundle,
    staff: bundle.staff,
    leavesMap: bundle.leavesMap,
    memberLeavePolicies: bundle.memberLeavePolicies,
    memberInsuranceMap: bundle.memberInsuranceMap,
    hqInsurancePolicy: bundle.hqInsurancePolicy,
    hqLeavePolicy: bundle.hqLeavePolicy,
    hqHolidays: bundle.hqHolidays,
    leaveEntries: bundle.leaveEntries,
    claims: bundle.claims,
    cycleOverrides: bundle.cycleOverrides,
    cycleStatusMap: bundle.cycleStatusMap,
    attendanceMap: bundle.attendanceMap,
    regularizations: bundle.regularizations,
    advances: bundle.advances,
    salaryRevisions: bundle.salaryRevisions,
    resignations: bundle.resignations,
    fnfs: bundle.fnfs,
    assets: bundle.assets,
    maternityCases: bundle.maternityCases,
    abscondingCases: bundle.abscondingCases,
    taxDeclarations: bundle.taxDeclarations,
    letterReleases: bundle.letterReleases,
    coreLetterTemplates: bundle.coreLetterTemplates,
    coreCustomLetters: bundle.coreCustomLetters,
    profileChangeRequests: bundle.profileChangeRequests,
    dpdpConsents: bundle.dpdpConsents,
    updateBundle,
  };
};
