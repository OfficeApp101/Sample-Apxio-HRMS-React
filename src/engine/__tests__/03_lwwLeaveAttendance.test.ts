import { describe, expect, it } from 'vitest';
import { AGENCY_PROFILE } from '../../config/statutory.config';
import type { Associate, ClientAccount } from '../../types/hrms.types';
import { calculateCodeWages } from '../codeWages';
import {
  LwwPolicyValidationError,
  assertValidLwwPolicy,
  calculateLwwAccrualAndCarryForward,
  calculateLwwEncashment,
  calculateMonthlyLwwProvision,
  createDefaultLwwPolicy,
  getLwwPolicyWarnings,
  reconcileClientLwwLedger,
} from '../lwwEngine';
import type { SalaryComponentInput } from '../lwwTypes';
import {
  buildSalaryComponentsForCodeWages,
  computeJanuaryEncashmentForCycle,
  computeMonthlyLeaveCreditPatch,
  computeSandwichSpan,
  countClDaysByMonth,
  isAssociateEsicApplicable,
  normalizeLeavePolicy,
  resolveAssociateLeaveBalances,
} from '../leavePolicyLink.engine';
import { computeAssociateLeaveLedger } from '../leaveLedger.engine';
import {
  DEFAULT_HOLIDAY_CONFIG,
  OSH_MAX_NORMAL_CARRY_FORWARD,
  buildDefaultDailyGrid,
  buildFormXxCsv,
  buildFormXxPrintHtml,
  computeOshLeaveWithWages,
  getHolidayForState,
  summarizeDailyAttendance,
} from '../attendanceAndLeave.engine';

const makeAsc = (overrides: Partial<Associate> = {}): Associate => ({
  id: 'asc-lww-1', empCode: '1000099', fullName: 'Test Worker', gender: 'Female', role: 'Ops Executive',
  category: 'General Staffing', skillLevel: 'Skilled', engagementType: 'Sourcing', epsEligible: true,
  clientId: 'cli-t1', clientName: 'Test Client', location: 'Mumbai', poNumber: 'PO-1', state: 'Maharashtra',
  status: 'Active', joiningDate: '2025-01-01', contractEndDate: '2027-12-31',
  monthlyGross: 20_000, monthlyBillRate: 28_000,
  salaryStructure: { basic: 12_000, hra: 5_000, specialAllowance: 3_000, customComponents: [] },
  familyMembers: [], panNumber: 'ABCPE1234F', aadhaarMasked: 'XXXX-XXXX-[Redacted]', uanNumber: '101234567890',
  esicNumber: null, esicLockedUntil: null, bankAccountLast4: '1234', ifscCode: 'HDFC0000001',
  pfOnActuals: false, lwfApplicable: true, lwwApplicable: true, insuranceMonthlyCost: 500, insuranceTags: ['GMC'],
  docs: { aadhaar: true, panCard: true, cancelledCheque: true, educationCert: true, bgvCleared: true },
  joiningKitCollected: { form2: true, form11: true, formF: true, esicForm1: true, ndaBgv: true },
  salaryHold: false, salaryHoldReason: '', arrearsAmount: 0, arrearsReason: '',
  payableDays: 31, totalDays: 31, overtimeHours: 0, timesheetStatus: 'Approved', clientManager: 'Manager',
  ...overrides,
});

