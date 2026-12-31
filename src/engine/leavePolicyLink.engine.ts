// ============================================================================
// Apxio HRMS — Unified Leave Policy, Encashment, LWW & EC/ESIC Link Engine
// Single source of truth consumed by:
//   • Associate ESS (EssLeavesPanel, AssociateEssView)
//   • Client Portal (ClientLeaveApprovalPanel)
//   • Payroll Engine (payroll.engine.ts, PayrollEngineView, WorkspaceContext)
//   • Full & Final Settlement (fnf.engine.ts)
//   • NetPay & Billing Sheets (netPaySheet.engine.ts)
// Strictly pure TypeScript (zero React imports; safe for Cloud Phase 3).
// ============================================================================

import type {
  Associate,
  AssociateLeaveRecord,
  ClientAccount,
  ClientLeavePolicy,
  IndianState,
  PayrollCycle,
} from '../types/hrms.types';
import { CYCLE_META, STATUTORY_2026 } from '../config/statutory.config';
import { calculateCodeWages } from './codeWages';
import {
  calculateLwwEncashment,
  createDefaultLwwPolicy,
} from './lwwEngine';
import type {
  CodeWageBucket,
  CodeWagePolicyFlags,
  LwwJurisdiction,
  LwwPolicyConfig,
  SalaryComponentInput,
} from './lwwTypes';

const round1 = (v: number): number => Math.round((v + Number.EPSILON) * 10) / 10;

export const isConveyanceOrTravel = (name: string): boolean =>
  /conveyance|travel|commute|fuel/i.test(name);

export const normalizeInsuranceTagLabel = (tag: string): string =>
  tag.trim().toUpperCase() === 'WC' ? 'EC' : tag.trim();

export const normalizeLeavePolicy = (
  policy?: Partial<ClientLeavePolicy>,
  state?: IndianState
): ClientLeavePolicy => {
  const defaultJurisdiction: LwwJurisdiction =
    state === 'Maharashtra' ? 'MAHARASHTRA_SE' : 'OSH_CODE';
  const defaultLww = createDefaultLwwPolicy(defaultJurisdiction, 'ADULT');
  const mergedLww: LwwPolicyConfig = policy?.lwwPolicy
    ? { ...defaultLww, ...policy.lwwPolicy }
    : defaultLww;
  const maxCarryForwardEl =
    policy?.maxCarryForwardEl !== undefined
      ? Math.max(mergedLww.carryForwardCap, policy.maxCarryForwardEl)
      : mergedLww.carryForwardCap;
  return {
    mode: policy?.mode ?? 'State S&E Act',
    casualLeaves: Math.max(0, policy?.casualLeaves ?? 8),
    sickLeaves: Math.max(0, policy?.sickLeaves ?? 7),
    earnedLeaves: Math.max(0, policy?.earnedLeaves ?? 15),
    paternityLeaves: Math.max(0, policy?.paternityLeaves ?? 15),
    maternityWeeks: Math.max(12, Math.min(52, policy?.maternityWeeks ?? 26)),
    maxCarryForwardEl,
    maxEncashmentDays: Math.max(0, policy?.maxEncashmentDays ?? maxCarryForwardEl),
    maxClPerMonth: Math.max(0, policy?.maxClPerMonth ?? 0),
    maxConsecutiveCl: Math.max(0, policy?.maxConsecutiveCl ?? 0),
    minNoticeDaysEl: Math.max(0, policy?.minNoticeDaysEl ?? 0),
    slMedicalCertAfterDays: Math.max(0, policy?.slMedicalCertAfterDays ?? 0),
    sandwichRuleEnabled: Boolean(policy?.sandwichRuleEnabled),
    encashmentMode: policy?.encashmentMode ?? 'EXIT_ONLY',
    lwwPolicy: mergedLww,
    codeWageTreatSpecialAs: policy?.codeWageTreatSpecialAs ?? 'WAGES',
    codeWageIncludeJKInCap: Boolean(policy?.codeWageIncludeJKInCap),
  };
};

