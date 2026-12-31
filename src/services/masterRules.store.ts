// ============================================================================
// Apxio HRMS — Versioned Master Rules & Complex Variables Registry (Phase 9)
// Stored in `apxio_master_rules_v1` (bundled into every JSON Backup & Vault).
// Pure declarative JSON policy engine — ZERO executable `eval()`.
// Supports:
//  1. Statutory Ceilings, Eligibility Toggles & Numbering Prefixes
//  2. Typed Custom Variables (number | boolean | text)
//  3. Effective-Dated Time Series (gazette history & future-dated hikes)
//  4. Progressive Slab Tables (PT, LWF, tiered commercial markups)
//  5. Safe Condition / Formula AST Rules (IF/THEN allowances & adjustments)
//  6. Dynamic Dropdown Enums & Custom Profile Field Schemas
//  7. 4-Tier Inheritance Overrides (Global -> State -> Client -> Individual)
// ============================================================================

import { useEffect, useState } from 'react';
import type { LwfJurisdictionRule, OshwcNlcFlags } from '../types/contracts.types';
import { DEFAULT_COMMERCIAL_CONFIG, DEFAULT_LABOUR_CODE_GUARDRAILS, STATUTORY_2026, getTodayIso, type TaxActCode } from '../config/statutory.config';
import { storageRepo } from './storageRepository';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';

export const MASTER_RULES_STORAGE_KEY = 'apxio_master_rules_v1';

export type MasterVariableCategory =
  | 'Statutory'
  | 'Eligibility'
  | 'Commercial'
  | 'Payroll'
  | 'Leave';

export type MasterVariableValueType = 'number' | 'boolean' | 'text';

export interface MasterCustomVariable {
  id: string;
  key: string;
  label: string;
  category: MasterVariableCategory;
  valueType: MasterVariableValueType;
  value: string | number | boolean;
  effectiveDate: string;
  notes: string;
}

export interface MasterTimeSeriesEntry {
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo?: string; // optional inclusive YYYY-MM-DD
  value: number;
  gazetteRef?: string;
}

export interface MasterTimeSeriesVariable {
  id: string;
  key: string;
  label: string;
  category: MasterVariableCategory;
  unit: 'INR' | 'PCT' | 'DAYS' | 'MULTIPLIER';
  entries: MasterTimeSeriesEntry[];
}

export interface MasterSlabRow {
  min: number;
  max: number | null; // null = Infinity
  flatValue: number;
  ratePct?: number;
  gender?: 'ALL' | 'Male' | 'Female';
  monthIndex?: number; // 1..12 optional month override (e.g. Feb PT)
}

export interface MasterSlabTable {
  id: string;
  key: string;
  label: string;
  category: MasterVariableCategory;
  basisField: 'earnedGross' | 'basic' | 'codeWages' | 'headcount';
  slabs: MasterSlabRow[];
}

export type FormulaConditionOp = '==' | '!=' | '>' | '>=' | '<' | '<=' | 'contains' | 'in';

export interface MasterFormulaCondition {
  field:
    | 'state'
    | 'clientId'
    | 'category'
    | 'skillLevel'
    | 'gender'
    | 'engagementType'
    | 'basic'
    | 'monthlyGross'
    | 'payableDays'
    | 'overtimeHours';
  op: FormulaConditionOp;
  value: string;
}

export interface MasterFormulaRule {
  id: string;
  key: string;
  label: string;
  category: MasterVariableCategory;
  enabled: boolean;
  target: 'earning' | 'deduction' | 'provision' | 'markup';
  conditions: MasterFormulaCondition[];
  action: {
    baseField: 'basic' | 'monthlyGross' | 'earnedGross' | 'codeWages' | 'fixed';
    pct: number;
    flat: number;
    floor?: number;
    cap?: number;
  };
  notes?: string;
}

export interface MasterDynamicEnumItem {
  value: string;
  label: string;
  active: boolean;
}

export interface MasterDynamicEnum {
  id: string;
  key: string;
  label: string;
  items: MasterDynamicEnumItem[];
}

export type CustomFieldEntity = 'associate' | 'client' | 'coreTeam' | 'advisor';

export interface MasterCustomFieldDef {
  id: string;
  entity: CustomFieldEntity;
  key: string;
  label: string;
  fieldType: 'text' | 'number' | 'date' | 'select' | 'boolean';
  options?: string[];
  required: boolean;
  showOnPayslip?: boolean;
  showOnInvoice?: boolean;
}

