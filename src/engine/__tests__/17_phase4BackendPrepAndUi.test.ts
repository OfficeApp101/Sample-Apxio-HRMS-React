import { describe, expect, it } from 'vitest';
import {
  fromCanonicalCycleMonth,
  toCanonicalCycleMonth,
  toPayrollOverrideDbPayload,
  toWorkforceMemberCtiPayload,
  validateComplianceFormTemplateDto,
} from '../../schemas/apxio.schemas';
import { API_V1_ROUTES } from '../../services/httpApiAdapter';
import { SEED_ASSOCIATES } from '../../data/seed.data';

describe('17. Phase 4 Frontend-to-Backend Prep Contracts (CTI Mappers, ISO cycle_month & API v1 Routes)', () => {
  it('converts display cycles cleanly to/from canonical ISO YYYY-MM cycle_month (AUD-10)', () => {
    expect(toCanonicalCycleMonth('Dec 2026')).toBe('2026-12');
    expect(toCanonicalCycleMonth('Feb 2027')).toBe('2027-02');
    expect(toCanonicalCycleMonth('2026-09')).toBe('2026-09');
    expect(fromCanonicalCycleMonth('2026-12')).toBe('Dec 2026');
    expect(fromCanonicalCycleMonth('2027-05')).toBe('May 2027');
  });

  it('maps frontend members into PostgreSQL CTI workforce_members + subtype profiles with NUMERIC(14,2) & opt-in LWW', () => {
    const asc = { ...SEED_ASSOCIATES[0], lwwApplicable: false };
    const mappedAsc = toWorkforceMemberCtiPayload(asc, 'associate');
    expect(mappedAsc.baseRow.member_type).toBe('associate');
    expect(mappedAsc.baseRow.lww_applicable).toBe(false);
    expect(mappedAsc.baseRow.monthly_gross).toMatch(/^\d+\.\d{2}$/);
    expect(mappedAsc.profileRow.is_billable).toBe(true);

    const mappedCore = toWorkforceMemberCtiPayload({ ...asc, lwwApplicable: true }, 'core_team');
    expect(mappedCore.baseRow.lww_applicable).toBe(true);
    expect(mappedCore.profileRow.is_billable).toBe(false);

    const mappedAdv = toWorkforceMemberCtiPayload(
      { ...asc, monthlyRetainerFee: 75_000, tds194jRate: 2, consultantGstRegistered: true },
      'advisor'
    );
    expect(mappedAdv.baseRow.monthly_gross).toBe('0.00');
    expect(mappedAdv.profileRow.retainer_fee).toBe('75000.00');
    expect(mappedAdv.profileRow.tds_section_code).toBe('194J-a');
  });

  it('maps payroll overrides with canonical cycle_month & split ESIC EE/ER diffs (AUD-07)', () => {
    const ov = toPayrollOverrideDbPayload('mem-1', 'Dec 2026', {
      payableDays: 30,
      arrearsAmount: 5000,
      arrearsEsicEeDiff: 38,
      arrearsEsicErDiff: 163,
    });
    expect(ov.cycle_month).toBe('2026-12');
    expect(ov.arrears_esic_ee_diff).toBe('38.00');
    expect(ov.arrears_esic_er_diff).toBe('163.00');
  });

  it('validates ComplianceFormTemplate DTOs and exposes canonical /api/v1/ route builders', () => {
    const ok = validateComplianceFormTemplateDto({
      formCode: 'FORM_IV_WAGE_REGISTER',
      title: 'Form IV',
      effectiveFrom: '2026-05-08',
      retentionYears: 5,
      columns: [{ columnNo: 1 }],
    });
    expect(ok.ok).toBe(true);

    const bad = validateComplianceFormTemplateDto({ formCode: '', effectiveFrom: 'invalid' });
    expect(bad.ok).toBe(false);

    expect(API_V1_ROUTES.payrollLock('2026-12')).toBe('/api/v1/payroll/cycles/2026-12/lock');
    expect(API_V1_ROUTES.workforceConvertType('mem-1')).toBe('/api/v1/workforce/mem-1/convert-type');
  });
});