export const getCodeWageFlagsForClient = (
  policy?: Partial<ClientLeavePolicy>
): CodeWagePolicyFlags => ({
  treatSpecialAllowanceAs: policy?.codeWageTreatSpecialAs ?? 'WAGES',
  includeJKInRemunerationCap: Boolean(policy?.codeWageIncludeJKInCap),
});

const classifyCustomComponentBucket = (name: string): CodeWageBucket => {
  const n = name.toLowerCase();
  // Sec. 2(y) / 2(88) Inclusions: Basic, Dearness Allowance, Retaining Allowance
  if (/basic|dearness|\bda\b|retaining/.test(n)) return 'INCLUDED';
  // Clauses (j)-(k): Gratuity, Retrenchment Compensation, Terminal Ex-Gratia (outside 50% cap)
  if (/gratuity|retrench|ex-?gratia|severance/.test(n)) return 'OUTSIDE_J_K';
  // MoLE FAQ non-wage items: One-time leave encashment, ESOP/ESPP, actual expense reimbursements
  if (/esop|espp|reimb|actual expense|leave encash/.test(n)) return 'NON_WAGE_VARIABLE_OR_REIMB';
  // Proviso 3: Remuneration in kind (capped at 15% of total wages)
  if (/food coupon|sodexo|meal voucher|accommodation|quarter|perquisite|in-?kind/.test(n)) return 'IN_KIND';
  // Clauses (a)-(i): Bonus, Utilities, Er PF, Conveyance, Special Expenses, HRA, Award, Overtime, Commission/Incentive
  return 'EXCLUDED_A_TO_I';
};

export const buildSalaryComponentsForCodeWages = (
  asc: Associate,
  payRatio = 1,
  extras?: {
    overtimePay?: number;
    variableIncentive?: number;
    bonusProvision?: number;
    gratuityProvision?: number;
    epfEmployer?: number;
  }
): SalaryComponentInput[] => {
  const r = Math.max(0, payRatio);
  const full = asc.salaryStructure;
  const components: SalaryComponentInput[] = [];

  const basicAmt = Math.max(0, Math.round((full.basic || 0) * r));
  if (basicAmt > 0) components.push({ code: 'BASIC_DA', label: 'Basic Salary + DA', amount: basicAmt, bucket: 'INCLUDED' });
  const hraAmt = Math.max(0, Math.round((full.hra || 0) * r));
  if (hraAmt > 0) components.push({ code: 'HRA', label: 'House Rent Allowance', amount: hraAmt, bucket: 'EXCLUDED_A_TO_I' });
  const specAmt = Math.max(0, Math.round((full.specialAllowance || 0) * r));
  if (specAmt > 0) components.push({ code: 'SPECIAL_ALLOWANCE', label: 'Special Allowance', amount: specAmt, bucket: 'SPECIAL_ALLOWANCE' });

  (full.customComponents ?? []).forEach((c, idx) => {
    const amt = Math.max(0, Math.round((Number(c.amount) || 0) * r));
    if (amt <= 0) return;
    components.push({ code: `CUSTOM_${idx + 1}`, label: c.name, amount: amt, bucket: classifyCustomComponentBucket(c.name) });
  });

  if (extras?.epfEmployer && extras.epfEmployer > 0) components.push({ code: 'ER_EPF', label: 'Employer EPF Contribution', amount: Math.round(extras.epfEmployer), bucket: 'EXCLUDED_A_TO_I' });
  if (extras?.overtimePay && extras.overtimePay > 0) components.push({ code: 'OVERTIME', label: 'Overtime Pay', amount: Math.round(extras.overtimePay), bucket: 'EXCLUDED_A_TO_I' });
  if (extras?.bonusProvision && extras.bonusProvision > 0) components.push({ code: 'STAT_BONUS', label: 'Statutory Bonus', amount: Math.round(extras.bonusProvision), bucket: 'EXCLUDED_A_TO_I' });
  if (extras?.gratuityProvision && extras.gratuityProvision > 0) components.push({ code: 'GRATUITY', label: 'Gratuity Provision', amount: Math.round(extras.gratuityProvision), bucket: 'OUTSIDE_J_K' });
  if (extras?.variableIncentive && extras.variableIncentive > 0) components.push({ code: 'VARIABLE_INCENTIVE', label: 'Commission / Performance Incentive', amount: Math.round(extras.variableIncentive), bucket: 'EXCLUDED_A_TO_I' });

  return components;
};

