// ============================================================================
// Apxio HRMS — Phase 7 Next-Level Compliance Tracking & Variance Engine
//   1. 3-Stage Challan Proof-to-Payroll Variance Reconciler (Computed -> Filed -> Paid)
//   2. State Gazette & Law-Change Impact Radar (Exact Affected Workforce Count)
//   3. Active-States-Only Statutory Filter
//   4. Challan-to-Associate Inspection Traceability CSV Exporter
// ============================================================================
import type { Associate, ComplianceFiling, IndianState, PayrollRow } from '../types/hrms.types';
import { csvEsc } from './formatters';

export type ChallanStage = 'Computed' | 'Filed' | 'Paid';

export interface ChallanVarianceRow {
  filingId: string;
  act: string;
  jurisdiction: string;
  dueDate: string;
  stage: ChallanStage;
  computedPayrollAmount: number;
  filedOrPaidAmount: number;
  varianceInr: number;
  hasVariance: boolean;
  challanRef: string;
}

export const reconcileChallansVsPayroll = (
  filings: ComplianceFiling[],
  payrollRows: PayrollRow[]
): ChallanVarianceRow[] => {
  const totals = payrollRows.reduce(
    (acc, r) => ({
      epf: acc.epf + r.epfEmployee + (r.vpfEmployee ?? 0) + r.epfEmployer + r.edliAndAdmin,
      esic: acc.esic + r.esicEmployee + r.esicEmployer,
      pt: acc.pt + r.professionalTax,
      lwf: acc.lwf + r.lwfEmployee + r.lwfEmployer,
      tds: acc.tds + r.tdsEstimated,
    }),
    { epf: 0, esic: 0, pt: 0, lwf: 0, tds: 0 }
  );

  return filings.map((f) => {
    const actLower = f.act.toLowerCase();
    const computedPayrollAmount = actLower.includes('epf') || actLower.includes('pf')
      ? totals.epf
      : actLower.includes('esic') || actLower.includes('esi')
      ? totals.esic
      : actLower.includes('pt') || actLower.includes('professional tax')
      ? totals.pt
      : actLower.includes('lwf') || actLower.includes('welfare')
      ? totals.lwf
      : actLower.includes('tds') || actLower.includes('138') || actLower.includes('24q')
      ? totals.tds
      : f.amount;

    const stage: ChallanStage = f.paymentDate
      ? 'Paid'
      : f.status === 'Filed'
      ? 'Filed'
      : 'Computed';

    const varianceInr = Math.round(f.amount - computedPayrollAmount);
    return {
      filingId: f.id,
      act: f.act,
      jurisdiction: f.jurisdiction,
      dueDate: f.dueDate,
      stage,
      computedPayrollAmount: Math.round(computedPayrollAmount),
      filedOrPaidAmount: Math.round(f.amount),
      varianceInr,
      hasVariance: Math.abs(varianceInr) > 5,
      challanRef: f.challanRef || 'PENDING',
    };
  });
};

export interface GazetteLawUpdateItem {
  id: string;
  title: string;
  effectiveDate: string;
  jurisdiction: 'Pan-India' | IndianState;
  category: 'EPF' | 'DPDP' | 'GST' | 'Income Tax' | 'Minimum Wages' | 'Labour Codes';
  summary: string;
  actionRequired: string;
}

export const STATE_GAZETTE_UPDATES_2026_2027: readonly GazetteLawUpdateItem[] = [
  {
    id: 'gaz-dpdp-2027',
    title: 'DPDP Rules 2025 Core Enforcement (72h Breach + Multilingual Notices)',
    effectiveDate: '2027-05-13',
    jurisdiction: 'Pan-India',
    category: 'DPDP',
    summary: 'Standalone Eighth Schedule notices, 1-tap withdrawal, Nominee (Sec. 14), 72h DPB breach reporting & 90-day grievance SLA.',
    actionRequired: 'Verify all active staff have acknowledged localized privacy notices.',
  },
  {
    id: 'gaz-gst-rcm-2027',
    title: 'Mandatory RCMDOM & RCMIMP e-Invoicing (Schema v1.2)',
    effectiveDate: '2027-01-01',
    jurisdiction: 'Pan-India',
    category: 'GST',
    summary: 'Self-invoices for unregistered domestic RCM & imported services require IRN (>₹5 Cr AATO) to protect ITC.',
    actionRequired: 'Use RCMDOM v1.2 / RCMIMP v1.2 export in Client Billing.',
  },
  {
    id: 'gaz-epf-25k-2026',
    title: 'EPF Wage Ceiling Revised to ₹25,000/month (EPF Scheme, 2026)',
    effectiveDate: '2026-09-17',
    jurisdiction: 'Pan-India',
    category: 'EPF',
    summary: 'Mandatory PF cap increased from ₹15,000 to ₹25,000 (₹3,000 EE / ₹2,083 EPS).',
    actionRequired: 'Check workers with Basic/Code Wages between ₹15,001 and ₹25,000.',
  },
  {
    id: 'gaz-ita-2025',
    title: 'Income-tax Act, 2025 — Tax Year & Form 130 / 131 / 138 / 140',
    effectiveDate: '2026-04-01',
    jurisdiction: 'Pan-India',
    category: 'Income Tax',
    summary: 'RPU/FVU 1.2 numeric payment codes (1001/1014/1019) and 2-year correction window.',
    actionRequired: 'Generate Form 138/140 and Form 130/131 certificates for Tax Year 2026-27.',
  },
  {
    id: 'gaz-cow-sec18',
    title: 'Code on Wages Sec. 18(3) — Strict 50% Max Wage Deduction Ceiling',
    effectiveDate: '2026-05-08',
    jurisdiction: 'Pan-India',
    category: 'Labour Codes',
    summary: 'Aggregate deductions cannot exceed 50% of wages; excess carried forward per Rule 13.',
    actionRequired: 'Review SEC18_DEDUCTION_CAP warnings in Pre-Payroll Gate.',
  },
];

