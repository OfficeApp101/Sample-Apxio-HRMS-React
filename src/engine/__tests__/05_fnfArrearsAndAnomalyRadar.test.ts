import { describe, expect, it } from 'vitest';
import type { Associate, FnfRecord, PayrollRow, SalaryAdvance } from '../../types/hrms.types';
import { DEFAULT_MIN_WAGES_TABLE } from '../../config/statutory.config';
import { SEED_ASSOCIATES, SEED_CLIENTS, SEED_REIMBURSEMENTS } from '../../data/seed.data';
import {
  STATUTORY_GRATUITY_CAP,
  autoFetchFnf,
  buildRecoveryDemandNoticeText,
  calcFnf,
  evaluateSourcingClawback,
  isSixDeptNocComplete,
} from '../fnf.engine';
import {
  addWorkingDaysIso,
  computeFiftyPercentWageAddBack,
  computeFnfTwoClockSla,
} from '../fnfSla.engine';
import {
  buildEpfoArrearEcrTxt,
  computeBackdatedVdaBatch,
  computeRetroArrears,
  listCyclesBetween,
} from '../arrears.engine';
import { scanPayrollAnomalies } from '../anomalyRadar.engine';

describe('05. Two-Track F&F, Statutory 2-Clock SLA, Retro Arrears & Payroll Anomaly Radar', () => {
  it('auto-fetches live EL, unpaid advances & Transfer continuityDoj and enforces ₹20L gratuity cap', () => {
    const asc = SEED_ASSOCIATES[0];
    const advances: SalaryAdvance[] = [
      { id: 'adv-1', associateId: asc.id, empCode: asc.empCode, associateName: asc.fullName, clientName: asc.clientName, type: 'Salary Advance', issueDate: '2026-10-01', principalAmount: 10_000, monthlyEmi: 2_500, recoveredAmount: 5_000, reason: 'Festival', status: 'Active' },
    ];
    const leavesMap = { [asc.id]: { clUsed: 2, slUsed: 1, elUsed: 4, pendingRequests: 0, lastLeaveDate: '2026-11-10' } };
    const fetched = autoFetchFnf(asc.id, '2026-12-20', SEED_ASSOCIATES, SEED_CLIENTS, SEED_REIMBURSEMENTS, DEFAULT_MIN_WAGES_TABLE, advances, leavesMap);
    expect(fetched.leaveSource).toBe('Live Leave Tracker');
    expect(fetched.accruedEL).toBe(11);
    expect(fetched.unpaidAdvances).toBe(5_000);
    expect(fetched.effectiveJoinIso).toBe('2021-10-10');

    const highEarner: Associate = {
      ...SEED_ASSOCIATES[3], id: 'asc-high', monthlyGross: 300_000,
      salaryStructure: { basic: 200_000, hra: 50_000, specialAllowance: 50_000, customComponents: [] },
      vpfPercent: 5, pfOnActuals: true, isFixedTerm: true,
    };
    const highRec: FnfRecord = {
      id: 'fnf-cap', associateId: highEarner.id, empCode: highEarner.empCode, fullName: highEarner.fullName,
      clientName: highEarner.clientName, exitReason: 'Contract Completion', lastWorkingDay: '2026-12-31',
      workedDaysInExitMonth: 31, unavailedLeaveDays: 20, leaveAutoFetched: true, noticeShortfallDays: 0,
      noticeRecoveryWaived: true, additionalRecovery: 0, additionalRecoveryReason: '', bonusApplicable: false,
      bonusAmount: 0, gratuityApplicable: true, yearsOfService: 22, pendingReimbursements: 0,
      fnfDueDate: '2027-01-15', assetCleared: true, clientNocCleared: true, idCardReturned: true, status: 'Approved',
    };
    const calc = calcFnf(highRec, [highEarner]);
    expect(calc.gratuity).toBe(STATUTORY_GRATUITY_CAP);
    expect(calc.gratuityCapped).toBe(true);
    expect(calc.vpf).toBeGreaterThan(0);
    expect(calc.tds).toBeGreaterThan(0);
  });

  it('handles Negative F&F Recovery Demand Notice, 6-Dept NOC gate & Sourcing vs Transfer Clawback', () => {
    const asc = SEED_ASSOCIATES[5];
    const negRec: FnfRecord = {
      id: 'fnf-neg', associateId: asc.id, empCode: asc.empCode, fullName: asc.fullName, clientName: asc.clientName,
      exitReason: 'Resignation', exitMode: 'Absconding', lastWorkingDay: '2026-11-30', workedDaysInExitMonth: 3,
      unavailedLeaveDays: 0, leaveAutoFetched: true, noticeShortfallDays: 30, noticeRecoveryWaived: false,
      additionalRecovery: 15_000, additionalRecoveryReason: 'Unreturned Laptop', unpaidAdvanceRecovery: 10_000,
      bonusApplicable: false, bonusAmount: 0, gratuityApplicable: false, yearsOfService: 0.1,
      pendingReimbursements: 0, fnfDueDate: '2026-12-15', assetCleared: false, clientNocCleared: true,
      idCardReturned: false, opsCleared: true, financeCleared: false, hrCleared: true, status: 'In Progress',
    };
    expect(calcFnf(negRec, SEED_ASSOCIATES).net).toBeLessThan(0);
    expect(isSixDeptNocComplete(negRec)).toBe(false);
    expect(buildRecoveryDemandNoticeText(negRec, SEED_ASSOCIATES)).toContain('FORMAL FULL & FINAL RECOVERY DEMAND NOTICE');
    expect(evaluateSourcingClawback(negRec, SEED_ASSOCIATES, SEED_CLIENTS).withinGuarantee).toBe(true);
    expect(evaluateSourcingClawback({ ...negRec, associateId: SEED_ASSOCIATES[0].id }, SEED_ASSOCIATES, SEED_CLIENTS).withinGuarantee).toBe(false);
  });

  it('computes F&F Two-Clock Statutory SLA (2 working days excl. Sunday + 30d gratuity + 50% add-back)', () => {
    expect(addWorkingDaysIso('2026-12-26', 2)).toBe('2026-12-29');
    const sla = computeFnfTwoClockSla({
      exitDateIso: '2026-12-26', todayIso: '2026-12-30', wagesSettled: false,
      gratuityApplicable: true, gratuitySettled: false, basicPlusDa: 12_000, totalRemuneration: 30_000,
    });
    expect(sla.wageClockStatus).toBe('BREACHED');
    expect(sla.gratuityClockStatus).toBe('ON_TRACK');
    expect(sla.addBackAmountInr).toBe(3_000);
    expect(computeFiftyPercentWageAddBack({ basicPlusDa: 16_000, totalRemuneration: 30_000, enforceRule: true }).addBackAmountInr).toBe(0);
  });

  it('calculates component-wise Retro Arrears, Backdated State VDA Batch & 11-column EPFO Arrear ECR', () => {
    expect(listCyclesBetween('Nov 2026', 'Feb 2027')).toEqual(['Nov 2026', 'Dec 2026', 'Jan 2027', 'Feb 2027']);
    const asc = {
      ...SEED_ASSOCIATES[0], state: 'Maharashtra' as const, skillLevel: 'Skilled' as const, status: 'Active' as const,
      salaryStructure: { basic: 18_000, hra: 7_000, specialAllowance: 5_000, customComponents: [] },
      monthlyGross: 30_000, pfOnActuals: false, epsEligible: true,
    };
    const retro = computeRetroArrears({ associate: asc, fromCycle: 'Oct 2026', toCycle: 'Nov 2026', revisedBasic: 21_000, revisedHra: 7_500, revisedSpecial: 5_000 });
    expect(retro.totalGrossDiff).toBe(7_000);
    expect(retro.totalEeEpfDiff).toBe(720);
    const ecr = buildEpfoArrearEcrTxt([retro], 'Oct_Nov_2026');
    expect(ecr.content.split('#~#')).toHaveLength(11);

    const vda = computeBackdatedVdaBatch({ associates: [asc], state: 'Maharashtra', skillLevel: 'Skilled', newMinBasicFloor: 20_000, fromCycle: 'Oct 2026', toCycle: 'Nov 2026' });
    expect(vda[0]?.totalGrossDiff).toBe(4_000);
  });

  it('flags Duplicate Bank Accounts, Negative Net Pay & >25% MoM Variance in Anomaly Radar', () => {
    const mkAsc = (id: string, code: string, acct: string): Associate =>
      ({ id, empCode: code, fullName: `Staff ${code}`, clientId: 'c1', clientName: 'C1', state: 'Maharashtra', status: 'Active', bankAccountNumber: acct, bankAccountLast4: acct.slice(-4), ifscCode: 'HDFC0000240' }) as unknown as Associate;
    const mkRow = (id: string, code: string, net: number): PayrollRow =>
      ({ associateId: id, empCode: code, fullName: `Staff ${code}`, clientName: 'C1', state: 'Maharashtra', payableDays: 30, basic: 18_000, netTakeHome: net, belowMinWage: false, salaryHold: false }) as unknown as PayrollRow;

    const report = scanPayrollAnomalies({
      cycle: 'Dec 2026',
      associates: [mkAsc('a1', '1000001', '50100123456789'), mkAsc('a2', '1000002', '50100123456789')],
      currentRows: [mkRow('a1', '1000001', -500), mkRow('a2', '1000002', 40_000)],
      previousRows: [mkRow('a2', '1000002', 20_000)],
    });
    const codes = new Set(report.findings.map((f) => f.code));
    expect(codes.has('DUPLICATE_BANK_ACCOUNT')).toBe(true);
    expect(codes.has('NEGATIVE_NET_PAY')).toBe(true);
    expect(codes.has('VARIANCE_GT_25_PCT')).toBe(true);
  });
});