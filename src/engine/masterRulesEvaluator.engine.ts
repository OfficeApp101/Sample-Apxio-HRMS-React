// ============================================================================
// Apxio HRMS — Pure Declarative Master Rules Evaluator (Zero eval())
// Resolves:
//  • 4-Tier Inheritance Cascade (Global -> State -> Client -> Individual)
//  • Effective-Dated Time Series (accurate historical & future payroll cycles)
//  • Progressive Slab Tables (flat + rate% + gender/month match)
//  • Safe Condition / Formula AST Rules (IF/THEN with floor & cap)
//  • Dynamic Enums & Custom Fields Catalogs
// ============================================================================

import type { IndianState, PayrollCycle } from '../types/hrms.types';
import { getCycleMeta } from '../config/statutory.config';
import {
  DEFAULT_MASTER_RULES,
  readMasterRules,
  type CustomFieldEntity,
  type MasterCustomFieldDef,
  type MasterFormulaCondition,
  type MasterFormulaRule,
  type MasterRulesConfig,
  type MasterSlabRow,
  type MasterSlabTable,
} from '../services/masterRules.store';

export type RuleProvenanceSource = 'Global' | 'TimeSeries' | 'State' | 'Client' | 'Individual';

export interface EffectiveMasterRules {
  epfMonthlyCeiling: number;
  epsRate: number; // decimal e.g. 0.0833
  epsWageCeiling: number; // INR ceiling (defaults to epfMonthlyCeiling when epsWageCeilingInr === 0)
  epsCutoffAge: number;
  esicGeneralCeiling: number;
  esicPwdCeiling: number;
  esicDailyExemptWage: number;
  overtimeMultiplier: number;
  fteGratuityMinYears: number;
  permGratuityMinYears: number;
  bonusEligibilityWage: number;
  bonusFloorBase: number;
  bonusMinRate: number; // decimal e.g. 0.0833
  gratuityMonthlyRate: number; // decimal e.g. 0.0481
  oshElEligibilityDays: number;
  basicPctOfCtcFloor: number;
  eligibility: MasterRulesConfig['eligibility'];
  provenance: Partial<Record<keyof MasterRulesConfig['statutory'], RuleProvenanceSource>>;
}

/**
 * Resolves the numeric value of an effective-dated time series on `asOfIso` (YYYY-MM-DD).
 * Selects the latest entry where `effectiveFrom <= asOfIso` and (!effectiveTo || asOfIso <= effectiveTo).
 */
export const resolveTimeSeriesValue = (
  rules: MasterRulesConfig,
  key: string,
  asOfIso: string,
  fallback: number
): { value: number; matched: boolean; gazetteRef?: string } => {
  const series = (rules.timeSeriesVariables ?? []).find(
    (ts) => ts.key.trim().toLowerCase() === key.trim().toLowerCase()
  );
  if (!series || series.entries.length === 0) {
    return { value: fallback, matched: false };
  }
  const active = series.entries
    .filter(
      (e) =>
        e.effectiveFrom <= asOfIso && (!e.effectiveTo || asOfIso <= e.effectiveTo)
    )
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));

  if (active.length === 0) {
    return { value: fallback, matched: false };
  }
  return {
    value: Number(active[0].value),
    matched: true,
    gazetteRef: active[0].gazetteRef,
  };
};

/**
 * Resolves effective statutory & eligibility rules for a given cycle, state, client, and associate
 * through the 4-Tier Inheritance Cascade: Global -> State -> Client -> Individual.
 */
