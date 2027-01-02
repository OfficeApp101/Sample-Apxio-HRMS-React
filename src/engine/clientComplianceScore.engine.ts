// ============================================================================
// Apxio HRMS — Principal-Employer Immutable Compliance Health Score (0-100)
// Gives Clients an executive statutory confidence score across 4 buckets:
//   1. Payroll Cycle Governance (25 pts)
//   2. Statutory Challan Remittance (35 pts)
//   3. Workforce KYC & UAN Readiness (25 pts)
//   4. CLRA / Site Licence Standing (15 pts)
// ============================================================================
import type { Associate, ComplianceFiling } from '../types/hrms.types';
import type { ClraSiteMonitorRow } from './compliance.engine';

export interface ComplianceScoreBucket {
  label: string;
  earned: number;
  max: number;
  detail: string;
}

export interface ClientComplianceHealthScore {
  score: number;
  grade: 'Audit Ready' | 'Attention Needed' | 'At Risk';
  buckets: ComplianceScoreBucket[];
}

export const computeClientComplianceHealthScore = (params: {
  isCycleLocked: boolean;
  cycleFilings: ComplianceFiling[];
  resolvedAssociates: Associate[];
  clraSites: ClraSiteMonitorRow[];
}): ClientComplianceHealthScore => {
  const { isCycleLocked, cycleFilings, resolvedAssociates, clraSites } = params;

  // 1. Payroll Lock Status (25 pts)
  const lockPts = isCycleLocked ? 25 : 10;

  // 2. Statutory Challans Filed / Remitted (35 pts)
  const totalFilings = cycleFilings.length;
  const settledFilings = cycleFilings.filter(
    (f) => f.status === 'Filed' || Boolean(f.paymentDate)
  ).length;
  const challanPts = totalFilings === 0 ? 35 : Math.round((settledFilings / totalFilings) * 35);

  // 3. Workforce KYC / UAN / Bank Readiness (25 pts)
  // Supports masked Client Portal payloads where only bankAccountLast4 is exposed
  const activeStaff = resolvedAssociates.filter(
    (a) => a.status !== 'Pre-Joining' && a.status !== 'Exited'
  );
  const kycReadyCount = activeStaff.filter((a) => {
    const hasBank =
      (a.bankAccountNumber ?? '').replace(/\D/g, '').length >= 9 ||
      (a.bankAccountLast4 ?? '').replace(/\D/g, '').length === 4;
    const hasUan =
      a.category === 'NAPS Apprentice' || (a.uanNumber ?? '').replace(/\D/g, '').length === 12;
    return hasBank && hasUan;
  }).length;
  const kycPts =
    activeStaff.length === 0 ? 25 : Math.round((kycReadyCount / activeStaff.length) * 25);

  // 4. CLRA Licence Standing (15 pts)
  const breachedClra = clraSites.filter((s) => s.status === 'License Required').length;
  const clraPts =
    clraSites.length === 0
      ? 15
      : Math.max(0, Math.round(((clraSites.length - breachedClra) / clraSites.length) * 15));

  const score = Math.min(100, lockPts + challanPts + kycPts + clraPts);
  const grade: ClientComplianceHealthScore['grade'] =
    score >= 85 ? 'Audit Ready' : score >= 65 ? 'Attention Needed' : 'At Risk';

  return {
    score,
    grade,
    buckets: [
      {
        label: 'Payroll Lock',
        earned: lockPts,
        max: 25,
        detail: isCycleLocked ? 'Locked & Frozen' : 'Cycle Open',
      },
      {
        label: 'Statutory Challans',
        earned: challanPts,
        max: 35,
        detail: `${settledFilings}/${totalFilings || 0} Filed`,
      },
      {
        label: 'UAN & Bank KYC',
        earned: kycPts,
        max: 25,
        detail: `${kycReadyCount}/${activeStaff.length} Verified`,
      },
      {
        label: 'CLRA Licences',
        earned: clraPts,
        max: 15,
        detail: breachedClra === 0 ? 'All Clear' : `${breachedClra} Licence Req.`,
      },
    ],
  };
};
