// ============================================================================
// Apxio HRMS — FY 2026–27 Old vs. New Tax Regime & Financial Year YTD Engine
// 100% Pure TypeScript (Zero React imports — reusable in Cloud Phase 3)
// ============================================================================

import type {
  Associate,
  CycleOverridesMap,
  MinWagesTable,
  PayrollCycle,
  TaxDeclaration,
  TaxRegime,
} from '../types/hrms.types';
import {
  DEFAULT_MIN_WAGES_TABLE,
  MONTH_SHORTS,
  getFinancialYearLabel,
  parseCycle,
} from '../config/statutory.config';
import { computePayroll, resolveCycleAssociate } from './payroll.engine';

export type { TaxDeclaration, TaxRegime };

export interface TaxComparisonResult {
  newRegimeTaxable: number;
  newRegimeAnnualTax: number;
  oldRegimeTaxable: number;
  oldRegimeAnnualTax: number;
  recommendedRegime: TaxRegime;
  annualSavings: number;
  chosenAnnualTax: number;
  remainingTaxPayable: number;
  recommendedMonthlyTds: number;
}

export interface FyQuarterBucket {
  gross: number;
  tds: number;
}

export interface AssociateFyYtdRow {
  associateId: string;
  empCode: string;
  fullName: string;
  clientName: string;
  fyLabel: string;
  monthsElapsed: number;
  remainingMonths: number;
  ytdGross: number;
  ytdEpf: number;
  ytdPt: number;
  ytdTdsPaid: number;
  ytdNet: number;
  projectedAnnualGross: number;
  /** Actual monthly sums grouped into Indian FY quarters (Apr-Jun, Jul-Sep, Oct-Dec, Jan-Mar) */
  quarters: {
    q1: FyQuarterBucket;
    q2: FyQuarterBucket;
    q3: FyQuarterBucket;
    q4: FyQuarterBucket;
  };
  declaration: TaxDeclaration;
  tax: TaxComparisonResult;
}

export const defaultTaxDeclaration = (associateId: string): TaxDeclaration => ({
  associateId,
  regime: 'New',
  sec80C: 0,
  sec80D: 0,
  hraExemption: 0,
  otherDeductions: 0,
  prevEmployerIncome: 0,
  prevEmployerTds: 0,
});

/** FY 2026-27 New Regime (u/s 115BAC): ₹75k Std Ded, ₹12L 87A Rebate + Marginal Relief, 4% Cess */
export const computeNewRegimeAnnualTax = (annualGross: number): { taxable: number; tax: number } => {
  const taxable = Math.max(0, Math.round(annualGross) - 75_000);
  if (taxable <= 1_200_000) return { taxable, tax: 0 };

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

  const afterRelief = Math.min(slabTax, taxable - 1_200_000);
  return { taxable, tax: Math.round(afterRelief * 1.04) };
};

/** Old Tax Regime (Under 60 yrs): ₹50k Std Ded + PT + 80C (max ₹1.5L) + 80D (max ₹1L) + HRA, ₹5L 87A Rebate, 4% Cess */
export const computeOldRegimeAnnualTax = (
  annualGross: number,
  annualPt: number,
  decl: TaxDeclaration
): { taxable: number; tax: number } => {
  const capped80C = Math.min(150_000, Math.max(0, Number(decl.sec80C) || 0));
  const capped80D = Math.min(100_000, Math.max(0, Number(decl.sec80D) || 0));
  const hra = Math.max(0, Number(decl.hraExemption) || 0);
  const other = Math.max(0, Number(decl.otherDeductions) || 0);

  const totalDeductions = 50_000 + Math.max(0, annualPt) + capped80C + capped80D + hra + other;
  const taxable = Math.max(0, Math.round(annualGross) - totalDeductions);
  if (taxable <= 500_000) return { taxable, tax: 0 };

  let slabTax = 0;
  if (taxable > 1_000_000) {
    slabTax = 112_500 + (taxable - 1_000_000) * 0.3;
  } else if (taxable > 500_000) {
    slabTax = 12_500 + (taxable - 500_000) * 0.2;
  } else if (taxable > 250_000) {
    slabTax = (taxable - 250_000) * 0.05;
  }

  return { taxable, tax: Math.round(slabTax * 1.04) };
};

/** Returns all PayrollCycles from April of the active Indian FY up to `activeCycle` */
export const getFyCyclesUpTo = (activeCycle: PayrollCycle): PayrollCycle[] => {
  const { monthIndex, year } = parseCycle(activeCycle);
  const fyStartYear = monthIndex >= 4 ? year : year - 1;
  const fyPos = monthIndex >= 4 ? monthIndex - 3 : monthIndex + 9; // Apr=1 .. Mar=12
  const list: PayrollCycle[] = [];
  for (let pos = 1; pos <= fyPos; pos += 1) {
    const mIdx = pos <= 9 ? pos + 3 : pos - 9; // 4..12, 1..3
    const y = pos <= 9 ? fyStartYear : fyStartYear + 1;
    list.push(`${MONTH_SHORTS[mIdx - 1]} ${y}`);
  }
  return list;
};

