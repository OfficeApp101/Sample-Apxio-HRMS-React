// ============================================================================
// Apxio HRMS — Strict Types for Code Wages (Sec. 2(y) / 2(1)(zzj)) & LWW Engine
// ============================================================================

export type CodeWageBucket =
  | 'INCLUDED'                   // Basic + DA + Retaining Allowance
  | 'SPECIAL_ALLOWANCE'          // Resolved dynamically by policy flag below
  | 'EXCLUDED_A_TO_I'            // HRA, conveyance, employer PF/pension, statutory bonus, overtime, commission
  | 'OUTSIDE_J_K'                // Gratuity, retrenchment compensation, ex-gratia
  | 'NON_WAGE_VARIABLE_OR_REIMB' // Variable incentives, ESOPs, genuine actual-bill reimbursements
  | 'IN_KIND';                   // Non-cash perks (e.g., food coupons, accommodation)

export interface SalaryComponentInput {
  code: string;
  label: string;
  amount: number;
  bucket: CodeWageBucket;
}

export interface CodeWagePolicyFlags {
  treatSpecialAllowanceAs: 'WAGES' | 'EXCLUDED_A_TO_I'; // Default: 'WAGES'
  includeJKInRemunerationCap: boolean;                  // Default: false
}

export interface CodeWageBreakdown {
  includedWages: number;
  excludedAtoI: number;
  outsideJK: number;
  inKindRaw: number;
  nonWageVariableOrReimb: number;
  testDenominator: number;
  excessAddBack: number;
  cashCodeWages: number;
  inKindCap: number;
  inKindIncluded: number;
  codeWages: number;
  /** Separate base for payment-of-wages / equal-remuneration checks (HRA, conveyance, OT & awards count in full). */
  paymentOfWagesBase: number;
}

export type LwwWageBase = 'CODE_WAGES' | 'BASIC_PLUS_DA' | 'GROSS';
export type LwwDailyRateMethod = 'DIV_26' | 'DIV_30' | 'ACTUAL_MONTH_DAYS' | 'MH_3MONTH_AVG';
export type LwwRoundingMode = 'FLOOR' | 'HALF_UP' | 'CEIL';
export type LwwProvisionMode = 'MONTHLY_PCT' | 'ACTUAL_ONLY';
export type LwwWorkerCategory = 'ADULT' | 'ADOLESCENT';
export type LwwJurisdiction = 'OSH_CODE' | 'MAHARASHTRA_SE';

export interface LwwPolicyConfig {
  workerCategory: LwwWorkerCategory;      // Default: 'ADULT'
  jurisdiction: LwwJurisdiction;
  accrualDaysPerWorked: number;           // Default: 1 / 20
  wageBase: LwwWageBase;                  // Default: 'CODE_WAGES'
  dailyRateMethod: LwwDailyRateMethod;    // Default: 'DIV_26'
  roundingMode: LwwRoundingMode;          // Default: 'HALF_UP'
  provisionMode: LwwProvisionMode;        // Default: 'MONTHLY_PCT'
  monthlyProvisionPct: number;            // Default: 4.81 (presets: 4.81, 5.0, 4.17)
  carryForwardCap: number;                // Default: 30 (OSH_CODE) or 45 (MAHARASHTRA_SE)
  projectedAnnualWorkedDays?: number;     // Optional, e.g., 312 for 6-day rosters
}

export interface LwwProvisionPreset {
  pct: number;
  label: string;
  description: string;
}

export interface LwwPolicyWarning {
  code: 'UNDER_PROVISIONED_SIX_DAY_SITE';
  message: string;
  suggestedPct: number;
}

export type LwwLedgerLineType = 'LWW_PROVISION' | 'LWW_ENCASHMENT';

export interface LwwLedgerLine {
  id: string;
  clientId: string;
  associateId: string;
  periodKey: string; // YYYY-MM
  lineType: LwwLedgerLineType;
  amount: number;
  wageBase: LwwWageBase;
  baseAmount: number;
  provisionPct?: number;
  days?: number;
  dailyRate?: number;
  /** Any leave encashed during active service is fully taxable as salary. */
  taxableDuringService?: boolean;
  note?: string;
}

export interface LwwReconciliationSummary {
  clientId: string;
  fyEndYear: number;
  creditNoteDeadlineIso: string; // YYYY-11-30
  totalBilled: number;
  totalPaid: number;
  unutilizedBalance: number;     // totalBilled - totalPaid
  requiresCreditNote: boolean;
}