export const isAssociateEsicApplicable = (
  asc: Pick<Associate, 'category' | 'isPwd' | 'esicLockedUntil' | 'salaryStructure' | 'monthlyGross'>,
  cycle: PayrollCycle,
  clientPolicy?: Partial<ClientLeavePolicy>
): boolean => {
  if (asc.category === 'NAPS Apprentice') return false;
  const meta = CYCLE_META[cycle];
  // ESIC Circular 10.12.2025 (w.e.f. 21.11.2025): ESIC ceiling tested on uniform Sec. 2(88) Code Wages
  const comps = buildSalaryComponentsForCodeWages(asc as Associate, 1);
  const codeWageRes = calculateCodeWages(comps, getCodeWageFlagsForClient(clientPolicy));
  const esicThreshold = asc.isPwd
    ? STATUTORY_2026.ESIC_PWD_CEILING
    : STATUTORY_2026.ESIC_GENERAL_CEILING;
  const esicLocked = Boolean(asc.esicLockedUntil && asc.esicLockedUntil >= meta.lastDayIso);
  const esicCeilingWage = Math.round(codeWageRes.codeWages);
  return esicCeilingWage > 0 && (esicCeilingWage <= esicThreshold || esicLocked);
};

export interface LeaveBalanceSnapshot {
  policy: ClientLeavePolicy;
  clQuota: number; clCredited: number; clUsed: number; clBal: number;
  slQuota: number; slCredited: number; slUsed: number; slBal: number;
  elQuota: number; elCarriedForward: number; elCredited: number; elTotalEntitled: number;
  elUsed: number; elEncashed: number; elBal: number; maxEncashableNow: number;
  coEarned: number; coUsed: number; coBal: number;
  mlQuotaDays: number; mlUsed: number; mlBal: number;
  ptlQuotaDays: number; ptlUsed: number; ptlBal: number;
  oplUsed: number; lopUsed: number;
}

export const resolveAssociateLeaveBalances = (params: {
  associate: Pick<Associate, 'gender' | 'state'>;
  clientPolicy?: Partial<ClientLeavePolicy>;
  leaveRecord?: Partial<AssociateLeaveRecord>;
  approvedRequests?: ReadonlyArray<{ leaveType: string; days: number }>;
  compOffEarnedDays?: number;
}): LeaveBalanceSnapshot => {
  const policy = normalizeLeavePolicy(params.clientPolicy, params.associate.state);
  const lv = params.leaveRecord;
  const reqs = params.approvedRequests ?? [];
  const sumReq = (code: string): number =>
    round1(reqs.filter((r) => r.leaveType === code).reduce((s, r) => s + (Number(r.days) || 0), 0));

  const clCredited = Math.max(0, lv?.clCreditedDelta ?? 0);
  const slCredited = Math.max(0, lv?.slCreditedDelta ?? 0);
  const elCarriedForward = Math.max(0, lv?.elCarriedForward ?? 0);
  const elCredited = Math.max(0, lv?.elCreditedDelta ?? 0);
  const elEncashed = Math.max(0, lv?.elEncashedDays ?? 0);
  const clUsed = Math.max(0, lv?.clUsed ?? 0);
  const slUsed = Math.max(0, lv?.slUsed ?? 0);
  const elUsed = Math.max(0, lv?.elUsed ?? 0);

  const clBal = Math.max(0, round1(policy.casualLeaves + clCredited - clUsed));
  const slBal = Math.max(0, round1(policy.sickLeaves + slCredited - slUsed));
  const elTotalEntitled = round1(policy.earnedLeaves + elCarriedForward + elCredited);
  const elBal = Math.max(0, round1(elTotalEntitled - elUsed - elEncashed));
  const maxEncashableNow = Math.min(elBal, Math.max(0, policy.maxEncashmentDays ?? policy.lwwPolicy?.carryForwardCap ?? 30));

  const coEarned = Math.max(0, params.compOffEarnedDays ?? 0);
  const coUsed = sumReq('CO');
  const coBal = Math.max(0, round1(coEarned - coUsed));
  const mlQuotaDays = (policy.maternityWeeks ?? 26) * 7;
  const mlUsed = sumReq('ML');
  const mlBal = params.associate.gender === 'Female' ? Math.max(0, round1(mlQuotaDays - mlUsed)) : 0;
  const ptlQuotaDays = policy.paternityLeaves ?? 15;
  const ptlUsed = sumReq('PTL');
  const ptlBal = params.associate.gender !== 'Female' ? Math.max(0, round1(ptlQuotaDays - ptlUsed)) : 0;

  return {
    policy, clQuota: policy.casualLeaves, clCredited, clUsed, clBal,
    slQuota: policy.sickLeaves, slCredited, slUsed, slBal,
    elQuota: policy.earnedLeaves, elCarriedForward, elCredited, elTotalEntitled,
    elUsed, elEncashed, elBal, maxEncashableNow,
    coEarned, coUsed, coBal, mlQuotaDays, mlUsed, mlBal, ptlQuotaDays, ptlUsed, ptlBal,
    oplUsed: sumReq('OTHER_PAID'), lopUsed: sumReq('LOP'),
  };
};

