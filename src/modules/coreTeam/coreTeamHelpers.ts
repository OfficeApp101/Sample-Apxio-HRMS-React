// ============================================================================
// Apxio HRMS — Core Team Pure Helpers (Internal Client Shim, Cycle Resolution,
// Reporting Manager Directory, Validators, State-Wise Leave & Insurance Policy,
// Holiday Calendar Filtering, Monthly Leave Capping & CSV Export)
// ============================================================================

import type {
  AgencyProfile,
  Associate,
  AssociateLeaveRecord,
  ClientAccount,
  CycleAssociateOverride,
  Gender,
  IndianState,
  PayrollCycle,
  UserAccount,
} from '../../types/hrms.types';
import { STATE_LEAVE_POLICY_PRESETS, getCycleMeta, getTodayIso } from '../../config/statutory.config';
import { addMonths, csvEsc } from '../../engine/formatters';
import { mintId } from '../../engine/idGenerator';
import type {
  CoreCompanyLeavePolicy,
  CoreHolidayEntry,
  CoreLeaveTypeCode,
  CoreMemberInsuranceConfig,
  CoreMemberLeavePolicy,
  InternalLeaveEntry,
} from '../../services/internalStaff.store';

export const CORE_DEPARTMENTS = [
  'Management',
  'HR Ops',
  'Recruitment',
  'Payroll & Finance',
  'Compliance & Legal',
  'Client Servicing',
  'IT & Product',
  'Admin & Operations',
] as const;

export const CORE_LEAVE_QUOTA = {
  CL: 12,
  SL: 10,
  EL: 18,
  OPT: 2,
  OPL: 0,
  PTL: 15,
  ML_WEEKS: 26,
} as const;

export { STATE_LEAVE_POLICY_PRESETS };

/** Strictly checks for 10 numeric digits only (no prefix restriction). */
export const validateMobile10 = (raw: string): { valid: boolean; clean: string; message?: string } => {
  const clean = (raw || '').replace(/\D/g, '').slice(0, 10);
  if (!clean) {
    return { valid: false, clean: '', message: 'Mobile number is required (10 digits).' };
  }
  if (!/^\d{10}$/.test(clean)) {
    return {
      valid: false,
      clean,
      message: `Mobile number must be exactly 10 digits (${clean.length}/10).`,
    };
  }
  return { valid: true, clean };
};

export const defaultCoreLeavePolicy = (gender: Gender = 'Male'): CoreMemberLeavePolicy => ({
  clApplicable: true,
  casualLeaves: CORE_LEAVE_QUOTA.CL,
  slApplicable: true,
  sickLeaves: CORE_LEAVE_QUOTA.SL,
  elApplicable: true,
  earnedLeaves: CORE_LEAVE_QUOTA.EL,
  optApplicable: true,
  optionalLeaves: CORE_LEAVE_QUOTA.OPT,
  oplApplicable: true,
  otherPaidLeaves: CORE_LEAVE_QUOTA.OPL,
  coApplicable: true,
  mlApplicable: gender === 'Female',
  maternityWeeks: CORE_LEAVE_QUOTA.ML_WEEKS,
  ptlApplicable: gender !== 'Female',
  paternityLeaves: CORE_LEAVE_QUOTA.PTL,
  maxCarryForwardEl: 45,
  maxEncashmentDays: 45,
  maxClPerMonth: 0,
  maxSlPerMonth: 0,
  maxElPerMonth: 0,
  maxOptPerMonth: 0,
  maxCoPerMonth: 0,
  maxOplPerMonth: 0,
  maxConsecutiveCl: 3,
  minNoticeDaysEl: 7,
  slMedicalCertAfterDays: 3,
  encashmentMode: 'EXIT_ONLY',
  sandwichRuleEnabled: false,
});

export const defaultHqLeavePolicy = (): CoreCompanyLeavePolicy => ({
  mode: 'State S&E Act',
  defaultPolicy: {
    ...defaultCoreLeavePolicy('Male'),
    mlApplicable: true,
    ptlApplicable: true,
  },
  stateOverrides: {},
});