export type OverrideScope = 'State' | 'Client' | 'Individual';

export interface MasterRuleOverride {
  id: string;
  scope: OverrideScope;
  scopeRef: string; // State name, Client ID, or Associate ID / EmpCode
  scopeLabel: string;
  rulePath: keyof MasterRulesConfig['statutory'];
  value: number;
  expiresOn?: string;
  approvedBy: string;
  notes?: string;
}

export interface MasterRulesChangeEntry {
  id: string;
  version: number;
  updatedAt: string;
  updatedBy: string;
  summary: string;
  snapshotJson?: string;
}

export interface MasterRulesConfig {
  version: number;
  effectiveFrom: string;
  gazetteOrPolicyRef: string;
  updatedBy: string;
  updatedAt: string;
  statutory: {
    epfCeilingPreSep2026: number;
    epfCeilingSep2026: number;
    epsRatePct: number;
    epsWageCeilingInr: number;
    esicGeneralCeiling: number;
    esicPwdCeiling: number;
    esicDailyExemptWage: number;
    overtimeMultiplier: number;
    fteGratuityMinYears: number;
    permGratuityMinYears: number;
    bonusEligibilityWage: number;
    bonusFloorBase: number;
    bonusMinRatePct: number;
    gratuityMonthlyRatePct: number;
    oshElEligibilityDays: number;
    basicPctOfCtcFloor: number;
  };
  eligibility: {
    codeWageTreatSpecialAs: 'WAGES' | 'EXCLUDED_A_TO_I';
    codeWageIncludeJKInCap: boolean;
    enforceMinWageOnBasic: boolean;
    enforceMandatoryHra: boolean;
    autoSuppressEcForEsic: boolean;
    napsApprenticeExemptStatutory: boolean;
    iwUncappedPf: boolean;
    epsDefaultEligible: boolean;
    requireSuperAdminForVaultVerify: boolean;
  };
  numbering: {
    associateIdStart: number;
    coreTeamIdStart: number;
    applicationRefPrefix: string;
    requisitionPrefix: string;
    flagPrefix: string;
    clientCodePrefix: string;
  };
  commercial: {
    defaultSacCode: string;
    standardGstRate: number;
    defaultCreditLimitInr: number;
    clraDefaultThreshold: number;
    clraEnhancedThreshold: number;
    clraFiftyWorkerStates: string[];
  };
  regulatoryOps: {
    taxActMode: 'AUTO_BY_DATE' | TaxActCode;
    maxQuarterlyOvertimeHours: number;
    annualHealthCheckMinAge: number;
    epsCutoffAge: number;
    dpdpBreachNotifyHours: number;
    dpdpMinorAgeThreshold: number;
    enforceNightShiftConsent: boolean;
  };
  customVariables: MasterCustomVariable[];
  timeSeriesVariables: MasterTimeSeriesVariable[];
  slabTables: MasterSlabTable[];
  formulaRules: MasterFormulaRule[];
  dynamicEnums: MasterDynamicEnum[];
  customFields: MasterCustomFieldDef[];
  overrides: MasterRuleOverride[];
  lwfJurisdictionRules: LwfJurisdictionRule[];
  oshwcFlags: OshwcNlcFlags;
  changeHistory: MasterRulesChangeEntry[];
}