export interface GazetteImpactSummary {
  update: GazetteLawUpdateItem;
  impactedHeadcount: number;
  impactNote: string;
}

export const evaluateGazetteImpact = (
  associates: Associate[],
  updates: readonly GazetteLawUpdateItem[] = STATE_GAZETTE_UPDATES_2026_2027
): GazetteImpactSummary[] => {
  const active = associates.filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited');
  return updates.map((u) => {
    const scoped =
      u.jurisdiction === 'Pan-India'
        ? active
        : active.filter((a) => a.state === u.jurisdiction);

    if (u.category === 'EPF') {
      const hit = scoped.filter(
        (a) =>
          a.category !== 'NAPS Apprentice' &&
          (a.salaryStructure.basic || a.monthlyGross * 0.5) > 15_000
      );
      return {
        update: u,
        impactedHeadcount: hit.length,
        impactNote: `${hit.length} active worker(s) above legacy ₹15k wage cap.`,
      };
    }

    return {
      update: u,
      impactedHeadcount: scoped.length,
      impactNote: `${scoped.length} active worker(s) in ${u.jurisdiction} scope.`,
    };
  });
};

export const getActiveDeploymentStates = (associates: Associate[]): Array<{ state: IndianState; count: number }> => {
  const counts = new Map<IndianState, number>();
  associates
    .filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited')
    .forEach((a) => {
      counts.set(a.state, (counts.get(a.state) ?? 0) + 1);
    });
  return Array.from(counts.entries())
    .map(([state, count]) => ({ state, count }))
    .sort((a, b) => b.count - a.count);
};

export const buildChallanAssociateTraceabilityCsv = (params: {
  cycle: string;
  challanRef: string;
  payrollRows: PayrollRow[];
  associates: Associate[];
  clientIdFilter?: string;
}): string => {
  const { cycle, challanRef, payrollRows, associates, clientIdFilter } = params;
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const header = [
    'Cycle',
    'ChallanOrTrrnRef',
    'EmpCode',
    'FullName',
    'ClientName',
    'State',
    'UAN',
    'ESIC_IP',
    'EarnedGross',
    'EPF_EE',
    'EPF_ER_Incl_EDLI',
    'ESIC_EE',
    'ESIC_ER',
    'PT',
    'LWF_Total',
    'TDS',
  ].join(',');

  const rows = payrollRows
    .filter((r) => {
      if (!clientIdFilter || clientIdFilter === 'ALL') return true;
      return ascMap.get(r.associateId)?.clientId === clientIdFilter;
    })
    .map((r) => {
      const asc = ascMap.get(r.associateId);
      return [
        csvEsc(cycle),
        csvEsc(challanRef || 'PENDING'),
        csvEsc(r.empCode),
        csvEsc(r.fullName),
        csvEsc(r.clientName),
        csvEsc(asc?.state || ''),
        csvEsc(asc?.uanNumber || ''),
        csvEsc(asc?.esicNumber || ''),
        r.earnedGross,
        r.epfEmployee + (r.vpfEmployee ?? 0),
        r.epfEmployer + r.edliAndAdmin,
        r.esicEmployee,
        r.esicEmployer,
        r.professionalTax,
        r.lwfEmployee + r.lwfEmployer,
        r.tdsEstimated,
      ].join(',');
    });

  return [header, ...rows].join('\r\n');
};
