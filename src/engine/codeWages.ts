// ============================================================================
// Apxio HRMS — Component-Level Code Wages Calculator (Sec. 2(y) / 2(1)(zzj))
// Deterministic pure function — NEVER uses the Math.max(basicPlusDa, 0.5 * gross) shortcut.
// ============================================================================

import type {
  CodeWageBreakdown,
  CodeWagePolicyFlags,
  SalaryComponentInput,
} from './lwwTypes';

export const DEFAULT_CODE_WAGE_POLICY_FLAGS: Readonly<CodeWagePolicyFlags> = {
  treatSpecialAllowanceAs: 'WAGES',
  includeJKInRemunerationCap: false,
};

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Computes exact statutory Code Wages from component-level buckets.
 * Throws RangeError if any component amount is negative or non-finite.
 */
export const calculateCodeWages = (
  components: readonly SalaryComponentInput[],
  flags: Partial<CodeWagePolicyFlags> = {}
): CodeWageBreakdown => {
  const resolvedFlags: CodeWagePolicyFlags = {
    treatSpecialAllowanceAs:
      flags.treatSpecialAllowanceAs ?? DEFAULT_CODE_WAGE_POLICY_FLAGS.treatSpecialAllowanceAs,
    includeJKInRemunerationCap:
      flags.includeJKInRemunerationCap ?? DEFAULT_CODE_WAGE_POLICY_FLAGS.includeJKInRemunerationCap,
  };

  let includedWages = 0;
  let excludedAtoI = 0;
  let outsideJK = 0;
  let nonWageVariableOrReimb = 0;
  let inKindRaw = 0;

  for (const component of components) {
    if (!Number.isFinite(component.amount) || component.amount < 0) {
      throw new RangeError(
        `Invalid component amount for "${component.code || component.label}": expected finite number >= 0.`
      );
    }

    switch (component.bucket) {
      case 'INCLUDED':
        includedWages += component.amount;
        break;
      case 'SPECIAL_ALLOWANCE':
        if (resolvedFlags.treatSpecialAllowanceAs === 'WAGES') {
          includedWages += component.amount;
        } else {
          excludedAtoI += component.amount;
        }
        break;
      case 'EXCLUDED_A_TO_I':
        excludedAtoI += component.amount;
        break;
      case 'OUTSIDE_J_K':
        outsideJK += component.amount;
        break;
      case 'NON_WAGE_VARIABLE_OR_REIMB':
        nonWageVariableOrReimb += component.amount;
        break;
      case 'IN_KIND':
        inKindRaw += component.amount;
        break;
    }
  }

  // Exact 50% excess add-back on cash components (never simplify to Math.max(included, 0.5 * denom))
  const testDenominator = resolvedFlags.includeJKInRemunerationCap
    ? includedWages + excludedAtoI + outsideJK
    : includedWages + excludedAtoI;

  const excessAddBack = Math.max(0, excludedAtoI - 0.5 * testDenominator);
  const cashCodeWages = includedWages + excessAddBack;

  // Statutory 15% cap on IN_KIND remuneration expressed relative to total wages:
  // inKind / (cashCodeWages + inKind) <= 0.15  =>  inKind <= (0.15 / 0.85) * cashCodeWages
  const inKindCap = round2((0.15 / 0.85) * cashCodeWages);
  const inKindIncluded = Math.min(inKindRaw, inKindCap);
  const codeWages = round2(cashCodeWages + inKindIncluded);

  // Payment of wages / equal-remuneration base keeps cash HRA, conveyance, OT, bonus & awards in full
  const paymentOfWagesBase = round2(includedWages + excludedAtoI);

  return {
    includedWages: round2(includedWages),
    excludedAtoI: round2(excludedAtoI),
    outsideJK: round2(outsideJK),
    inKindRaw: round2(inKindRaw),
    nonWageVariableOrReimb: round2(nonWageVariableOrReimb),
    testDenominator: round2(testDenominator),
    excessAddBack: round2(excessAddBack),
    cashCodeWages: round2(cashCodeWages),
    inKindCap,
    inKindIncluded: round2(inKindIncluded),
    codeWages,
    paymentOfWagesBase,
  };
};
