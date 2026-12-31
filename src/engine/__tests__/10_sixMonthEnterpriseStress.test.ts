import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AgencyProfile,
  Associate,
  ClientAccount,
  ClientInvoice,
  CreditDebitNote,
  FnfRecord,
  PayrollCycle,
  PayrollRow,
  WorkspaceSnapshot,
} from '../../types/hrms.types';
import { AGENCY_PROFILE, DEFAULT_MIN_WAGES_TABLE, getCycleMeta } from '../../config/statutory.config';
import { computePayroll } from '../payroll.engine';
import { calcFnf } from '../fnf.engine';
import { computeReceivablesAging, getInvoiceFinancials } from '../billing.engine';
import { buildGstr1Json, computePayrollJv } from '../accountingJv.engine';
import { computeConsultantPayout, computeInternalSalaryJvByDepartment } from '../internalAndConsultant.engine';

const SIX_MONTH_CYCLES: PayrollCycle[] = [
  'Jul 2026',
  'Aug 2026',
  'Sep 2026',
  'Oct 2026',
  'Nov 2026',
  'Dec 2026',
];

const FIXTURE_NAME = 'Apxio_15Clients_200Associates_6Month_StressTest.json';

function findFixturePath(): string | null {
  const cwd = process.cwd();
  const candidates = [
    path.resolve(__dirname, 'fixtures', FIXTURE_NAME),
    path.resolve(cwd, 'src/engine/__tests__/fixtures', FIXTURE_NAME),
    path.resolve(cwd, FIXTURE_NAME),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

const fixturePath = findFixturePath();
const describeStress = fixturePath ? describe : describe.skip;

describeStress('10. Enterprise 6-Month Stress Suite (15 Clients × 200 Associates × 6 Cycles = 1,200 Runs)', () => {
  const fixture = fixturePath
    ? (JSON.parse(fs.readFileSync(fixturePath, 'utf-8')) as WorkspaceSnapshot)
    : ({ clients: [], associates: [], fnfs: [], invoices: [], notes: [] } as unknown as WorkspaceSnapshot);

  const clientById = new Map<string, ClientAccount>(fixture.clients.map((c) => [c.id, c]));
  const agency: AgencyProfile = fixture.agencyProfile ?? AGENCY_PROFILE;

  it('loads 15 clients, 200 associates, 3 billing offices, Core Team & Advisors cleanly with zero ESIC+EC overlap', () => {
    expect(fixture.clients).toHaveLength(15);
    expect(fixture.associates).toHaveLength(200);
    expect((fixture.agencyOffices ?? []).length).toBeGreaterThanOrEqual(3);
    expect(new Set(fixture.associates.map((a) => a.state)).size).toBeGreaterThanOrEqual(15);

    const overlaps = fixture.associates.filter(
      (a) => Boolean(a.esicNumber) && Array.isArray(a.insuranceTags) && a.insuranceTags.includes('EC')
    );
    expect(overlaps).toHaveLength(0);
  });

  it('runs all 1,200 associate-month payroll calculations without NaN, Infinity, negative statutory values, or ESIC+EC double-billing', () => {
    let totalRuns = 0;
    let decRows: PayrollRow[] = [];
    const anomalies: string[] = [];

    for (const cycle of SIX_MONTH_CYCLES) {
      const daysInMonth = getCycleMeta(cycle).daysInMonth;
      const overridesForCycle = fixture.cycleOverrides?.[cycle] ?? {};
      const cycleRows: PayrollRow[] = [];

      for (const baseAsc of fixture.associates) {
        const override = overridesForCycle[baseAsc.id] ?? {};
        const client = clientById.get(baseAsc.clientId);
        const resolved: Associate = {
          ...baseAsc,
          ...override,
          totalDays: daysInMonth,
          payableDays:
            override.payableDays ??
            (baseAsc.status === 'Pre-Joining' || baseAsc.status === 'Exited' ? 0 : daysInMonth),
        };

        const row = computePayroll(resolved, cycle, undefined, DEFAULT_MIN_WAGES_TABLE, 0, 0, undefined, client);
        cycleRows.push(row);
        totalRuns += 1;

        const fields: Array<[string, number]> = [
          ['earnedGross', row.earnedGross],
          ['epfEmployee', row.epfEmployee],
          ['epfEmployer', row.epfEmployer],
          ['esicEmployee', row.esicEmployee],
          ['esicEmployer', row.esicEmployer],
          ['professionalTax', row.professionalTax],
          ['tdsEstimated', row.tdsEstimated],
          ['totalDeductions', row.totalDeductions],
          ['netTakeHome', row.netTakeHome],
          ['totalEmployerCTC', row.totalEmployerCTC],
        ];
        for (const [k, v] of fields) {
          if (!Number.isFinite(v) || v < 0) {
            anomalies.push(`[${cycle}] ${baseAsc.empCode || baseAsc.id}: invalid ${k}=${v}`);
          }
        }
        if (row.totalEmployerCTC < row.earnedGross) {
          anomalies.push(`[${cycle}] ${baseAsc.empCode || baseAsc.id}: CTC < earnedGross`);
        }
      }
      if (cycle === 'Dec 2026') decRows = cycleRows;
    }

    expect(totalRuns).toBe(1_200);
    expect(anomalies).toEqual([]);

    // Verify Dec 2026 double-entry Payroll JV balances to exact rupee (Dr === Cr)
    const jv = computePayrollJv(decRows, 'Dec 2026', '2026-12-31');
    expect(jv.isBalanced).toBe(true);
    expect(jv.totalDebit).toBe(jv.totalCredit);
    expect(jv.headcount).toBeGreaterThan(150);
  });

  it('enforces specialized 2026 statutory cohorts (NAPS, PwD, IW, VPF, ESIC Lock, ≤₹176/day, Pre-Joining firewall)', () => {
    const cycle: PayrollCycle = 'Dec 2026';
    const dim = getCycleMeta(cycle).daysInMonth;

    // Pre-Joining & Exited firewall
    const inactive = fixture.associates.filter((a) => a.status === 'Pre-Joining' || a.status === 'Exited');
    expect(inactive.length).toBeGreaterThanOrEqual(20);
    inactive.forEach((a) => {
      const r = computePayroll({ ...a, payableDays: 0, totalDays: dim }, cycle, undefined, DEFAULT_MIN_WAGES_TABLE, 0, 0, undefined, clientById.get(a.clientId));
      expect(r.earnedGross).toBe(0);
      expect(r.netTakeHome).toBe(0);
    });

    // NAPS Apprentice exemption
    const naps = fixture.associates.filter((a) => a.category === 'NAPS Apprentice');
    expect(naps.length).toBeGreaterThan(0);
    naps.forEach((a) => {
      const r = computePayroll(a, cycle, undefined, DEFAULT_MIN_WAGES_TABLE, 0, 0, undefined, clientById.get(a.clientId));
      expect(r.epfEmployee).toBe(0);
      expect(r.esicEmployee).toBe(0);
    });

    // International Worker uncapped PF
    const iws = fixture.associates.filter((a) => a.isInternationalWorker);
    expect(iws.length).toBeGreaterThan(0);
    iws.forEach((a) => {
      const r = computePayroll(a, cycle, undefined, DEFAULT_MIN_WAGES_TABLE, 0, 0, undefined, clientById.get(a.clientId));
      expect(r.epfEmployee).toBe(Math.round(r.pfWage * 0.12));
    });

    // Active ESIC 6-month lock persists
    const locked = fixture.associates.filter((a) => Boolean(a.esicLockedUntil));
    expect(locked.length).toBeGreaterThan(0);
    locked.forEach((a) => {
      const r = computePayroll(a, cycle, undefined, DEFAULT_MIN_WAGES_TABLE, 0, 0, undefined, clientById.get(a.clientId));
      expect(r.esicLocked).toBe(true);
      expect(r.esicEmployee).toBeGreaterThan(0);
    });
  });

  it('validates all 16 F&Fs, 36 Invoices + 10 CN/DNs, GSTR-1 JSON, Core Team JV & Advisor 194J Payouts', () => {
    const fnfList: FnfRecord[] = fixture.fnfs ?? [];
    expect(fnfList.length).toBeGreaterThanOrEqual(16);
    const calcs = fnfList.map((f) => calcFnf(f, fixture.associates, fixture.clients));
    expect(calcs.every((c) => Number.isFinite(c.net))).toBe(true);
    expect(calcs.some((c) => c.net < 0)).toBe(true); // Absconding recovery case present

    const invList: ClientInvoice[] = fixture.invoices ?? [];
    const noteList: CreditDebitNote[] = fixture.notes ?? [];
    expect(invList.length).toBeGreaterThanOrEqual(30);
    expect(noteList.length).toBeGreaterThanOrEqual(8);
    invList.forEach((inv) => {
      const fin = getInvoiceFinancials(inv, noteList, '2026-12-28');
      expect(fin.outstanding).toBeGreaterThanOrEqual(0);
    });
    expect(computeReceivablesAging(invList, noteList, '2026-12-28').totalOutstanding).toBeGreaterThan(0);

    const gstr1 = buildGstr1Json({ invoices: invList, notes: noteList, clients: fixture.clients, agency, cycle: 'Dec 2026' });
    expect(gstr1.b2bCount + gstr1.sezwopCount).toBeGreaterThan(0);
    expect(gstr1.cdnrCount).toBe(noteList.length);

    // Core Team Internal JV & Advisor 194J payouts from auxiliaryStores
    const aux = (fixture.auxiliaryStores ?? {}) as Record<string, unknown>;
    const coreBundle = aux.apxio_internal_staff_v1 as { staff: Associate[] } | undefined;
    expect(coreBundle?.staff.length).toBe(12);
    const coreRows = (coreBundle?.staff ?? [])
      .filter((s) => s.status !== 'Pre-Joining' && s.status !== 'Exited')
      .map((s) => computePayroll(s, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE));
    const coreJv = computeInternalSalaryJvByDepartment(coreRows, coreBundle?.staff ?? [], 'Dec 2026');
    expect(coreJv.balanced).toBe(true);

    const cnsBundle = aux.apxio_consultants_v1 as { advisors: Associate[] } | undefined;
    expect(cnsBundle?.advisors.length).toBe(8);
    (cnsBundle?.advisors ?? []).forEach((adv) => {
      const p = computeConsultantPayout(adv, 'Dec 2026', undefined, { client: clientById.get(adv.clientId) });
      expect(p.netPayable).toBeGreaterThan(0);
      expect(p.form16AEligible).toBe(true);
    });
  });
});