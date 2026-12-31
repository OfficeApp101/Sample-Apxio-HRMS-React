// ============================================================================
// Apxio HRMS — Client/Site-Configurable Leave With Wages (LWW) Engine
// Enforces statutory floors, presets, rounding, monthly LWW_PROVISION ledger
// lines, active-service taxable encashment, and 30 Nov GST CN reconciliation.
// ============================================================================

import { calculateCodeWages } from './codeWages';
import type {
  CodeWagePolicyFlags,
  LwwJurisdiction,
  LwwLedgerLine,
  LwwPolicyConfig,
  LwwPolicyWarning,
  LwwProvisionPreset,
  LwwReconciliationSummary,
  LwwRoundingMode,
  LwwWorkerCategory,
  SalaryComponentInput,
} from './lwwTypes';

export const LWW_STATUTORY_FLOORS = {
  MIN_ACCRUAL_ADULT: 1 / 20,           // 0.05 (1 day per 20 worked days)
  MIN_ACCRUAL_ADOLESCENT: 1 / 15,      // ~0.0667 (1 day per 15 worked days)
  MIN_CARRY_FORWARD_OSH_CODE: 30,
  MIN_CARRY_FORWARD_MAHARASHTRA_SE: 45,
} as const;

export const LWW_DEFAULT_MONTHLY_PROVISION_PCT = 4.81;

export const LWW_MONTHLY_PROVISION_PRESETS: readonly LwwProvisionPreset[] = [
  {
    pct: 4.81,
    label: '4.81% — Standard',
    description: '15 days / 26 divisor (default monthly provision)',
  },
  {
    pct: 5.0,
    label: '5.00% — 6-Day / High Attendance',
    description: 'Recommended for sites with >300 worked days/year',
  },
  {
    pct: 4.17,
    label: '4.17% — DIV_30',
    description: 'For clients using a 30-day divisor',
  },
] as const;

const FLOOR_EPSILON = 1e-9;

export class LwwPolicyValidationError extends Error {
  public readonly issues: string[];

  constructor(issues: string[]) {
    super(`Invalid LWW policy: ${issues.join(' ')}`);
    this.name = 'LwwPolicyValidationError';
    this.issues = issues;
  }
}

export const createDefaultLwwPolicy = (
  jurisdiction: LwwJurisdiction = 'OSH_CODE',
  workerCategory: LwwWorkerCategory = 'ADULT'
): LwwPolicyConfig => ({
  workerCategory,
  jurisdiction,
  accrualDaysPerWorked:
    workerCategory === 'ADOLESCENT'
      ? LWW_STATUTORY_FLOORS.MIN_ACCRUAL_ADOLESCENT
      : LWW_STATUTORY_FLOORS.MIN_ACCRUAL_ADULT,
  wageBase: 'CODE_WAGES',
  dailyRateMethod: 'DIV_26',
  roundingMode: 'HALF_UP',
  provisionMode: 'MONTHLY_PCT',
  monthlyProvisionPct: LWW_DEFAULT_MONTHLY_PROVISION_PCT,
  carryForwardCap:
    jurisdiction === 'MAHARASHTRA_SE'
      ? LWW_STATUTORY_FLOORS.MIN_CARRY_FORWARD_MAHARASHTRA_SE
      : LWW_STATUTORY_FLOORS.MIN_CARRY_FORWARD_OSH_CODE,
});

