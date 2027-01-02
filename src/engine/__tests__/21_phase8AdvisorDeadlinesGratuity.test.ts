import { describe, expect, it } from 'vitest';
import type { Associate, ComplianceFiling, FnfRecord } from '../../types/hrms.types';
import { DEFAULT_MIN_WAGES_TABLE } from '../../config/statutory.config';
import { SEED_ASSOCIATES, SEED_CLIENTS } from '../../data/seed.data';
import { computePayroll } from '../payroll.engine';
import { calcFnf } from '../fnf.engine';
import { computeActiveDeadlines } from '../deadlineMonitor.engine';

describe('21. Phase 8 Upgrades (Mandatory FTE Gratuity, 3-Mode Provisioning & Global Deadline Monitor)', () => {
  it('enforces mandatory statutory FTE gratuity (>=1 yr) at exit even when gratuityApplicable flag is false', () => {
    const fteAsc: Associate = {
      ...SEED_ASSOCIATES[0],
      id: 'fte-grat-1',
      isFixedTerm: true,
      category: 'IT Contract',
      monthlyGross: 40_000,
      salaryStructure: { basic: 24_000, hra: 10_000, specialAllowance: 6_000, customComponents: [] },
    };
    const fnfRec: FnfRecord = {
      id: 'fnf-fte-1', associateId: fteAsc.id, empCode: fteAsc.empCode, fullName: fteAsc.fullName,
      clientName: fteAsc.clientName, exitReason: 'Contract Completion', lastWorkingDay: '2026-12-31',
      workedDaysInExitMonth: 31, unavailedLeaveDays: 0, leaveAutoFetched: true, noticeShortfallDays: 0,
      noticeRecoveryWaived: true, additionalRecovery: 0, additionalRecoveryReason: '',
      bonusApplicable: false, bonusAmount: 0, gratuityApplicable: false, yearsOfService: 1.5,
      pendingReimbursements: 0, fnfDueDate: '2027-01-02', earnedWagesSettled: false,
      assetCleared: true, clientNocCleared: true, idCardReturned: true, status: 'Draft',
    };
    const res = calcFnf(fnfRec, [fteAsc]);
    expect(res.statutoryGratuityEnforced).toBe(true);
    expect(res.gratuity).toBeGreaterThan(0);
  });

  it('supports 3-mode flexible gratuity provisioning in monthly payroll (monthly_ctc_bill | actuals_on_exit | agency_reserve)', () => {
    const baseAsc: Associate = {
      ...SEED_ASSOCIATES[0],
      payableDays: 31,
      billableDays: 31,
      totalDays: 31,
      includeMonthlyGratuity: false,
    };
    const rActuals = computePayroll({ ...baseAsc, gratuityProvisionMode: 'actuals_on_exit' }, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);
    const rMonthly = computePayroll({ ...baseAsc, gratuityProvisionMode: 'monthly_ctc_bill' }, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);
    const rReserve = computePayroll({ ...baseAsc, gratuityProvisionMode: 'agency_reserve' }, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);

    expect(rActuals.gratuityProvision).toBe(0);
    expect(rMonthly.gratuityProvision).toBeGreaterThan(0);
    expect(rReserve.gratuityProvision).toBe(rMonthly.gratuityProvision);
  });

  it('aggregates and prioritizes overdue statutory, F&F 2-day SLA, DPDP breach & PO expiry deadlines', () => {
    const overdueFiling = {
      id: 'f-ov', act: 'EPF Monthly ECR', jurisdiction: 'Pan-India',
      dueDate: '2026-12-15', amount: 50_000, status: 'Pending', challanRef: 'PENDING',
    } as ComplianceFiling;

    const alerts = computeActiveDeadlines({
      portal: 'agency',
      todayIso: '2027-01-02',
      compliance: [overdueFiling],
      fnfs: [],
      clients: SEED_CLIENTS,
      invoices: [],
      breachIncidents: [
        {
          id: 'br-1', title: 'Test Breach', severity: 'High', affectedCount: 5,
          discoveredAtIso: '2026-12-28T00:00:00.000Z', dpbDueAtIso: '2026-12-31T00:00:00.000Z',
          containmentSummary: 'Contained', status: 'Open', loggedBy: 'Admin',
        },
      ],
    });

    expect(alerts.length).toBeGreaterThanOrEqual(3);
    expect(alerts[0]?.severity).toBe('overdue');
    expect(alerts.some((a) => a.category === 'DPDP' && !a.snoozable)).toBe(true);
    expect(alerts.some((a) => a.id === 'dl-dpdp-milestone-2027')).toBe(true);
  });
});