export const DEFAULT_MASTER_RULES: MasterRulesConfig = {
  version: 1,
  effectiveFrom: '2026-09-17',
  gazetteOrPolicyRef: '2026 Labour Codes • S.O. 5109(E) & S.O. 6338(E)',
  updatedBy: 'System Default',
  updatedAt: '2026-09-17',
  statutory: {
    epfCeilingPreSep2026: STATUTORY_2026.EPF_CEILING_PRE_SEP_2026,
    epfCeilingSep2026: STATUTORY_2026.EPF_CEILING_SEP_2026,
    epsRatePct: 8.33,
    epsWageCeilingInr: 0,
    esicGeneralCeiling: STATUTORY_2026.ESIC_GENERAL_CEILING,
    esicPwdCeiling: STATUTORY_2026.ESIC_PWD_CEILING,
    esicDailyExemptWage: STATUTORY_2026.ESIC_DAILY_EXEMPT_WAGE,
    overtimeMultiplier: STATUTORY_2026.OVERTIME_MULTIPLIER,
    fteGratuityMinYears: STATUTORY_2026.FTE_GRATUITY_MIN_YEARS,
    permGratuityMinYears: STATUTORY_2026.PERM_GRATUITY_MIN_YEARS,
    bonusEligibilityWage: STATUTORY_2026.BONUS_ELIGIBILITY_WAGE,
    bonusFloorBase: STATUTORY_2026.BONUS_FLOOR_BASE,
    bonusMinRatePct: Number((STATUTORY_2026.BONUS_MIN_RATE * 100).toFixed(2)),
    gratuityMonthlyRatePct: Number((STATUTORY_2026.GRATUITY_MONTHLY_RATE * 100).toFixed(2)),
    oshElEligibilityDays: STATUTORY_2026.OSH_EL_ELIGIBILITY_DAYS,
    basicPctOfCtcFloor: 51,
  },
  eligibility: {
    codeWageTreatSpecialAs: 'WAGES',
    codeWageIncludeJKInCap: false,
    enforceMinWageOnBasic: true,
    enforceMandatoryHra: true,
    autoSuppressEcForEsic: true,
    napsApprenticeExemptStatutory: true,
    iwUncappedPf: true,
    epsDefaultEligible: true,
    requireSuperAdminForVaultVerify: true,
  },
  numbering: {
    associateIdStart: 1_000_000,
    coreTeamIdStart: 900_000,
    applicationRefPrefix: 'APP',
    requisitionPrefix: 'REQ',
    flagPrefix: 'FLG',
    clientCodePrefix: 'CLI',
  },
  commercial: {
    defaultSacCode: DEFAULT_COMMERCIAL_CONFIG.defaultSacCode,
    standardGstRate: DEFAULT_COMMERCIAL_CONFIG.standardGstRate,
    defaultCreditLimitInr: DEFAULT_COMMERCIAL_CONFIG.defaultCreditLimitInr,
    clraDefaultThreshold: DEFAULT_COMMERCIAL_CONFIG.clraDefaultThreshold,
    clraEnhancedThreshold: DEFAULT_COMMERCIAL_CONFIG.clraEnhancedThreshold,
    clraFiftyWorkerStates: [...DEFAULT_COMMERCIAL_CONFIG.clraFiftyWorkerStates],
  },
  regulatoryOps: {
    taxActMode: 'AUTO_BY_DATE',
    maxQuarterlyOvertimeHours: DEFAULT_LABOUR_CODE_GUARDRAILS.maxQuarterlyOvertimeHours,
    annualHealthCheckMinAge: DEFAULT_LABOUR_CODE_GUARDRAILS.annualHealthCheckMinAge,
    epsCutoffAge: DEFAULT_LABOUR_CODE_GUARDRAILS.epsCutoffAge,
    dpdpBreachNotifyHours: DEFAULT_LABOUR_CODE_GUARDRAILS.dpdpBreachNotifyHours,
    dpdpMinorAgeThreshold: DEFAULT_LABOUR_CODE_GUARDRAILS.dpdpMinorAgeThreshold,
    enforceNightShiftConsent: true,
  },
  customVariables: [],
  timeSeriesVariables: [
    {
      id: 'ts-epf-ceiling',
      key: 'EPF_WAGE_CEILING',
      label: 'EPFO Monthly Statutory Wage Ceiling',
      category: 'Statutory',
      unit: 'INR',
      entries: [
        {
          effectiveFrom: '2014-09-01',
          effectiveTo: '2026-08-31',
          value: STATUTORY_2026.EPF_CEILING_PRE_SEP_2026,
          gazetteRef: 'EPF Scheme Pre-Sep 2026',
        },
        {
          effectiveFrom: '2026-09-01',
          value: STATUTORY_2026.EPF_CEILING_SEP_2026,
          gazetteRef: 'S.O. 5109(E) — Sep 2026 Wage Code',
        },
      ],
    },
  ],
  slabTables: [
    {
      id: 'slab-volume-markup',
      key: 'CLIENT_VOLUME_MARKUP',
      label: 'Tiered Client Volume Markup (%)',
      category: 'Commercial',
      basisField: 'headcount',
      slabs: [
        { min: 1, max: 50, flatValue: 0, ratePct: 8.5, gender: 'ALL' },
        { min: 51, max: 200, flatValue: 0, ratePct: 7.0, gender: 'ALL' },
        { min: 201, max: null, flatValue: 0, ratePct: 5.5, gender: 'ALL' },
      ],
    },
  ],
  formulaRules: [],
  dynamicEnums: [
    {
      id: 'enum-expense-cats',
      key: 'EXPENSE_CATEGORIES',
      label: 'Expense & Reimbursement Categories',
      items: [
        { value: 'Client Travel', label: 'Client Travel', active: true },
        { value: 'Food & Per Diem', label: 'Food & Per Diem', active: true },
        { value: 'Broadband / WFH', label: 'Broadband / WFH', active: true },
        { value: 'Relocation', label: 'Relocation', active: true },
        { value: 'Field Conveyance', label: 'Field Conveyance', active: true },
        { value: 'Other', label: 'Other', active: true },
      ],
    },
    {
      id: 'enum-dnr-reasons',
      key: 'DNR_CATEGORIES',
      label: 'Do-Not-Rehire (DNR) Categories',
      items: [
        { value: 'Absconding', label: 'Absconding / Uninformed Exit', active: true },
        { value: 'BGV Discrepancy', label: 'BGV / Document Discrepancy', active: true },
        { value: 'Code of Conduct', label: 'Code of Conduct Violation', active: true },
        { value: 'Client Escalation', label: 'Client Misconduct Escalation', active: true },
      ],
    },
  ],
  customFields: [],
  overrides: [],
  lwfJurisdictionRules: [
    {
      id: 'lwf-mh-2024',
      state: 'Maharashtra',
      cityOrZone: 'ALL',
      effectiveFrom: '2024-06-01',
      status: 'ACTIVE',
      employeeAmountInr: 25,
      employerAmountInr: 75,
      wageCeilingInr: null,
      registerMonths: [6, 12],
      frequency: 'Half-Yearly',
      paymentDueRule: 'Before 15 Jul & 15 Jan',
      returnFormDueRule: 'Form A-1 by 31 Jul & 31 Jan',
      gazetteRef: 'MLWF Amendment 2024 (Flat ₹25 EE / ₹75 ER, no wage slab)',
    },
    {
      id: 'lwf-ka-2026',
      state: 'Karnataka',
      cityOrZone: 'ALL',
      effectiveFrom: '2026-01-01',
      status: 'ACTIVE',
      employeeAmountInr: 20,
      employerAmountInr: 40,
      wageCeilingInr: null,
      registerMonths: [12],
      frequency: 'Annual',
      paymentDueRule: 'Before 15 Jan',
      returnFormDueRule: 'Form D by 15 Jan',
      gazetteRef: 'Karnataka Labour Welfare Fund Rules',
    },
    {
      id: 'lwf-gj-2026',
      state: 'Gujarat',
      cityOrZone: 'ALL',
      effectiveFrom: '2026-01-01',
      status: 'ACTIVE',
      employeeAmountInr: 6,
      employerAmountInr: 12,
      wageCeilingInr: null,
      registerMonths: [6, 12],
      frequency: 'Half-Yearly',
      paymentDueRule: 'Before 15 Jul & 15 Jan',
      returnFormDueRule: 'Form A-1 by 15 Jul & 15 Jan',
      gazetteRef: 'Gujarat Labour Welfare Fund Act',
    },
    {
      id: 'lwf-tn-2026',
      state: 'Tamil Nadu',
      cityOrZone: 'ALL',
      effectiveFrom: '2026-01-01',
      status: 'ACTIVE',
      employeeAmountInr: 20,
      employerAmountInr: 40,
      wageCeilingInr: null,
      registerMonths: [12],
      frequency: 'Annual',
      paymentDueRule: 'Before 31 Jan',
      returnFormDueRule: 'Form A by 31 Jan',
      gazetteRef: 'Tamil Nadu Labour Welfare Fund Act',
    },
  ],
  oshwcFlags: {
    fourLabourCodesEffectiveDate: '2025-11-21',
    centralRulesNotifiedDate: '2026-05-08',
    moleFaqReferenceDate: '2026-12-22',
    mhCodeOnWagesRulesDate: '2026-11-05',
    mhOshwcRulesStatus: 'DRAFT_TOGGLE',
    enableForm6AppointmentLetter: true,
    enableForm45AnnualHealthCheck40Plus: true,
    safetyCommitteeWorkerThreshold: 150,
    safetyCommitteeHazardousThreshold: 50,
    enableWomenNightShiftConsentAndTransport: true,
    standingOrderWorkerThreshold: 300,
    enableInterstateMigrantTracking: true,
    enableContractorUnifiedLicenseTracker: true,
    enableFteOneYearProRataGratuity: true,
    enforceFiftyPercentWageAddBack: true,
    fnfWageClockWorkingDays: 2,
    fnfGratuityClockCalendarDays: 30,
    wagePaymentDueDayOfMonth: 7,
    maxWeeklyHours: 48,
    maxDailySpreadOverHours: 12,
    maxConsecutiveWorkDays: 10,
    ismwWageCeilingInr: 18_000,
    ismwJourneyAllowanceAnnualInr: 5_000,
    retrenchmentDaysPerYear: 15,
    reskillingFundDays: 15,
    reskillingFundDepositDays: 45,
    grcWorkerThreshold: 20,
    grcResolutionSlaDays: 30,
  },
  changeHistory: [],
};