/** Hard statutory floor validation; returns list of violations (empty = valid). */
export const validateLwwPolicy = (policy: LwwPolicyConfig): string[] => {
  const issues: string[] = [];

  const minAccrual =
    policy.workerCategory === 'ADOLESCENT'
      ? LWW_STATUTORY_FLOORS.MIN_ACCRUAL_ADOLESCENT
      : LWW_STATUTORY_FLOORS.MIN_ACCRUAL_ADULT;

  if (!Number.isFinite(policy.accrualDaysPerWorked) || policy.accrualDaysPerWorked + FLOOR_EPSILON < minAccrual) {
    const label = policy.workerCategory === 'ADOLESCENT' ? '1/15 (ADOLESCENT)' : '1/20 (ADULT)';
    issues.push(`accrualDaysPerWorked must be >= ${label}.`);
  }

  const minCarryForward =
    policy.jurisdiction === 'MAHARASHTRA_SE'
      ? LWW_STATUTORY_FLOORS.MIN_CARRY_FORWARD_MAHARASHTRA_SE
      : LWW_STATUTORY_FLOORS.MIN_CARRY_FORWARD_OSH_CODE;

  if (!Number.isFinite(policy.carryForwardCap) || policy.carryForwardCap < minCarryForward) {
    issues.push(
      `carryForwardCap must be >= ${minCarryForward} for ${policy.jurisdiction}.`
    );
  }

  if (
    policy.provisionMode === 'MONTHLY_PCT' &&
    (!Number.isFinite(policy.monthlyProvisionPct) || policy.monthlyProvisionPct < 0)
  ) {
    issues.push('monthlyProvisionPct must be a finite number >= 0.');
  }

  if (
    policy.projectedAnnualWorkedDays !== undefined &&
    (!Number.isFinite(policy.projectedAnnualWorkedDays) || policy.projectedAnnualWorkedDays < 0)
  ) {
    issues.push('projectedAnnualWorkedDays must be a finite number >= 0.');
  }

  return issues;
};

/** Throws LwwPolicyValidationError if any statutory floor is violated. */
export const assertValidLwwPolicy = (policy: LwwPolicyConfig): void => {
  const issues = validateLwwPolicy(policy);
  if (issues.length > 0) {
    throw new LwwPolicyValidationError(issues);
  }
};

/** Non-blocking UI warning badges for under-provisioned sites. */
export const getLwwPolicyWarnings = (policy: LwwPolicyConfig): LwwPolicyWarning[] => {
  const warnings: LwwPolicyWarning[] = [];
  if (
    policy.provisionMode === 'MONTHLY_PCT' &&
    policy.dailyRateMethod === 'DIV_26' &&
    policy.monthlyProvisionPct < 5.0 &&
    (policy.projectedAnnualWorkedDays ?? 0) > 300
  ) {
    warnings.push({
      code: 'UNDER_PROVISIONED_SIX_DAY_SITE',
      message: `6-day / high-attendance site (${policy.projectedAnnualWorkedDays} projected worked days/yr) with DIV_26 may under-provision at ${policy.monthlyProvisionPct}%. Consider switching monthlyProvisionPct to 5.0%.`,
      suggestedPct: 5.0,
    });
  }
  return warnings;
};

export const applyLwwRounding = (value: number, mode: LwwRoundingMode): number => {
  if (!Number.isFinite(value)) {
    throw new RangeError('Cannot round non-finite LWW amount.');
  }
  switch (mode) {
    case 'FLOOR':
      return Math.floor(value);
    case 'CEIL':
      return Math.ceil(value);
    case 'HALF_UP':
      return Math.floor(value + 0.5 + 1e-12);
  }
};

export const resolveLwwMonthlyWageBase = (
  components: readonly SalaryComponentInput[],
  policy: LwwPolicyConfig,
  codeWageFlags?: Partial<CodeWagePolicyFlags>
): number => {
  if (policy.wageBase === 'CODE_WAGES') {
    return calculateCodeWages(components, codeWageFlags).codeWages;
  }
  if (policy.wageBase === 'BASIC_PLUS_DA') {
    return components
      .filter((c) => c.bucket === 'INCLUDED')
      .reduce((sum, c) => {
        if (!Number.isFinite(c.amount) || c.amount < 0) {
          throw new RangeError(`Invalid amount for "${c.code || c.label}".`);
        }
        return sum + c.amount;
      }, 0);
  }
  // 'GROSS' = cash monthly wage + excluded cash allowances (excludes OUTSIDE_J_K, reimbursements, IN_KIND)
  return components
    .filter(
      (c) =>
        c.bucket === 'INCLUDED' ||
        c.bucket === 'SPECIAL_ALLOWANCE' ||
        c.bucket === 'EXCLUDED_A_TO_I'
    )
    .reduce((sum, c) => {
      if (!Number.isFinite(c.amount) || c.amount < 0) {
        throw new RangeError(`Invalid amount for "${c.code || c.label}".`);
      }
      return sum + c.amount;
    }, 0);
};