export const resolveHqLeavePolicyForState = (
  hqPolicy: CoreCompanyLeavePolicy | undefined,
  state: IndianState | undefined,
  gender: Gender = 'Male'
): CoreMemberLeavePolicy => {
  const baseDefault = hqPolicy?.defaultPolicy
    ? { ...defaultCoreLeavePolicy(gender), ...hqPolicy.defaultPolicy }
    : defaultCoreLeavePolicy(gender);

  let merged: CoreMemberLeavePolicy = { ...baseDefault };

  if (hqPolicy?.mode !== 'Custom Company Policy' && state) {
    const preset = STATE_LEAVE_POLICY_PRESETS[state];
    const override = hqPolicy?.stateOverrides?.[state];
    merged = {
      ...merged,
      ...(preset ?? {}),
      ...(override ?? {}),
    };
  }

  // Always respect gender eligibility for statutory ML / PTL
  return {
    ...merged,
    mlApplicable: gender === 'Female' ? Boolean(merged.mlApplicable) : false,
    ptlApplicable: gender !== 'Female' ? Boolean(merged.ptlApplicable) : false,
  };
};

export const getCoreMemberLeavePolicy = (
  map: Record<string, CoreMemberLeavePolicy> | undefined,
  staffId: string,
  gender: Gender = 'Male',
  hqLeavePolicy?: CoreCompanyLeavePolicy,
  state?: IndianState
): CoreMemberLeavePolicy => {
  // HQ & Branch/State rules are strictly authoritative once configured
  if (hqLeavePolicy) {
    return resolveHqLeavePolicyForState(hqLeavePolicy, state, gender);
  }
  const saved = map?.[staffId];
  const base = defaultCoreLeavePolicy(gender);
  return saved ? { ...base, ...saved } : base;
};

export const defaultCoreInsuranceConfig = (member?: Partial<Associate>): CoreMemberInsuranceConfig => {
  const tags = member?.insuranceTags ?? ['GMC', 'GPA'];
  const gmcEnabled = tags.includes('GMC');
  const gpaEnabled = tags.includes('GPA');
  const ecEnabled = tags.includes('EC') || tags.includes('WC');
  const gtlEnabled = tags.includes('GTL');
  const existingTotal = Math.max(0, Math.round(member?.insuranceMonthlyCost ?? 0));
  return {
    gmcEnabled,
    gmcSumInsured: '₹5L',
    gmcCoverageType: 'Family Floater',
    gmcPremium: gmcEnabled ? existingTotal : 0,
    gpaEnabled,
    gpaPremium: 0,
    ecEnabled,
    ecPremium: 0,
    gtlEnabled,
    gtlPremium: 0,
  };
};

export const getCoreMemberInsuranceConfig = (
  map: Record<string, CoreMemberInsuranceConfig> | undefined,
  member?: Partial<Associate>,
  hqInsurancePolicy?: CoreMemberInsuranceConfig
): CoreMemberInsuranceConfig => {
  // HQ Insurance policy is strictly authoritative once configured
  if (hqInsurancePolicy) {
    return { ...defaultCoreInsuranceConfig(member), ...hqInsurancePolicy };
  }
  const saved = member?.id ? map?.[member.id] : undefined;
  const base = defaultCoreInsuranceConfig(member);
  return saved ? { ...base, ...saved } : base;
};

export const summarizeCoreInsurance = (
  cfg: CoreMemberInsuranceConfig,
  esicApplicable: boolean
): { total: number; tags: string[]; ecSuppressedByEsic: boolean } => {
  const tags: string[] = [];
  let total = 0;
  if (cfg.gmcEnabled) {
    tags.push('GMC');
    total += Math.max(0, Math.round(cfg.gmcPremium || 0));
  }
  if (cfg.gpaEnabled) {
    tags.push('GPA');
    total += Math.max(0, Math.round(cfg.gpaPremium || 0));
  }
  const ecSuppressedByEsic = Boolean(cfg.ecEnabled && esicApplicable);
  if (cfg.ecEnabled && !esicApplicable) {
    tags.push('EC');
    total += Math.max(0, Math.round(cfg.ecPremium || 0));
  }
  if (cfg.gtlEnabled) {
    tags.push('GTL');
    total += Math.max(0, Math.round(cfg.gtlPremium || 0));
  }
  return { total, tags, ecSuppressedByEsic };
};