const sanitizeMasterRules = (raw: Partial<MasterRulesConfig> | null | undefined): MasterRulesConfig => {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_MASTER_RULES };
  return {
    version: Math.max(1, Number(raw.version) || 1),
    effectiveFrom: raw.effectiveFrom || DEFAULT_MASTER_RULES.effectiveFrom,
    gazetteOrPolicyRef: raw.gazetteOrPolicyRef || DEFAULT_MASTER_RULES.gazetteOrPolicyRef,
    updatedBy: raw.updatedBy || DEFAULT_MASTER_RULES.updatedBy,
    updatedAt: raw.updatedAt || getTodayIso(),
    statutory: {
      ...DEFAULT_MASTER_RULES.statutory,
      ...(raw.statutory ?? {}),
    },
    eligibility: {
      ...DEFAULT_MASTER_RULES.eligibility,
      ...(raw.eligibility ?? {}),
    },
    numbering: {
      ...DEFAULT_MASTER_RULES.numbering,
      ...(raw.numbering ?? {}),
    },
    commercial: {
      ...DEFAULT_MASTER_RULES.commercial,
      ...(raw.commercial ?? {}),
      clraFiftyWorkerStates: Array.isArray(raw.commercial?.clraFiftyWorkerStates)
        ? raw.commercial.clraFiftyWorkerStates
        : DEFAULT_MASTER_RULES.commercial.clraFiftyWorkerStates,
    },
    regulatoryOps: {
      ...DEFAULT_MASTER_RULES.regulatoryOps,
      ...(raw.regulatoryOps ?? {}),
    },
    customVariables: Array.isArray(raw.customVariables) ? raw.customVariables : [],
    timeSeriesVariables: Array.isArray(raw.timeSeriesVariables)
      ? raw.timeSeriesVariables
      : DEFAULT_MASTER_RULES.timeSeriesVariables,
    slabTables: Array.isArray(raw.slabTables)
      ? raw.slabTables
      : DEFAULT_MASTER_RULES.slabTables,
    formulaRules: Array.isArray(raw.formulaRules) ? raw.formulaRules : [],
    dynamicEnums: Array.isArray(raw.dynamicEnums)
      ? raw.dynamicEnums
      : DEFAULT_MASTER_RULES.dynamicEnums,
    customFields: Array.isArray(raw.customFields) ? raw.customFields : [],
    overrides: Array.isArray(raw.overrides) ? raw.overrides : [],
    lwfJurisdictionRules:
      Array.isArray(raw.lwfJurisdictionRules) && raw.lwfJurisdictionRules.length > 0
        ? raw.lwfJurisdictionRules
        : DEFAULT_MASTER_RULES.lwfJurisdictionRules,
    oshwcFlags: {
      ...DEFAULT_MASTER_RULES.oshwcFlags,
      ...(raw.oshwcFlags ?? {}),
    },
    changeHistory: Array.isArray(raw.changeHistory) ? raw.changeHistory.slice(0, 50) : [],
  };
};

