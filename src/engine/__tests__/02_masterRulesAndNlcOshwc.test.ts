import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LABOUR_CODE_GUARDRAILS,
  getDynamicYearRange,
  getFyQuarterLabel,
  getFyWithAyLabel,
  getTaxPeriodLabel,
  resolveTaxActMetadata,
} from '../../config/statutory.config';
import {
  DEFAULT_MASTER_RULES,
  getMasterVariableValue,
  readMasterRules,
  resetMasterRules,
  rollbackMasterRulesToVersion,
  updateMasterRules,
  writeMasterRules,
  type MasterRulesConfig,
} from '../../services/masterRules.store';
import {
  evaluateFormulaRules,
  evaluateSlabTable,
  getDynamicEnumOptions,
  resolveEffectiveMasterRules,
  resolveLwfJurisdictionRule,
  resolveTimeSeriesValue,
} from '../masterRulesEvaluator.engine';
import {
  computeRetrenchmentAndReskilling,
  evaluateAttendanceOshwcGuardrails,
  evaluateHealthCheckupDueList,
  evaluateIsmwEligibleList,
  evaluateWagePaymentSla,
} from '../nlcOshwc.engine';
import type { Associate } from '../../types/hrms.types';
import type { DailyAttendanceEntry } from '../attendanceAndLeave.engine';

const installMockStorage = (): void => {
  const store: Record<string, string> = {};
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => { store[k] = v; },
        removeItem: (k: string) => { delete store[k]; },
      },
      dispatchEvent: () => true,
    },
    configurable: true,
  });
};