export const getStandardIndiaHolidaysForYear = (year: number): CoreHolidayEntry[] => {
  const y = String(year);
  return [
    { id: `hol-${y}-0101`, dateIso: `${y}-01-01`, name: "New Year's Day", type: 'Optional', officeScope: 'ALL' },
    { id: `hol-${y}-0126`, dateIso: `${y}-01-26`, name: 'Republic Day', type: 'Mandatory', officeScope: 'ALL' },
    { id: `hol-${y}-0304`, dateIso: `${y}-03-04`, name: 'Holi (Editable Date)', type: 'Mandatory', officeScope: 'ALL' },
    { id: `hol-${y}-0403`, dateIso: `${y}-04-03`, name: 'Good Friday (Editable Date)', type: 'Optional', officeScope: 'ALL' },
    { id: `hol-${y}-0501`, dateIso: `${y}-05-01`, name: 'Maharashtra / Labour Day', type: 'Mandatory', officeScope: 'ALL' },
    { id: `hol-${y}-0815`, dateIso: `${y}-08-15`, name: 'Independence Day', type: 'Mandatory', officeScope: 'ALL' },
    { id: `hol-${y}-0914`, dateIso: `${y}-09-14`, name: 'Ganesh Chaturthi (Editable Date)', type: 'Optional', officeScope: 'ALL' },
    { id: `hol-${y}-1002`, dateIso: `${y}-10-02`, name: 'Gandhi Jayanti', type: 'Mandatory', officeScope: 'ALL' },
    { id: `hol-${y}-1020`, dateIso: `${y}-10-20`, name: 'Dussehra / Vijayadashami (Editable Date)', type: 'Mandatory', officeScope: 'ALL' },
    { id: `hol-${y}-1108`, dateIso: `${y}-11-08`, name: 'Diwali / Deepavali (Editable Date)', type: 'Mandatory', officeScope: 'ALL' },
    { id: `hol-${y}-1225`, dateIso: `${y}-12-25`, name: 'Christmas Day', type: 'Optional', officeScope: 'ALL' },
  ];
};

export const getCoreHolidaysFiltered = (
  holidays: CoreHolidayEntry[],
  year: number,
  officeLabel: string,
  state?: IndianState
): CoreHolidayEntry[] => {
  const prefix = `${year}-`;
  return holidays
    .filter((h) => {
      if (!h.dateIso.startsWith(prefix)) return false;
      if (officeLabel === 'ALL') return true;
      if (h.officeScope === 'ALL' || h.officeScope === officeLabel) return true;
      if (state && h.state && h.state === state && h.officeScope === 'STATE') return true;
      return false;
    })
    .sort((a, b) => a.dateIso.localeCompare(b.dateIso));
};

export const getCoreApprovedLeaveUsage = (
  entries: ReadonlyArray<InternalLeaveEntry>,
  staffId: string
): Record<CoreLeaveTypeCode, number> => {
  const out: Record<CoreLeaveTypeCode, number> = {
    CL: 0,
    SL: 0,
    EL: 0,
    OPT: 0,
    CO: 0,
    ML: 0,
    PTL: 0,
    OPL: 0,
    LOP: 0,
  };
  for (const e of entries) {
    if (e.staffId === staffId && e.status === 'Approved') {
      out[e.leaveType] = (out[e.leaveType] ?? 0) + (Number(e.days) || 0);
    }
  }
  return out;
};

/**
 * Single source of truth for Core Team leave usage across all 9 leave types.
 * Uses approved `leaveEntries` as authoritative; preserves legacy `leavesMap` CL/SL/EL
 * totals only when no approved `leaveEntries` exist yet for that staff member.
 */
export const getCoreUnifiedLeaveUsage = (
  entries: ReadonlyArray<InternalLeaveEntry>,
  leavesMap: Record<string, AssociateLeaveRecord> | undefined,
  staffId: string
): Record<CoreLeaveTypeCode, number> => {
  const approved = getCoreApprovedLeaveUsage(entries, staffId);
  const hasApprovedEntries = entries.some((e) => e.staffId === staffId && e.status === 'Approved');
  if (hasApprovedEntries) return approved;
  const legacy = leavesMap?.[staffId];
  if (!legacy) return approved;
  return {
    ...approved,
    CL: Math.max(0, Number(legacy.clUsed) || 0),
    SL: Math.max(0, Number(legacy.slUsed) || 0),
    EL: Math.max(0, Number(legacy.elUsed) || 0),
  };
};

