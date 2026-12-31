import { describe, expect, it } from 'vitest';
import type { Associate, FnfRecord } from '../../types/hrms.types';
import { DEFAULT_MIN_WAGES_TABLE, getCycleMeta } from '../../config/statutory.config';
import { SEED_ASSOCIATES, SEED_CLIENTS } from '../../data/seed.data';
import { buildEpfoEcrV2 } from '../exporters.engine';
import {
  calcLWF,
  calcPT,
  calcSuggestedBillRate,
  computePayroll,
  evaluatePrePayrollExceptions,
  simulateMasterRulesImpact,
} from '../payroll.engine';
import {
  buildCtcCompliantStructure,
  evaluateManualComponents,
  solveSalaryCalculation,
  type SalaryCalcInput,
} from '../salaryCalculator.engine';
import { DEFAULT_MASTER_RULES, type MasterRulesConfig } from '../../services/masterRules.store';

const makeAssociate = (overrides: Partial<Associate> = {}): Associate => ({
  ...SEED_ASSOCIATES[0],
  id: 'test-asc-1',
  empCode: '1000001',
  fullName: 'Test Associate',
  gender: 'Male',
  category: 'IT Contract',
  skillLevel: 'Skilled',
  engagementType: 'Sourcing',
  state: 'Maharashtra',
  status: 'Active',
  joiningDate: '2025-01-01',
  contractEndDate: '2027-12-31',
  monthlyGross: 50_000,
  monthlyBillRate: 65_000,
  salaryStructure: {
    basic: 26_000,
    hra: 13_000,
    specialAllowance: 11_000,
    customComponents: [],
  },
  panNumber: 'ABCPE1234F',
  aadhaarMasked: 'XXXX-XXXX-[Redacted]',
  uanNumber: '101482910384',
  esicNumber: null,
  esicLockedUntil: null,
  bankAccountNumber: '50100284719284',
  bankAccountLast4: '9284',
  ifscCode: 'HDFC0000240',
  pfOnActuals: false,
  vpfPercent: 0,
  isInternationalWorker: false,
  epsEligible: true,
  lwfApplicable: true,
  isPwd: false,
  includeMonthlyBonus: false,
  includeMonthlyGratuity: false,
  includeContractualExGratia: false,
  insuranceMonthlyCost: 950,
  insuranceTags: ['GMC', 'EC'],
  payableDays: 31,
  billableDays: 31,
  totalDays: 31,
  overtimeHours: 0,
  arrearsAmount: 0,
  variableIncentive: 0,
  adhocRecovery: 0,
  salaryHold: false,
  timesheetStatus: 'Approved',
  ...overrides,
});

const baseCalcInput = (overrides: Partial<SalaryCalcInput> = {}): SalaryCalcInput => ({
  mode: 'ctc',
  inputAmount: 45_000,
  client: SEED_CLIENTS[0],
  state: 'Maharashtra',
  skillLevel: 'Skilled',
  engagementType: 'Sourcing',
  gender: 'Male',
  pfOnActuals: false,
  epsEligible: true,
  lwfApplicable: true,
  includeConveyanceExclusion: false,
  basicBasis: 'ctc',
  basicPercent: 51,
  enforceMinWageOnBasic: true,
  enforceMandatoryHra: true,
  includeBonus833: false,
  includeGratuity481: false,
  isPwd: false,
  cycle: 'Dec 2026',
  minWagesTable: DEFAULT_MIN_WAGES_TABLE,
  ...overrides,
});

