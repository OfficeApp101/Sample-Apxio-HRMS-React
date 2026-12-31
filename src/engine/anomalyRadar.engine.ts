// ============================================================================
// Apxio HRMS — Pre-Lock Payroll Anomaly Radar Engine
// Detects >25% MoM net variance, duplicate bank accounts, negative net pay,
// unapproved attendance regularizations in open cycles, missing KYC, and MW breaches.
// ============================================================================

import type { Associate, PayrollCycle, PayrollRow } from '../types/hrms.types';
import type { AnomalyRadarFinding, PayrollAnomalyReport } from '../types/contracts.types';
import type { AttendanceRegularizationRequest } from '../services/attendance.store';
import { inr } from './formatters';

export const scanPayrollAnomalies = (params: {
  cycle: PayrollCycle;
  currentRows: PayrollRow[];
  previousRows?: PayrollRow[];
  associates: Associate[];
  regularizations?: AttendanceRegularizationRequest[];
  varianceThresholdPct?: number;
}): PayrollAnomalyReport => {
  const {
    cycle,
    currentRows,
    previousRows = [],
    associates,
    regularizations = [],
    varianceThresholdPct = 25,
  } = params;

  const findings: AnomalyRadarFinding[] = [];
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const prevMap = new Map(previousRows.map((r) => [r.associateId, r]));

  // 1. Duplicate bank account detection across distinct associates
  const bankOwners = new Map<string, Associate[]>();
  associates
    .filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited')
    .forEach((a) => {
      const acct = (a.bankAccountNumber ?? '').replace(/\D/g, '');
      if (acct.length >= 9) {
        const list = bankOwners.get(acct) ?? [];
        list.push(a);
        bankOwners.set(acct, list);
      }
    });

  bankOwners.forEach((owners, acct) => {
    if (owners.length > 1) {
      owners.forEach((o) => {
        findings.push({
          id: `anom-dupbank-${o.id}`,
          code: 'DUPLICATE_BANK_ACCOUNT',
          severity: 'critical',
          associateId: o.id,
          empCode: o.empCode || o.id,
          fullName: o.fullName,
          clientName: o.clientName,
          message: `Bank account ending ${acct.slice(-4)} is shared across ${owners.length} active staff (${owners.map((x) => x.empCode).join(', ')}).`,
          fixNav: 'associates',
          metricValue: `×${owners.length}`,
        });
      });
    }
  });

  // 2. Per-row payroll checks
  currentRows.forEach((row) => {
    const asc = ascMap.get(row.associateId);

    if (row.netTakeHome < 0) {
      findings.push({
        id: `anom-negnet-${row.associateId}`,
        code: 'NEGATIVE_NET_PAY',
        severity: 'critical',
        associateId: row.associateId,
        empCode: row.empCode,
        fullName: row.fullName,
        clientName: row.clientName,
        message: `Negative Net Take-Home (${inr(row.netTakeHome)}) — review deductions, advance EMI, or recoveries.`,
        fixNav: 'payroll',
        metricValue: inr(row.netTakeHome),
      });
    }

    if (row.belowMinWage) {
      findings.push({
        id: `anom-mw-${row.associateId}`,
        code: 'BELOW_MIN_WAGE',
        severity: 'warning',
        associateId: row.associateId,
        empCode: row.empCode,
        fullName: row.fullName,
        clientName: row.clientName,
        message: `Basic+DA (${inr(row.basic)}) is below ${row.state} Minimum Wage floor.`,
        fixNav: 'associates',
        metricValue: inr(row.basic),
      });
    }

    const acct = (asc?.bankAccountNumber ?? '').replace(/\D/g, '');
    if (row.netTakeHome > 0 && !row.salaryHold && (acct.length < 9 || (asc?.ifscCode ?? '').length !== 11)) {
      findings.push({
        id: `anom-kyc-${row.associateId}`,
        code: 'MISSING_KYC_FOR_NEFT',
        severity: 'critical',
        associateId: row.associateId,
        empCode: row.empCode,
        fullName: row.fullName,
        clientName: row.clientName,
        message: 'Missing 9–18 digit Bank A/C or 11-char IFSC required for Bank NEFT disbursement.',
        fixNav: 'associates',
      });
    }

    const prev = prevMap.get(row.associateId);
    if (prev && prev.netTakeHome > 0 && row.payableDays > 0) {
      const pctDelta = Math.round(((row.netTakeHome - prev.netTakeHome) / prev.netTakeHome) * 100);
      if (Math.abs(pctDelta) >= varianceThresholdPct) {
        findings.push({
          id: `anom-var-${row.associateId}`,
          code: 'VARIANCE_GT_25_PCT',
          severity: 'warning',
          associateId: row.associateId,
          empCode: row.empCode,
          fullName: row.fullName,
          clientName: row.clientName,
          message: `Net pay shifted ${pctDelta > 0 ? '+' : ''}${pctDelta}% vs previous cycle (${inr(prev.netTakeHome)} → ${inr(row.netTakeHome)}).`,
          fixNav: 'payroll',
          metricValue: `${pctDelta > 0 ? '+' : ''}${pctDelta}%`,
        });
      }
    }
  });

  // 3. Unapproved attendance regularizations in the active cycle
  regularizations
    .filter((r) => r.cycle === cycle && r.status === 'Pending')
    .forEach((r) => {
      findings.push({
        id: `anom-reg-${r.id}`,
        code: 'UNAPPROVED_REG_IN_OPEN_CYCLE',
        severity: 'warning',
        associateId: r.associateId,
        empCode: r.empCode,
        fullName: r.associateName,
        clientName: r.clientName,
        message: `Unapproved attendance regularization for ${r.dateIso} (→ ${r.requestedStatus}) pending before lock.`,
        fixNav: 'audit',
        metricValue: r.dateIso,
      });
    });

  return {
    cycle,
    scannedCount: currentRows.length,
    criticalCount: findings.filter((f) => f.severity === 'critical').length,
    warningCount: findings.filter((f) => f.severity === 'warning').length,
    findings,
  };
};