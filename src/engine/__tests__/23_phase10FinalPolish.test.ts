import { describe, expect, it } from 'vitest';
import type { Associate, FnfRecord } from '../../types/hrms.types';
import { DEFAULT_MIN_WAGES_TABLE } from '../../config/statutory.config';
import { SEED_ASSOCIATES, SEED_CLIENTS } from '../../data/seed.data';
import { calcFnf } from '../fnf.engine';
import { solveUnifiedSalaryBuilder } from '../salaryCalculator.engine';
import { computeConsultantPayout } from '../internalAndConsultant.engine';

describe('23. Phase 10 Final Frontend Polish (Gross Actual-Days Notice, Unified Salary Builder & Advisor LDC Expiry)', () => {
  it('computes F&F notice recovery strictly on Gross / actual exit-month days (31d month: 31 worked - 30 unserved = 1 day net)', () => {
    const asc: Associate = {
      ...SEED_ASSOCIATES[0],
      id: 'fnf-notice-31d',
      monthlyGross: 31_000,
      salaryStructure: { basic: 18_000, hra: 8_000, specialAllowance: 5_000, customComponents: [] },
      noticePeriodDays: 30,
    };
    const fnf: FnfRecord = {
      id: 'fnf-n1', associateId: asc.id, empCode: asc.empCode, fullName: asc.fullName,
      clientName: asc.clientName, exitReason: 'Resignation', lastWorkingDay: '2026-12-31',
      workedDaysInExitMonth: 31, unavailedLeaveDays: 0, leaveAutoFetched: true,
      noticeShortfallDays: 30, noticeRecoveryWaived: false,
      additionalRecovery: 0, additionalRecoveryReason: '', bonusApplicable: false, bonusAmount: 0,
      gratuityApplicable: false, yearsOfService: 0.5, pendingReimbursements: 0,
      fnfDueDate: '2027-01-02', earnedWagesSettled: false, assetCleared: true,
      clientNocCleared: true, idCardReturned: true, status: 'Draft',
    };

    const res = calcFnf(fnf, [asc]);
    expect(res.salary).toBe(31_000);
    expect(res.notice).toBe(30_000);
    expect(res.sec18DeductionCapApplied).toBe(false);
  });

  it('produces identical salary math across Associate, Core Team & ATS via solveUnifiedSalaryBuilder', () => {
    const common = {
      mode: 'ctc' as const,
      inputAmount: 50_000,
      client: SEED_CLIENTS[0],
      state: 'Maharashtra' as const,
      skillLevel: 'Skilled' as const,
      engagementType: 'Sourcing' as const,
      gender: 'Male' as const,
      basicPercent: 51,
      gratuityProvisionMode: 'monthly_ctc_bill' as const,
      cycle: 'Dec 2026',
      minWagesTable: DEFAULT_MIN_WAGES_TABLE,
    };
    const a = solveUnifiedSalaryBuilder(common);
    const b = solveUnifiedSalaryBuilder({ ...common, includeMonthlyGratuity: true, gratuityProvisionMode: undefined });
    expect(a.monthlyGross).toBe(b.monthlyGross);
    expect(a.payroll.netTakeHome).toBe(b.payroll.netTakeHome);
    expect(a.payroll.gratuityProvision).toBeGreaterThan(0);
  });

  it('auto-reverts Advisor TDS to standard 10% 194J when Lower Deduction Certificate (LDC) expires', () => {
    const expiredLdcAdvisor: Associate = {
      ...SEED_ASSOCIATES[0],
      employmentClass: 'Consultant',
      monthlyRetainerFee: 100_000,
      tds194jRate: 2,
      advisorLdcCertNo: 'LDC-2025-991',
      advisorLdcRate: 2,
      advisorLdcValidTo: '2026-03-31',
    };
    const payout = computeConsultantPayout(expiredLdcAdvisor, 'Dec 2026');
    expect(payout.tds194jRate).toBe(10);
    expect(payout.tds194jAmount).toBe(10_000);
  });
});