export const calculateLwwDailyRate = (params: {
  monthlyWageBase: number;
  policy: LwwPolicyConfig;
  actualMonthDays?: number;
  mhPrev3MonthWagesTotal?: number;
  mhPrev3MonthWorkedDays?: number;
}): number => {
  const {
    monthlyWageBase,
    policy,
    actualMonthDays,
    mhPrev3MonthWagesTotal,
    mhPrev3MonthWorkedDays,
  } = params;

  switch (policy.dailyRateMethod) {
    case 'DIV_26':
      return monthlyWageBase / 26;
    case 'DIV_30':
      return monthlyWageBase / 30;
    case 'ACTUAL_MONTH_DAYS': {
      const divisor = actualMonthDays ?? 30;
      if (!Number.isFinite(divisor) || divisor <= 0) {
        throw new RangeError('actualMonthDays must be > 0.');
      }
      return monthlyWageBase / divisor;
    }
    case 'MH_3MONTH_AVG': {
      if (
        mhPrev3MonthWagesTotal !== undefined &&
        mhPrev3MonthWorkedDays !== undefined
      ) {
        if (!Number.isFinite(mhPrev3MonthWorkedDays) || mhPrev3MonthWorkedDays <= 0) {
          throw new RangeError('mhPrev3MonthWorkedDays must be > 0.');
        }
        return mhPrev3MonthWagesTotal / mhPrev3MonthWorkedDays;
      }
      return monthlyWageBase / 26;
    }
  }
};

export interface MonthlyLwwProvisionResult {
  baseAmount: number;
  rawAmount: number;
  provisionAmount: number;
  ledgerLine: LwwLedgerLine;
  warnings: LwwPolicyWarning[];
}

/**
 * Computes the monthly LWW billing provision as a standalone LWW_PROVISION ledger line
 * (never merged into basic salary). Returns 0 in ACTUAL_ONLY mode.
 */
export const calculateMonthlyLwwProvision = (params: {
  clientId: string;
  associateId: string;
  periodKey: string; // YYYY-MM
  components: readonly SalaryComponentInput[];
  policy: LwwPolicyConfig;
  codeWageFlags?: Partial<CodeWagePolicyFlags>;
  ledgerId?: string;
}): MonthlyLwwProvisionResult => {
  assertValidLwwPolicy(params.policy);

  const baseAmount = resolveLwwMonthlyWageBase(
    params.components,
    params.policy,
    params.codeWageFlags
  );
  const warnings = getLwwPolicyWarnings(params.policy);

  if (params.policy.provisionMode === 'ACTUAL_ONLY') {
    return {
      baseAmount,
      rawAmount: 0,
      provisionAmount: 0,
      warnings,
      ledgerLine: {
        id: params.ledgerId ?? `lww-prov-${params.clientId}-${params.associateId}-${params.periodKey}`,
        clientId: params.clientId,
        associateId: params.associateId,
        periodKey: params.periodKey,
        lineType: 'LWW_PROVISION',
        amount: 0,
        wageBase: params.policy.wageBase,
        baseAmount,
        provisionPct: 0,
        note: 'ACTUAL_ONLY mode — no monthly provision billed',
      },
    };
  }

  const rawAmount = (baseAmount * params.policy.monthlyProvisionPct) / 100;
  const provisionAmount = applyLwwRounding(rawAmount, params.policy.roundingMode);

  return {
    baseAmount,
    rawAmount,
    provisionAmount,
    warnings,
    ledgerLine: {
      id: params.ledgerId ?? `lww-prov-${params.clientId}-${params.associateId}-${params.periodKey}`,
      clientId: params.clientId,
      associateId: params.associateId,
      periodKey: params.periodKey,
      lineType: 'LWW_PROVISION',
      amount: provisionAmount,
      wageBase: params.policy.wageBase,
      baseAmount,
      provisionPct: params.policy.monthlyProvisionPct,
      note: `LWW_PROVISION (${params.policy.monthlyProvisionPct}% of ${params.policy.wageBase})`,
    },
  };
};