/** Computes live FY YTD earnings & Old vs. New Regime tax projections for all confirmed associates */
export const computeFyYtdTaxSummary = (params: {
  associates: Associate[];
  activeCycle: PayrollCycle;
  cycleOverrides: CycleOverridesMap;
  fnfLwdMap: Map<string, string>;
  minWagesTable?: MinWagesTable;
  declarations: Record<string, TaxDeclaration>;
}): AssociateFyYtdRow[] => {
  const {
    associates,
    activeCycle,
    cycleOverrides,
    fnfLwdMap,
    minWagesTable = DEFAULT_MIN_WAGES_TABLE,
    declarations,
  } = params;

  const fyLabel = getFinancialYearLabel(activeCycle);
  const fyCycles = getFyCyclesUpTo(activeCycle);
  const monthsElapsed = fyCycles.length;
  const remainingMonths = Math.max(1, 13 - monthsElapsed);
  const futureMonthsAfterCurrent = Math.max(0, 12 - monthsElapsed);

  return associates
    .filter((a) => a.status !== 'Pre-Joining')
    .map((a) => {
      const decl = declarations[a.id] ?? defaultTaxDeclaration(a.id);
      let ytdGross = 0;
      let ytdEpf = 0;
      let ytdPt = 0;
      let ytdTdsPaid = 0;
      let ytdNet = 0;
      let priorTdsPaid = 0;
      let currentMonthlyGross = a.monthlyGross;
      let currentMonthlyPt = 0;

      const quarters = {
        q1: { gross: 0, tds: 0 },
        q2: { gross: 0, tds: 0 },
        q3: { gross: 0, tds: 0 },
        q4: { gross: 0, tds: 0 },
      };

      const bucketForMonth = (mIdx: number): 'q1' | 'q2' | 'q3' | 'q4' =>
        mIdx >= 4 && mIdx <= 6 ? 'q1' : mIdx >= 7 && mIdx <= 9 ? 'q2' : mIdx >= 10 && mIdx <= 12 ? 'q3' : 'q4';

      fyCycles.forEach((cyc, idx) => {
        const resolved = resolveCycleAssociate(a, cyc, cycleOverrides, fnfLwdMap.get(a.id));
        const basePr = computePayroll(resolved, cyc, fnfLwdMap.get(a.id), minWagesTable, 0, 0);
        // Compute declaration-aware monthly TDS when Old Regime or Previous Employer income/TDS is declared
        const useDeclTax =
          decl.regime === 'Old' ||
          decl.prevEmployerIncome > 0 ||
          decl.prevEmployerTds > 0;
        let monthlyTds = basePr.tdsEstimated;
        if (useDeclTax && basePr.earnedGross > 0) {
          const annualizedGross =
            basePr.earnedGross * 12 + Math.max(0, Number(decl.prevEmployerIncome) || 0);
          const annualTax =
            decl.regime === 'Old'
              ? computeOldRegimeAnnualTax(annualizedGross, basePr.professionalTax * 12, decl).tax
              : computeNewRegimeAnnualTax(annualizedGross).tax;
          const prevTdsAdj = Math.max(0, Number(decl.prevEmployerTds) || 0);
          monthlyTds = Math.round(Math.max(0, annualTax - prevTdsAdj) / 12);
        }
        const pr =
          monthlyTds === basePr.tdsEstimated
            ? basePr
            : computePayroll(resolved, cyc, fnfLwdMap.get(a.id), minWagesTable, 0, 0, monthlyTds);

        ytdGross += pr.earnedGross;
        ytdEpf += pr.epfEmployee;
        ytdPt += pr.professionalTax;
        ytdTdsPaid += pr.tdsEstimated;
        ytdNet += pr.netTakeHome;

        const qKey = bucketForMonth(parseCycle(cyc).monthIndex);
        quarters[qKey].gross += pr.earnedGross;
        quarters[qKey].tds += pr.tdsEstimated;

        if (idx < fyCycles.length - 1) {
          priorTdsPaid += pr.tdsEstimated;
        } else {
          currentMonthlyGross = pr.earnedGross || a.monthlyGross;
          currentMonthlyPt = pr.professionalTax;
        }
      });

      const projectedAgencyAnnual =
        ytdGross + (a.status === 'Exited' ? 0 : currentMonthlyGross * futureMonthsAfterCurrent);
      const projectedAnnualGross =
        projectedAgencyAnnual + Math.max(0, Number(decl.prevEmployerIncome) || 0);
      const projectedAnnualPt =
        ytdPt + (a.status === 'Exited' ? 0 : currentMonthlyPt * futureMonthsAfterCurrent);

      const newRes = computeNewRegimeAnnualTax(projectedAnnualGross);
      const oldRes = computeOldRegimeAnnualTax(projectedAnnualGross, projectedAnnualPt, decl);

      const recommendedRegime: TaxRegime =
        oldRes.tax < newRes.tax ? 'Old' : 'New';
      const annualSavings = Math.abs(newRes.tax - oldRes.tax);
      const chosenAnnualTax = decl.regime === 'Old' ? oldRes.tax : newRes.tax;
      const alreadyPaidTds = priorTdsPaid + Math.max(0, Number(decl.prevEmployerTds) || 0);
      const remainingTaxPayable = Math.max(0, chosenAnnualTax - alreadyPaidTds);
      const recommendedMonthlyTds = Math.round(remainingTaxPayable / remainingMonths);

      return {
        associateId: a.id,
        empCode: a.empCode,
        fullName: a.fullName,
        clientName: a.clientName,
        fyLabel,
        monthsElapsed,
        remainingMonths,
        ytdGross,
        ytdEpf,
        ytdPt,
        ytdTdsPaid,
        ytdNet,
        projectedAnnualGross,
        quarters,
        declaration: decl,
        tax: {
          newRegimeTaxable: newRes.taxable,
          newRegimeAnnualTax: newRes.tax,
          oldRegimeTaxable: oldRes.taxable,
          oldRegimeAnnualTax: oldRes.tax,
          recommendedRegime,
          annualSavings,
          chosenAnnualTax,
          remainingTaxPayable,
          recommendedMonthlyTds,
        },
      };
    });
};