export const resolveEffectiveMasterRules = (params: {
  cycle: PayrollCycle;
  state?: IndianState;
  clientId?: string;
  associateId?: string;
  empCode?: string;
  rulesOverride?: MasterRulesConfig;
}): EffectiveMasterRules => {
  const rules = params.rulesOverride ?? readMasterRules();
  const meta = getCycleMeta(params.cycle);
  const asOfIso = meta.lastDayIso;
  const cycleYear = meta.year ?? 2026;
  const isPostSep2026 = cycleYear > 2026 || (cycleYear === 2026 && meta.monthIndex >= 9);

  const stat = { ...DEFAULT_MASTER_RULES.statutory, ...rules.statutory };
  const provenance: Partial<Record<keyof MasterRulesConfig['statutory'], RuleProvenanceSource>> = {};

  // Apply 4-tier cascade overrides in ascending priority: State -> Client -> Individual
  const overrides = (rules.overrides ?? []).filter(
    (ov) => !ov.expiresOn || ov.expiresOn >= asOfIso
  );

  const applyOverrideTier = (
    tier: 'State' | 'Client' | 'Individual',
    matchFn: (ref: string) => boolean
  ) => {
    overrides
      .filter((ov) => ov.scope === tier && matchFn(ov.scopeRef.trim().toLowerCase()))
      .forEach((ov) => {
        if (ov.rulePath in stat && Number.isFinite(ov.value)) {
          stat[ov.rulePath] = ov.value;
          provenance[ov.rulePath] = tier;
        }
      });
  };

  if (params.state) {
    const stLow = params.state.trim().toLowerCase();
    applyOverrideTier('State', (ref) => ref === stLow);
  }
  if (params.clientId) {
    const cliLow = params.clientId.trim().toLowerCase();
    applyOverrideTier('Client', (ref) => ref === cliLow);
  }
  if (params.associateId || params.empCode) {
    const idLow = (params.associateId ?? '').trim().toLowerCase();
    const codeLow = (params.empCode ?? '').trim().toLowerCase();
    applyOverrideTier(
      'Individual',
      (ref) => (Boolean(idLow) && ref === idLow) || (Boolean(codeLow) && ref === codeLow)
    );
  }

  // Resolve EPF Monthly Ceiling (respects statutory pre/post Sep 2026 AND custom EPF_WAGE_CEILING time-series if modified)
  const baseEpfCeiling = isPostSep2026 ? stat.epfCeilingSep2026 : stat.epfCeilingPreSep2026;
  const epfSeriesRes = resolveTimeSeriesValue(rules, 'EPF_WAGE_CEILING', asOfIso, baseEpfCeiling);
  const defaultSeriesMatchesBase =
    (isPostSep2026 && epfSeriesRes.value === DEFAULT_MASTER_RULES.statutory.epfCeilingSep2026) ||
    (!isPostSep2026 && epfSeriesRes.value === DEFAULT_MASTER_RULES.statutory.epfCeilingPreSep2026);

  // If user explicitly edited statutory.epfCeilingSep2026/PreSep2026 or applied a State/Client/Individual override, respect it;
  // otherwise if user edited the EPF_WAGE_CEILING time-series away from default, respect the time-series.
  const epfKey = isPostSep2026 ? 'epfCeilingSep2026' : 'epfCeilingPreSep2026';
  const epfMonthlyCeiling =
    provenance[epfKey] || baseEpfCeiling !== DEFAULT_MASTER_RULES.statutory[epfKey]
      ? baseEpfCeiling
      : epfSeriesRes.matched && !defaultSeriesMatchesBase
      ? epfSeriesRes.value
      : baseEpfCeiling;

  if (epfMonthlyCeiling !== baseEpfCeiling) {
    provenance[epfKey] = 'TimeSeries';
  }

  const resolvedEpfCeiling = Math.max(0, Math.round(epfMonthlyCeiling));
  const resolvedEpsCeiling =
    Number(stat.epsWageCeilingInr) > 0
      ? Math.round(Number(stat.epsWageCeilingInr))
      : resolvedEpfCeiling;

  return {
    epfMonthlyCeiling: resolvedEpfCeiling,
    epsRate: Math.min(0.12, Math.max(0, Number(stat.epsRatePct) || 8.33) / 100),
    epsWageCeiling: resolvedEpsCeiling,
    epsCutoffAge: Math.max(18, Math.round(rules.regulatoryOps?.epsCutoffAge || 58)),
    esicGeneralCeiling: Math.max(0, Math.round(stat.esicGeneralCeiling)),
    esicPwdCeiling: Math.max(0, Math.round(stat.esicPwdCeiling)),
    esicDailyExemptWage: Math.max(0, Math.round(stat.esicDailyExemptWage)),
    overtimeMultiplier: Math.max(1, Number(stat.overtimeMultiplier) || 2),
    fteGratuityMinYears: Math.max(1, Number(stat.fteGratuityMinYears) || 1),
    permGratuityMinYears: Math.max(1, Number(stat.permGratuityMinYears) || 5),
    bonusEligibilityWage: Math.max(0, Math.round(stat.bonusEligibilityWage)),
    bonusFloorBase: Math.max(0, Math.round(stat.bonusFloorBase)),
    bonusMinRate: Math.max(0, Number(stat.bonusMinRatePct) || 8.33) / 100,
    gratuityMonthlyRate: Math.max(0, Number(stat.gratuityMonthlyRatePct) || 4.81) / 100,
    oshElEligibilityDays: Math.max(1, Math.round(stat.oshElEligibilityDays)),
    basicPctOfCtcFloor: Math.min(100, Math.max(30, Math.round(stat.basicPctOfCtcFloor) || 51)),
    eligibility: { ...DEFAULT_MASTER_RULES.eligibility, ...rules.eligibility },
    provenance,
  };
};

