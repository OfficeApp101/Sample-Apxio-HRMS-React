// ============================================================================
// Apxio HRMS — Verified 2026 Pan-India Statutory Payroll Engine
// Stage 5A Additions:
//   • Payable Days ≠ Billable Days Split (T&M / Leave-Absorbed Billing)
//   • Monthly Variable Pay / Incentives & Ad-Hoc Recoveries
//   • Approved 'With Payroll' Reimbursements Auto-Added to Net NEFT Payout
//   • Supplementary / Off-Cycle Batch 2 Flag
//   • Pure Pre-Payroll Exception Gate (`evaluatePrePayrollExceptions`)
// ============================================================================
import type {
  Associate,
  ClientAccount,
  CycleOverridesMap,
  FnfRecord,
  Gender,
  IndianState,
  MinWagesTable,
  PayrollCycle,
  PayrollExceptionItem,
  PayrollRow,
} from '../types/hrms.types';
import {
  CYCLE_META,
  DEFAULT_MIN_WAGES_TABLE,
  LWF_RULES,
  STATUTORY_2026,
  getMandatoryHra,
} from '../config/statutory.config';
import { inr, sumStructure } from './formatters';
import { calculateCodeWages } from './codeWages';
import { evaluateSlabTable, resolveEffectiveMasterRules, resolveLwfJurisdictionRule } from './masterRulesEvaluator.engine';
import { readMasterRules, type MasterRulesConfig } from '../services/masterRules.store';
import { getActiveBankChangeCooldown } from '../services/bankChangeGuard.service';
import { calculateMonthlyLwwProvision } from './lwwEngine';
import { buildSalaryComponentsForCodeWages, getCodeWageFlagsForClient, normalizeLeavePolicy } from './leavePolicyLink.engine';
import { computeConsultantPayout, isConsultant, isInternalStaff } from './internalAndConsultant.engine';
export const isConveyanceComponent = (name: string): boolean => /conveyance|travel/i.test(name);
export const calcCycleDefaultDays = (
  a: Associate,
  cycle: PayrollCycle,
  fnfLwd?: string
): number => {
  const meta = CYCLE_META[cycle];
  const effectiveExit = fnfLwd ?? (a.status === 'Notice Period' ? a.contractEndDate : undefined);
  if (a.joiningDate > meta.lastDayIso) return 0;
  if (effectiveExit && effectiveExit < meta.firstDayIso) return 0;
  const startIso = a.joiningDate > meta.firstDayIso ? a.joiningDate : meta.firstDayIso;
  const endIso = effectiveExit && effectiveExit < meta.lastDayIso ? effectiveExit : meta.lastDayIso;
  const startMs = new Date(`${startIso}T00:00:00`).getTime();
  const endMs = new Date(`${endIso}T00:00:00`).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return meta.daysInMonth;
  return Math.min(meta.daysInMonth, Math.max(0, Math.round((endMs - startMs) / 86_400_000) + 1));
};
export const resolveCycleAssociate = (
  a: Associate,
  cycle: PayrollCycle,
  overrides: CycleOverridesMap,
  fnfLwd?: string
): Associate => {
  const meta = CYCLE_META[cycle];
  const ov = overrides[cycle]?.[a.id];
  const defaultDays = calcCycleDefaultDays(a, cycle, fnfLwd);
  const payableDays =
    ov?.payableDays !== undefined
      ? Math.min(meta.daysInMonth, Math.max(0, ov.payableDays))
      : defaultDays;
  const billableDays =
    ov?.billableDays !== undefined
      ? Math.min(meta.daysInMonth, Math.max(0, ov.billableDays))
      : payableDays;
  return {
    ...a,
    totalDays: meta.daysInMonth,
    payableDays,
    billableDays,
    overtimeHours: ov?.overtimeHours ?? 0,
    arrearsAmount: ov?.arrearsAmount ?? 0,
    arrearsReason: ov?.arrearsReason ?? '',
    arrearsEpfEeDiff: ov?.arrearsEpfEeDiff,
    arrearsEpfErDiff: ov?.arrearsEpfErDiff,
    arrearsEsicEeDiff: ov?.arrearsEsicEeDiff,
    arrearsEsicErDiff: ov?.arrearsEsicErDiff,
    arrearsPtDiff: ov?.arrearsPtDiff,
    variableIncentive: ov?.variableIncentive ?? 0,
    variableIncentiveLabel: ov?.variableIncentiveLabel ?? '',
    adhocRecovery: ov?.adhocRecovery ?? 0,
    adhocRecoveryReason: ov?.adhocRecoveryReason ?? '',
    supplementaryBatch: Boolean(ov?.supplementaryBatch),
    timesheetStatus: ov?.timesheetStatus ?? (defaultDays === 0 ? 'Approved' : a.timesheetStatus),
    salaryHold: ov?.salaryHold ?? false,
    salaryHoldReason: ov?.salaryHoldReason ?? '',
  };
};
const PT_EXEMPT_STATES: Set<IndianState> = new Set([
  'Andaman & Nicobar Islands',
  'Arunachal Pradesh',
  'Chandigarh',
  'Dadra & Nagar Haveli and Daman & Diu',
  'Delhi',
  'Goa',
  'Haryana',
  'Himachal Pradesh',
  'Jammu & Kashmir',
  'Ladakh',
  'Lakshadweep',
  'Rajasthan',
  'Uttar Pradesh',
  'Uttarakhand',
]);
export const calcPT = (
  st: IndianState,
  gross: number,
  gender: Gender = 'Male',
  monthIndex = 12,
  year = 2026,
  isPwd = false,
  rulesOverride?: MasterRulesConfig
): { amount: number; note: string } => {
  if (gross <= 0) return { amount: 0, note: '' };
  const cfg = rulesOverride ?? readMasterRules();
  const ptKey = `PT_${st.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
  const customPtTable = (cfg.slabTables ?? []).find(
    (t) => t.key.trim().toUpperCase() === ptKey
  );
  if (customPtTable && customPtTable.slabs.length > 0) {
    const res = evaluateSlabTable(customPtTable, gross, { gender, monthIndex });
    return {
      amount: Math.max(0, res.amount),
      note: res.matchedSlab ? `${st} Master Rules PT Slab` : '',
    };
  }
  if (PT_EXEMPT_STATES.has(st)) {
    return { amount: 0, note: 'PT Exempt State' };
  }
  if (st === 'Odisha') {
    if (year > 2026 || (year === 2026 && monthIndex >= 4)) {
      return { amount: 0, note: 'Odisha PT Abolished (Apr 2026)' };
    }
    if (gross > 25_000) return { amount: monthIndex === 3 ? 300 : 200, note: '' };
    return gross > 13_304 ? { amount: 125, note: '' } : { amount: 0, note: '' };
  }
  if (st === 'Maharashtra') {
    if (gender === 'Female' && gross <= 25_000) {
      return { amount: 0, note: 'MH Women ≤₹25k Exempt' };
    }
    if (gross > 10_000) {
      return monthIndex === 2
        ? { amount: 300, note: 'MH Feb ₹300 Slab' }
        : { amount: 200, note: '' };
    }
    return gross > 7_500 ? { amount: 175, note: '' } : { amount: 0, note: '' };
  }
  if (st === 'Karnataka') {
    if (isPwd) return { amount: 0, note: 'KA PwD PT Exempt' };
    if (gross < 25_000) return { amount: 0, note: '' };
    return monthIndex === 2
      ? { amount: 300, note: 'KA Feb ₹300 Slab' }
      : { amount: 200, note: '' };
  }
  if (st === 'Gujarat') {
    return { amount: gross > 12_000 ? 200 : 0, note: '' };
  }
  if (st === 'West Bengal') {
    if (year > 2026 || (year === 2026 && monthIndex >= 10)) {
      if (gross > 100_000) return { amount: 208, note: 'WB Oct-26 Slab' };
      if (gross > 50_000) return { amount: 170, note: 'WB Oct-26 Slab' };
      if (gross > 30_000) return { amount: 140, note: 'WB Oct-26 Slab' };
      if (gross > 20_000) return { amount: 100, note: 'WB Oct-26 Slab' };
      return { amount: 0, note: '' };
    }
    if (gross > 40_000) return { amount: 200, note: '' };
    if (gross > 25_000) return { amount: 150, note: '' };
    if (gross > 15_000) return { amount: 130, note: '' };
    return gross > 10_000 ? { amount: 110, note: '' } : { amount: 0, note: '' };
  }
  if (st === 'Tamil Nadu') {
    const halfYrGross = gross * 6;
    if (halfYrGross > 75_000) return { amount: 208, note: 'TN Half-Yr Equiv.' };
    if (halfYrGross > 60_000) return { amount: 171, note: 'TN Half-Yr Equiv.' };
    if (halfYrGross > 45_000) return { amount: 155, note: 'TN Half-Yr Equiv.' };
    if (halfYrGross > 30_000) return { amount: 71, note: 'TN Half-Yr Equiv.' };
    if (halfYrGross > 21_000) return { amount: 30, note: 'TN Half-Yr Equiv.' };
    return { amount: 0, note: '' };
  }
  if (st === 'Kerala') {
    const halfYrGross = gross * 6;
    if (halfYrGross >= 125_000) return { amount: 208, note: 'KL Half-Yr Equiv.' };
    if (halfYrGross >= 100_000) return { amount: 167, note: 'KL Half-Yr Equiv.' };
    if (halfYrGross >= 45_000) return { amount: 125, note: 'KL Half-Yr Equiv.' };
    if (halfYrGross >= 30_000) return { amount: 100, note: 'KL Half-Yr Equiv.' };
    if (halfYrGross >= 18_000) return { amount: 75, note: 'KL Half-Yr Equiv.' };
    if (halfYrGross >= 12_000) return { amount: 53, note: 'KL Half-Yr Equiv.' };
    return { amount: 0, note: '' };
  }
  if (st === 'Madhya Pradesh') {
    const annual = gross * 12;
    if (annual > 400_000) return { amount: monthIndex === 3 ? 212 : 208, note: '' };
    if (annual > 300_000) return { amount: monthIndex === 3 ? 174 : 166, note: '' };
    if (annual > 225_000) return { amount: 125, note: '' };
    return { amount: 0, note: '' };
  }
  if (st === 'Assam') {
    if (gross >= 25_000) return { amount: 208, note: '' };
    if (gross > 15_000) return { amount: 180, note: '' };
    return { amount: 0, note: '' };
  }
  if (st === 'Telangana' || st === 'Andhra Pradesh') {
    return { amount: gross > 20_000 ? 200 : gross > 15_000 ? 150 : 0, note: '' };
  }
  if (st === 'Punjab') {
    return gross > 20_833 ? { amount: 200, note: 'PB Dev Tax' } : { amount: 0, note: '' };
  }
  if (st === 'Bihar' || st === 'Jharkhand') {
    if (gross > 83_333) return { amount: 208, note: '' };
    if (gross > 41_667) return { amount: 167, note: '' };
    return gross > 25_000 ? { amount: 100, note: '' } : { amount: 0, note: '' };
  }
  return { amount: gross > 20_000 ? 200 : gross > 15_000 ? 150 : 0, note: '' };
};
export const calcLWF = (
  a: Associate,
  cycle: PayrollCycle,
  fnfLwd?: string,
  earnedWages?: number,
  rulesOverride?: MasterRulesConfig,
  client?: ClientAccount
): { ee: number; er: number; note: string } => {
  const meta = CYCLE_META[cycle];
  // Kerala runs TWO parallel welfare funds:
  //   1) Kerala LWF Act, 1975 (₹45 EE + ₹45 ER half-yearly in Jun & Dec)
  //   2) Kerala Shops & Commercial Establishments WWF / Peedika Board (₹50 EE + ₹50 ER monthly)
  if (a.state === 'Kerala' && client?.keralaWelfareFundMode && client.keralaWelfareFundMode !== 'lwf_only') {
    if (a.category === 'NAPS Apprentice') {
      return { ee: 0, er: 0, note: 'Exempt (NAPS Apprentice)' };
    }
    if (a.joiningDate > meta.lastDayIso) {
      return { ee: 0, er: 0, note: `Joined after ${meta.lastDayIso}` };
    }
    const effectiveExitKl = fnfLwd ?? (a.status === 'Notice Period' ? a.contractEndDate : undefined);
    if (effectiveExitKl && effectiveExitKl < meta.lastDayIso) {
      return { ee: 0, er: 0, note: `Exit ${effectiveExitKl} < ${meta.lastDayIso}` };
    }
    const wwfEe = 50;
    const wwfEr = 50;
    if (client.keralaWelfareFundMode === 'wwf_shops_only') {
      return { ee: wwfEe, er: wwfEr, note: 'Kerala Shops WWF (Peedika) — Monthly ₹50 EE + ₹50 ER' };
    }
    const isLwfHalfYear = meta.monthIndex === 6 || meta.monthIndex === 12;
    if (isLwfHalfYear) {
      return { ee: wwfEe + 45, er: wwfEr + 45, note: 'Kerala Shops WWF (₹50) + KLWF Half-Yearly (₹45)' };
    }
    return { ee: wwfEe, er: wwfEr, note: 'Kerala Shops WWF (Peedika) — Monthly ₹50 EE + ₹50 ER' };
  }
  const masterRule = resolveLwfJurisdictionRule({
    state: a.state,
    cityOrZone: a.location,
    asOfIso: meta.lastDayIso,
    rules: rulesOverride,
  });
  const fallbackRule = LWF_RULES[a.state];
  const freq = masterRule ? masterRule.frequency : fallbackRule?.freq ?? 'Not Applicable';
  const months = masterRule ? masterRule.registerMonths : fallbackRule?.months ?? [];
  const eeCap = masterRule ? masterRule.employeeAmountInr : fallbackRule?.ee ?? 0;
  const erCap = masterRule ? masterRule.employerAmountInr : fallbackRule?.er ?? 0;
  const wageRatePercent = masterRule?.wageRatePercent ?? fallbackRule?.wageRatePercent;
  const employerMultiplier = masterRule?.employerMultiplier ?? fallbackRule?.employerMultiplier;
  if (freq === 'Not Applicable') {
    return { ee: 0, er: 0, note: 'Not Applicable in State' };
  }
  if (!months.includes(meta.monthIndex)) {
    return { ee: 0, er: 0, note: `Non-LWF Month (${freq})` };
  }
  if (a.category === 'NAPS Apprentice') {
    return { ee: 0, er: 0, note: 'Exempt (NAPS Apprentice)' };
  }
  if (a.joiningDate > meta.lastDayIso) {
    return { ee: 0, er: 0, note: `Joined after ${meta.lastDayIso}` };
  }
  const effectiveExit = fnfLwd ?? (a.status === 'Notice Period' ? a.contractEndDate : undefined);
  if (effectiveExit && effectiveExit < meta.lastDayIso) {
    return { ee: 0, er: 0, note: `Exit ${effectiveExit} < ${meta.lastDayIso}` };
  }
  if (wageRatePercent && wageRatePercent > 0) {
    const wages =
      earnedWages !== undefined
        ? Math.max(0, earnedWages)
        : sumStructure(a.salaryStructure) || a.monthlyGross;
    const rawEe = Math.round((wages * wageRatePercent) / 100);
    const ee = Math.min(eeCap, rawEe);
    const mult = employerMultiplier ?? 2;
    const er = Math.min(erCap, Math.round(ee * mult));
    return {
      ee,
      er,
      note: `${meta.monthShort} ${freq} (${wageRatePercent}% cap: EE ₹${ee} / ER ₹${er})`,
    };
  }
  return {
    ee: eeCap,
    er: erCap,
    note: `${meta.monthShort} ${freq} (EE ₹${eeCap} / ER ₹${erCap})`,
  };
};
export const calcTDS = (monthlyGross: number): number => {
  if (monthlyGross <= 0) return 0;
  const taxable = Math.max(0, monthlyGross * 12 - 75_000);
  if (taxable <= 1_200_000) return 0;
  let slabTax = 0;
  if (taxable > 2_400_000) {
    slabTax = 300_000 + (taxable - 2_400_000) * 0.3;
  } else if (taxable > 2_000_000) {
    slabTax = 200_000 + (taxable - 2_000_000) * 0.25;
  } else if (taxable > 1_600_000) {
    slabTax = 120_000 + (taxable - 1_600_000) * 0.2;
  } else if (taxable > 1_200_000) {
    slabTax = 60_000 + (taxable - 1_200_000) * 0.15;
  }
  const taxAfterRelief = Math.min(slabTax, taxable - 1_200_000);
  return Math.round((taxAfterRelief * 1.04) / 12);
};
export const computePayroll = (
  a: Associate,
  cycle: PayrollCycle = 'Dec 2026',
  fnfLwd?: string,
  minWagesTable: MinWagesTable = DEFAULT_MIN_WAGES_TABLE,
  advanceDeduction = 0,
  reimbursementPayout = 0,
  tdsOverride?: number,
  client?: ClientAccount,
  leaveEncashmentInput?: { days: number; amount: number },
  rulesOverride?: MasterRulesConfig
): PayrollRow => {
  const meta = CYCLE_META[cycle];
  const totalDays = meta.daysInMonth;
  const effRules = resolveEffectiveMasterRules({
    cycle,
    state: a.state,
    clientId: a.clientId,
    associateId: a.id,
    empCode: a.empCode,
    rulesOverride,
  });
  const payableDays = Math.min(totalDays, Math.max(0, a.payableDays));
  const billableDays =
    a.billableDays !== undefined
      ? Math.min(totalDays, Math.max(0, a.billableDays))
      : payableDays;
  const payRatio = totalDays > 0 ? payableDays / totalDays : 0;
  const billRatio = totalDays > 0 ? billableDays / totalDays : 0;
  const fullGross = sumStructure(a.salaryStructure) || a.monthlyGross;
  const codeWageFlags = client?.leavePolicy
    ? getCodeWageFlagsForClient(client.leavePolicy)
    : {
        treatSpecialAllowanceAs: effRules.eligibility.codeWageTreatSpecialAs,
        includeJKInRemunerationCap: effRules.eligibility.codeWageIncludeJKInCap,
      };
  const fullMonthCodeWagesBase = Math.round(
    calculateCodeWages(buildSalaryComponentsForCodeWages(a, 1), codeWageFlags).codeWages
  );
  if (isConsultant(a)) {
    const cns = computeConsultantPayout(a, cycle);
    const tdsFinal =
      tdsOverride !== undefined && Number.isFinite(tdsOverride)
        ? Math.max(0, Math.round(tdsOverride))
        : cns.tds194jAmount;
    const netFinal = Math.max(0, cns.grossInvoiceValue - tdsFinal) + Math.max(0, Math.round(Number(reimbursementPayout) || 0));
    return {
      associateId: a.id, empCode: a.empCode, fullName: a.fullName, clientName: a.clientName || 'Apxio Consultant',
      state: a.state, payableDays, billableDays: 0, totalDays,
      basic: cns.retainerFee, hra: 0, specialAllowance: 0, customComponents: [],
      overtimePay: 0, arrearsAmount: 0, variableIncentive: 0, earnedGross: cns.retainerFee,
      statutoryWage: 0, pfCeilingApplied: 0, pfWage: 0, epsWage: 0, edliWage: 0, esicWage: 0,
      epfEmployee: 0, vpfEmployee: 0, epfEmployer: 0, epsEmployer: 0, epfDiffEmployer: 0, edliAndAdmin: 0,
      esicEmployee: 0, esicEmployer: 0, esicLocked: false, esicDailyExempt: false,
      professionalTax: 0, ptNote: 'Exempt (194J Consultant)', lwfEmployee: 0, lwfEmployer: 0, lwfNote: 'Exempt (Consultant)',
      tdsEstimated: tdsFinal, insuranceCost: 0, bonusProvision: 0, gratuityProvision: 0,
      advanceRecovery: 0, adhocRecovery: 0, reimbursementPayout: Math.max(0, Math.round(Number(reimbursementPayout) || 0)),
      supplementaryBatch: Boolean(a.supplementaryBatch), lwwProvision: 0, leaveEncashmentDays: 0, leaveEncashmentAmount: 0,
      totalDeductions: tdsFinal, netTakeHome: netFinal, totalEmployerCTC: cns.grossInvoiceValue,
      billAmount: 0, grossMarginAmount: 0, grossMarginPercent: 0, minWageRequired: 0,
      belowMinWage: false, below50PctBasic: false, mandatoryHraRequired: 0, belowMandatoryHra: false,
      salaryHold: a.salaryHold,
    };
  }
  const isInternal = isInternalStaff(a);
  const isApprentice = a.category === 'NAPS Apprentice' && effRules.eligibility.napsApprenticeExemptStatutory;
  const overtimeWageBase = fullMonthCodeWagesBase > 0 ? fullMonthCodeWagesBase : fullGross;
  const overtimePay = Math.round(
    a.overtimeHours * (overtimeWageBase / (totalDays * 8)) * effRules.overtimeMultiplier
  );
  const arrearsAmount = Math.max(0, Number(a.arrearsAmount) || 0);
  const variableIncentive = Math.max(0, Math.round(Number(a.variableIncentive) || 0));
  const rawAdhocRecovery = Math.max(0, Math.round(Number(a.adhocRecovery) || 0));
  const safeReimbPayout = Math.max(0, Math.round(Number(reimbursementPayout) || 0));
  const basic = Math.round(a.salaryStructure.basic * payRatio);
  const hra = Math.round(a.salaryStructure.hra * payRatio);
  const specialAllowance = Math.round(a.salaryStructure.specialAllowance * payRatio);
  const customComponents = a.salaryStructure.customComponents.map((c) => ({
    ...c,
    amount: Math.round(c.amount * payRatio),
  }));
  const proratedCustomTotal = customComponents.reduce((s, c) => s + c.amount, 0);
  const earnedGross =
    basic +
    hra +
    specialAllowance +
    proratedCustomTotal +
    overtimePay +
    arrearsAmount +
    variableIncentive;
  const epfMonthlyCeiling = effRules.epfMonthlyCeiling;
  const pfCeiling = Math.round(epfMonthlyCeiling * payRatio);
  const cappedCeiling = Math.max(pfCeiling, arrearsAmount > 0 ? epfMonthlyCeiling : 0);
  const hasPayableActivity = payableDays > 0 || arrearsAmount > 0 || variableIncentive > 0;
  let statutoryWage = 0;
  let pfWage = 0;
  let edliWage = 0;
  let epsWage = 0;
  let epfEmployee = 0;
  let vpfEmployee = 0;
  let epfEmployer = 0;
  let epsEmployer = 0;
  let epfDiffEmployer = 0;
  let edliAndAdmin = 0;
  let esicLocked = false;
  let esicWage = 0;
  let esicDailyExempt = false;
  let esicEligible = false;
  let esicEmployee = 0;
  let esicEmployer = 0;
  if (!isApprentice) {
    // =========================================================================
    // New Wage Code (Sec. 2(y) CoW 2019 & Sec. 2(88) CoSS 2020) Uniform Wages:
    //   Included: Basic + DA + Retaining + Arrears + Deemed Excess (>50% of (a)-(i)) + In-Kind (<=15%)
    //   Excluded (a)-(i) tested in 50% cap: Bonus, Utilities, Employer PF, Conveyance,
    //     Special Expenses, HRA, Award/Settlement, Overtime, Commission/Incentive
    //   Outside (j)-(k) & non-wage: Gratuity, Retrenchment, ESIC, One-time Leave Encashment, Reimbursements
    // =========================================================================
    const baseComps = buildSalaryComponentsForCodeWages(a, payRatio, {
      overtimePay,
      variableIncentive,
    });
    const hasExplicitArrearsStatutoryDiffs =
      a.arrearsEpfEeDiff !== undefined ||
      a.arrearsEpfErDiff !== undefined ||
      a.arrearsEsicEeDiff !== undefined ||
      a.arrearsEsicErDiff !== undefined ||
      a.arrearsPtDiff !== undefined;
    if (arrearsAmount > 0 && !hasExplicitArrearsStatutoryDiffs) {
      baseComps.push({ code: 'ARREARS', label: 'Wage Arrears', amount: arrearsAmount, bucket: 'INCLUDED' });
    }
    const pass1 = calculateCodeWages(baseComps, codeWageFlags);
    const pfUncapped = Boolean(a.pfOnActuals || (a.isInternationalWorker && effRules.eligibility.iwUncappedPf));
    const estPfWage = !hasPayableActivity
      ? 0
      : pfUncapped
      ? Math.round(pass1.codeWages)
      : Math.min(Math.round(pass1.codeWages), cappedCeiling);
    const estErPf = Math.round(estPfWage * 0.12);
    // Include Employer PF (Sec. 2(y)(c)) inside (a)-(i) 50% remuneration cap per MoLE FAQ 16.03.2026
    const pass2Comps =
      estErPf > 0
        ? [
            ...baseComps,
            { code: 'ER_EPF', label: 'Employer EPF Contribution', amount: estErPf, bucket: 'EXCLUDED_A_TO_I' as const },
          ]
        : baseComps;
    statutoryWage = Math.round(calculateCodeWages(pass2Comps, codeWageFlags).codeWages);
    // EPF / EPS / EDLI on uniform Code Wages (S.O. 5109(E) ₹25,000 ceiling w.e.f. 17 Sep 2026)
    pfWage = !hasPayableActivity
      ? 0
      : pfUncapped
      ? statutoryWage
      : Math.min(statutoryWage, cappedCeiling);
    edliWage = !hasPayableActivity ? 0 : Math.min(statutoryWage, cappedCeiling);
    const isEpsMember = a.epsEligible ?? effRules.eligibility.epsDefaultEligible ?? true;
    epsWage = isEpsMember && hasPayableActivity ? Math.min(statutoryWage, effRules.epsWageCeiling) : 0;
    epfEmployee = Math.round(pfWage * 0.12);
    const safeVpfPct = Math.min(100, Math.max(0, Number(a.vpfPercent) || 0));
    vpfEmployee = safeVpfPct > 0 ? Math.round((pfWage * safeVpfPct) / 100) : 0;
    epfEmployer = Math.round(pfWage * 0.12);
    const maxEpsCap = Math.round(effRules.epsWageCeiling * effRules.epsRate);
    epsEmployer =
      isEpsMember ? Math.min(maxEpsCap, Math.round(epsWage * effRules.epsRate)) : 0;
    epfDiffEmployer = Math.max(0, epfEmployer - epsEmployer);
    edliAndAdmin = Math.round(edliWage * 0.01);
    // ESIC Circular 10.12.2025 (w.e.f. 21.11.2025): Both eligibility ceiling & contribution
    // computed on uniform Sec. 2(88) Code Wages (not legacy Sec. 2(22) Gross)
    const esicThreshold = a.isPwd
      ? effRules.esicPwdCeiling
      : effRules.esicGeneralCeiling;
    esicLocked = Boolean(a.esicLockedUntil && a.esicLockedUntil >= meta.lastDayIso);
    const esicCeilingWage = fullMonthCodeWagesBase;
    esicWage = statutoryWage;
    esicEligible = (esicCeilingWage <= esicThreshold || esicLocked) && esicWage > 0;
    const dailyEsicWage = payableDays > 0 ? esicWage / payableDays : 0;
    esicDailyExempt =
      esicEligible && dailyEsicWage > 0 && dailyEsicWage <= effRules.esicDailyExemptWage;
    esicEmployee = esicEligible && !esicDailyExempt ? Math.ceil(esicWage * 0.0075) : 0;
    esicEmployer = esicEligible ? Math.ceil(esicWage * 0.0325) : 0;
    if (hasExplicitArrearsStatutoryDiffs) {
      const addEpfEe = Math.round(Number(a.arrearsEpfEeDiff) || 0);
      const addEpfEr = Math.round(Number(a.arrearsEpfErDiff) || 0);
      const addEsicEe = Math.round(Number(a.arrearsEsicEeDiff) || 0);
      const addEsicEr = Math.round(Number(a.arrearsEsicErDiff) || 0);
      epfEmployee = Math.max(0, epfEmployee + addEpfEe);
      epfEmployer = Math.max(0, epfEmployer + addEpfEr);
      epfDiffEmployer = Math.max(0, epfEmployer - epsEmployer);
      esicEmployee = Math.max(0, esicEmployee + addEsicEe);
      esicEmployer = Math.max(0, esicEmployer + addEsicEr);
    }
  }
  const hasExplicitPtDiff = a.arrearsPtDiff !== undefined;
  const ptBaseGross = hasExplicitPtDiff ? Math.max(0, earnedGross - arrearsAmount) : earnedGross;
  const basePt = isApprentice
    ? { amount: 0, note: 'Exempt (NAPS Apprentice)' }
    : ptBaseGross > 0
    ? calcPT(a.state, ptBaseGross, a.gender, meta.monthIndex, meta.year ?? 2026, Boolean(a.isPwd), rulesOverride)
    : { amount: 0, note: '' };
  const pt = hasExplicitPtDiff
    ? {
        amount: Math.max(0, basePt.amount + Math.round(Number(a.arrearsPtDiff) || 0)),
        note: basePt.note ? `${basePt.note} + Arrears PT Diff` : 'Includes Historical Arrears PT Diff',
      }
    : basePt;
  const lwf =
    payableDays > 0
      ? calcLWF(a, cycle, fnfLwd, earnedGross, rulesOverride, client)
      : { ee: 0, er: 0, note: '0 Paid Days in Cycle' };
  const leaveEncashmentDays = Math.max(0, Number(leaveEncashmentInput?.days) || 0);
  const leaveEncashmentAmount = Math.max(0, Math.round(Number(leaveEncashmentInput?.amount) || 0));
  const tdsTaxableBase = earnedGross + leaveEncashmentAmount;
  const tdsEstimated =
    tdsOverride !== undefined && Number.isFinite(tdsOverride)
      ? Math.max(0, Math.round(tdsOverride))
      : calcTDS(tdsTaxableBase);
  // =========================================================================
  // Code on Wages, 2019 Sec. 18(3), Sec. 18(4) & Central Rules 2026 Rule 13:
  // Aggregate deductions in ANY wage period CANNOT exceed 50% of wages.
  // Any excess must be carried forward and recovered in succeeding wage periods
  // in instalments staying within the 50% ceiling.
  // =========================================================================
  const sec18DeductionCapPct = STATUTORY_2026.MAX_DEDUCTION_PCT_OF_WAGES;
  const sec18MaxDeductionCeiling = Math.floor((tdsTaxableBase * sec18DeductionCapPct) / 100);
  const mandatoryStatutoryDeductions = Math.round(
    epfEmployee + esicEmployee + pt.amount + lwf.ee + tdsEstimated
  );
  // Cap voluntary VPF first if statutory + VPF would breach 50% ceiling
  const roomAfterMandatory = Math.max(0, sec18MaxDeductionCeiling - mandatoryStatutoryDeductions);
  const safeVpfEmployee = Math.min(Math.round(vpfEmployee), roomAfterMandatory);
  const deferredVpf = Math.max(0, Math.round(vpfEmployee) - safeVpfEmployee);
  vpfEmployee = safeVpfEmployee;
  const preOptionalDeductions = mandatoryStatutoryDeductions + vpfEmployee;
  const sec18MaxDeductionRoom = Math.max(0, sec18MaxDeductionCeiling - preOptionalDeductions);
  const requestedAdvanceRecovery = payableDays > 0 ? Math.max(0, Math.round(advanceDeduction)) : 0;
  const requestedAdhocRecovery = payableDays > 0 ? rawAdhocRecovery : 0;
  const safeAdvanceRecovery = Math.min(requestedAdvanceRecovery, sec18MaxDeductionRoom);
  const deferredAdvanceRecovery = Math.max(0, requestedAdvanceRecovery - safeAdvanceRecovery);
  const safeAdhocRecovery = Math.min(
    requestedAdhocRecovery,
    Math.max(0, sec18MaxDeductionRoom - safeAdvanceRecovery)
  );
  const deferredAdhocRecovery = Math.max(0, requestedAdhocRecovery - safeAdhocRecovery);
  const rawTotalDeductions = preOptionalDeductions + safeAdvanceRecovery + safeAdhocRecovery;
  // Absolute statutory cap guard: total deductions never exceed 50% of wage period earnings
  const totalDeductions =
    tdsTaxableBase > 0 ? Math.min(rawTotalDeductions, sec18MaxDeductionCeiling) : 0;
  const statutoryOverflow = Math.max(0, rawTotalDeductions - totalDeductions);
  const sec18ExcessCarriedForward =
    deferredVpf + deferredAdvanceRecovery + deferredAdhocRecovery + statutoryOverflow;
  const sec18DeductionCapApplied = sec18ExcessCarriedForward > 0;
  const netTakeHome = Math.max(0, tdsTaxableBase - totalDeductions) + safeReimbPayout;
  // Mutual exclusivity: ESIC-covered associates are never billed EC (Employee Compensation, formerly WC)
  const hasEcTag = (a.insuranceTags ?? []).some((t) => ['EC', 'WC'].includes(t.trim().toUpperCase()));
  const ecExclDeduction = esicEligible && hasEcTag && client?.insurance?.wcEnabled ? Math.max(0, client.insurance.wcPremium || 0) : 0;
  const insuranceCost = payableDays > 0 ? Math.max(0, a.insuranceMonthlyCost - ecExclDeduction) : 0;
  const stateWages = minWagesTable[a.state] ?? DEFAULT_MIN_WAGES_TABLE[a.state];
  const minWageRequired = isApprentice ? 0 : stateWages[a.skillLevel];
  const belowMinWage = !isApprentice && a.salaryStructure.basic < minWageRequired;
  const mandatoryHraRequired = isApprentice ? 0 : getMandatoryHra(a.state, a.salaryStructure.basic);
  const belowMandatoryHra =
    !isApprentice && mandatoryHraRequired > 0 && a.salaryStructure.hra < mandatoryHraRequired;
  const fullMonthStatutoryWage = fullMonthCodeWagesBase;
  const statutoryBonusEligible =
    !isApprentice && fullMonthStatutoryWage <= effRules.bonusEligibilityWage;
  const bonusCalcBase = Math.max(effRules.bonusFloorBase, minWageRequired);
  const bonusPctLbl = `${(effRules.bonusMinRate * 100).toFixed(2)}%`;
  let bonusProvision = 0;
  let bonusLabel: string | undefined;
  if (!isApprentice && payableDays > 0) {
    if (a.includeMonthlyBonus && statutoryBonusEligible) {
      bonusProvision = Math.round(bonusCalcBase * payRatio * effRules.bonusMinRate);
      bonusLabel = `Statutory Bonus (${bonusPctLbl})`;
    } else if (a.includeContractualExGratia && !statutoryBonusEligible) {
      bonusProvision = Math.round(basic * effRules.bonusMinRate);
      bonusLabel = `Contractual Ex-Gratia (${bonusPctLbl})`;
    }
  }
  // Phase 8: Mandatory Statutory Gratuity (CoSS Sec. 53) with 3-Mode Flexible Provisioning
  const effGratuityMode =
    a.gratuityProvisionMode ?? (a.includeMonthlyGratuity ? 'monthly_ctc_bill' : 'actuals_on_exit');
  const gratuityProvision =
    !isApprentice &&
    payableDays > 0 &&
    (effGratuityMode === 'monthly_ctc_bill' || effGratuityMode === 'agency_reserve')
      ? Math.round(statutoryWage * effRules.gratuityMonthlyRate)
      : 0;
  // Opt-in standalone LWW_PROVISION (only when associate.lwwApplicable === true)
  let lwwProvision = 0;
  let lwwWageBaseUsed: string | undefined;
  if (!isApprentice && Boolean(a.lwwApplicable) && payableDays > 0) {
    const effPolicy = normalizeLeavePolicy(client?.leavePolicy, a.state);
    if (effPolicy.lwwPolicy) {
      const lwwComps = buildSalaryComponentsForCodeWages(a, payRatio, { overtimePay, variableIncentive, bonusProvision, gratuityProvision, epfEmployer });
      const lwwRes = calculateMonthlyLwwProvision({
        clientId: a.clientId, associateId: a.id,
        periodKey: `${meta.year}-${String(meta.monthIndex).padStart(2, '0')}`,
        components: lwwComps, policy: effPolicy.lwwPolicy, codeWageFlags: getCodeWageFlagsForClient(effPolicy),
      });
      lwwProvision = lwwRes.provisionAmount;
      lwwWageBaseUsed = effPolicy.lwwPolicy.wageBase;
    }
  }
  const totalEmployerCTC = Math.round(
    earnedGross + leaveEncashmentAmount + epfEmployer + edliAndAdmin + esicEmployer + lwf.er + insuranceCost + bonusProvision + gratuityProvision + lwwProvision
  );
  const below50PctBasic = !isApprentice && payableDays > 0 && totalEmployerCTC > 0 && basic < Math.floor(totalEmployerCTC * (effRules.basicPctOfCtcFloor / 100));
  const activeCommercial = (rulesOverride ?? readMasterRules()).commercial;
  const BILLING_OT_MARKUP_MULT = Math.max(1, Number(activeCommercial.billingOtMarkupMultiplier) || 1.15);
  const BILLING_ARREARS_MARKUP_MULT = Math.max(1, Number(activeCommercial.billingArrearsMarkupMultiplier) || 1.12);
  const BILLING_INCENTIVE_MARKUP_MULT = Math.max(1, Number(activeCommercial.billingIncentiveMarkupMultiplier) || 1.1);
  const billAmount = isInternal
    ? 0
    : Math.round(
        a.monthlyBillRate * billRatio +
          overtimePay * BILLING_OT_MARKUP_MULT +
          arrearsAmount * BILLING_ARREARS_MARKUP_MULT +
          variableIncentive * BILLING_INCENTIVE_MARKUP_MULT +
          lwwProvision +
          leaveEncashmentAmount
      );
  const grossMarginAmount = isInternal ? 0 : billAmount - totalEmployerCTC;
  return {
    associateId: a.id,
    empCode: a.empCode,
    fullName: a.fullName,
    clientName: a.clientName,
    state: a.state,
    payableDays,
    billableDays,
    totalDays,
    basic,
    hra,
    specialAllowance,
    customComponents,
    overtimePay,
    arrearsAmount,
    variableIncentive,
    earnedGross,
    statutoryWage,
    pfCeilingApplied: isApprentice ? 0 : epfMonthlyCeiling,
    pfWage,
    epsWage,
    edliWage,
    esicWage,
    epfEmployee,
    vpfEmployee,
    epfEmployer,
    epsEmployer,
    epfDiffEmployer,
    edliAndAdmin,
    esicEmployee,
    esicEmployer,
    esicLocked,
    esicDailyExempt,
    professionalTax: pt.amount,
    ptNote: pt.note,
    lwfEmployee: lwf.ee,
    lwfEmployer: lwf.er,
    lwfNote: lwf.note,
    tdsEstimated,
    insuranceCost,
    bonusProvision,
    bonusLabel,
    gratuityProvision,
    advanceRecovery: safeAdvanceRecovery,
    adhocRecovery: safeAdhocRecovery,
    reimbursementPayout: safeReimbPayout,
    supplementaryBatch: Boolean(a.supplementaryBatch),
    lwwProvision,
    lwwWageBaseUsed,
    leaveEncashmentDays,
    leaveEncashmentAmount,
    sec18DeductionCapPct,
    sec18MaxDeductionCeiling,
    sec18DeductionCapApplied,
    sec18ExcessCarriedForward,
    deferredAdvanceRecovery,
    deferredAdhocRecovery,
    totalDeductions,
    netTakeHome,
    totalEmployerCTC,
    billAmount,
    grossMarginAmount,
    grossMarginPercent:
      billAmount > 0 ? Number(((grossMarginAmount / billAmount) * 100).toFixed(1)) : 0,
    minWageRequired,
    belowMinWage,
    below50PctBasic,
    mandatoryHraRequired,
    belowMandatoryHra,
    salaryHold: a.salaryHold,
  };
};
/**
 * Pure Pre-Payroll Exception Gate ("Zero-Error Checklist").
 * Scans scoped payroll rows prior to locking a Client/Cycle and returns Red Blockers & Amber Warnings.
 */
export const evaluatePrePayrollExceptions = (params: {
  payrollRows: PayrollRow[];
  associates: Associate[];
  fnfs: FnfRecord[];
  cycle: PayrollCycle;
  prevNetMap?: Map<string, number>;
}): {
  items: PayrollExceptionItem[];
  blockers: PayrollExceptionItem[];
  warnings: PayrollExceptionItem[];
} => {
  const { payrollRows, associates, fnfs, cycle, prevNetMap } = params;
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const meta = CYCLE_META[cycle];
  const fnfByAsc = new Map(fnfs.map((f) => [f.associateId, f]));
  const items: PayrollExceptionItem[] = [];
  payrollRows.forEach((r) => {
    const asc = ascMap.get(r.associateId);
    if (!asc || r.payableDays === 0) return;
    const push = (
      severity: PayrollExceptionItem['severity'],
      code: PayrollExceptionItem['code'],
      message: string
    ) => {
      items.push({
        id: `exc-${r.associateId}-${code}`,
        associateId: r.associateId,
        empCode: r.empCode,
        fullName: r.fullName,
        clientId: asc.clientId,
        clientName: r.clientName,
        severity,
        code,
        message,
      });
    };
    // BLOCKER 1: Missing Full Bank Account or 11-Char IFSC on payable non-held associate
    const cleanAcc = (asc.bankAccountNumber ?? '').replace(/\D/g, '');
    const cleanIfsc = (asc.ifscCode ?? '').trim().toUpperCase();
    if (!r.salaryHold && (cleanAcc.length < 9 || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc))) {
      push(
        'blocker',
        'MISSING_BANK',
        `Missing Full Bank A/C (${cleanAcc.length} digits) or valid 11-char IFSC — will bounce in Bank NEFT.`
      );
    }
    // BLOCKER 1B (FRAUD GUARD): 72-Hour Bank-Account Change Cooling-Off Lock
    const bankCooldown = !r.salaryHold ? getActiveBankChangeCooldown(asc.id) : null;
    if (bankCooldown) {
      push(
        'blocker',
        'BANK_COOLDOWN_LOCK',
        `Bank account changed recently (A/C ••••${bankCooldown.maskedLast4}) — ${bankCooldown.remainingHours}h cooling-off & Penny-Drop lock remaining before NEFT release.`
      );
    }
    // BLOCKER 2: Missing 12-Digit UAN for non-apprentices
    const cleanUan = (asc.uanNumber ?? '').replace(/\D/g, '');
    if (asc.category !== 'NAPS Apprentice' && cleanUan.length !== 12) {
      push(
        'blocker',
        'MISSING_UAN',
        `EPFO UAN is "${asc.uanNumber || 'BLANK'}" (must be 12 digits for EPFO ECR v2.0).`
      );
    }
    // WARNING (STATUTORY): Code on Wages Sec. 18(3) / Rule 13 — 50% Max Deduction Cap triggered
    if (r.sec18DeductionCapApplied && (r.sec18ExcessCarriedForward ?? 0) > 0) {
      push(
        'warning',
        'SEC18_DEDUCTION_CAP',
        `Code on Wages Sec. 18(3) 50% deduction cap applied (Max ₹${(r.sec18MaxDeductionCeiling ?? 0).toLocaleString('en-IN')}). Excess ₹${(r.sec18ExcessCarriedForward ?? 0).toLocaleString('en-IN')} carried forward to next cycle per Rule 13.`
      );
    }
    // BLOCKER 3: Active F&F Exit in the Same Cycle (Double-Payment Guard)
    const fnf = fnfByAsc.get(asc.id);
    if (
      fnf &&
      !r.salaryHold &&
      fnf.lastWorkingDay >= meta.firstDayIso &&
      fnf.lastWorkingDay <= meta.lastDayIso &&
      (fnf.status === 'Settled' || fnf.earnedWagesSettled)
    ) {
      push(
        'blocker',
        'FNF_DOUBLE_PAY',
        `F&F Track-1/Settlement already marked Paid for LWD ${fnf.lastWorkingDay} — put on Hold or set 0 days to avoid double-pay.`
      );
    }
    // WARNING 1: Timesheet not Approved
    if (asc.timesheetStatus !== 'Approved') {
      push(
        'warning',
        'PENDING_TIMESHEET',
        `Timesheet status is "${asc.timesheetStatus}" (awaiting client sign-off).`
      );
    }
    // WARNING 2: Minimum Wage Violation
    if (r.belowMinWage) {
      push(
        'warning',
        'BELOW_MIN_WAGE',
        `Basic+DA (${inr(asc.salaryStructure.basic)}) is below ${r.state} Min Wage (${inr(r.minWageRequired)}).`
      );
    }
    // WARNING 3: Mandatory State HRA Violation (MH/WB)
    if (r.belowMandatoryHra) {
      push(
        'warning',
        'BELOW_MANDATORY_HRA',
        `HRA (${inr(asc.salaryStructure.hra)}) is below mandatory ${r.state} 5% floor (${inr(r.mandatoryHraRequired)}).`
      );
    }
    // WARNING 4: Negative Agency Gross Margin (e.g. Billable Days < Payable Days)
    if (r.grossMarginAmount < 0) {
      push(
        'warning',
        'NEGATIVE_MARGIN',
        `Negative margin ${inr(r.grossMarginAmount)} (Bill ${inr(r.billAmount)} < CTC ${inr(r.totalEmployerCTC)}).`
      );
    }
    // WARNING 5: > ±25% MoM Net Pay Variance
    if (prevNetMap) {
      const prevNet = prevNetMap.get(r.associateId) ?? 0;
      if (prevNet > 0) {
        const pct = Math.round(((r.netTakeHome - prevNet) / prevNet) * 100);
        if (Math.abs(pct) >= 25) {
          push(
            'warning',
            'HIGH_VARIANCE',
            `MoM Net Pay shifted ${pct > 0 ? '+' : ''}${pct}% (${inr(prevNet)} → ${inr(r.netTakeHome)}).`
          );
        }
      }
    }
  });
  return {
    items,
    blockers: items.filter((i) => i.severity === 'blocker'),
    warnings: items.filter((i) => i.severity === 'warning'),
  };
};
export const calcSuggestedBillRate = (
  asc: Associate,
  cli: ClientAccount,
  cycle: PayrollCycle,
  fnfLwd?: string,
  minWagesTable: MinWagesTable = DEFAULT_MIN_WAGES_TABLE
): number => {
  const fullMonthAsc: Associate = {
    ...asc,
    payableDays: CYCLE_META[cycle].daysInMonth,
    billableDays: CYCLE_META[cycle].daysInMonth,
    totalDays: CYCLE_META[cycle].daysInMonth,
    overtimeHours: 0,
    arrearsAmount: 0,
    variableIncentive: 0,
    adhocRecovery: 0,
  };
  const pr = computePayroll(fullMonthAsc, cycle, fnfLwd, minWagesTable, 0, 0);
  const baseGross = sumStructure(asc.salaryStructure) || asc.monthlyGross;
  const isTransfer = asc.engagementType === 'Transfer';
  const markup = isTransfer ? cli.transferMarkupPercent : cli.markupPercent;
  const fixedFee = isTransfer ? cli.transferServiceFeeFixed : cli.serviceFeeFixed;
  if (cli.serviceFeeType === 'Fixed Fee / Associate') {
    return Math.round(pr.totalEmployerCTC + fixedFee);
  }
  if (cli.serviceFeeType === '% on Gross') {
    return Math.round(pr.totalEmployerCTC + (baseGross * markup) / 100);
  }
  return Math.round(pr.totalEmployerCTC * (1 + markup / 100));
};
export interface MasterRulesImpactRowDiff {
  associateId: string;
  empCode: string;
  fullName: string;
  clientName: string;
  ctcDelta: number;
  netDelta: number;
  billDelta: number;
  esicStatusChanged: boolean;
}
export interface MasterRulesImpactReport {
  totalEvaluated: number;
  affectedCount: number;
  totalCtcDelta: number;
  totalNetDelta: number;
  totalBillDelta: number;
  esicHeadcountDelta: number;
  sampleDiffs: MasterRulesImpactRowDiff[];
}
/**
 * Dry-run "What-If" Impact Simulator: compares live payroll across the active roster
 * under `currentRules` vs. `candidateRules` before publishing a new Master Rules version.
 */
export const simulateMasterRulesImpact = (params: {
  associates: Associate[];
  clients: ClientAccount[];
  cycle: PayrollCycle;
  minWagesTable?: MinWagesTable;
  currentRules: MasterRulesConfig;
  candidateRules: MasterRulesConfig;
}): MasterRulesImpactReport => {
  const {
    associates,
    clients,
    cycle,
    minWagesTable = DEFAULT_MIN_WAGES_TABLE,
    currentRules,
    candidateRules,
  } = params;
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const activeList = associates.filter(
    (a) => a.status !== 'Pre-Joining' && a.status !== 'Exited'
  );
  let affectedCount = 0;
  let totalCtcDelta = 0;
  let totalNetDelta = 0;
  let totalBillDelta = 0;
  let esicBefore = 0;
  let esicAfter = 0;
  const diffs: MasterRulesImpactRowDiff[] = [];
  for (const asc of activeList) {
    const cli = clientMap.get(asc.clientId);
    const before = computePayroll(asc, cycle, undefined, minWagesTable, 0, 0, undefined, cli, undefined, currentRules);
    const after = computePayroll(asc, cycle, undefined, minWagesTable, 0, 0, undefined, cli, undefined, candidateRules);
    const beforeEsic = before.esicEmployer > 0 || before.esicEmployee > 0;
    const afterEsic = after.esicEmployer > 0 || after.esicEmployee > 0;
    if (beforeEsic) esicBefore += 1;
    if (afterEsic) esicAfter += 1;
    const ctcDelta = after.totalEmployerCTC - before.totalEmployerCTC;
    const netDelta = after.netTakeHome - before.netTakeHome;
    const billDelta = after.billAmount - before.billAmount;
    const esicStatusChanged = beforeEsic !== afterEsic;
    if (ctcDelta !== 0 || netDelta !== 0 || billDelta !== 0 || esicStatusChanged) {
      affectedCount += 1;
      totalCtcDelta += ctcDelta;
      totalNetDelta += netDelta;
      totalBillDelta += billDelta;
      diffs.push({
        associateId: asc.id,
        empCode: asc.empCode || asc.applicationRef || 'EMP',
        fullName: asc.fullName,
        clientName: asc.clientName,
        ctcDelta,
        netDelta,
        billDelta,
        esicStatusChanged,
      });
    }
  }
  diffs.sort((a, b) => Math.abs(b.ctcDelta) + Math.abs(b.netDelta) - (Math.abs(a.ctcDelta) + Math.abs(a.netDelta)));
  return {
    totalEvaluated: activeList.length,
    affectedCount,
    totalCtcDelta,
    totalNetDelta,
    totalBillDelta,
    esicHeadcountDelta: esicAfter - esicBefore,
    sampleDiffs: diffs.slice(0, 25),
  };
};