describe('02. Master Rules 4-Tier Cascade, Versioning & 2026 NLC / OSH&WC / IR Code', () => {
  it('resolves Effective-Dated Time Series, Slab Tables & Safe Formula ASTs without eval()', () => {
    const rules: MasterRulesConfig = {
      ...DEFAULT_MASTER_RULES,
      timeSeriesVariables: [
        {
          id: 'ts-1', key: 'EPF_WAGE_CEILING', label: 'EPF Ceiling', category: 'Statutory', unit: 'INR',
          entries: [
            { effectiveFrom: '2014-09-01', effectiveTo: '2026-08-31', value: 15_000 },
            { effectiveFrom: '2026-09-01', effectiveTo: '2027-03-31', value: 25_000 },
            { effectiveFrom: '2027-04-01', value: 30_000 },
          ],
        },
      ],
    };
    expect(resolveTimeSeriesValue(rules, 'EPF_WAGE_CEILING', '2026-06-30', 15_000).value).toBe(15_000);
    expect(resolveTimeSeriesValue(rules, 'EPF_WAGE_CEILING', '2026-12-31', 15_000).value).toBe(25_000);
    expect(resolveTimeSeriesValue(rules, 'EPF_WAGE_CEILING', '2027-05-31', 15_000).value).toBe(30_000);
    expect(evaluateSlabTable(DEFAULT_MASTER_RULES.slabTables[0], 120).ratePct).toBe(7.0);

    const formulas = evaluateFormulaRules(
      [
        {
          id: 'fml-1', key: 'MH_NIGHT_CAP', label: 'MH Night Allowance', category: 'Payroll',
          enabled: true, target: 'earning',
          conditions: [
            { field: 'state', op: '==', value: 'Maharashtra' },
            { field: 'basic', op: '>=', value: '15000' },
          ],
          action: { baseField: 'basic', pct: 20, flat: 500, cap: 3_500 },
        },
      ],
      {
        state: 'Maharashtra', clientId: 'cli-1', category: 'BFSI Sales', skillLevel: 'Skilled',
        gender: 'Male', engagementType: 'Sourcing', basic: 20_000, monthlyGross: 30_000,
        earnedGross: 30_000, codeWages: 20_000, payableDays: 31, overtimeHours: 0,
      }
    );
    expect(formulas[0]?.amount).toBe(3_500);
    expect(getDynamicEnumOptions('EXPENSE_CATEGORIES', [], DEFAULT_MASTER_RULES)).toContain('Client Travel');
  });

  it('enforces 4-Tier Cascade (Global -> State -> Client -> Individual), ignores expired overrides & supports LWF Zone precedence', () => {
    const rules: MasterRulesConfig = {
      ...DEFAULT_MASTER_RULES,
      overrides: [
        { id: 'ov-st', scope: 'State', scopeRef: 'Maharashtra', scopeLabel: 'MH', rulePath: 'overtimeMultiplier', value: 2.25, approvedBy: 'Super Admin' },
        { id: 'ov-cl', scope: 'Client', scopeRef: 'cli-1', scopeLabel: 'CLI1', rulePath: 'overtimeMultiplier', value: 2.5, approvedBy: 'Super Admin' },
        { id: 'ov-exp', scope: 'Individual', scopeRef: '1000001', scopeLabel: '1000001', rulePath: 'overtimeMultiplier', value: 3.0, expiresOn: '2026-01-01', approvedBy: 'Super Admin' },
      ],
      lwfJurisdictionRules: [
        ...DEFAULT_MASTER_RULES.lwfJurisdictionRules,
        {
          id: 'lwf-mh-pune', state: 'Maharashtra', cityOrZone: 'Pune', effectiveFrom: '2026-07-01', status: 'ACTIVE',
          employeeAmountInr: 30, employerAmountInr: 90, wageCeilingInr: null, registerMonths: [6, 12],
          frequency: 'Half-Yearly', paymentDueRule: 'Before 15 Jul & 15 Jan', returnFormDueRule: 'Form A-1', gazetteRef: 'Zone Override',
        },
      ],
    };

    const stRes = resolveEffectiveMasterRules({ cycle: 'Dec 2026', state: 'Maharashtra', clientId: 'cli-9', rulesOverride: rules });
    expect(stRes.overtimeMultiplier).toBe(2.25);
    expect(stRes.provenance.overtimeMultiplier).toBe('State');

    const cliRes = resolveEffectiveMasterRules({ cycle: 'Dec 2026', state: 'Maharashtra', clientId: 'cli-1', empCode: '1000001', rulesOverride: rules });
    expect(cliRes.overtimeMultiplier).toBe(2.5);
    expect(cliRes.provenance.overtimeMultiplier).toBe('Client');

    const puneLwf = resolveLwfJurisdictionRule({ state: 'Maharashtra', cityOrZone: 'Pune', asOfIso: '2026-12-01', rules });
    expect(puneLwf?.employeeAmountInr).toBe(30);
    expect(puneLwf?.employerAmountInr).toBe(90);
  });

  it('persists custom variables, versions Master Rules edits, rolls back & resets cleanly', () => {
    installMockStorage();
    writeMasterRules({
      ...DEFAULT_MASTER_RULES,
      version: 2,
      customVariables: [
        { id: 'mv-1', key: 'NIGHT_SHIFT_CAP_INR', label: 'Night Shift Cap', category: 'Payroll', valueType: 'number', value: 2500, effectiveDate: '2026-12-01', notes: 'Policy' },
      ],
    });
    expect(readMasterRules().customVariables).toHaveLength(1);
    expect(getMasterVariableValue('NIGHT_SHIFT_CAP_INR', 0)).toBe(2500);

    const v3 = updateMasterRules({ ...readMasterRules(), gazetteOrPolicyRef: 'Edited v3' }, 'Super Admin', 'Update ref');
    expect(v3.gazetteOrPolicyRef).toBe('Edited v3');
    const restored = rollbackMasterRulesToVersion(v3.version, 'Super Admin');
    expect(restored?.gazetteOrPolicyRef).toBe(DEFAULT_MASTER_RULES.gazetteOrPolicyRef);

    const reset = resetMasterRules('Super Admin');
    expect(reset.customVariables).toHaveLength(0);
  });

  it('evaluates Code on Wages Sec 17(1) SLA, OSH&WC Guardrails, Health Checkup 45+, ISMW & IR Code Sec 70/83', () => {
    const sla = evaluateWagePaymentSla({ cycle: 'Dec 2026', todayIso: '2027-01-05', rules: DEFAULT_MASTER_RULES });
    expect(sla.dueDateIso).toBe('2027-01-07');
    expect(sla.status).toBe('DUE_SOON');

    const dates = Array.from({ length: 12 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
    const grid: Record<string, DailyAttendanceEntry> = {};
    dates.forEach((d, idx) => {
      grid[d] = { status: 'P', otHours: idx === 0 ? 150 : 0, shiftType: idx === 1 ? 'Night' : 'Day' };
    });
    const alerts = evaluateAttendanceOshwcGuardrails({
      dates, grid, associate: { gender: 'Female', fullName: 'Staff A' }, rules: DEFAULT_MASTER_RULES, nightShiftConsentRecorded: false,
    });
    expect(new Set(alerts.map((a) => a.code))).toEqual(new Set(['CONSECUTIVE_WORK_DAYS', 'QUARTERLY_OT_CAP', 'WOMEN_NIGHT_SHIFT_CONSENT']));

    const staff = [
      { id: 'a1', empCode: '1000001', fullName: 'Senior', status: 'Active', dateOfBirth: '1979-05-10', state: 'Karnataka', monthlyGross: 17_500, clientName: 'C1' },
      { id: 'a2', empCode: '1000002', fullName: 'Junior', status: 'Active', dateOfBirth: '1999-05-10', state: 'Maharashtra', monthlyGross: 25_000, clientName: 'C1' },
    ] as unknown as Associate[];
    expect(evaluateHealthCheckupDueList({ associates: staff, todayIso: '2026-12-31', rules: DEFAULT_MASTER_RULES })).toHaveLength(1);
    expect(evaluateIsmwEligibleList({ associates: staff, homeState: 'Maharashtra', rules: DEFAULT_MASTER_RULES })).toHaveLength(1);

    const ir = computeRetrenchmentAndReskilling({ lastDrawnMonthlyWage: 26_000, completedYears: 3, exitDateIso: '2026-12-31', rules: DEFAULT_MASTER_RULES });
    expect(ir.retrenchmentCompInr).toBe(45_000);
    expect(ir.reskillingFundInr).toBe(15_000);
    expect(ir.reskillingDueDateIso).toBe('2027-02-14');

    // ITA 1961 vs ITA 2025 effective-dated metadata
    expect(resolveTaxActMetadata('2026-03-15').actCode).toBe('ITA_1961');
    expect(resolveTaxActMetadata('2026-04-15').actCode).toBe('ITA_2025');
    expect(getTaxPeriodLabel('Dec 2026')).toBe('Tax Year 2026-27');
    expect(getFyWithAyLabel('Dec 2026')).toBe('FY 2026-27 (AY 2027-28)');
    expect(getFyQuarterLabel('Dec 2026')).toBe('Q3 FY 2026-27');
    expect(getDynamicYearRange(2026, 1, 1)).toEqual([2025, 2026, 2027]);
    expect(DEFAULT_LABOUR_CODE_GUARDRAILS.maxQuarterlyOvertimeHours).toBe(144);
  });
});