export const readMasterRules = (): MasterRulesConfig => {
  const parsed = storageRepo.getJson<Partial<MasterRulesConfig> | null>(MASTER_RULES_STORAGE_KEY, null);
  return parsed ? sanitizeMasterRules(parsed) : { ...DEFAULT_MASTER_RULES };
};

export const writeMasterRules = (config: MasterRulesConfig): MasterRulesConfig => {
  const clean = sanitizeMasterRules(config);
  storageRepo.setJson(MASTER_RULES_STORAGE_KEY, clean);
  notifyAuxStoreChanged(MASTER_RULES_STORAGE_KEY);
  return clean;
};

export const resetMasterRules = (actor: string): MasterRulesConfig => {
  const today = getTodayIso();
  const prev = readMasterRules();
  const next: MasterRulesConfig = {
    ...DEFAULT_MASTER_RULES,
    version: prev.version + 1,
    updatedBy: actor,
    updatedAt: today,
    changeHistory: [
      {
        id: `mr-rst-${Date.now()}`,
        version: prev.version + 1,
        updatedAt: today,
        updatedBy: actor,
        summary: 'Reset Master Rules Registry to 2026 Gazette Defaults',
      },
      ...prev.changeHistory,
    ].slice(0, 50),
  };
  return writeMasterRules(next);
};

