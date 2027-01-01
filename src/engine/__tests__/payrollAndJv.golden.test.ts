// ============================================================================
// Apxio HRMS — Phase F5 Golden-Fixture Tests: Payroll Engine & Double-Entry JV
// Company: Apxio PeopleTech Pvt Ltd
// ============================================================================

import { describe, expect, it } from 'vitest';
import type { CycleOverridesMap, PayrollCycle } from '../../types/hrms.types';
import { DEFAULT_MIN_WAGES_TABLE } from '../../config/statutory.config';
import { SEED_ASSOCIATES, SEED_CLIENTS } from '../../data/seed.data';
import { computePayroll, calcPT, resolveCycleAssociate } from '../payroll.engine';
import { computePayrollJv } from '../accountingJv.engine';

const CYCLE: PayrollCycle = 'Dec 2026';

describe('Apxio HRMS — Payroll Engine & Double-Entry JV Parity (Phase F5)', () => {
  it('maintains exact Double-Entry Dr = Cr parity in Payroll JV across all confirmed seed associates', () => {
    const confirmed = SEED_ASSOCIATES.filter((a) => a.status !== 'Pre-Joining');
    const rows = confirmed.map((asc) => {
      const cli = SEED_CLIENTS.find((c) => c.id === asc.clientId);
      return computePayroll(asc, CYCLE, undefined, DEFAULT_MIN_WAGES_TABLE, 0, 0, undefined, cli);
    });

    const jv = computePayrollJv(rows, CYCLE, '2026-12-31');
    expect(jv.headcount).toBeGreaterThan(0);
    expect(jv.lines.length).toBeGreaterThan(0);
    expect(jv.isBalanced).toBe(true);
    expect(jv.totalDebit).toBe(jv.totalCredit);
  });

  it('exempts NAPS Apprentices from EPF, ESIC, and Professional Tax', () => {
    const baseAsc = SEED_ASSOCIATES.find((a) => a.status !== 'Pre-Joining')!;
    const apprentice = {
      ...baseAsc,
      id: 'asc-naps-test',
      category: 'NAPS Apprentice' as const,
      monthlyGross: 18_000,
      salaryStructure: { basic: 18_000, hra: 0, specialAllowance: 0, customComponents: [] },
    };

    const row = computePayroll(apprentice, CYCLE, undefined, DEFAULT_MIN_WAGES_TABLE);
    expect(row.epfEmployee).toBe(0);
    expect(row.epfEmployer).toBe(0);
    expect(row.esicEmployee).toBe(0);
    expect(row.esicEmployer).toBe(0);
    expect(row.professionalTax).toBe(0);
  });

  it('applies Phase F1 explicit historical arrears statutory diffs without double-applying current-month caps', () => {
    const baseAsc = SEED_ASSOCIATES.find(
      (a) => a.status !== 'Pre-Joining' && a.category !== 'NAPS Apprentice'
    )!;
    const baseRow = computePayroll(baseAsc, CYCLE, undefined, DEFAULT_MIN_WAGES_TABLE);

    const overrides: CycleOverridesMap = {
      [CYCLE]: {
        [baseAsc.id]: {
          arrearsAmount: 10_000,
          arrearsReason: 'Retroactive Hike (Sep–Nov 2026)',
          arrearsEpfEeDiff: 1_200,
          arrearsEpfErDiff: 1_200,
          arrearsEsicEeDiff: 75,
          arrearsEsicErDiff: 325,
          arrearsPtDiff: 200,
        },
      },
    };

    const resolved = resolveCycleAssociate(baseAsc, CYCLE, overrides);
    const arrRow = computePayroll(resolved, CYCLE, undefined, DEFAULT_MIN_WAGES_TABLE);

    expect(arrRow.earnedGross).toBe(baseRow.earnedGross + 10_000);
    expect(arrRow.epfEmployee).toBe(baseRow.epfEmployee + 1_200);
    expect(arrRow.epfEmployer).toBe(baseRow.epfEmployer + 1_200);
    expect(arrRow.esicEmployee).toBe(baseRow.esicEmployee + 75);
    expect(arrRow.esicEmployer).toBe(baseRow.esicEmployer + 325);
    expect(arrRow.professionalTax).toBe(baseRow.professionalTax + 200);

    // JV must still balance cleanly with explicit arrears diffs
    const jv = computePayrollJv([arrRow], CYCLE, '2026-12-31');
    expect(jv.isBalanced).toBe(true);
    expect(jv.totalDebit).toBe(jv.totalCredit);
  });

  it('handles PT-exempt states (Delhi, Haryana, UP) and Maharashtra February ₹300 slab', () => {
    expect(calcPT('Delhi', 45_000, 'Male', 12, 2026).amount).toBe(0);
    expect(calcPT('Haryana', 45_000, 'Female', 12, 2026).amount).toBe(0);
    expect(calcPT('Maharashtra', 35_000, 'Male', 2, 2026).amount).toBe(300);
    expect(calcPT('Maharashtra', 35_000, 'Male', 12, 2026).amount).toBe(200);
  });
});
