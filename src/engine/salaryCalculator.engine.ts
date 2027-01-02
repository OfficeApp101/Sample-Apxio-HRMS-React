// ============================================================================
// ApexWork — 2026 Bidirectional Indian Staffing Salary Calculator Engine
// Modes: Gross -> Breakup | Net Take-Home -> Gross & CTC | Employer CTC -> Gross & Net
// Supports: Basic % of CTC vs % of Gross, Mandatory MH/WB 5% HRA, FY26-27 8-Metro 50% HRA,
//           ₹25,000 EPF Cap (₹3,000 PF), True Sec 2(y) 50% Wage Rule & 0-Client Safety
// ============================================================================
import type {
  AgencyProfile,
  Associate,
  ClientAccount,
  CustomComponent,
  EngagementType,
  Gender,
  IndianState,
  MinWagesTable,
  PayrollCycle,
  PayrollRow,
  SkillLevel,
} from '../types/hrms.types';
import {
  AGENCY_PROFILE,
  CYCLE_META,
  DEFAULT_MIN_WAGES_TABLE,
  MANDATORY_HRA_RULES,
  METRO_50_HRA_STATES,
  getMandatoryHra,
} from '../config/statutory.config';
import { getInsuranceSummary, inr } from './formatters';
import { computePayroll } from './payroll.engine';
import { resolveEffectiveMasterRules } from './masterRulesEvaluator.engine';
import type { MasterRulesConfig } from '../services/masterRules.store';
export type SalaryCalcMode = 'gross' | 'net' | 'ctc';
export type BasicBasis = 'ctc' | 'gross';
export interface ManualSalaryComponents {
  basic: number;
  hra: number;
  specialAllowance: number;
  customComponents: CustomComponent[];
}
/** Used automatically if the user has cleared all demo clients (0 clients in workspace) */
export const DEFAULT_BENCHMARK_CLIENT: ClientAccount = {
  id: 'benchmark-quote-client',
  name: 'Standard Quote Benchmark (No Client Selected)',
  industry: 'General Staffing',
  gstin: '27AAAAA0000A1Z5',
  panNumber: 'AAAAA0000A',
  state: 'Maharashtra',
  paymentTermsDays: 30,
  tdsSection: '194C',
  tdsRate: 2,
  replacementGuaranteeDays: 60,
  serviceFeeType: '% Markup on CTC',
  markupPercent: 10,
  serviceFeeFixed: 0,
  transferMarkupPercent: 5,
  transferServiceFeeFixed: 0,
  onboardingFee: 0,
  contactName: 'Quote Desk',
  contactEmail: 'quotes@apxio.in',
  workLocations: [
    {
      id: 'bench-loc',
      label: 'Client Site',
      address: 'Standard Site',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400051',
      pos: [],
    },
  ],
  insurance: {
    gmcEnabled: false,
    gmcSumInsured: '₹3L',
    gmcPremium: 0,
    gpaEnabled: false,
    gpaPremium: 0,
    wcEnabled: false,
    wcPremium: 0,
    gtlEnabled: false,
    gtlPremium: 0,
  },
  leavePolicy: { mode: 'State S&E Act', casualLeaves: 8, sickLeaves: 7, earnedLeaves: 15 },
};
export interface SalaryCalcInput {
  mode: SalaryCalcMode;
  inputAmount: number;
  client: ClientAccount | null;
  state: IndianState;
  skillLevel: SkillLevel;
  engagementType: EngagementType;
  gender: Gender;
  pfOnActuals: boolean;
  epsEligible: boolean;
  lwfApplicable: boolean;
  includeConveyanceExclusion: boolean;
  basicBasis: BasicBasis;
  basicPercent: number;
  /** Automatically lifts Basic+DA up to State Min Wage whenever Gross allows */
  enforceMinWageOnBasic: boolean;
  /** Automatically reserves Mandatory 5% HRA in Maharashtra & West Bengal */
  enforceMandatoryHra: boolean;
  includeBonus833: boolean;
  includeGratuity481: boolean;
  /** Optional Voluntary PF % deducted from Employee Net Take-Home (0–100%) */
  vpfPercent?: number;
  /** Optional EPFO International Worker flag (uncapped PF wage) */
  isInternationalWorker?: boolean;
  /** Optional Contractual Ex-Gratia (8.33%) when Basic > ₹21,000/mo Statutory Bonus ceiling */
  includeContractualExGratia?: boolean;
  isPwd?: boolean;
  cycle: PayrollCycle;
  minWagesTable: MinWagesTable;
  /** Billing office / HQ state used to resolve CGST+SGST vs. IGST (defaults to AGENCY_PROFILE.state) */
  agencyState?: IndianState;
  /** Optional explicit Master Rules config for What-If simulation */
  rulesOverride?: MasterRulesConfig;
}
export interface SalaryCalcResult {
  monthlyGross: number;
  payroll: PayrollRow;
  bonusProvision: number;
  gratuityProvision: number;
  effectiveEmployerCtc: number;
  serviceFeeLabel: string;
  agencyServiceFee: number;
  clientBillPreGst: number;
  gstType: 'CGST+SGST' | 'IGST';
  gstAmount: number;
  clientBillInclGst: number;
  minWageFloor: number;
  /** Statutory minimum HRA (₹) required in MH / WB, or ₹0 for other states */
  mandatoryHraRequired: number;
  belowMandatoryHra: boolean;
  /** True when Basic + DA is below State × Skill Minimum Wage (Code on Wages Sec 2(y)) */
  belowMinWage: boolean;
  /** Minimum compliant Gross including Mandatory State HRA (e.g. MW + 5% HRA in MH/WB) */
  minExactFloorGross: number;
  /** Gross needed so Basic = State Min Wage at the selected Basic % */
  minCompliantGrossAtRatio: number;
  below50Basic: boolean;
  /** True when Basic + DA is below the mandatory 51% of Employer CTC floor */
  below51Ctc: boolean;
  effectiveBasicPctGross: number;
  effectiveBasicPctCtc: number;
  isMetroHraState: boolean;
  insuranceTags: string[];
  cliffWarning: string | null;
  targetDelta: number;
}
/** Exact legal minimum floor Gross = State Min Wage (Basic+DA) + Mandatory State HRA (MH/WB 5%) */
export const getMinFloorGrossWithMandatoryHra = (
  minWageFloor: number,
  state: IndianState
): number => minWageFloor + getMandatoryHra(state, minWageFloor);
/** Computes Monthly Gross needed so Basic + DA meets State Min Wage at chosen Basic % */
export const getMinCompliantGross = (minWageFloor: number, basicPercent: number): number => {
  const clampedPct = Math.min(100, Math.max(30, basicPercent));
  return Math.ceil((minWageFloor * 100) / clampedPct);
};
const buildStructureWithTargetBasic = (
  gross: number,
  targetBasic: number,
  state: IndianState,
  includeConveyanceExclusion: boolean,
  minWageFloor: number,
  enforceMinWageOnBasic: boolean,
  enforceMandatoryHra: boolean
): {
  basic: number;
  hra: number;
  specialAllowance: number;
  customComponents: CustomComponent[];
} => {
  const safeGross = Math.max(0, Math.round(gross));
  const mandatoryRule = enforceMandatoryHra ? MANDATORY_HRA_RULES[state] : undefined;
  // Reserve room for Mandatory 5% HRA in Maharashtra & West Bengal so HRA never drops to ₹0
  const maxBasicAllowed = mandatoryRule
    ? Math.floor(safeGross / (1 + mandatoryRule.minPercent / 100))
    : safeGross;
  const flooredBasic = enforceMinWageOnBasic
    ? Math.max(targetBasic, minWageFloor)
    : targetBasic;
  const basic = Math.max(0, Math.min(maxBasicAllowed, Math.round(flooredBasic)));
  const isMetroHra = METRO_50_HRA_STATES.has(state);
  const rawHra = Math.round(basic * (isMetroHra ? 0.5 : 0.4));
  const mandatoryHraFloor = enforceMandatoryHra ? getMandatoryHra(state, basic) : 0;
  const hra = Math.min(Math.max(rawHra, mandatoryHraFloor), Math.max(0, safeGross - basic));
  const remAfterBasicHra = Math.max(0, safeGross - basic - hra);
  const customComponents: CustomComponent[] = [];
  let conv = 0;
  if (includeConveyanceExclusion && remAfterBasicHra >= 1_600) {
    conv = 1_600;
    customComponents.push({ id: 'calc-conv', name: 'Conveyance Allowance', amount: conv });
  }
  const specialAllowance = Math.max(0, remAfterBasicHra - conv);
  return { basic, hra, specialAllowance, customComponents };
};
export const evaluateFromMonthlyGross = (
  monthlyGross: number,
  cfg: SalaryCalcInput
): SalaryCalcResult => {
  const safeGross = Math.max(0, Math.round(monthlyGross));
  const activeClient = cfg.client ?? DEFAULT_BENCHMARK_CLIENT;
  const ins = getInsuranceSummary(activeClient.insurance);
  const days = CYCLE_META[cfg.cycle].daysInMonth;
  const stateTable = cfg.minWagesTable[cfg.state] ?? DEFAULT_MIN_WAGES_TABLE[cfg.state];
  const minWageFloor = stateTable[cfg.skillLevel];
  const effRules = resolveEffectiveMasterRules({
    cycle: cfg.cycle,
    state: cfg.state,
    clientId: activeClient.id,
    rulesOverride: cfg.rulesOverride,
  });
  const clampedPct = Math.min(100, Math.max(effRules.basicPctOfCtcFloor, cfg.basicPercent));
  const esicLimit = cfg.isPwd
    ? effRules.esicPwdCeiling
    : effRules.esicGeneralCeiling;
  const buildAsc = (targetBasic: number): Associate => {
    const structure = buildStructureWithTargetBasic(
      safeGross,
      targetBasic,
      cfg.state,
      cfg.includeConveyanceExclusion,
      minWageFloor,
      cfg.enforceMinWageOnBasic,
      cfg.enforceMandatoryHra
    );
    return {
      id: 'calc-preview',
      empCode: 'QUOTE',
      fullName: 'Salary Quote',
      gender: cfg.gender,
      role: 'Staffing Associate',
      category: 'General Staffing',
      skillLevel: cfg.skillLevel,
      engagementType: cfg.engagementType,
      epsEligible: cfg.epsEligible,
      isFixedTerm: true,
      isPwd: Boolean(cfg.isPwd),
      includeMonthlyBonus: cfg.includeBonus833,
      includeContractualExGratia: Boolean(cfg.includeContractualExGratia),
      includeMonthlyGratuity: cfg.includeGratuity481,
      vpfPercent: Math.min(100, Math.max(0, Number(cfg.vpfPercent) || 0)),
      isInternationalWorker: Boolean(cfg.isInternationalWorker),
      clientId: activeClient.id,
      clientName: activeClient.name,
      location: activeClient.workLocations[0]?.label ?? 'Client Site',
      poNumber: activeClient.workLocations[0]?.pos[0]?.poNumber ?? '',
      state: cfg.state,
      status: 'Active',
      joiningDate: '2025-01-01',
      contractEndDate: '2050-12-31',
      monthlyGross: safeGross,
      monthlyBillRate: safeGross,
      salaryStructure: structure,
      familyMembers: [],
      panNumber: 'AAAAA0000A',
      aadhaarMasked: 'XXXX-XXXX-0000',
      uanNumber: '100000000000',
      esicNumber: safeGross <= esicLimit ? '3100000000' : null,
      esicLockedUntil: null,
      bankAccountLast4: '0000',
      ifscCode: 'HDFC0000001',
      pfOnActuals: cfg.pfOnActuals,
      lwfApplicable: cfg.lwfApplicable,
      insuranceMonthlyCost: ins.total,
      insuranceTags: ins.tags,
      docs: { aadhaar: true, panCard: true, cancelledCheque: true, educationCert: true, bgvCleared: true },
      joiningKitCollected: { form2: true, form11: true, formF: true, esicForm1: true, ndaBgv: true },
      salaryHold: false,
      salaryHoldReason: '',
      arrearsAmount: 0,
      arrearsReason: '',
      payableDays: days,
      totalDays: days,
      overtimeHours: 0,
      timesheetStatus: 'Approved',
      clientManager: activeClient.contactName,
    };
  };
  // Pass 1: Initial Basic from Gross
  let targetBasic = Math.round((safeGross * clampedPct) / 100);
  let payroll = computePayroll(buildAsc(targetBasic), cfg.cycle, undefined, cfg.minWagesTable, 0, 0, undefined, activeClient, undefined, cfg.rulesOverride);
  // If Basic Basis === 'ctc', converge Basic = clampedPct% of Employer CTC (3 fast passes)
  if (cfg.basicBasis === 'ctc' && safeGross > 0) {
    for (let i = 0; i < 3; i += 1) {
      targetBasic = Math.round((payroll.totalEmployerCTC * clampedPct) / 100);
      payroll = computePayroll(buildAsc(targetBasic), cfg.cycle, undefined, cfg.minWagesTable, 0, 0, undefined, activeClient, undefined, cfg.rulesOverride);
    }
  }
  const bonusProvision = payroll.bonusProvision;
  const gratuityProvision = payroll.gratuityProvision;
  const effectiveEmployerCtc = payroll.totalEmployerCTC;
  // Client 360° Dual Rate Card (Sourcing vs. Transfer)
  const isTransfer = cfg.engagementType === 'Transfer';
  const markup = isTransfer ? activeClient.transferMarkupPercent : activeClient.markupPercent;
  const fixedFee = isTransfer ? activeClient.transferServiceFeeFixed : activeClient.serviceFeeFixed;
  let agencyServiceFee = 0;
  let serviceFeeLabel = '';
  if (activeClient.serviceFeeType === 'Fixed Fee / Associate') {
    agencyServiceFee = fixedFee;
    serviceFeeLabel = `${cfg.engagementType} Fixed Fee (${inr(fixedFee)}/mo)`;
  } else if (activeClient.serviceFeeType === '% on Gross') {
    agencyServiceFee = Math.round((payroll.earnedGross * markup) / 100);
    serviceFeeLabel = `${cfg.engagementType} ${markup}% on Gross`;
  } else {
    agencyServiceFee = Math.round((effectiveEmployerCtc * markup) / 100);
    serviceFeeLabel = `${cfg.engagementType} ${markup}% on CTC`;
  }
  const clientBillPreGst = effectiveEmployerCtc + agencyServiceFee;
  const gstType: 'CGST+SGST' | 'IGST' =
    activeClient.state === (cfg.agencyState ?? AGENCY_PROFILE.state) ? 'CGST+SGST' : 'IGST';
  const gstAmount = Math.round(clientBillPreGst * 0.18);
  const clientBillInclGst = clientBillPreGst + gstAmount;
  const minExactFloorGross = getMinFloorGrossWithMandatoryHra(minWageFloor, cfg.state);
  const minCompliantGrossAtRatio = Math.max(
    minExactFloorGross,
    getMinCompliantGross(minWageFloor, cfg.basicPercent)
  );
  const effectiveBasicPctGross =
    safeGross > 0 ? Math.round((payroll.basic / safeGross) * 100) : cfg.basicPercent;
  const effectiveBasicPctCtc =
    effectiveEmployerCtc > 0
      ? Math.round((payroll.basic / effectiveEmployerCtc) * 100)
      : cfg.basicPercent;
  return {
    monthlyGross: safeGross,
    payroll,
    bonusProvision,
    gratuityProvision,
    effectiveEmployerCtc,
    serviceFeeLabel,
    agencyServiceFee,
    clientBillPreGst,
    gstType,
    gstAmount,
    clientBillInclGst,
    minWageFloor,
    mandatoryHraRequired: payroll.mandatoryHraRequired,
    belowMandatoryHra: payroll.belowMandatoryHra,
    belowMinWage: payroll.basic < minWageFloor,
    minExactFloorGross,
    minCompliantGrossAtRatio,
    below50Basic: safeGross > 0 && payroll.basic < (safeGross + payroll.epfEmployer) * 0.5,
    below51Ctc: effectiveEmployerCtc > 0 && payroll.basic < Math.floor(effectiveEmployerCtc * (effRules.basicPctOfCtcFloor / 100)),
    effectiveBasicPctGross,
    effectiveBasicPctCtc,
    isMetroHraState: METRO_50_HRA_STATES.has(cfg.state),
    insuranceTags: ins.tags,
    cliffWarning: null,
    targetDelta: 0,
  };
};
/**
 * Evaluates a manually edited salary component breakup (Basic, HRA, Special, Custom)
 * through the exact same 2026 statutory Payroll Engine & Client Rate Card logic.
 */