describe('01. Pan-India 2026 Statutory Payroll & Bidirectional Salary Calculator', () => {
  it('computes exact calendar days across 28/29/30/31-day cycles including leap Feb 2028', () => {
    expect(getCycleMeta('Dec 2026').daysInMonth).toBe(31);
    expect(getCycleMeta('Nov 2026').daysInMonth).toBe(30);
    expect(getCycleMeta('Feb 2027').daysInMonth).toBe(28);
    expect(getCycleMeta('Feb 2028').daysInMonth).toBe(29);
  });

  it('enforces ₹25,000 EPF ceiling (S.O. 5109(E)), VPF CTC-neutrality & EPFO ECR v2.0 export', () => {
    const base = makeAssociate({ vpfPercent: 0 });
    const withVpf = makeAssociate({ vpfPercent: 10 });

    const rBase = computePayroll(base, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);
    const rVpf = computePayroll(withVpf, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);

    expect(rBase.pfCeilingApplied).toBe(25_000);
    expect(rBase.epfEmployee).toBe(3_000);
    expect(rBase.epsEmployer).toBe(2_083);
    expect(rBase.epfDiffEmployer).toBe(917);
    expect(rBase.edliAndAdmin).toBe(250);

    expect(rVpf.vpfEmployee).toBe(2_500);
    expect(rVpf.totalEmployerCTC).toBe(rBase.totalEmployerCTC);
    expect(rVpf.netTakeHome).toBe(rBase.netTakeHome - 2_500);

    const ecr = buildEpfoEcrV2([rVpf], [withVpf], 'Dec 2026');
    const cols = ecr.content.split('#~#');
    expect(cols).toHaveLength(11);
    expect(Number(cols[6])).toBe(5_500);
  });

  it('enforces uncapped 12% PF for International Workers & full statutory exemption for NAPS Apprentices', () => {
    const iw = makeAssociate({ isInternationalWorker: true, pfOnActuals: false });
    const rIw = computePayroll(iw, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);
    expect(rIw.pfWage).toBeGreaterThan(25_000);
    expect(rIw.epfEmployee).toBe(Math.round(rIw.pfWage * 0.12));

    const naps = makeAssociate({ category: 'NAPS Apprentice', lwfApplicable: true });
    const rNaps = computePayroll(naps, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);
    expect(rNaps.epfEmployee).toBe(0);
    expect(rNaps.esicEmployee).toBe(0);
    expect(rNaps.professionalTax).toBe(0);
    expect(rNaps.lwfEmployee).toBe(0);
    expect(rNaps.belowMinWage).toBe(false);
  });

  it('handles ESIC Sec. 2(88) Code Wages ceiling (₹21k / ₹25k PwD), 6-month lock, ≤₹176/day exempt & EC suppression', () => {
    // 1. Gross ₹23k with HRA ₹6k -> Code Wages ₹17k <= ₹21k => ESIC covered + EC suppressed
    const clientWithWc = {
      ...SEED_CLIENTS[0],
      insurance: { ...SEED_CLIENTS[0].insurance, wcEnabled: true, wcPremium: 300 },
    };
    const esicAsc = makeAssociate({
      monthlyGross: 23_000,
      salaryStructure: { basic: 14_000, hra: 6_000, specialAllowance: 3_000, customComponents: [] },
      insuranceMonthlyCost: 950,
      insuranceTags: ['GMC', 'EC'],
    });
    const rEsic = computePayroll(esicAsc, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE, 0, 0, undefined, clientWithWc);
    expect(rEsic.esicWage).toBe(17_000);
    expect(rEsic.esicEmployee).toBe(Math.ceil(17_000 * 0.0075));
    expect(rEsic.insuranceCost).toBe(650); // ₹300 EC suppressed automatically

    // 2. PwD with Code Wages ₹23,000 <= ₹25,000 PwD ceiling
    const pwdAsc = makeAssociate({
      monthlyGross: 29_000,
      salaryStructure: { basic: 16_000, hra: 6_000, specialAllowance: 7_000, customComponents: [] },
      isPwd: true,
    });
    expect(computePayroll(pwdAsc, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE).esicEmployee).toBe(Math.ceil(23_000 * 0.0075));

    // 3. Active 6-month ESIC contribution lock persists above ₹21k
    const lockedAsc = makeAssociate({
      monthlyGross: 35_000,
      salaryStructure: { basic: 18_000, hra: 7_000, specialAllowance: 10_000, customComponents: [] },
      esicNumber: '3100882910',
      esicLockedUntil: '2027-03-31',
    });
    const rLock = computePayroll(lockedAsc, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);
    expect(rLock.esicLocked).toBe(true);
    expect(rLock.esicEmployee).toBeGreaterThan(0);

    // 4. Daily ESIC wage <= ₹176 exempts Employee 0.75% while keeping Employer 3.25%
    const lowDaily = makeAssociate({
      monthlyGross: 4_500,
      salaryStructure: { basic: 3_500, hra: 500, specialAllowance: 500, customComponents: [] },
    });
    const rLow = computePayroll(lowDaily, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);
    expect(rLow.esicDailyExempt).toBe(true);
    expect(rLow.esicEmployee).toBe(0);
    expect(rLow.esicEmployer).toBe(Math.ceil(4_000 * 0.0325));
  });

  it('enforces Code on Wages Sec. 18(3) 50% deduction cap, Payable!=Billable split & With-Payroll reimbursements', () => {
    const asc = makeAssociate({
      payableDays: 31,
      billableDays: 25,
      totalDays: 31,
      monthlyBillRate: 62_000,
      adhocRecovery: 30_000,
    });
    const rCap = computePayroll(asc, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE, 25_000, 3_500);
    expect(rCap.totalDeductions).toBeLessThanOrEqual(Math.floor(rCap.earnedGross * 0.5));
    expect(rCap.billAmount).toBe(Math.round(62_000 * (25 / 31)));
    expect(rCap.reimbursementPayout).toBe(3_500);

    const suggested = calcSuggestedBillRate(asc, SEED_CLIENTS[0], 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);
    expect(suggested).toBeGreaterThan(rCap.totalEmployerCTC);
  });

  it('computes Pan-India Professional Tax & 2026 LWF slabs accurately across states', () => {
    expect(calcPT('Maharashtra', 24_000, 'Female', 12, 2026).amount).toBe(0);
    expect(calcPT('Maharashtra', 26_000, 'Female', 2, 2027).amount).toBe(300);
    expect(calcPT('Karnataka', 30_000, 'Male', 2, 2027, false).amount).toBe(300);
    expect(calcPT('Karnataka', 30_000, 'Male', 2, 2027, true).amount).toBe(0);
    expect(calcPT('Odisha', 40_000, 'Male', 12, 2026).amount).toBe(0);
    expect(calcPT('West Bengal', 55_000, 'Male', 12, 2026).amount).toBe(170);
    expect(calcPT('Delhi', 80_000, 'Male', 12, 2026).amount).toBe(0);

    expect(calcLWF(makeAssociate({ state: 'Haryana' }), 'Dec 2026', undefined, 10_000)).toMatchObject({ ee: 20, er: 40 });
    expect(calcLWF(makeAssociate({ state: 'Haryana' }), 'Dec 2026', undefined, 40_000)).toMatchObject({ ee: 35, er: 70 });
    expect(calcLWF(makeAssociate({ state: 'Maharashtra' }), 'Dec 2026')).toMatchObject({ ee: 25, er: 75 });
    expect(calcLWF(makeAssociate({ state: 'Maharashtra' }), 'Nov 2026')).toMatchObject({ ee: 0, er: 0 });
  });

  it('detects Pre-Payroll Red Blockers & Amber Warnings and runs Master Rules What-If Simulator', () => {
    const broken = makeAssociate({
      id: 'asc-bad',
      bankAccountNumber: '1234',
      uanNumber: '12345',
      timesheetStatus: 'Pending Client',
      salaryStructure: { basic: 12_000, hra: 200, specialAllowance: 10_000, customComponents: [] },
      monthlyGross: 22_200,
    });
    const row = computePayroll(broken, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);
    const fnf: FnfRecord = {
      id: 'fnf-dbl', associateId: 'asc-bad', empCode: broken.empCode, fullName: broken.fullName,
      clientName: broken.clientName, exitReason: 'Resignation', lastWorkingDay: '2026-12-20',
      workedDaysInExitMonth: 20, unavailedLeaveDays: 2, leaveAutoFetched: true, noticeShortfallDays: 0,
      noticeRecoveryWaived: true, additionalRecovery: 0, additionalRecoveryReason: '', bonusApplicable: false,
      bonusAmount: 0, gratuityApplicable: false, yearsOfService: 1, pendingReimbursements: 0,
      fnfDueDate: '2027-01-04', earnedWagesSettled: true, assetCleared: true, clientNocCleared: true,
      idCardReturned: true, status: 'Settled',
    };
    const gate = evaluatePrePayrollExceptions({ payrollRows: [row], associates: [broken], fnfs: [fnf], cycle: 'Dec 2026' });
    expect(gate.blockers.map((b) => b.code)).toEqual(expect.arrayContaining(['MISSING_BANK', 'MISSING_UAN', 'FNF_DOUBLE_PAY']));
    expect(gate.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['PENDING_TIMESHEET', 'BELOW_MIN_WAGE', 'BELOW_MANDATORY_HRA']));

    const candidateRules: MasterRulesConfig = {
      ...DEFAULT_MASTER_RULES,
      statutory: { ...DEFAULT_MASTER_RULES.statutory, epfCeilingSep2026: 18_000 },
    };
    const sim = simulateMasterRulesImpact({
      associates: SEED_ASSOCIATES.slice(0, 5),
      clients: SEED_CLIENTS,
      cycle: 'Dec 2026',
      minWagesTable: DEFAULT_MIN_WAGES_TABLE,
      currentRules: DEFAULT_MASTER_RULES,
      candidateRules,
    });
    expect(sim.totalEvaluated).toBeGreaterThan(0);
    expect(sim.affectedCount).toBeGreaterThan(0);
  });

  it('solves bidirectional CTC / Gross / Net salary quotes, manual edits & 0-client fallback', () => {
    const ctcSol = solveSalaryCalculation(baseCalcInput({ mode: 'ctc', inputAmount: 50_000 }));
    expect(Math.abs(ctcSol.effectiveEmployerCtc - 50_000)).toBeLessThanOrEqual(25);
    expect(ctcSol.effectiveBasicPctCtc).toBeGreaterThanOrEqual(51);
    expect(ctcSol.belowMinWage).toBe(false);

    const netSol = solveSalaryCalculation(baseCalcInput({ mode: 'net', inputAmount: 35_000, client: null }));
    expect(Math.abs(netSol.payroll.netTakeHome - 35_000)).toBeLessThanOrEqual(25);

    const manual = evaluateManualComponents(
      { basic: 12_000, hra: 200, specialAllowance: 20_000, customComponents: [{ id: 'c1', name: 'Meal', amount: 2_000 }] },
      baseCalcInput()
    );
    expect(manual.belowMinWage).toBe(true);
    expect(manual.belowMandatoryHra).toBe(true);
    expect(manual.below51Ctc).toBe(true);

    const built = buildCtcCompliantStructure({
      targetMonthlyCtc: 60_000, basicPctOfCtc: 55, client: SEED_CLIENTS[0], state: 'Karnataka',
      skillLevel: 'Highly Skilled', engagementType: 'Transfer', gender: 'Female', pfOnActuals: false,
      epsEligible: true, lwfApplicable: true, includeMonthlyBonus: false, includeMonthlyGratuity: false,
      isPwd: false, cycle: 'Dec 2026', minWagesTable: DEFAULT_MIN_WAGES_TABLE,
    });
    expect(built.effectiveBasicPctCtc).toBeGreaterThanOrEqual(54);
    expect(built.suggestedBillRate).toBeGreaterThan(built.employerCtc);
  });
});