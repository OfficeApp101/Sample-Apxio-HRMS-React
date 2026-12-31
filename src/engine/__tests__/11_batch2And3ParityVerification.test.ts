import { describe, expect, it } from 'vitest';
import {
  addWorkingDaysIso,
  computeFiftyPercentWageAddBack,
  computeFnfTwoClockSla,
} from '../fnfSla.engine';
import { scanPayrollAnomalies } from '../anomalyRadar.engine';
import {
  ASSOCIATE_PORTAL_CAPABILITIES,
  CORE_TEAM_PORTAL_CAPABILITIES,
} from '../../hooks/usePortalMemberContext';
import {
  buildQrSvgString,
  escapeHtml,
  neutralizeCsvFormula,
} from '../../utils/hygiene';
import type { Associate, PayrollRow } from '../../types/hrms.types';

describe('Batch 1–3 Wiring, Compliance & Parity Verification', () => {
  it('enforces XSS escaping, CSV formula neutralization, and real SVG QR output', () => {
    expect(escapeHtml(`<script>alert("x")</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'
    );
    expect(neutralizeCsvFormula('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(neutralizeCsvFormula('Normal Cell')).toBe('Normal Cell');
    const svg = buildQrSvgString('APXIO-VERIFY-1000001', 96);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('<rect');
  });

  it('computes 2-working-day Wage SLA (skipping Sunday) and 30-day Gratuity Clock with 50% Wage Add-Back', () => {
    expect(addWorkingDaysIso('2026-10-03', 2)).toBe('2026-10-06');

    const addBack = computeFiftyPercentWageAddBack({
      basicPlusDa: 12000,
      totalRemuneration: 30000,
      enforceRule: true,
    });
    expect(addBack.applied).toBe(true);
    expect(addBack.addBackAmountInr).toBe(3000);
    expect(addBack.statutoryWages).toBe(15000);

    const sla = computeFnfTwoClockSla({
      exitDateIso: '2026-10-03',
      todayIso: '2026-10-07',
      wagesSettled: false,
      gratuityApplicable: true,
      gratuitySettled: false,
      basicPlusDa: 12000,
      totalRemuneration: 30000,
    });
    expect(sla.wageDueDateIso).toBe('2026-10-06');
    expect(sla.wageClockStatus).toBe('BREACHED');
    expect(sla.gratuityDueDateIso).toBe('2026-11-02');
    expect(sla.gratuityClockStatus).toBe('ON_TRACK');
    expect(sla.fiftyPercentAddBackApplied).toBe(true);
  });

  it('flags duplicate bank accounts and negative net pay in Pre-Lock Payroll Anomaly Radar', () => {
    const baseAsc = {
      id: 'asc-1',
      empCode: '1000001',
      fullName: 'Aarav Sharma',
      clientId: 'cli-1',
      clientName: 'Acme Corp',
      status: 'Active',
      bankAccountNumber: '123456789012',
      ifscCode: 'HDFC0001234',
    } as unknown as Associate;

    const dupAsc = {
      ...baseAsc,
      id: 'asc-2',
      empCode: '1000002',
      fullName: 'Priya Verma',
    } as unknown as Associate;

    const negRow = {
      associateId: 'asc-1',
      empCode: '1000001',
      fullName: 'Aarav Sharma',
      clientName: 'Acme Corp',
      state: 'Maharashtra',
      basic: 18000,
      netTakeHome: -450,
      payableDays: 26,
      belowMinWage: false,
      salaryHold: false,
    } as unknown as PayrollRow;

    const report = scanPayrollAnomalies({
      cycle: 'Oct 2026',
      currentRows: [negRow],
      associates: [baseAsc, dupAsc],
    });
    expect(report.criticalCount).toBeGreaterThanOrEqual(3);
    expect(report.findings.some((f) => f.code === 'DUPLICATE_BANK_ACCOUNT')).toBe(true);
    expect(report.findings.some((f) => f.code === 'NEGATIVE_NET_PAY')).toBe(true);
  });

  it('maintains Associate vs Core Team unified portal capability parity', () => {
    expect(ASSOCIATE_PORTAL_CAPABILITIES.supportsDigitalIdCard).toBe(true);
    expect(CORE_TEAM_PORTAL_CAPABILITIES.supportsDigitalIdCard).toBe(true);
    expect(ASSOCIATE_PORTAL_CAPABILITIES.supportsProfileChangeRequests).toBe(true);
    expect(CORE_TEAM_PORTAL_CAPABILITIES.supportsProfileChangeRequests).toBe(true);
    expect(ASSOCIATE_PORTAL_CAPABILITIES.supportsClientHolidays).toBe(true);
    expect(CORE_TEAM_PORTAL_CAPABILITIES.supportsClientHolidays).toBe(false);
  });
});