/**
 * Rebuilds `leavesMap` strictly from `leaveEntries` so legacy consumers (payslips / F&F)
 * never drift out of sync with approved/rejected/withdrawn leave entries.
 */
export const syncCoreLeavesMapFromEntries = (
  entries: ReadonlyArray<InternalLeaveEntry>,
  prevLeavesMap: Record<string, AssociateLeaveRecord>
): Record<string, AssociateLeaveRecord> => {
  const next: Record<string, AssociateLeaveRecord> = { ...prevLeavesMap };
  const touchedStaff = new Set<string>(entries.map((e) => e.staffId));
  for (const staffId of touchedStaff) {
    const staffEntries = entries.filter((e) => e.staffId === staffId);
    const approved = getCoreApprovedLeaveUsage(staffEntries, staffId);
    const pendingRequests = staffEntries.filter((e) => e.status === 'Pending').length;
    const latestApproved = staffEntries
      .filter((e) => e.status === 'Approved')
      .map((e) => e.toDate)
      .sort()
      .pop();
    const prev = prevLeavesMap[staffId];
    next[staffId] = {
      ...(prev ?? { clUsed: 0, slUsed: 0, elUsed: 0, pendingRequests: 0, lastLeaveDate: '—' }),
      clUsed: approved.CL,
      slUsed: approved.SL,
      elUsed: approved.EL,
      pendingRequests,
      lastLeaveDate: latestApproved || prev?.lastLeaveDate || '—',
    };
  }
  return next;
};

export const getCoreMonthlyCapForType = (
  pol: CoreMemberLeavePolicy,
  leaveType: CoreLeaveTypeCode
): number => {
  if (leaveType === 'CL') return Math.max(0, pol.maxClPerMonth ?? 0);
  if (leaveType === 'SL') return Math.max(0, pol.maxSlPerMonth ?? 0);
  if (leaveType === 'EL') return Math.max(0, pol.maxElPerMonth ?? 0);
  if (leaveType === 'OPT') return Math.max(0, pol.maxOptPerMonth ?? 0);
  if (leaveType === 'CO') return Math.max(0, pol.maxCoPerMonth ?? 0);
  if (leaveType === 'OPL') return Math.max(0, pol.maxOplPerMonth ?? 0);
  return 0;
};

export const countCoreLeaveDaysByMonth = (
  entries: ReadonlyArray<InternalLeaveEntry>,
  staffId: string,
  leaveType: CoreLeaveTypeCode,
  fromIso: string,
  toIso: string,
  newDays: number
): { month: string; existingDays: number; addedDays: number; totalDays: number }[] => {
  const expand = (f: string, t: string, totalDays: number): Map<string, number> => {
    const out = new Map<string, number>();
    const start = new Date(`${f}T00:00:00`);
    const end = new Date(`${t}T00:00:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return out;
    const cal: string[] = [];
    const cur = new Date(start.getTime());
    while (cur <= end && cal.length < 366) {
      cal.push(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`);
      cur.setDate(cur.getDate() + 1);
    }
    if (cal.length === 0) return out;
    const per = totalDays / cal.length;
    cal.forEach((ym) => out.set(ym, (out.get(ym) ?? 0) + per));
    return out;
  };
  const added = expand(fromIso, toIso, newDays);
  const existing = new Map<string, number>();
  entries
    .filter((e) => e.staffId === staffId && e.leaveType === leaveType && e.status !== 'Rejected')
    .forEach((e) => expand(e.fromDate, e.toDate, e.days).forEach((v, ym) => existing.set(ym, (existing.get(ym) ?? 0) + v)));

  return Array.from(added.entries()).map(([month, add]) => {
    const ex = Math.round((existing.get(month) ?? 0) * 10) / 10;
    const ad = Math.round(add * 10) / 10;
    return { month, existingDays: ex, addedDays: ad, totalDays: Math.round((ex + ad) * 10) / 10 };
  });
};

export interface ReportingManagerOption {
  value: string;
  label: string;
  group: 'Leadership & Approvers' | 'Core Team Leads';
}