export const calculateLwwAccrualAndCarryForward = (params: {
  openingBalanceDays: number;
  workedDays: number;
  availedDays: number;
  refusedLeaveDays?: number;
  policy: LwwPolicyConfig;
}): {
  earnedDays: number;
  closingRawDays: number;
  carriedForwardDays: number;
  excessOverCapDays: number;
} => {
  assertValidLwwPolicy(params.policy);
  const earnedDays = Math.max(0, params.workedDays) * params.policy.accrualDaysPerWorked;
  const closingRawDays = Math.max(
    0,
    params.openingBalanceDays + earnedDays - Math.max(0, params.availedDays)
  );
  const refused = Math.max(0, params.refusedLeaveDays ?? 0);
  const effectiveCap = params.policy.carryForwardCap + refused;
  const carriedForwardDays = Math.min(closingRawDays, effectiveCap);
  const excessOverCapDays = Math.max(0, closingRawDays - effectiveCap);

  return {
    earnedDays: Math.round(earnedDays * 100) / 100,
    closingRawDays: Math.round(closingRawDays * 100) / 100,
    carriedForwardDays: Math.round(carriedForwardDays * 100) / 100,
    excessOverCapDays: Math.round(excessOverCapDays * 100) / 100,
  };
};

export const calculateLwwEncashment = (params: {
  clientId: string;
  associateId: string;
  periodKey: string;
  daysToEncash: number;
  maxEncashmentDays?: number;
  components: readonly SalaryComponentInput[];
  policy: LwwPolicyConfig;
  codeWageFlags?: Partial<CodeWagePolicyFlags>;
  isExitSettlement: boolean;
  actualMonthDays?: number;
  mhPrev3MonthWagesTotal?: number;
  mhPrev3MonthWorkedDays?: number;
  ledgerId?: string;
}): {
  encashedDays: number;
  dailyRate: number;
  amount: number;
  taxableDuringService: boolean;
  ledgerLine: LwwLedgerLine;
} => {
  assertValidLwwPolicy(params.policy);
  const requestedDays = Math.max(0, params.daysToEncash);
  const encashedDays =
    params.maxEncashmentDays !== undefined
      ? Math.min(requestedDays, Math.max(0, params.maxEncashmentDays))
      : requestedDays;

  const baseAmount = resolveLwwMonthlyWageBase(
    params.components,
    params.policy,
    params.codeWageFlags
  );
  const dailyRate = calculateLwwDailyRate({
    monthlyWageBase: baseAmount,
    policy: params.policy,
    actualMonthDays: params.actualMonthDays,
    mhPrev3MonthWagesTotal: params.mhPrev3MonthWagesTotal,
    mhPrev3MonthWorkedDays: params.mhPrev3MonthWorkedDays,
  });
  const amount = applyLwwRounding(dailyRate * encashedDays, params.policy.roundingMode);
  const taxableDuringService = !params.isExitSettlement;

  return {
    encashedDays,
    dailyRate: Math.round(dailyRate * 100) / 100,
    amount,
    taxableDuringService,
    ledgerLine: {
      id: params.ledgerId ?? `lww-enc-${params.clientId}-${params.associateId}-${params.periodKey}`,
      clientId: params.clientId,
      associateId: params.associateId,
      periodKey: params.periodKey,
      lineType: 'LWW_ENCASHMENT',
      amount,
      wageBase: params.policy.wageBase,
      baseAmount,
      days: encashedDays,
      dailyRate: Math.round(dailyRate * 100) / 100,
      taxableDuringService,
      note: taxableDuringService
        ? 'Active-service leave encashment (fully taxable as salary)'
        : 'F&F exit leave encashment',
    },
  };
};

/**
 * Reconciles client LWW billing ledger ahead of the 30 November GST Credit Note deadline:
 * totalBilled (LWW_PROVISION) - totalPaid (LWW_ENCASHMENT) = unutilizedBalance
 */
export const reconcileClientLwwLedger = (
  clientId: string,
  fyEndYear: number,
  lines: readonly LwwLedgerLine[]
): LwwReconciliationSummary => {
  const clientLines = lines.filter((l) => l.clientId === clientId);
  const totalBilled = clientLines
    .filter((l) => l.lineType === 'LWW_PROVISION')
    .reduce((sum, l) => sum + l.amount, 0);
  const totalPaid = clientLines
    .filter((l) => l.lineType === 'LWW_ENCASHMENT')
    .reduce((sum, l) => sum + l.amount, 0);
  const unutilizedBalance = Math.round((totalBilled - totalPaid) * 100) / 100;

  return {
    clientId,
    fyEndYear,
    creditNoteDeadlineIso: `${fyEndYear}-11-30`,
    totalBilled: Math.round(totalBilled * 100) / 100,
    totalPaid: Math.round(totalPaid * 100) / 100,
    unutilizedBalance,
    requiresCreditNote: unutilizedBalance > 0,
  };
};