export const countClDaysByMonth = (
  existingRequests: ReadonlyArray<{ id?: string; leaveType: string; status: string; fromDate: string; toDate: string; days: number }>,
  newFromIso: string,
  newToIso: string,
  newDays: number,
  editingId?: string | null
): { month: string; existingDays: number; addedDays: number; totalDays: number }[] => {
  const expandToMonths = (fromIso: string, toIso: string, totalDays: number): Map<string, number> => {
    const out = new Map<string, number>();
    const start = new Date(`${fromIso}T00:00:00`);
    const end = new Date(`${toIso}T00:00:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return out;
    const calDates: string[] = [];
    const cursor = new Date(start.getTime());
    while (cursor <= end && calDates.length < 366) {
      calDates.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`);
      cursor.setDate(cursor.getDate() + 1);
    }
    if (calDates.length === 0) return out;
    if (totalDays === 0.5 && calDates.length === 1) { out.set(calDates[0], 0.5); return out; }
    const perDate = totalDays / calDates.length;
    calDates.forEach((ym) => out.set(ym, (out.get(ym) ?? 0) + perDate));
    return out;
  };
  const addedByMonth = expandToMonths(newFromIso, newToIso, newDays);
  const existingByMonth = new Map<string, number>();
  existingRequests
    .filter((r) => r.id !== editingId && r.leaveType === 'CL' && r.status !== 'Rejected')
    .forEach((r) => expandToMonths(r.fromDate, r.toDate, r.days).forEach((v, ym) => existingByMonth.set(ym, (existingByMonth.get(ym) ?? 0) + v)));

  return Array.from(addedByMonth.entries()).map(([month, added]) => {
    const existingDays = round1(existingByMonth.get(month) ?? 0);
    const addedDays = round1(added);
    return { month, existingDays, addedDays, totalDays: round1(existingDays + addedDays) };
  });
};