/** Kept as empty fallback; leadership managers are derived dynamically from active Users & Core Team */
export const DEFAULT_LEADERSHIP_MANAGERS: ReportingManagerOption[] = [];

export const buildReportingManagerOptions = (
  users: UserAccount[],
  staff: Associate[],
  excludeStaffId?: string
): ReportingManagerOption[] => {
  const out: ReportingManagerOption[] = [];
  const seenNames = new Set<string>();

  const pushOpt = (opt: ReportingManagerOption, dedupeName: string) => {
    const key = dedupeName.trim().toLowerCase();
    if (!key || seenNames.has(key)) return;
    seenNames.add(key);
    out.push(opt);
  };

  const prioritizedUsers = [...users]
    .filter((u) => u.status === 'Active' && (u.role === 'Super Admin' || u.role === 'HR Head' || u.role === 'Recruitment Lead' || u.role === 'Finance Checker'))
    .sort((a, b) => {
      const rank = (r: UserAccount['role']) => (r === 'Super Admin' ? 0 : r === 'HR Head' ? 1 : 2);
      return rank(a.role) - rank(b.role);
    });

  for (const u of prioritizedUsers) {
    const titleTag =
      u.role === 'Super Admin'
        ? 'CEO & Founder — Super Admin'
        : u.role;
    const label = `${u.fullName} (${titleTag})`;
    pushOpt({ value: label, label, group: 'Leadership & Approvers' }, u.fullName);
  }

  for (const def of DEFAULT_LEADERSHIP_MANAGERS) {
    const baseName = def.label.split(' (')[0];
    pushOpt(def, baseName);
  }

  for (const m of staff) {
    if (m.id === excludeStaffId || m.status === 'Exited') continue;
    const label = `${m.fullName} (${m.role || 'Core Team'} — ${m.department || 'Core'})`;
    pushOpt({ value: label, label, group: 'Core Team Leads' }, m.fullName);
  }

  return out;
};

/**
 * Synthetic internal employer account passed into engines that expect a ClientAccount
 * (letters, joining kit, F&F, Net Pay Sheet, payslips, salary solver) — zero client billing/markup.
 */
