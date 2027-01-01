// ============================================================================
// Apxio HRMS — Live Statutory Filing Calendar, CLRA Site Monitor & Zone Wages
// 100% Pure TypeScript (Zero React UI — directly reusable in Cloud Phase 3)
// ============================================================================
import type {
  Associate,
  ClientAccount,
  IndianState,
  PayrollCycle,
  PayrollRow,
} from '../types/hrms.types';
import { getCycleMeta } from '../config/statutory.config';
import { getClraStateThreshold } from '../services/ops.store';
import { readMasterRules } from '../services/masterRules.store';
export interface ChallanProofRecord {
  obligationId: string;
  cycle: PayrollCycle;
  act: string;
  jurisdiction: string;
  challanRef: string;
  paidDate: string;
  amountPaid: number;
  notes?: string;
}
export interface LiveStatutoryObligation {
  id: string;
  cycle: PayrollCycle;
  act: string;
  jurisdiction: string;
  dueDate: string;
  amount: number;
  headcount: number;
  refHint: string;
  formulaNote: string;
}
export interface ClraSiteMonitorRow {
  key: string;
  clientId: string;
  clientName: string;
  locationLabel: string;
  city: string;
  state: IndianState;
  headcount: number;
  threshold: number;
  utilizationPct: number;
  status: 'Safe' | 'Approaching' | 'License Required';
  ruleNote: string;
}
export type WageZoneTier = 'Zone I' | 'Zone II' | 'Zone III';
/** CLRA thresholds are centrally governed via Master Rules (`getClraStateThreshold`). */
/** States where statutory Minimum Wages are prominently tiered across Zone I / II / III */
export const MULTI_ZONE_STATES: IndianState[] = [
  'Maharashtra',
  'Karnataka',
  'Gujarat',
  'Tamil Nadu',
  'Telangana',
  'Uttar Pradesh',
  'Haryana',
  'West Bengal',
  'Madhya Pradesh',
  'Kerala',
];
const nextMonthDueIso = (cycle: PayrollCycle, dayOfMonth: number): string => {
  const meta = getCycleMeta(cycle);
  const baseYear = meta.year ?? 2026;
  const nextMonthIndex = meta.monthIndex === 12 ? 1 : meta.monthIndex + 1;
  const nextYear = meta.monthIndex === 12 ? baseYear + 1 : baseYear;
  const maxDays = new Date(nextYear, nextMonthIndex, 0).getDate();
  const safeDay = Math.min(maxDays, Math.max(1, dayOfMonth));
  return `${nextYear}-${String(nextMonthIndex).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
};
/**
 * Auto-computes the complete monthly statutory filing calendar from live `payrollRows`.
 */
export const computeLiveFilingCalendar = (
  payrollRows: PayrollRow[],
  cycle: PayrollCycle
): LiveStatutoryObligation[] => {
  const mRules = readMasterRules();
  const wageDueDay = Math.max(1, Math.min(28, Math.round(mRules.oshwcFlags.wagePaymentDueDayOfMonth || 7)));
  const gstRatePct = Math.max(0, Number(mRules.commercial.standardGstRate) || 18);
  const sacCode = mRules.commercial.defaultSacCode || '998513';
  const activeRows = payrollRows.filter((r) => r.payableDays > 0 || r.earnedGross > 0);
  const slug = cycle.replace(/\s+/g, '_');
  const obligations: LiveStatutoryObligation[] = [];
  // 1. Monthly Payday Compliance (Code on Wages Sec 17 — configurable due day)
  const netPayableRows = activeRows.filter((r) => !r.salaryHold && r.netTakeHome > 0);
  const totalNetPay = netPayableRows.reduce((s, r) => s + r.netTakeHome, 0);
  obligations.push({
    id: `payday::${slug}`,
    cycle,
    act: 'Monthly Salary Disbursement (Code on Wages Sec 17)',
    jurisdiction: 'Pan-India',
    dueDate: nextMonthDueIso(cycle, wageDueDay),
    amount: totalNetPay,
    headcount: netPayableRows.length,
    refHint: 'Bank Batch UTR',
    formulaNote: `Universal Day-${wageDueDay} payday SLA (excludes Salary Holds)`,
  });
  // 2. EPFO Monthly ECR (15th of Next Month)
  const epfRows = activeRows.filter((r) => r.epfEmployee > 0 || r.epfEmployer > 0);
  const totalEpf = epfRows.reduce(
    (s, r) => s + r.epfEmployee + r.epfEmployer + r.edliAndAdmin,
    0
  );
  obligations.push({
    id: `epfo::${slug}`,
    cycle,
    act: 'EPFO Monthly ECR v2.0 (EE 12% + ER 12% + EDLI 1%)',
    jurisdiction: 'Central (EPFO)',
    dueDate: nextMonthDueIso(cycle, 15),
    amount: totalEpf,
    headcount: epfRows.length,
    refHint: 'TRRN Number',
    formulaNote: 'Includes EPS 8.33%, EPF Diff 3.67% & EDLI/Admin 1%',
  });
  // 3. ESIC Monthly Contribution (15th of Next Month)
  const esicRows = activeRows.filter((r) => r.esicEmployee > 0 || r.esicEmployer > 0);
  const totalEsic = esicRows.reduce((s, r) => s + r.esicEmployee + r.esicEmployer, 0);
  obligations.push({
    id: `esic::${slug}`,
    cycle,
    act: 'ESIC Monthly Return (EE 0.75% + ER 3.25%)',
    jurisdiction: 'Central (ESIC)',
    dueDate: nextMonthDueIso(cycle, 15),
    amount: totalEsic,
    headcount: esicRows.length,
    refHint: 'ESIC CRN / Challan No.',
    formulaNote: 'Covers ≤₹21k (≤₹25k PwD) + active 6-month contribution locks',
  });
  // 4. Income Tax TDS u/s 192 / Form 24Q (7th of Next Month)
  const tdsRows = activeRows.filter((r) => r.tdsEstimated > 0);
  const totalTds = tdsRows.reduce((s, r) => s + r.tdsEstimated, 0);
  obligations.push({
    id: `tds24q::${slug}`,
    cycle,
    act: 'Income Tax TDS — Section 192 (Form 24Q)',
    jurisdiction: 'Central (TRACES)',
    dueDate: nextMonthDueIso(cycle, 7),
    amount: totalTds,
    headcount: tdsRows.length,
    refHint: 'Challan 281 CIN / BSR',
    formulaNote: 'FY 2026-27 u/s 115BAC monthly salary TDS deposit',
  });
  // 5. State-Wise Professional Tax (Auto-grouped for every state with PT > 0)
  const ptByState = new Map<IndianState, { amount: number; count: number }>();
  activeRows.forEach((r) => {
    if (r.professionalTax <= 0) return;
    const prev = ptByState.get(r.state) ?? { amount: 0, count: 0 };
    ptByState.set(r.state, { amount: prev.amount + r.professionalTax, count: prev.count + 1 });
  });
  ptByState.forEach((val, st) => {
    const dueDay = st === 'Maharashtra' ? 30 : st === 'Karnataka' ? 20 : 15;
    obligations.push({
      id: `pt_${st.replace(/\s+/g, '')}::${slug}`,
      cycle,
      act: st === 'Maharashtra' ? 'Professional Tax (MH PTRC Form IIIB)' : `State Professional Tax (${st})`,
      jurisdiction: st,
      dueDate: nextMonthDueIso(cycle, dueDay),
      amount: val.amount,
      headcount: val.count,
      refHint: 'PT Challan / GRN',
      formulaNote: `${val.count} liable associate(s) in ${st}`,
    });
  });
  // 6. State-Wise Labour Welfare Fund (Auto-grouped for states with LWF > 0 in this cycle)
  const lwfByState = new Map<IndianState, { amount: number; count: number }>();
  activeRows.forEach((r) => {
    const sum = r.lwfEmployee + r.lwfEmployer;
    if (sum <= 0) return;
    const prev = lwfByState.get(r.state) ?? { amount: 0, count: 0 };
    lwfByState.set(r.state, { amount: prev.amount + sum, count: prev.count + 1 });
  });
  lwfByState.forEach((val, st) => {
    const dueDay = st === 'Kerala' ? 5 : 15;
    obligations.push({
      id: `lwf_${st.replace(/\s+/g, '')}::${slug}`,
      cycle,
      act: `Labour Welfare Fund — Form A-1 (${st})`,
      jurisdiction: st,
      dueDate: nextMonthDueIso(cycle, dueDay),
      amount: Number(val.amount.toFixed(2)),
      headcount: val.count,
      refHint: 'LWF Receipt / CIN',
      formulaNote: `Combined EE + ER share for ${val.count} eligible associate(s)`,
    });
  });
  // 7. GST GSTR-1 (11th) & GSTR-3B (20th) Staffing Billing Returns
  const estBillableTaxable = activeRows.reduce((s, r) => s + r.billAmount, 0);
  const estGst18 = Math.round((estBillableTaxable * gstRatePct) / 100);
  obligations.push({
    id: `gstr1::${slug}`,
    cycle,
    act: `GST GSTR-1 Outward Manpower Supplies (SAC ${sacCode})`,
    jurisdiction: 'CBIC GST Portal',
    dueDate: nextMonthDueIso(cycle, 11),
    amount: estGst18,
    headcount: activeRows.length,
    refHint: 'GSTR-1 ARN',
    formulaNote: `Est. ${gstRatePct}% GST output on cycle billable value (excl. SEZ 0% LUT)`,
  });
  obligations.push({
    id: `gstr3b::${slug}`,
    cycle,
    act: 'GST GSTR-3B Monthly Tax Payment & ITC Offset',
    jurisdiction: 'CBIC GST Portal',
    dueDate: nextMonthDueIso(cycle, 20),
    amount: estGst18,
    headcount: activeRows.length,
    refHint: 'GSTR-3B ARN / PMT-06',
    formulaNote: 'Net GST payable after eligible Reimbursement GSTR-2B ITC',
  });
  return obligations.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
};
/**
 * Live CLRA / OSH Site Headcount Monitor per Client Work Location.
 */
export const computeClraSiteMonitor = (
  clients: ClientAccount[],
  associates: Associate[]
): ClraSiteMonitorRow[] => {
  const activeDeployed = associates.filter(
    (a) => a.status !== 'Pre-Joining' && a.status !== 'Exited'
  );
  const rows: ClraSiteMonitorRow[] = [];
  clients.forEach((cli) => {
    cli.workLocations.forEach((loc) => {
      const headcount = activeDeployed.filter(
        (a) => a.clientId === cli.id && a.location === loc.label
      ).length;
      const threshold = getClraStateThreshold(loc.state);
      const utilizationPct = Math.round((headcount / threshold) * 100);
      const status: ClraSiteMonitorRow['status'] =
        headcount >= threshold
          ? 'License Required'
          : headcount >= Math.ceil(threshold * 0.75)
          ? 'Approaching'
          : 'Safe';
      rows.push({
        key: `${cli.id}::${loc.id}`,
        clientId: cli.id,
        clientName: cli.name,
        locationLabel: loc.label,
        city: loc.city,
        state: loc.state,
        headcount,
        threshold,
        utilizationPct,
        status,
        ruleNote:
          threshold === 50
            ? `${loc.state} OSH / Amended CLRA (50+ Contract Workers)`
            : `Central CLRA Act Sec 1(4) (20+ Contract Workers)`,
      });
    });
  });
  return rows.sort((a, b) => b.utilizationPct - a.utilizationPct || b.headcount - a.headcount);
};
/** Computes Zone I / II / III Minimum Wage floor from the Zone I base table */
export const getZonedMinWage = (
  zone1Wage: number,
  zone: WageZoneTier,
  zone2Pct = 93,
  zone3Pct = 86
): number => {
  if (zone === 'Zone I') return Math.round(zone1Wage);
  if (zone === 'Zone II') return Math.round((zone1Wage * zone2Pct) / 100);
  return Math.round((zone1Wage * zone3Pct) / 100);
};