describe('03. Code Wages, LWW Provisioning, Unified Leave Policy & Daily Attendance / Form XX', () => {
  it('computes strict Sec. 2(y) Code Wages buckets including J-K toggle, 15% IN_KIND cap & Special Allowance mode', () => {
    const comps: SalaryComponentInput[] = [
      { code: 'BASIC_DA', label: 'Basic + DA', amount: 20_000, bucket: 'INCLUDED' },
      { code: 'ALLOW', label: 'HRA + Allowances', amount: 40_000, bucket: 'EXCLUDED_A_TO_I' },
      { code: 'GRAT', label: 'Gratuity', amount: 16_000, bucket: 'OUTSIDE_J_K' },
    ];
    expect(calculateCodeWages(comps, { includeJKInRemunerationCap: false }).codeWages).toBe(30_000);
    expect(calculateCodeWages(comps, { includeJKInRemunerationCap: true }).codeWages).toBe(22_000);

    const inKind = calculateCodeWages([
      { code: 'BASIC', label: 'Basic', amount: 8_500, bucket: 'INCLUDED' },
      { code: 'FOOD', label: 'Food Coupons', amount: 2_000, bucket: 'IN_KIND' },
    ]);
    expect(inKind.inKindIncluded).toBe(1_500);
    expect(inKind.codeWages).toBe(10_000);
  });

  it('validates LWW statutory floors, flags 6-day under-provisioning & reconciles 30 Nov GST CN ledger', () => {
    expect(() =>
      assertValidLwwPolicy({ ...createDefaultLwwPolicy('OSH_CODE', 'ADULT'), accrualDaysPerWorked: 1 / 25 })
    ).toThrow(LwwPolicyValidationError);
    expect(() =>
      assertValidLwwPolicy({ ...createDefaultLwwPolicy('MAHARASHTRA_SE', 'ADULT'), carryForwardCap: 30 })
    ).toThrow(LwwPolicyValidationError);

    const warnPol = { ...createDefaultLwwPolicy('OSH_CODE', 'ADULT'), projectedAnnualWorkedDays: 312 };
    expect(getLwwPolicyWarnings(warnPol)[0]?.suggestedPct).toBe(5.0);

    const comps: SalaryComponentInput[] = [
      { code: 'BASIC', label: 'Basic', amount: 20_000, bucket: 'INCLUDED' },
      { code: 'HRA', label: 'HRA', amount: 10_000, bucket: 'EXCLUDED_A_TO_I' },
    ];
    const mhPol = createDefaultLwwPolicy('MAHARASHTRA_SE', 'ADULT');
    const prov = calculateMonthlyLwwProvision({ clientId: 'cli-1', associateId: 'asc-1', periodKey: '2026-12', components: comps, policy: mhPol });
    const enc = calculateLwwEncashment({ clientId: 'cli-1', associateId: 'asc-1', periodKey: '2027-01', daysToEncash: 1, components: comps, policy: mhPol, isExitSettlement: false });
    const rec = reconcileClientLwwLedger('cli-1', 2027, [prov.ledgerLine, enc.ledgerLine]);
    expect(rec.creditNoteDeadlineIso).toBe('2027-11-30');
    expect(rec.unutilizedBalance).toBe(193);
    expect(rec.requiresCreditNote).toBe(true);

    const cf = calculateLwwAccrualAndCarryForward({ openingBalanceDays: 25, workedDays: 240, availedDays: 3, policy: createDefaultLwwPolicy('OSH_CODE', 'ADULT') });
    expect(cf.carriedForwardDays).toBe(30);
    expect(cf.excessOverCapDays).toBe(4);
  });

  it('resolves unified leave balances, cross-month CL spans, sandwich days, Jan encashment & ledger drift', () => {
    const snap = resolveAssociateLeaveBalances({
      associate: { gender: 'Female', state: 'Maharashtra' },
      clientPolicy: { earnedLeaves: 15, maxEncashmentDays: 20, maternityWeeks: 26 },
      leaveRecord: { clUsed: 2, slUsed: 1, elUsed: 4, elCarriedForward: 10, elCreditedDelta: 2, elEncashedDays: 3 },
      approvedRequests: [{ leaveType: 'ML', days: 40 }, { leaveType: 'CO', days: 1 }],
      compOffEarnedDays: 3,
    });
    expect(snap.elBal).toBe(20);
    expect(snap.mlBal).toBe(142);
    expect(snap.coBal).toBe(2);

    expect(countClDaysByMonth([{ id: 'r1', leaveType: 'CL', status: 'Approved', fromDate: '2026-01-10', toDate: '2026-01-10', days: 1 }], '2026-01-31', '2026-02-01', 2)).toHaveLength(2);
    expect(computeSandwichSpan('2026-12-25', '2026-12-28', ['2026-12-25'], [0, 6]).sandwichDays).toBe(3);

    const policy = normalizeLeavePolicy({ earnedLeaves: 15, sickLeaves: 7, casualLeaves: 8 }, 'Maharashtra');
    const first = computeMonthlyLeaveCreditPatch({ policy, cycle: 'Dec 2026' });
    expect(first.skip).toBe(false);
    expect(computeMonthlyLeaveCreditPatch({ policy, cycle: 'Dec 2026', existing: { clUsed: 0, slUsed: 0, elUsed: 0, pendingRequests: 0, lastLeaveDate: '—', ...first.patch } }).skip).toBe(true);

    const cli = { id: 'cli-t1', leavePolicy: { mode: 'Custom Client Policy', casualLeaves: 8, sickLeaves: 7, earnedLeaves: 15, encashmentMode: 'JANUARY_PAYROLL', maxEncashmentDays: 10 } } as ClientAccount;
    expect(computeJanuaryEncashmentForCycle({ associate: makeAsc(), client: cli, cycle: 'Jan 2027' }).days).toBe(10);
    expect(isAssociateEsicApplicable(makeAsc({ monthlyGross: 19_000 }), 'Dec 2026')).toBe(true);
    expect(buildSalaryComponentsForCodeWages(makeAsc(), 1).some((c) => c.code === 'BASIC_DA')).toBe(true);

    const ledger = computeAssociateLeaveLedger({
      associateId: 'asc-1',
      policy: { casualLeaves: 12, sickLeaves: 8, earnedLeaves: 15 },
      leaveRecord: { clUsed: 4, slUsed: 0, elUsed: 0, pendingRequests: 0, lastLeaveDate: '2026-12-02' },
      applications: [{ id: 'lv-1', associateId: 'asc-1', empCode: '1000001', associateName: 'User', clientId: 'c1', clientName: 'C1', leaveType: 'CL', fromDate: '2026-12-01', toDate: '2026-12-02', halfDay: false, days: 2, reason: 'Personal', status: 'Approved', appliedOn: '2026-11-25' }],
    });
    expect(ledger.hasDrift).toBe(true);
    expect(ledger.cl.driftDays).toBe(2);
  });

  it('aggregates Daily Attendance NFH 2x, Night Shift allowance & OSH Sec 32 Form XX Register', () => {
    expect(getHolidayForState('2026-11-01', 'Karnataka', DEFAULT_HOLIDAY_CONFIG.holidays)?.name).toBe('Karnataka Rajyotsava');
    const grid = buildDefaultDailyGrid({ joiningDate: '2025-01-01', state: 'Maharashtra' }, 'Dec 2026', DEFAULT_HOLIDAY_CONFIG);
    expect(grid['2026-12-25'].status).toBe('H');

    const sum = summarizeDailyAttendance(
      { joiningDate: '2025-01-01', state: 'Maharashtra', monthlyGross: 31_000, salaryStructure: { basic: 16_000, hra: 8_000, specialAllowance: 7_000, customComponents: [] } },
      'Dec 2026',
      { '2026-12-02': { status: 'A' }, '2026-12-03': { status: 'HD' }, '2026-12-05': { status: 'OT', otHours: 4, shiftType: 'Night' }, '2026-12-25': { status: 'H', workedOnHoliday: true, compOffEarned: false } },
      DEFAULT_HOLIDAY_CONFIG
    );
    expect(sum.computedPayableDays).toBe(29.5);
    expect(sum.nfhExtraWageAmount).toBe(1_000);
    expect(sum.shiftAllowanceAmount).toBe(250);

    const osh = computeOshLeaveWithWages({
      associateId: 'a1', empCode: '1000001', fullName: 'Worker <A>', clientName: 'HDFC', role: 'Exec',
      joiningDate: '2024-01-10', calendarYear: 2026, basicPlusDaMonthly: 26_000, daysActuallyWorked: 260,
      previousYearNormalBalance: 22, refusedLeaveDays: 5, availedInYear: 0,
    });
    expect(osh.normalCarryForwardCapped).toBe(OSH_MAX_NORMAL_CARRY_FORWARD);
    expect(osh.totalCarryForwardNextYear).toBe(35);
    expect(buildFormXxCsv([osh], AGENCY_PROFILE, 2026).content.split('\n')).toHaveLength(2);
    const html = buildFormXxPrintHtml([osh], AGENCY_PROFILE, 2026);
    expect(html).toContain('Worker &lt;A&gt;');
  });
});