export const buildInternalEmployerClient = (
  agency: AgencyProfile,
  insuranceOverride?: CoreMemberInsuranceConfig,
  leaveOverride?: CoreMemberLeavePolicy
): ClientAccount => ({
  id: 'INTERNAL',
  clientCode: 'CORE',
  name: agency.legalName || 'Apxio Internal',
  industry: 'Corporate HQ / Core Team',
  gstin: agency.gstin,
  panNumber: agency.pan,
  state: agency.state,
  onboardingDate: '2025-01-01',
  attendanceCycleStartDay: 1,
  billingModel: 'Centralized HQ',
  paymentTermsDays: 0,
  tdsSection: '194C',
  tdsRate: 0,
  replacementGuaranteeDays: 0,
  serviceFeeType: 'Fixed Fee / Associate',
  markupPercent: 0,
  serviceFeeFixed: 0,
  transferMarkupPercent: 0,
  transferServiceFeeFixed: 0,
  onboardingFee: 0,
  transferSetupFee: 0,
  reimbursementServiceFeePercent: 0,
  contactName: agency.signatoryName || 'HR Head',
  contactEmail: agency.hrEmail || 'hr@apxio.in',
  workLocations: [
    {
      id: 'loc-core-hq',
      label: `${agency.city || 'Mumbai'} HQ`,
      address: agency.address1 || 'Corporate Office',
      city: agency.city || 'Mumbai',
      state: agency.state,
      pincode: agency.pincode || '400051',
      isSezLut: false,
      pos: [],
    },
  ],
  insurance: {
    gmcEnabled: insuranceOverride ? insuranceOverride.gmcEnabled : true,
    gmcSumInsured: insuranceOverride
      ? `${insuranceOverride.gmcSumInsured} ${insuranceOverride.gmcCoverageType}`
      : '₹5L Family Floater',
    gmcCoverageType: insuranceOverride?.gmcCoverageType ?? 'Family Floater',
    gmcSumInsuredAmount: insuranceOverride?.gmcSumInsured ?? '500000',
    gmcPremium: insuranceOverride?.gmcEnabled ? Math.max(0, insuranceOverride.gmcPremium) : 0,
    gpaEnabled: insuranceOverride ? insuranceOverride.gpaEnabled : true,
    gpaPremium: insuranceOverride?.gpaEnabled ? Math.max(0, insuranceOverride.gpaPremium) : 0,
    wcEnabled: insuranceOverride ? insuranceOverride.ecEnabled : false,
    wcPremium: insuranceOverride?.ecEnabled ? Math.max(0, insuranceOverride.ecPremium) : 0,
    gtlEnabled: insuranceOverride ? insuranceOverride.gtlEnabled : false,
    gtlPremium: insuranceOverride?.gtlEnabled ? Math.max(0, insuranceOverride.gtlPremium) : 0,
  },
  leavePolicy: {
    mode: 'Custom Client Policy',
    casualLeaves: leaveOverride
      ? leaveOverride.clApplicable
        ? leaveOverride.casualLeaves
        : 0
      : CORE_LEAVE_QUOTA.CL,
    sickLeaves: leaveOverride
      ? leaveOverride.slApplicable
        ? leaveOverride.sickLeaves
        : 0
      : CORE_LEAVE_QUOTA.SL,
    earnedLeaves: leaveOverride
      ? leaveOverride.elApplicable
        ? leaveOverride.earnedLeaves
        : 0
      : CORE_LEAVE_QUOTA.EL,
    paternityLeaves: leaveOverride
      ? leaveOverride.ptlApplicable
        ? leaveOverride.paternityLeaves
        : 0
      : CORE_LEAVE_QUOTA.PTL,
    maternityWeeks: leaveOverride
      ? leaveOverride.mlApplicable
        ? leaveOverride.maternityWeeks
        : 0
      : CORE_LEAVE_QUOTA.ML_WEEKS,
    maxCarryForwardEl: leaveOverride?.maxCarryForwardEl ?? 45,
    maxEncashmentDays: leaveOverride?.maxEncashmentDays ?? 45,
    maxClPerMonth: leaveOverride?.maxClPerMonth ?? 0,
    maxConsecutiveCl: leaveOverride?.maxConsecutiveCl ?? 3,
    minNoticeDaysEl: leaveOverride?.minNoticeDaysEl ?? 7,
    slMedicalCertAfterDays: leaveOverride?.slMedicalCertAfterDays ?? 3,
    sandwichRuleEnabled: Boolean(leaveOverride?.sandwichRuleEnabled),
    encashmentMode: leaveOverride?.encashmentMode ?? 'EXIT_ONLY',
  },
  status: 'Active',
});

export const makeBlankCoreMember = (
  state: IndianState = 'Maharashtra',
  existingStaff: Associate[] = [],
  nextEmpCodeOverride?: string,
  initialStatus: 'Pre-Joining' | 'Active' = 'Pre-Joining',
  applicationRef?: string
): Associate => {
  const maxNum = existingStaff.reduce((acc, s) => {
    const m = /^APX(\d+)$/i.exec(String(s.empCode || '').trim());
    return m ? Math.max(acc, Number(m[1])) : acc;
  }, 100);
  const nextCode =
    initialStatus === 'Pre-Joining' ? '' : nextEmpCodeOverride || `APX${maxNum + 1}`;
  const today = getTodayIso();
  const appRef =
    applicationRef ||
    `APP-${today.slice(2, 4)}${today.slice(5, 7)}-${existingStaff.length + 1}`;

  return {
    id: mintId('int'),
    empCode: nextCode,
    applicationRef: appRef,
    fullName: '',
    gender: 'Male',
    dob: '1994-06-15',
    fatherOrSpouseName: '',
    mobileNumber: '',
    email: '',
    residentialAddress: '',
    role: '',
    department: 'HR Ops',
    category: 'General Staffing',
    skillLevel: 'Highly Skilled',
    engagementType: 'Sourcing',
    employmentClass: 'Internal Staff',
    epsEligible: true,
    clientId: 'INTERNAL',
    clientName: 'Apxio Internal',
    location: 'Mumbai HQ',
    poNumber: '',
    state,
    status: initialStatus,
    joiningDate: getTodayIso(),
    contractEndDate: addMonths(getTodayIso(), 60),
    monthlyGross: 50_000,
    monthlyBillRate: 0,
    salaryStructure: {
      basic: 25_500,
      hra: 12_500,
      specialAllowance: 12_000,
      customComponents: [],
    },
    familyMembers: [],
    panNumber: '',
    aadhaarMasked: '',
    uanNumber: '',
    pfMemberId: '',
    esicNumber: null,
    esicLockedUntil: null,
    bankAccountLast4: '',
    bankAccountNumber: '',
    ifscCode: '',
    pfOnActuals: false,
    vpfPercent: 0,
    isInternationalWorker: false,
    isFixedTerm: false,
    isPwd: false,
    includeMonthlyBonus: false,
    includeMonthlyGratuity: true,
    includeContractualExGratia: false,
    lwfApplicable: true,
    lwwApplicable: false,
    insuranceMonthlyCost: 0,
    insuranceTags: ['GMC', 'GPA'],
    docs: {
      aadhaar: false,
      panCard: false,
      cancelledCheque: false,
      educationCert: false,
      bgvCleared: false,
    },
    joiningKitCollected: {
      form2: false,
      form11: false,
      formF: false,
      esicForm1: false,
      ndaBgv: false,
    },
    salaryHold: false,
    salaryHoldReason: '',
    arrearsAmount: 0,
    arrearsReason: '',
    payableDays: 31,
    totalDays: 31,
    overtimeHours: 0,
    timesheetStatus: 'Approved',
    clientManager: '',
  };
};

