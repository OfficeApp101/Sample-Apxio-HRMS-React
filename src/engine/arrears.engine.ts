// ============================================================================
// Apxio HRMS — Component-Wise Retroactive Arrears, Backdated VDA Gazette
// Trigger & EPFO Arrear ECR (.txt 11-column #~#) Engine
// 100% Pure TypeScript (Zero React imports — reusable in Node/Cloud Backend)
// ============================================================================
import type {
  Associate,
  IndianState,
  PayrollCycle,
  SkillLevel,
} from '../types/hrms.types';
import {
  MONTH_SHORTS,
  STATUTORY_2026,
  getCycleMeta,
  getEpfoCeiling,
  parseCycle,
} from '../config/statutory.config';
import { calculateCodeWages } from './codeWages';
import { resolveEffectiveMasterRules } from './masterRulesEvaluator.engine';
import { buildSalaryComponentsForCodeWages } from './leavePolicyLink.engine';
export interface ArrearMonthDiffRow {
  cycle: PayrollCycle;
  oldBasic: number;
  newBasic: number;
  oldHra: number;
  newHra: number;
  oldSpecial: number;
  newSpecial: number;
  grossDiff: number;
  oldPfWage: number;
  newPfWage: number;
  pfWageDiff: number;
  eeEpfDiff: number;
  epsDiff: number;
  erEpfDiff: number;
  esicEeDiff: number;
  esicErDiff: number;
  netArrearPayable: number;
}
export interface RetroArrearsSummary {
  associateId: string;
  empCode: string;
  fullName: string;
  uanNumber: string;
  months: ArrearMonthDiffRow[];
  totalGrossDiff: number;
  totalPfWageDiff: number;
  totalEeEpfDiff: number;
  totalEpsDiff: number;
  totalErEpfDiff: number;
  totalEsicEeDiff: number;
  totalEsicErDiff: number;
  totalNetPayable: number;
}
/** Returns chronological inclusive cycles from `fromCycle` to `toCycle` (capped at 24 months) */
export const listCyclesBetween = (
  fromCycle: PayrollCycle,
  toCycle: PayrollCycle
): PayrollCycle[] => {
  const start = parseCycle(fromCycle);
  const end = parseCycle(toCycle);
  const startIdx = start.year * 12 + (start.monthIndex - 1);
  const endIdx = end.year * 12 + (end.monthIndex - 1);
  if (endIdx < startIdx) return [];
  const count = Math.min(24, endIdx - startIdx + 1);
  const out: PayrollCycle[] = [];
  for (let i = 0; i < count; i += 1) {
    const abs = startIdx + i;
    const yr = Math.floor(abs / 12);
    const mo = abs % 12;
    out.push(`${MONTH_SHORTS[mo]} ${yr}`);
  }
  return out;
};
/** Computes exact month-by-month component & statutory EPF/ESIC differentials */
export const computeRetroArrears = (params: {
  associate: Associate;
  fromCycle: PayrollCycle;
  toCycle: PayrollCycle;
  revisedBasic: number;
  revisedHra: number;
  revisedSpecial: number;
  useLegacy15kPreSep2026?: boolean;
  payableDaysRatio?: number;
}): RetroArrearsSummary => {
  const {
    associate,
    fromCycle,
    toCycle,
    revisedBasic,
    revisedHra,
    revisedSpecial,
    useLegacy15kPreSep2026 = false,
    payableDaysRatio = 1,
  } = params;
  const ratio = Math.min(1, Math.max(0, Number.isFinite(payableDaysRatio) ? payableDaysRatio : 1));
  const cycles = listCyclesBetween(fromCycle, toCycle);
  const oldBasic = Math.max(0, Math.round(associate.salaryStructure.basic * ratio));
  const oldHra = Math.max(0, Math.round(associate.salaryStructure.hra * ratio));
  const oldSpecial = Math.max(0, Math.round(associate.salaryStructure.specialAllowance * ratio));
  const oldCustom = Math.round(
    associate.salaryStructure.customComponents.reduce((s, c) => s + c.amount, 0) * ratio
  );
  const oldGross = oldBasic + oldHra + oldSpecial + oldCustom;
  const newBasic = Math.max(0, Math.round(revisedBasic * ratio));
  const newHra = Math.max(0, Math.round(revisedHra * ratio));
  const newSpecial = Math.max(0, Math.round(revisedSpecial * ratio));
  const newGross = newBasic + newHra + newSpecial + oldCustom;
  const oldCodeWageFull = Math.round(
    calculateCodeWages(buildSalaryComponentsForCodeWages(associate, 1)).codeWages
  );
  const revisedAssociate: Associate = {
    ...associate,
    monthlyGross: Math.max(0, Math.round(revisedBasic) + Math.round(revisedHra) + Math.round(revisedSpecial)),
    salaryStructure: {
      ...associate.salaryStructure,
      basic: Math.max(0, Math.round(revisedBasic)),
      hra: Math.max(0, Math.round(revisedHra)),
      specialAllowance: Math.max(0, Math.round(revisedSpecial)),
    },
  };
  const newCodeWageFull = Math.round(
    calculateCodeWages(buildSalaryComponentsForCodeWages(revisedAssociate, 1)).codeWages
  );
  const oldCodeWageProrated = Math.round(oldCodeWageFull * ratio);
  const newCodeWageProrated = Math.round(newCodeWageFull * ratio);
  const months: ArrearMonthDiffRow[] = cycles.map((cycle) => {
    const meta = getCycleMeta(cycle);
    const effRules = resolveEffectiveMasterRules({
      cycle,
      state: associate.state,
      clientId: associate.clientId,
      associateId: associate.id,
      empCode: associate.empCode,
    });
    const isNaps = associate.category === 'NAPS Apprentice' && effRules.eligibility.napsApprenticeExemptStatutory;
    const uncappedPf = Boolean(
      associate.pfOnActuals || (associate.isInternationalWorker && effRules.eligibility.iwUncappedPf)
    );
    const esicLimit = associate.isPwd
      ? effRules.esicPwdCeiling || STATUTORY_2026.ESIC_PWD_CEILING
      : effRules.esicGeneralCeiling || STATUTORY_2026.ESIC_GENERAL_CEILING;
    const isPreSep2026 = meta.firstDayIso < '2026-09-01';
    const rawCeiling =
      useLegacy15kPreSep2026 && isPreSep2026
        ? getEpfoCeiling(cycle, true)
        : effRules.epfMonthlyCeiling;
    const ceiling = Math.round(rawCeiling * ratio);
    const epsCeiling = Math.round(effRules.epsWageCeiling * ratio);
    const oldPfWage = isNaps ? 0 : uncappedPf ? oldBasic : Math.min(ceiling, oldBasic);
    const newPfWage = isNaps ? 0 : uncappedPf ? newBasic : Math.min(ceiling, newBasic);
    const pfWageDiff = Math.max(0, newPfWage - oldPfWage);
    const oldEeEpf = Math.round(oldPfWage * 0.12);
    const newEeEpf = Math.round(newPfWage * 0.12);
    const eeEpfDiff = Math.max(0, newEeEpf - oldEeEpf);
    const oldEps = associate.epsEligible ? Math.round(Math.min(epsCeiling, oldPfWage) * effRules.epsRate) : 0;
    const newEps = associate.epsEligible ? Math.round(Math.min(epsCeiling, newPfWage) * effRules.epsRate) : 0;
    const epsDiff = Math.max(0, newEps - oldEps);
    const erEpfDiff = Math.max(0, eeEpfDiff - epsDiff);
    const esicLocked = Boolean(associate.esicLockedUntil && associate.esicLockedUntil >= meta.lastDayIso);
    const oldEsicWage = !isNaps && (oldCodeWageFull <= esicLimit || esicLocked) ? oldCodeWageProrated : 0;
    const newEsicWage = !isNaps && (newCodeWageFull <= esicLimit || esicLocked) ? newCodeWageProrated : 0;
    const esicEeDiff = Math.max(
      0,
      Math.ceil(newEsicWage * 0.0075) - Math.ceil(oldEsicWage * 0.0075)
    );
    const esicErDiff = Math.max(
      0,
      Math.ceil(newEsicWage * 0.0325) - Math.ceil(oldEsicWage * 0.0325)
    );
    const grossDiff = newGross - oldGross;
    const netArrearPayable = grossDiff - eeEpfDiff - esicEeDiff;
    return {
      cycle,
      oldBasic,
      newBasic,
      oldHra,
      newHra,
      oldSpecial,
      newSpecial,
      grossDiff,
      oldPfWage,
      newPfWage,
      pfWageDiff,
      eeEpfDiff,
      epsDiff,
      erEpfDiff,
      esicEeDiff,
      esicErDiff,
      netArrearPayable,
    };
  });
  return {
    associateId: associate.id,
    empCode: associate.empCode,
    fullName: associate.fullName,
    uanNumber: associate.uanNumber,
    months,
    totalGrossDiff: months.reduce((s, m) => s + m.grossDiff, 0),
    totalPfWageDiff: months.reduce((s, m) => s + m.pfWageDiff, 0),
    totalEeEpfDiff: months.reduce((s, m) => s + m.eeEpfDiff, 0),
    totalEpsDiff: months.reduce((s, m) => s + m.epsDiff, 0),
    totalErEpfDiff: months.reduce((s, m) => s + m.erEpfDiff, 0),
    totalEsicEeDiff: months.reduce((s, m) => s + m.esicEeDiff, 0),
    totalEsicErDiff: months.reduce((s, m) => s + m.esicErDiff, 0),
    totalNetPayable: months.reduce((s, m) => s + m.netArrearPayable, 0),
  };
};
/** Backdated State VDA Gazette Batch Trigger: finds affected active associates below the new Basic floor */
export const computeBackdatedVdaBatch = (params: {
  associates: Associate[];
  state: IndianState;
  skillLevel: SkillLevel;
  newMinBasicFloor: number;
  fromCycle: PayrollCycle;
  toCycle: PayrollCycle;
}): RetroArrearsSummary[] => {
  const { associates, state, skillLevel, newMinBasicFloor, fromCycle, toCycle } = params;
  return associates
    .filter(
      (a) =>
        a.status !== 'Pre-Joining' &&
        a.status !== 'Exited' &&
        a.state === state &&
        a.skillLevel === skillLevel &&
        a.salaryStructure.basic < newMinBasicFloor
    )
    .map((a) =>
      computeRetroArrears({
        associate: a,
        fromCycle,
        toCycle,
        revisedBasic: newMinBasicFloor,
        revisedHra: a.salaryStructure.hra,
        revisedSpecial: a.salaryStructure.specialAllowance,
      })
    );
};
/** Generates strict 11-column `#~#` EPFO Arrear ECR (.txt) for Unified Portal upload */
export const buildEpfoArrearEcrTxt = (
  summaries: RetroArrearsSummary[],
  label: string
): { filename: string; content: string; rowCount: number } => {
  const lines: string[] = [];
  summaries.forEach((s) => {
    if (s.totalGrossDiff <= 0 && s.totalPfWageDiff <= 0) return;
    const cleanUan = (s.uanNumber || '').replace(/\D/g, '') || '000000000000';
    const cols = [
      cleanUan,
      s.fullName.toUpperCase(),
      Math.max(0, Math.round(s.totalGrossDiff)),
      Math.max(0, Math.round(s.totalPfWageDiff)),
      Math.max(0, Math.round(s.totalEpsDiff > 0 ? s.totalPfWageDiff : 0)),
      Math.max(0, Math.round(s.totalPfWageDiff)),
      Math.max(0, Math.round(s.totalEeEpfDiff)),
      Math.max(0, Math.round(s.totalEpsDiff)),
      Math.max(0, Math.round(s.totalErEpfDiff)),
      0,
      0,
    ];
    lines.push(cols.join('#~#'));
  });
  const safeTag = label.replace(/[^a-zA-Z0-9_-]+/g, '_');
  return {
    filename: `Apxio_EPFO_Arrear_ECR_${safeTag}.txt`,
    content: lines.join('\n'),
    rowCount: lines.length,
  };
};