export const computeSandwichSpan = (
  fromIso: string,
  toIso: string,
  holidayIsos: readonly string[] = [],
  weeklyOffDayNums: readonly number[] = [0, 6]
): { calendarDays: number; workingDays: number; sandwichDays: number } => {
  const start = new Date(`${fromIso}T00:00:00`);
  const end = new Date(`${toIso}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return { calendarDays: 0, workingDays: 0, sandwichDays: 0 };
  const holSet = new Set(holidayIsos);
  const woSet = new Set(weeklyOffDayNums);
  let calendarDays = 0, workingDays = 0, sandwichDays = 0;
  const cursor = new Date(start.getTime());
  while (cursor <= end && calendarDays < 366) {
    const iso = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
    calendarDays += 1;
    if (woSet.has(cursor.getDay()) || holSet.has(iso)) sandwichDays += 1;
    else workingDays += 1;
    cursor.setDate(cursor.getDate() + 1);
  }
  return { calendarDays, workingDays, sandwichDays };
};

export const computeMonthlyLeaveCreditPatch = (params: {
  policy: ClientLeavePolicy;
  cycle: PayrollCycle;
  existing?: AssociateLeaveRecord;
  workedDaysInCycle?: number;
}): { skip: boolean; patch: Partial<AssociateLeaveRecord>; elAdded: number; slAdded: number; clAdded: number } => {
  const existing = params.existing ?? { clUsed: 0, slUsed: 0, elUsed: 0, pendingRequests: 0, lastLeaveDate: '—' };
  if (existing.lastCreditedCycle === params.cycle) return { skip: true, patch: {}, elAdded: 0, slAdded: 0, clAdded: 0 };
  const clAdded = round1(params.policy.casualLeaves / 12);
  const slAdded = round1(params.policy.sickLeaves / 12);
  const minStatutoryEl = params.workedDaysInCycle !== undefined && params.policy.lwwPolicy ? params.workedDaysInCycle * params.policy.lwwPolicy.accrualDaysPerWorked : 0;
  const elAdded = round1(Math.max(params.policy.earnedLeaves / 12, minStatutoryEl));
  return {
    skip: false, elAdded, slAdded, clAdded,
    patch: {
      clCreditedDelta: round1((existing.clCreditedDelta ?? 0) + clAdded),
      slCreditedDelta: round1((existing.slCreditedDelta ?? 0) + slAdded),
      elCreditedDelta: round1((existing.elCreditedDelta ?? 0) + elAdded),
      lastCreditedCycle: params.cycle,
    },
  };
};

export const computeJanuaryEncashmentForCycle = (params: {
  associate: Associate;
  client?: ClientAccount;
  leaveRecord?: AssociateLeaveRecord;
  cycle: PayrollCycle;
}): { days: number; amount: number; dailyRate: number; taxable: true; alreadyPosted: boolean } => {
  const meta = CYCLE_META[params.cycle];
  if (meta.monthIndex !== 1 || params.associate.status === 'Pre-Joining' || params.associate.status === 'Exited') {
    return { days: 0, amount: 0, dailyRate: 0, taxable: true, alreadyPosted: false };
  }
  const policy = normalizeLeavePolicy(params.client?.leavePolicy, params.associate.state);
  if (policy.encashmentMode !== 'JANUARY_PAYROLL') return { days: 0, amount: 0, dailyRate: 0, taxable: true, alreadyPosted: false };
  if (params.leaveRecord?.lastJanEncashedYear === meta.year) return { days: 0, amount: 0, dailyRate: 0, taxable: true, alreadyPosted: true };
  const bal = resolveAssociateLeaveBalances({ associate: params.associate, clientPolicy: policy, leaveRecord: params.leaveRecord });
  if (bal.maxEncashableNow <= 0) return { days: 0, amount: 0, dailyRate: 0, taxable: true, alreadyPosted: false };
  const lwwPol = policy.lwwPolicy ?? createDefaultLwwPolicy(params.associate.state === 'Maharashtra' ? 'MAHARASHTRA_SE' : 'OSH_CODE', 'ADULT');
  const res = calculateLwwEncashment({
    clientId: params.associate.clientId,
    associateId: params.associate.id,
    periodKey: `${meta.year}-01`,
    daysToEncash: bal.maxEncashableNow,
    maxEncashmentDays: policy.maxEncashmentDays,
    components: buildSalaryComponentsForCodeWages(params.associate, 1),
    policy: lwwPol,
    codeWageFlags: getCodeWageFlagsForClient(policy),
    isExitSettlement: false,
    actualMonthDays: meta.daysInMonth,
  });
  return { days: res.encashedDays, amount: res.amount, dailyRate: res.dailyRate, taxable: true, alreadyPosted: false };
};