/** Evaluates a progressive / tiered Slab Table cleanly (zero eval) */
export const evaluateSlabTable = (
  table: MasterSlabTable,
  basisValue: number,
  opts?: { gender?: string; monthIndex?: number }
): { matchedSlab: MasterSlabRow | null; amount: number; ratePct: number } => {
  const gender = (opts?.gender ?? 'ALL').toLowerCase();
  const monthIdx = opts?.monthIndex;

  // Prefer month-specific slab first, then gender-specific, then generic ALL
  const candidates = table.slabs.filter((s) => {
    const inMin = basisValue >= s.min;
    const inMax = s.max === null || basisValue <= s.max;
    if (!inMin || !inMax) return false;
    if (s.monthIndex !== undefined && monthIdx !== undefined && s.monthIndex !== monthIdx) {
      return false;
    }
    if (s.gender && s.gender !== 'ALL' && s.gender.toLowerCase() !== gender) {
      return false;
    }
    return true;
  });

  if (candidates.length === 0) {
    return { matchedSlab: null, amount: 0, ratePct: 0 };
  }

  candidates.sort((a, b) => {
    const scoreA = (a.monthIndex !== undefined ? 2 : 0) + (a.gender && a.gender !== 'ALL' ? 1 : 0);
    const scoreB = (b.monthIndex !== undefined ? 2 : 0) + (b.gender && b.gender !== 'ALL' ? 1 : 0);
    return scoreB - scoreA;
  });

  const slab = candidates[0];
  const ratePct = Number(slab.ratePct) || 0;
  const amount = Math.round((Number(slab.flatValue) || 0) + (basisValue * ratePct) / 100);
  return { matchedSlab: slab, amount, ratePct };
};

export interface FormulaEvalContext {
  state: string;
  clientId: string;
  category: string;
  skillLevel: string;
  gender: string;
  engagementType: string;
  basic: number;
  monthlyGross: number;
  earnedGross: number;
  codeWages: number;
  payableDays: number;
  overtimeHours: number;
}

const matchesFormulaCondition = (
  cond: MasterFormulaCondition,
  ctx: FormulaEvalContext
): boolean => {
  const actualRaw = ctx[cond.field];
  const expectedStr = cond.value.trim();

  if (typeof actualRaw === 'number') {
    const expNum = Number(expectedStr);
    if (!Number.isFinite(expNum)) return false;
    if (cond.op === '==') return actualRaw === expNum;
    if (cond.op === '!=') return actualRaw !== expNum;
    if (cond.op === '>') return actualRaw > expNum;
    if (cond.op === '>=') return actualRaw >= expNum;
    if (cond.op === '<') return actualRaw < expNum;
    if (cond.op === '<=') return actualRaw <= expNum;
    return false;
  }

  const actualStr = String(actualRaw ?? '').trim().toLowerCase();
  const expLow = expectedStr.toLowerCase();
  if (cond.op === '==') return actualStr === expLow;
  if (cond.op === '!=') return actualStr !== expLow;
  if (cond.op === 'contains') return actualStr.includes(expLow);
  if (cond.op === 'in') {
    return expLow
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
      .includes(actualStr);
  }
  return false;
};

export interface EvaluatedFormulaResult {
  ruleId: string;
  key: string;
  label: string;
  target: MasterFormulaRule['target'];
  amount: number;
}