export const getMasterVariableValue = <T extends string | number | boolean>(
  key: string,
  fallback: T
): T => {
  const rules = readMasterRules();
  const found = rules.customVariables.find((v) => v.key.trim().toLowerCase() === key.trim().toLowerCase());
  if (!found) return fallback;
  return found.value as T;
};


export const updateMasterRules = (
  nextConfig: MasterRulesConfig,
  actor: string,
  summary: string
): MasterRulesConfig => {
  const today = getTodayIso();
  const current = readMasterRules();
  const nextVersion = current.version + 1;
  return writeMasterRules({
    ...nextConfig,
    version: nextVersion,
    updatedBy: actor,
    updatedAt: today,
    changeHistory: [
      {
        id: `mr-${Date.now()}`,
        version: nextVersion,
        updatedAt: today,
        updatedBy: actor,
        summary,
        snapshotJson: JSON.stringify({ ...current, changeHistory: [] }),
      },
      ...current.changeHistory,
    ].slice(0, 50),
  });
};

export const rollbackMasterRulesToVersion = (
  targetVersion: number,
  actor: string
): MasterRulesConfig | null => {
  const current = readMasterRules();
  const entry = current.changeHistory.find((h) => h.version === targetVersion && h.snapshotJson);
  if (!entry?.snapshotJson) return null;
  try {
    const parsed = JSON.parse(entry.snapshotJson) as Partial<MasterRulesConfig>;
    const today = getTodayIso();
    const nextVersion = current.version + 1;
    const restored = writeMasterRules({
      ...sanitizeMasterRules(parsed),
      version: nextVersion,
      updatedBy: actor,
      updatedAt: today,
      changeHistory: [
        {
          id: `mr-rb-${Date.now()}`,
          version: nextVersion,
          updatedAt: today,
          updatedBy: actor,
          summary: `Rolled back Master Rules to v${targetVersion}`,
          snapshotJson: JSON.stringify({ ...current, changeHistory: [] }),
        },
        ...current.changeHistory,
      ].slice(0, 50),
    });
    return restored;
  } catch {
    return null;
  }
};

export const useMasterRules = () => {
  const [rules, setRules] = useState<MasterRulesConfig>(() => readMasterRules());

  useEffect(() => {
    const onAux = (e: Event) => {
      const detail = (e as CustomEvent<{ key?: string }>).detail;
      if (!detail?.key || detail.key === MASTER_RULES_STORAGE_KEY || detail.key === 'restore' || detail.key === 'clear') {
        setRules(readMasterRules());
      }
    };
    window.addEventListener(AUX_UPDATED_EVENT, onAux);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, onAux);
  }, []);

  const saveRules = (
    nextConfig: MasterRulesConfig,
    actor: string,
    summary: string
  ): MasterRulesConfig => {
    const saved = updateMasterRules(nextConfig, actor, summary);
    setRules(saved);
    return saved;
  };

  const resetToDefaults = (actor: string): MasterRulesConfig => {
    const saved = resetMasterRules(actor);
    setRules(saved);
    return saved;
  };

  const rollbackToVersion = (targetVersion: number, actor: string): MasterRulesConfig | null => {
    const restored = rollbackMasterRulesToVersion(targetVersion, actor);
    if (restored) setRules(restored);
    return restored;
  };

  return { rules, saveRules, resetToDefaults, rollbackToVersion };
};