export const resolveCoreCycleMember = (
  member: Associate,
  cycle: PayrollCycle,
  override?: CycleAssociateOverride
): Associate => {
  const days = getCycleMeta(cycle).daysInMonth;
  const isZero = member.status === 'Pre-Joining' || member.status === 'Exited';
  return {
    ...member,
    ...override,
    employmentClass: 'Internal Staff',
    monthlyBillRate: 0,
    billableDays: 0,
    totalDays: days,
    payableDays: override?.payableDays ?? (isZero ? 0 : days),
    overtimeHours: override?.overtimeHours ?? member.overtimeHours ?? 0,
    arrearsAmount: override?.arrearsAmount ?? member.arrearsAmount ?? 0,
    arrearsReason: override?.arrearsReason ?? member.arrearsReason ?? '',
    variableIncentive: override?.variableIncentive ?? member.variableIncentive ?? 0,
    variableIncentiveLabel:
      override?.variableIncentiveLabel ?? member.variableIncentiveLabel ?? 'Performance Bonus',
    adhocRecovery: override?.adhocRecovery ?? member.adhocRecovery ?? 0,
    adhocRecoveryReason: override?.adhocRecoveryReason ?? member.adhocRecoveryReason ?? '',
    salaryHold: override?.salaryHold ?? member.salaryHold ?? false,
    salaryHoldReason: override?.salaryHoldReason ?? member.salaryHoldReason ?? '',
    supplementaryBatch: override?.supplementaryBatch ?? false,
  };
};

export const makeCoreAuditHash = (seed: string): string => {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `CORE-ESIGN-${(h >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
};

export const buildCoreRosterCsv = (staff: Associate[]): string => {
  const headers = [
    'Emp Code',
    'Full Name',
    'Department',
    'Role',
    'Reporting Manager',
    'Location',
    'State',
    'Status',
    'DOJ',
    'Monthly Gross',
    'Basic',
    'HRA',
    'Special Allowance',
    'Insurance Tags',
    'Insurance Monthly Cost',
    'PAN',
    'UAN',
    'ESIC',
    'Bank Account',
    'IFSC',
    'Mobile',
    'Email',
  ];
  const esc = (v: unknown): string => csvEsc(v);
  const rows = staff.map((s) => [
    s.empCode,
    s.fullName,
    s.department || '',
    s.role,
    s.clientManager || '',
    s.location,
    s.state,
    s.status,
    s.joiningDate,
    s.monthlyGross,
    s.salaryStructure.basic,
    s.salaryStructure.hra,
    s.salaryStructure.specialAllowance,
    (s.insuranceTags ?? []).join(' | '),
    s.insuranceMonthlyCost ?? 0,
    s.panNumber,
    s.uanNumber,
    s.esicNumber || '',
    s.bankAccountNumber || s.bankAccountLast4,
    s.ifscCode,
    s.mobileNumber || '',
    s.email || '',
  ]);
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
};
