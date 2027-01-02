import { describe, expect, it } from 'vitest';
import type { Associate, FnfRecord, UserAccount } from '../../types/hrms.types';
import { DEFAULT_MIN_WAGES_TABLE } from '../../config/statutory.config';
import { SEED_ASSOCIATES } from '../../data/seed.data';
import { computePayroll, evaluatePrePayrollExceptions } from '../payroll.engine';
import { calcFnf } from '../fnf.engine';
import { isAccessExpired, resolveBaseLoginRole } from '../../config/rbac.config';
import {
  DEFAULT_COMPLIANCE_FORM_TEMPLATES,
  resolveComplianceFormTemplate,
} from '../../services/complianceFormTemplates.store';
import { getEssTabsForMemberType } from '../../config/workforceEssNav.config';

const makeTestAssociate = (overrides: Partial<Associate> = {}): Associate => ({
  ...SEED_ASSOCIATES[0],
  id: 'p0-asc-1',
  empCode: '1009001',
  fullName: 'Phase Zero Tester',
  state: 'Maharashtra',
  status: 'Active',
  monthlyGross: 20_000,
  salaryStructure: { basic: 12_000, hra: 4_000, specialAllowance: 4_000, customComponents: [] },
  payableDays: 31,
  billableDays: 31,
  totalDays: 31,
  adhocRecovery: 0,
  vpfPercent: 0,
  lwwApplicable: false,
  ...overrides,
});

describe('13. Phase 0 Statutory Guardrails (Sec 18(3) 50% Cap, Opt-In LWW, 2-Role RBAC, Form Registry & 7-Tab ESS)', () => {
  it('enforces Code on Wages Sec. 18(3) 50% max deduction ceiling & Rule 13 excess carry-forward in payroll', () => {
    const asc = makeTestAssociate({ adhocRecovery: 9_000 });
    const row = computePayroll(asc, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE, 5_000);
    expect(row.sec18DeductionCapPct).toBe(50);
    expect(row.sec18MaxDeductionCeiling).toBe(Math.floor(row.earnedGross * 0.5));
    expect(row.totalDeductions).toBeLessThanOrEqual(Math.floor(row.earnedGross * 0.5));
    expect(row.sec18DeductionCapApplied).toBe(true);
    expect(row.sec18ExcessCarriedForward).toBeGreaterThan(0);

    const gate = evaluatePrePayrollExceptions({
      payrollRows: [row],
      associates: [asc],
      fnfs: [],
      cycle: 'Dec 2026',
    });
    expect(gate.warnings.some((w) => w.code === 'SEC18_DEDUCTION_CAP')).toBe(true);
  });

  it('enforces Sec. 18(3) 50% cap on Track 1 earned exit-month wages in F&F settlements', () => {
    const asc = makeTestAssociate({ vpfPercent: 40 });
    const fnf: FnfRecord = {
      id: 'fnf-p0-1',
      associateId: asc.id,
      empCode: asc.empCode,
      fullName: asc.fullName,
      clientName: asc.clientName,
      exitReason: 'Resignation',
      lastWorkingDay: '2026-12-15',
      workedDaysInExitMonth: 15,
      unavailedLeaveDays: 2,
      leaveAutoFetched: true,
      noticeShortfallDays: 0,
      noticeRecoveryWaived: true,
      additionalRecovery: 0,
      additionalRecoveryReason: '',
      bonusApplicable: false,
      bonusAmount: 0,
      gratuityApplicable: false,
      yearsOfService: 1,
      pendingReimbursements: 0,
      fnfDueDate: '2026-12-17',
      earnedWagesSettled: false,
      assetCleared: true,
      clientNocCleared: true,
      idCardReturned: true,
      status: 'Draft',
    };
    const res = calcFnf(fnf, [asc]);
    expect(res.track1NetWages).toBeGreaterThanOrEqual(Math.ceil(res.salary * 0.5));
    expect(res.sec18MaxWageDeduction).toBe(Math.floor(res.salary * 0.5));
  });

  it('skips LWW provision unless lwwApplicable is explicitly checked true during onboarding', () => {
    const unchecked = makeTestAssociate({ lwwApplicable: false });
    const rowUnchecked = computePayroll(unchecked, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);
    expect(rowUnchecked.lwwProvision).toBe(0);
  });

  it('resolves strict 2-role login architecture (super_admin | general_user) & expiring auditor access', () => {
    const admin: UserAccount = {
      id: 'u1', fullName: 'Admin', email: 'a@apxio.in', mobile: '9999999999',
      role: 'Super Admin', dataScope: 'all', assignedClientIds: [],
      status: 'Active', createdOn: '2026-01-01', lastActiveAt: 'Online',
    };
    const auditor: UserAccount = {
      ...admin, id: 'u2', role: 'Compliance Officer', baseRole: 'general_user',
      accessExpiresAt: '2026-01-01T00:00:00.000Z',
    };
    expect(resolveBaseLoginRole(admin)).toBe('super_admin');
    expect(resolveBaseLoginRole(auditor)).toBe('general_user');
    expect(isAccessExpired(auditor, '2027-01-02T00:00:00.000Z')).toBe(true);
  });

  it('resolves effective-dated statutory form templates with state override precedence', () => {
    const mhOverride = {
      ...DEFAULT_COMPLIANCE_FORM_TEMPLATES[1],
      id: 'tpl-cow-form-iv-mh-2027',
      jurisdictionState: 'Maharashtra' as const,
      effectiveFrom: '2027-01-01',
      version: 2,
    };
    const resolvedMh = resolveComplianceFormTemplate(
      'FORM_IV_WAGE_REGISTER',
      'Maharashtra',
      '2027-01-02',
      [...DEFAULT_COMPLIANCE_FORM_TEMPLATES, mhOverride]
    );
    const resolvedKa = resolveComplianceFormTemplate(
      'FORM_IV_WAGE_REGISTER',
      'Karnataka',
      '2027-01-02',
      [...DEFAULT_COMPLIANCE_FORM_TEMPLATES, mhOverride]
    );
    expect(resolvedMh?.id).toBe('tpl-cow-form-iv-mh-2027');
    expect(resolvedKa?.jurisdictionState).toBe('CENTRAL');
  });

  it('adapts the 7-tab bifurcated Unified Workforce ESS tree per member type', () => {
    expect(getEssTabsForMemberType('associate')).toHaveLength(7);
    expect(getEssTabsForMemberType('core_team')).toHaveLength(7);
    const advTabs = getEssTabsForMemberType('advisor');
    expect(advTabs).toHaveLength(6);
    expect(advTabs.some((t) => t.id === 'time_leaves')).toBe(false);
  });
});