/** Safely evaluates all enabled Condition/Formula AST rules against an employee payroll context */
export const evaluateFormulaRules = (
  rules: MasterFormulaRule[],
  ctx: FormulaEvalContext
): EvaluatedFormulaResult[] => {
  const out: EvaluatedFormulaResult[] = [];
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const allMatch = rule.conditions.every((c) => matchesFormulaCondition(c, ctx));
    if (!allMatch) continue;

    const baseVal =
      rule.action.baseField === 'fixed'
        ? 0
        : rule.action.baseField === 'basic'
        ? ctx.basic
        : rule.action.baseField === 'monthlyGross'
        ? ctx.monthlyGross
        : rule.action.baseField === 'earnedGross'
        ? ctx.earnedGross
        : ctx.codeWages;

    let computed = Math.round((baseVal * (Number(rule.action.pct) || 0)) / 100 + (Number(rule.action.flat) || 0));
    if (rule.action.floor !== undefined && Number.isFinite(rule.action.floor)) {
      computed = Math.max(rule.action.floor, computed);
    }
    if (rule.action.cap !== undefined && Number.isFinite(rule.action.cap)) {
      computed = Math.min(rule.action.cap, computed);
    }
    out.push({
      ruleId: rule.id,
      key: rule.key,
      label: rule.label,
      target: rule.target,
      amount: Math.max(0, computed),
    });
  }
  return out;
};

export const getDynamicEnumOptions = (
  key: string,
  fallback: readonly string[] = [],
  rulesOverride?: MasterRulesConfig
): string[] => {
  const rules = rulesOverride ?? readMasterRules();
  const found = (rules.dynamicEnums ?? []).find(
    (e) => e.key.trim().toLowerCase() === key.trim().toLowerCase()
  );
  if (!found) return [...fallback];
  const active = found.items.filter((it) => it.active).map((it) => it.value);
  return active.length > 0 ? active : [...fallback];
};

export const getCustomFieldsForEntity = (
  entity: CustomFieldEntity,
  rulesOverride?: MasterRulesConfig
): MasterCustomFieldDef[] => {
  const rules = rulesOverride ?? readMasterRules();
  return (rules.customFields ?? []).filter((f) => f.entity === entity);
};

import type { LwfJurisdictionRule, OshwcNlcFlags } from '../types/contracts.types';

/**
 * Resolves the effective LWF rule for a given State + City/Zone + Date.
 * Precedence: ACTIVE City/Zone exact match -> ACTIVE State 'ALL' match -> null.
 */
export const resolveLwfJurisdictionRule = (params: {
  state: string;
  cityOrZone?: string;
  asOfIso: string;
  rules?: MasterRulesConfig;
}): LwfJurisdictionRule | null => {
  const cfg = params.rules ?? readMasterRules();
  const stateLow = params.state.trim().toLowerCase();
  const zoneLow = (params.cityOrZone ?? 'ALL').trim().toLowerCase();

  const activeMatching = (cfg.lwfJurisdictionRules ?? []).filter((r) => {
    if (r.status !== 'ACTIVE') return false;
    if (r.state.trim().toLowerCase() !== stateLow) return false;
    if (r.effectiveFrom > params.asOfIso) return false;
    if (r.effectiveTo && r.effectiveTo < params.asOfIso) return false;
    const rZone = r.cityOrZone.trim().toLowerCase();
    return rZone === 'all' || rZone === zoneLow;
  });

  if (activeMatching.length === 0) return null;

  // Prefer specific city/zone match over 'ALL', then most recent effectiveFrom
  activeMatching.sort((a, b) => {
    const aSpec = a.cityOrZone.trim().toLowerCase() === 'all' ? 0 : 1;
    const bSpec = b.cityOrZone.trim().toLowerCase() === 'all' ? 0 : 1;
    if (bSpec !== aSpec) return bSpec - aSpec;
    return b.effectiveFrom.localeCompare(a.effectiveFrom);
  });

  return activeMatching[0];
};

/** Returns active 2026 OSH&WC and New Labour Code guardrail flags */
export const resolveOshwcNlcFlags = (rules?: MasterRulesConfig): OshwcNlcFlags =>
  (rules ?? readMasterRules()).oshwcFlags;