export const evaluateManualComponents = (
  manual: ManualSalaryComponents,
  cfg: SalaryCalcInput
): SalaryCalcResult => {
  const cleanCustom = manual.customComponents.map((c) => ({
    ...c,
    amount: Math.max(0, Math.round(Number(c.amount) || 0)),
  }));
  const cleanBasic = Math.max(0, Math.round(Number(manual.basic) || 0));
  const cleanHra = Math.max(0, Math.round(Number(manual.hra) || 0));
  const cleanSpecial = Math.max(0, Math.round(Number(manual.specialAllowance) || 0));
  const safeGross =
    cleanBasic + cleanHra + cleanSpecial + cleanCustom.reduce((s, c) => s + c.amount, 0);
  const activeClient = cfg.client ?? DEFAULT_BENCHMARK_CLIENT;
  const ins = getInsuranceSummary(activeClient.insurance);
  const days = CYCLE_META[cfg.cycle].daysInMonth;
  const stateTable = cfg.minWagesTable[cfg.state] ?? DEFAULT_MIN_WAGES_TABLE[cfg.state];
  const minWageFloor = stateTable[cfg.skillLevel];
  const effRules = resolveEffectiveMasterRules({
    cycle: cfg.cycle,
    state: cfg.state,
    clientId: activeClient.id,
    rulesOverride: cfg.rulesOverride,
  });
  const esicLimit = cfg.isPwd
    ? effRules.esicPwdCeiling
    : effRules.esicGeneralCeiling;
  const mockAsc: Associate = {
    id: 'calc-manual-preview',
    empCode: 'QUOTE',
    fullName: 'Manual Salary Quote',
    gender: cfg.gender,
    role: 'Staffing Associate',
    category: 'General Staffing',
    skillLevel: cfg.skillLevel,
    engagementType: cfg.engagementType,
    epsEligible: cfg.epsEligible,
    isFixedTerm: true,
    isPwd: Boolean(cfg.isPwd),
    includeMonthlyBonus: cfg.includeBonus833,
    includeContractualExGratia: Boolean(cfg.includeContractualExGratia),
    includeMonthlyGratuity: cfg.includeGratuity481,
    vpfPercent: Math.min(100, Math.max(0, Number(cfg.vpfPercent) || 0)),
    isInternationalWorker: Boolean(cfg.isInternationalWorker),
    clientId: activeClient.id,
    clientName: activeClient.name,
    location: activeClient.workLocations[0]?.label ?? 'Client Site',
    poNumber: activeClient.workLocations[0]?.pos[0]?.poNumber ?? '',
    state: cfg.state,
    status: 'Active',
    joiningDate: '2025-01-01',
    contractEndDate: '2050-12-31',
    monthlyGross: safeGross,
    monthlyBillRate: safeGross,
    salaryStructure: {
      basic: cleanBasic,
      hra: cleanHra,
      specialAllowance: cleanSpecial,
      customComponents: cleanCustom,
    },
    familyMembers: [],
    panNumber: 'AAAAA0000A',
    aadhaarMasked: 'XXXX-XXXX-0000',
    uanNumber: '100000000000',
    esicNumber: safeGross <= esicLimit ? '3100000000' : null,
    esicLockedUntil: null,
    bankAccountLast4: '0000',
    ifscCode: 'HDFC0000001',
    pfOnActuals: cfg.pfOnActuals,
    lwfApplicable: cfg.lwfApplicable,
    insuranceMonthlyCost: ins.total,
    insuranceTags: ins.tags,
    docs: { aadhaar: true, panCard: true, cancelledCheque: true, educationCert: true, bgvCleared: true },
    joiningKitCollected: { form2: true, form11: true, formF: true, esicForm1: true, ndaBgv: true },
    salaryHold: false,
    salaryHoldReason: '',
    arrearsAmount: 0,
    arrearsReason: '',
    payableDays: days,
    billableDays: days,
    totalDays: days,
    overtimeHours: 0,
    timesheetStatus: 'Approved',
    clientManager: activeClient.contactName,
  };
  const payroll = computePayroll(mockAsc, cfg.cycle, undefined, cfg.minWagesTable, 0, 0, undefined, activeClient, undefined, cfg.rulesOverride);
  const bonusProvision = payroll.bonusProvision;
  const gratuityProvision = payroll.gratuityProvision;
  const effectiveEmployerCtc = payroll.totalEmployerCTC;
  const isTransfer = cfg.engagementType === 'Transfer';
  const markup = isTransfer ? activeClient.transferMarkupPercent : activeClient.markupPercent;
  const fixedFee = isTransfer ? activeClient.transferServiceFeeFixed : activeClient.serviceFeeFixed;
  let agencyServiceFee = 0;
  let serviceFeeLabel = '';
  if (activeClient.serviceFeeType === 'Fixed Fee / Associate') {
    agencyServiceFee = fixedFee;
    serviceFeeLabel = `${cfg.engagementType} Fixed Fee (${inr(fixedFee)}/mo)`;
  } else if (activeClient.serviceFeeType === '% on Gross') {
    agencyServiceFee = Math.round((payroll.earnedGross * markup) / 100);
    serviceFeeLabel = `${cfg.engagementType} ${markup}% on Gross`;
  } else {
    agencyServiceFee = Math.round((effectiveEmployerCtc * markup) / 100);
    serviceFeeLabel = `${cfg.engagementType} ${markup}% on CTC`;
  }
  const clientBillPreGst = effectiveEmployerCtc + agencyServiceFee;
  const gstType: 'CGST+SGST' | 'IGST' =
    activeClient.state === (cfg.agencyState ?? AGENCY_PROFILE.state) ? 'CGST+SGST' : 'IGST';
  const gstAmount = Math.round(clientBillPreGst * 0.18);
  const clientBillInclGst = clientBillPreGst + gstAmount;
  const minExactFloorGross = getMinFloorGrossWithMandatoryHra(minWageFloor, cfg.state);
  const minCompliantGrossAtRatio = Math.max(
    minExactFloorGross,
    getMinCompliantGross(minWageFloor, cfg.basicPercent)
  );
  const effectiveBasicPctGross =
    safeGross > 0 ? Math.round((payroll.basic / safeGross) * 100) : 0;
  const effectiveBasicPctCtc =
    effectiveEmployerCtc > 0 ? Math.round((payroll.basic / effectiveEmployerCtc) * 100) : 0;
  return {
    monthlyGross: safeGross,
    payroll,
    bonusProvision,
    gratuityProvision,
    effectiveEmployerCtc,
    serviceFeeLabel,
    agencyServiceFee,
    clientBillPreGst,
    gstType,
    gstAmount,
    clientBillInclGst,
    minWageFloor,
    mandatoryHraRequired: payroll.mandatoryHraRequired,
    belowMandatoryHra: payroll.belowMandatoryHra,
    belowMinWage: payroll.basic < minWageFloor,
    minExactFloorGross,
    minCompliantGrossAtRatio,
    below50Basic: safeGross > 0 && payroll.basic < (safeGross + payroll.epfEmployer) * 0.5,
    below51Ctc: effectiveEmployerCtc > 0 && payroll.basic < Math.floor(effectiveEmployerCtc * (effRules.basicPctOfCtcFloor / 100)),
    effectiveBasicPctGross,
    effectiveBasicPctCtc,
    isMetroHraState: METRO_50_HRA_STATES.has(cfg.state),
    insuranceTags: ins.tags,
    cliffWarning: null,
    targetDelta: 0,
  };
};
export const solveSalaryCalculation = (cfg: SalaryCalcInput): SalaryCalcResult => {
  const target = Math.max(0, Math.round(cfg.inputAmount));
  if (cfg.mode === 'gross' || target === 0) {
    return evaluateFromMonthlyGross(target, cfg);
  }
  const metricOf = (res: SalaryCalcResult): number =>
    cfg.mode === 'net' ? res.payroll.netTakeHome : res.effectiveEmployerCtc;
  let lo = 0;
  let hi = Math.max(50_000, target * 2);
  while (metricOf(evaluateFromMonthlyGross(hi, cfg)) < target && hi < 5_00_00_000) {
    hi *= 2;
  }
  for (let i = 0; i < 42 && lo < hi; i += 1) {
    const mid = Math.floor((lo + hi) / 2);
    const val = metricOf(evaluateFromMonthlyGross(mid, cfg));
    if (val < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  const effRules = resolveEffectiveMasterRules({
    cycle: cfg.cycle,
    state: cfg.state,
    clientId: cfg.client?.id,
    rulesOverride: cfg.rulesOverride,
  });
  const esicLimit = cfg.isPwd
    ? effRules.esicPwdCeiling
    : effRules.esicGeneralCeiling;
  const esicBoundary = cfg.includeConveyanceExclusion ? esicLimit + 1_600 : esicLimit;
  const candidates = new Set<number>();
  for (let g = Math.max(0, lo - 40); g <= lo + 40; g += 1) {
    candidates.add(g);
  }
  if (Math.abs(lo - esicBoundary) <= 2_500) {
    for (let g = Math.max(0, esicBoundary - 1_000); g <= esicBoundary + 1_200; g += 10) {
      candidates.add(g);
    }
    for (let g = Math.max(0, esicBoundary - 20); g <= esicBoundary + 20; g += 1) {
      candidates.add(g);
    }
  }
  let best = evaluateFromMonthlyGross(lo, cfg);
  let bestDiff = Math.abs(metricOf(best) - target);
  candidates.forEach((g) => {
    const res = evaluateFromMonthlyGross(g, cfg);
    const val = metricOf(res);
    const diff = Math.abs(val - target);
    if (
      diff < bestDiff ||
      (diff === bestDiff && val >= target && metricOf(best) < target)
    ) {
      best = res;
      bestDiff = diff;
    }
  });
  const actualVal = metricOf(best);
  const delta = actualVal - target;
  const nearEsicCliff =
    Math.abs(best.monthlyGross - esicBoundary) <= 1_200 || Math.abs(delta) > 10;
  const cliffWarning =
    Math.abs(delta) > 5
      ? `Indian Statutory Step Cliff (ESIC ${inr(esicLimit)} / PT Slab): Closest achievable ${
          cfg.mode === 'net' ? 'Net Take-Home' : 'Employer CTC'
        } is ${inr(actualVal)} (${delta > 0 ? '+' : ''}${inr(delta)} vs target ${inr(target)}).`
      : nearEsicCliff
      ? `Near ESIC ${inr(esicLimit)} Ceiling${
          cfg.includeConveyanceExclusion ? ' (+ ₹1,600 Conveyance Excl.)' : ''
        }: Small gross changes around ${inr(esicBoundary)} toggle 4% combined ESIC.`
      : null;
  return {
    ...best,
    cliffWarning,
    targetDelta: delta,
  };
};
export const buildSalaryQuoteText = (
  cfg: SalaryCalcInput,
  res: SalaryCalcResult,
  agency: AgencyProfile = AGENCY_PROFILE
): string => {
  const p = res.payroll;
  const activeClient = cfg.client ?? DEFAULT_BENCHMARK_CLIENT;
  const epfCeiling = resolveEffectiveMasterRules({ cycle: cfg.cycle, state: cfg.state, clientId: cfg.client?.id, rulesOverride: cfg.rulesOverride }).epfMonthlyCeiling;
  const pad = (lbl: string, m: number): string =>
    `${lbl.padEnd(40, ' ')} | ${inr(m).padStart(11, ' ')} | ${inr(m * 12).padStart(13, ' ')}`;
  const lines = [
    `${agency.legalName.toUpperCase()} — SALARY & BILLING QUOTE (${cfg.cycle})`,
    `========================================================================`,
    `Client Account : ${activeClient.name} (${cfg.engagementType})`,
    `Deployment     : ${cfg.state} • Skill: ${cfg.skillLevel} (Basic+DA Min Wage Floor: ${inr(res.minWageFloor)})`,
    `Basic Basis    : ${cfg.basicPercent}% of ${cfg.basicBasis.toUpperCase()} (Actual: ${res.effectiveBasicPctCtc}% CTC / ${res.effectiveBasicPctGross}% Gross)`,
    `Statutory Mode : ${cfg.pfOnActuals ? 'PF on Actuals' : `EPF Cap ${inr(epfCeiling)} (₹${Math.round(epfCeiling * (p.pfWage > 0 && p.epfEmployee > 0 ? p.epfEmployee / p.pfWage : 12 / 100))} Max)`} | ${res.isMetroHraState ? '50% 8-Metro HRA' : '40% HRA'} | ${cfg.isPwd ? 'ESIC PwD ₹25k' : 'ESIC ₹21k'}`,
    `------------------------------------------------------------------------`,
    `Component                                | Monthly (₹) |   Annual (₹)`,
    `-----------------------------------------+-------------+--------------`,
    pad(`Basic Pay + DA / VDA (${res.effectiveBasicPctCtc}% CTC)`, p.basic),
    pad(`House Rent Allowance (HRA)${res.mandatoryHraRequired > 0 ? ` [Min ${inr(res.mandatoryHraRequired)}]` : ''}`, p.hra),
    pad('Special Allowance', p.specialAllowance),
    ...p.customComponents.map((c) => pad(c.name, c.amount)),
    `-----------------------------------------+-------------+--------------`,
    pad('MONTHLY GROSS SALARY (A)', p.earnedGross),
    pad('Statutory Wages u/s 2(y) (Incl. ER PF)', p.statutoryWage),
    `-----------------------------------------+-------------+--------------`,
    pad('Less: Employee EPF (12%)', p.epfEmployee),
    pad(`Less: Voluntary PF (VPF ${cfg.vpfPercent ?? 0}%)`, p.vpfEmployee ?? 0),
    pad('Less: Employee ESIC (0.75%)', p.esicEmployee),
    pad(`Less: Professional Tax (${cfg.state})`, p.professionalTax),
    pad('Less: Employee LWF', p.lwfEmployee),
    pad('Less: Est. Income Tax TDS (115BAC)', p.tdsEstimated),
    pad('TOTAL EMPLOYEE DEDUCTIONS (B)', p.totalDeductions),
    `-----------------------------------------+-------------+--------------`,
    pad('NET IN-HAND TAKE-HOME (A - B)', p.netTakeHome),
    `========================================================================`,
    pad('Employer EPS (Pension)', p.epsEmployer),
    pad('Employer EPF Differential', p.epfDiffEmployer),
    pad('Employer EDLI & Admin (1%)', p.edliAndAdmin),
    pad('Employer ESIC (3.25%)', p.esicEmployer),
    pad('Employer LWF', p.lwfEmployer),
    pad(`Client Insurance (${res.insuranceTags.join('/') || 'None'})`, p.insuranceCost),
    pad(p.bonusLabel ?? 'Monthly Statutory Bonus / Ex-Gratia', res.bonusProvision),
    pad('Provisional Gratuity (4.81%)', res.gratuityProvision),
    `-----------------------------------------+-------------+--------------`,
    pad('TOTAL EMPLOYER CTC (C)', res.effectiveEmployerCtc),
    pad(`Agency Fee (${res.serviceFeeLabel})`, res.agencyServiceFee),
    pad('CLIENT BILL RATE (PRE-GST)', res.clientBillPreGst),
    pad(`GST @ 18% (${res.gstType})`, res.gstAmount),
    pad('TOTAL CLIENT INVOICE (INCL. GST)', res.clientBillInclGst),
    `========================================================================`,
  ];
  return lines.join('\n');
};
/**
 * Solves a full SalaryStructure from a target Monthly CTC (₹) with customizable
 * Basic % of CTC (strictly >= 51%), automatically respecting State Minimum Wages,
 * FY 2026–27 8-Metro 50% HRA, and Maharashtra/West Bengal Mandatory 5% HRA.
 */
export const buildCtcCompliantStructure = (params: {
  targetMonthlyCtc: number;
  basicPctOfCtc: number;
  client: ClientAccount | null;
  state: IndianState;
  skillLevel: SkillLevel;
  engagementType: EngagementType;
  gender: Gender;
  pfOnActuals: boolean;
  epsEligible: boolean;
  lwfApplicable: boolean;
  includeMonthlyBonus: boolean;
  includeMonthlyGratuity: boolean;
  isPwd: boolean;
  cycle: PayrollCycle;
  minWagesTable: MinWagesTable;
  /** Optional explicit Master Rules config for What-If simulation */
  rulesOverride?: MasterRulesConfig;
}): {
  basic: number;
  hra: number;
  specialAllowance: number;
  customComponents: CustomComponent[];
  monthlyGross: number;
  employerCtc: number;
  suggestedBillRate: number;
  effectiveBasicPctCtc: number;
} => {
  const safePct = Math.min(100, Math.max(51, Math.round(params.basicPctOfCtc) || 51));
  const res = solveSalaryCalculation({
    mode: 'ctc',
    inputAmount: Math.max(0, Math.round(params.targetMonthlyCtc)),
    client: params.client,
    state: params.state,
    skillLevel: params.skillLevel,
    engagementType: params.engagementType,
    gender: params.gender,
    pfOnActuals: params.pfOnActuals,
    epsEligible: params.epsEligible,
    lwfApplicable: params.lwfApplicable,
    includeConveyanceExclusion: false,
    basicBasis: 'ctc',
    basicPercent: safePct,
    enforceMinWageOnBasic: true,
    enforceMandatoryHra: true,
    includeBonus833: params.includeMonthlyBonus,
    includeGratuity481: params.includeMonthlyGratuity,
    isPwd: params.isPwd,
    cycle: params.cycle,
    minWagesTable: params.minWagesTable,
    rulesOverride: params.rulesOverride,
  });
  return {
    basic: res.payroll.basic,
    hra: res.payroll.hra,
    specialAllowance: res.payroll.specialAllowance,
    customComponents: res.payroll.customComponents,
    monthlyGross: res.monthlyGross,
    employerCtc: res.effectiveEmployerCtc,
    suggestedBillRate: res.clientBillPreGst,
    effectiveBasicPctCtc: res.effectiveBasicPctCtc,
  };
};

// ============================================================================
// Phase 10: Canonical Unified Salary Builder
// Single entry point shared by Associate 360°, Core Team Profile & ATS Add Candidate
// so CTC / Gross / Net calculations have 100% identical statutory & gratuity logic.
// ============================================================================
export interface UnifiedSalaryBuilderParams {
  mode: SalaryCalcInput['mode'];
  inputAmount: number;
  client: SalaryCalcInput['client'];
  state: SalaryCalcInput['state'];
  skillLevel: SalaryCalcInput['skillLevel'];
  engagementType: SalaryCalcInput['engagementType'];
  gender: SalaryCalcInput['gender'];
  basicPercent?: number;
  pfOnActuals?: boolean;
  epsEligible?: boolean;
  vpfPercent?: number;
  isInternationalWorker?: boolean;
  lwfApplicable?: boolean;
  isPwd?: boolean;
  includeMonthlyBonus?: boolean;
  includeContractualExGratia?: boolean;
  includeMonthlyGratuity?: boolean;
  gratuityProvisionMode?: 'monthly_ctc_bill' | 'actuals_on_exit' | 'agency_reserve';
  cycle: SalaryCalcInput['cycle'];
  minWagesTable: SalaryCalcInput['minWagesTable'];
  agencyState?: SalaryCalcInput['agencyState'];
}

export const solveUnifiedSalaryBuilder = (params: UnifiedSalaryBuilderParams) => {
  const safePct = Math.min(100, Math.max(51, Math.round(params.basicPercent ?? 51) || 51));
  const effGratMode =
    params.gratuityProvisionMode ??
    (params.includeMonthlyGratuity ? 'monthly_ctc_bill' : 'actuals_on_exit');
  const includeGratuity481 =
    effGratMode === 'monthly_ctc_bill' || effGratMode === 'agency_reserve';

  return solveSalaryCalculation({
    mode: params.mode,
    inputAmount: Math.max(0, Math.round(params.inputAmount) || 0),
    client: params.client,
    state: params.state,
    skillLevel: params.skillLevel,
    engagementType: params.engagementType,
    gender: params.gender,
    pfOnActuals: Boolean(params.pfOnActuals),
    epsEligible: params.epsEligible !== false,
    vpfPercent: params.vpfPercent ?? 0,
    isInternationalWorker: Boolean(params.isInternationalWorker),
    lwfApplicable: params.lwfApplicable !== false,
    includeConveyanceExclusion: false,
    basicBasis: 'ctc',
    basicPercent: safePct,
    enforceMinWageOnBasic: true,
    enforceMandatoryHra: true,
    includeBonus833: Boolean(params.includeMonthlyBonus),
    includeContractualExGratia: Boolean(params.includeContractualExGratia),
    includeGratuity481,
    isPwd: Boolean(params.isPwd),
    cycle: params.cycle,
    minWagesTable: params.minWagesTable,
    agencyState: params.agencyState,
  });
};
