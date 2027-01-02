// ============================================================================
// Apxio HRMS — Internal Staff & Independent Consultant (60+ / 194J) Engine
// Pure TypeScript (zero React imports; safe for Cloud Phase 3 & Vitest).
// ============================================================================
import type {
  AgencyProfile,
  Associate,
  ClientAccount,
  EmploymentClass,
  PayrollCycle,
  PayrollRow,
} from '../types/hrms.types';
import { AGENCY_PROFILE, getTodayIso } from '../config/statutory.config';
import { inr } from './formatters';
export const getEmploymentClass = (
  asc?: Pick<Associate, 'employmentClass'>
): EmploymentClass => asc?.employmentClass ?? 'External Associate';
export const isExternalAssociate = (asc?: Pick<Associate, 'employmentClass'>): boolean =>
  getEmploymentClass(asc) === 'External Associate';
export const isInternalStaff = (asc?: Pick<Associate, 'employmentClass'>): boolean =>
  getEmploymentClass(asc) === 'Internal Staff';
export const isConsultant = (asc?: Pick<Associate, 'employmentClass'>): boolean =>
  getEmploymentClass(asc) === 'Consultant';
export interface ConsultantPayoutOptions {
  /** Mapped client account used to pull service fee & reimbursement fee % */
  client?: ClientAccount;
  /** Taxable & client-chargeable reimbursement amount for the cycle (INR) */
  reimbursementAmount?: number;
}
export interface ConsultantPayoutRow {
  associateId: string;
  empCode: string;
  fullName: string;
  department: string;
  panNumber: string;
  cycle: PayrollCycle;
  retainerFee: number;
  /** Taxable & chargeable reimbursement included in advisor payout and client billing */
  reimbursementAmount: number;
  gstAmount: number;
  grossInvoiceValue: number;
  tds194jRate: number;
  tds194jAmount: number;
  netPayable: number;
  /** Client-billing breakdown (same service fee & reimbursement fee rules as Associates) */
  clientServiceFee: number;
  reimbursementServiceFee: number;
  clientBillableSubtotal: number;
  clientBillableGst: number;
  clientBillableTotal: number;
  form16AEligible: true;
  bankAccountNumber: string;
  ifscCode: string;
}
/**
 * Computes monthly independent consultant payout u/s 194J.
 * Consultants are strictly exempt from EPF, EPS, EDLI, ESIC, PT, LWF, Gratuity & Bonus.
 */
export const computeConsultantPayout = (
  asc: Associate,
  cycle: PayrollCycle,
  feeOverride?: number,
  options?: ConsultantPayoutOptions
): ConsultantPayoutRow => {
  const retainerFee = Math.max(
    0,
    Math.round(feeOverride ?? asc.monthlyRetainerFee ?? asc.monthlyGross ?? 0)
  );
  const reimbursementAmount = Math.max(0, Math.round(options?.reimbursementAmount ?? 0));
  const taxableAdvisorBase = retainerFee + reimbursementAmount;
  const gstAmount = asc.consultantGstRegistered ? Math.round(taxableAdvisorBase * 0.18) : 0;
  const grossInvoiceValue = taxableAdvisorBase + gstAmount;
  const todayIso = getTodayIso();
  const hasLdc = Boolean(asc.advisorLdcCertNo && asc.advisorLdcRate !== undefined);
  const ldcExpired = Boolean(hasLdc && asc.advisorLdcValidTo && asc.advisorLdcValidTo < todayIso);
  const effectiveBaseTds =
    asc.tds194jRate !== undefined && Number.isFinite(asc.tds194jRate)
      ? Math.max(0, Math.min(30, asc.tds194jRate))
      : 10;
  // Auto-revert to standard 10% 194J rate if Lower Deduction Certificate (LDC) has expired
  const tds194jRate = ldcExpired ? 10 : effectiveBaseTds;
  // TDS u/s 194J is deducted on fee + taxable reimbursement excluding GST (per CBDT Circular 23/2017)
  const tds194jAmount = Math.round((taxableAdvisorBase * tds194jRate) / 100);
  const netPayable = Math.max(0, grossInvoiceValue - tds194jAmount);
  // Client-side billing: pull exact Associate service fee & reimbursement fee rules from ClientAccount
  const client = options?.client;
  let clientServiceFee = 0;
  let reimbursementServiceFee = 0;
  if (client && asc.clientId !== 'INTERNAL') {
    const isTransfer = asc.engagementType === 'Transfer';
    if (client.serviceFeeType === 'Fixed Fee / Associate') {
      clientServiceFee = Math.max(
        0,
        Math.round(isTransfer ? client.transferServiceFeeFixed : client.serviceFeeFixed)
      );
    } else {
      const pct = Number(isTransfer ? client.transferMarkupPercent : client.markupPercent) || 0;
      clientServiceFee = Math.max(0, Math.round((retainerFee * pct) / 100));
    }
    const reimbPct = Number(client.reimbursementServiceFeePercent) || 0;
    reimbursementServiceFee = Math.max(0, Math.round((reimbursementAmount * reimbPct) / 100));
  }
  const clientBillableSubtotal =
    retainerFee + clientServiceFee + reimbursementAmount + reimbursementServiceFee;
  const clientBillableGst = client && asc.clientId !== 'INTERNAL'
    ? Math.round(clientBillableSubtotal * 0.18)
    : 0;
  const clientBillableTotal = clientBillableSubtotal + clientBillableGst;
  return {
    associateId: asc.id,
    empCode: asc.empCode || asc.applicationRef || 'CNS',
    fullName: asc.fullName,
    department: asc.department || asc.category || 'Advisory',
    panNumber: asc.panNumber || '',
    cycle,
    retainerFee,
    reimbursementAmount,
    gstAmount,
    grossInvoiceValue,
    tds194jRate,
    tds194jAmount,
    netPayable,
    clientServiceFee,
    reimbursementServiceFee,
    clientBillableSubtotal,
    clientBillableGst,
    clientBillableTotal,
    form16AEligible: true,
    bankAccountNumber: asc.bankAccountNumber || '',
    ifscCode: asc.ifscCode || '',
  };
};
export interface InternalJvLine {
  accountCode: string;
  accountName: string;
  department: string;
  debit: number;
  credit: number;
  narration: string;
}
export interface InternalSalaryJvSummary {
  cycle: PayrollCycle;
  headcount: number;
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
  lines: InternalJvLine[];
}
/**
 * Generates a balanced department-wise Internal Staff Salary Journal Voucher (JV).
 * Excluded completely from Client Invoices & Client Portal.
 */
export const computeInternalSalaryJvByDepartment = (
  rows: readonly PayrollRow[],
  associates: readonly Associate[],
  cycle: PayrollCycle
): InternalSalaryJvSummary => {
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const deptGross = new Map<string, number>();
  const deptErStat = new Map<string, number>();
  let totalNet = 0;
  let totalEpf = 0;
  let totalEsic = 0;
  let totalPt = 0;
  let totalLwf = 0;
  let totalTds = 0;
  let totalOtherRec = 0;
  let headcount = 0;
  for (const r of rows) {
    const asc = ascMap.get(r.associateId);
    if (!asc || !isInternalStaff(asc)) continue;
    headcount += 1;
    const dept = (asc.department || 'General Admin').trim();
    const erStat =
      r.epfEmployer +
      r.edliAndAdmin +
      r.esicEmployer +
      r.lwfEmployer +
      r.insuranceCost +
      r.bonusProvision +
      r.gratuityProvision +
      (r.lwwProvision ?? 0);
    deptGross.set(dept, (deptGross.get(dept) ?? 0) + r.earnedGross + (r.leaveEncashmentAmount ?? 0));
    deptErStat.set(dept, (deptErStat.get(dept) ?? 0) + erStat);
    totalNet += Math.max(0, r.netTakeHome - r.reimbursementPayout);
    totalEpf += r.epfEmployee + (r.vpfEmployee ?? 0) + r.epfEmployer + r.edliAndAdmin;
    totalEsic += r.esicEmployee + r.esicEmployer;
    totalPt += r.professionalTax;
    totalLwf += r.lwfEmployee + r.lwfEmployer;
    totalTds += r.tdsEstimated;
    totalOtherRec += r.advanceRecovery + r.adhocRecovery;
  }
  const lines: InternalJvLine[] = [];
  deptGross.forEach((amt, dept) => {
    if (amt > 0) {
      lines.push({
        accountCode: '5010',
        accountName: `Internal Salary Expense — ${dept}`,
        department: dept,
        debit: Math.round(amt),
        credit: 0,
        narration: `Core staff gross wages (${cycle})`,
      });
    }
  });
  deptErStat.forEach((amt, dept) => {
    if (amt > 0) {
      lines.push({
        accountCode: '5020',
        accountName: `Employer Statutory & Benefits — ${dept}`,
        department: dept,
        debit: Math.round(amt),
        credit: 0,
        narration: `ER EPF/EDLI/ESIC/LWF/Ins/Prov (${cycle})`,
      });
    }
  });
  if (totalNet > 0) {
    lines.push({
      accountCode: '2110',
      accountName: 'Salary Payable (Bank NEFT)',
      department: 'ALL',
      debit: 0,
      credit: Math.round(totalNet),
      narration: `Net internal salary payable (${cycle})`,
    });
  }
  if (totalEpf > 0) {
    lines.push({ accountCode: '2210', accountName: 'EPF / VPF / EDLI Payable', department: 'ALL', debit: 0, credit: Math.round(totalEpf), narration: 'Monthly EPFO ECR remittance' });
  }
  if (totalEsic > 0) {
    lines.push({ accountCode: '2220', accountName: 'ESIC Payable', department: 'ALL', debit: 0, credit: Math.round(totalEsic), narration: 'Monthly ESIC remittance' });
  }
  if (totalPt > 0) {
    lines.push({ accountCode: '2230', accountName: 'Professional Tax (PT) Payable', department: 'ALL', debit: 0, credit: Math.round(totalPt), narration: 'State PT challan' });
  }
  if (totalLwf > 0) {
    lines.push({ accountCode: '2240', accountName: 'LWF Payable', department: 'ALL', debit: 0, credit: Math.round(totalLwf), narration: 'State LWF remittance' });
  }
  if (totalTds > 0) {
    lines.push({ accountCode: '2250', accountName: 'TDS u/s 192 (Salary) Payable', department: 'ALL', debit: 0, credit: Math.round(totalTds), narration: 'TRACES 24Q deposit' });
  }
  if (totalOtherRec > 0) {
    lines.push({ accountCode: '1310', accountName: 'Staff Advance / Recovery Clearing', department: 'ALL', debit: 0, credit: Math.round(totalOtherRec), narration: 'Advance EMI & recoveries' });
  }
  const totalDebit = lines.reduce((s, l) => s + l.debit, 0);
  const totalCredit = lines.reduce((s, l) => s + l.credit, 0);
  const diff = totalDebit - totalCredit;
  if (diff !== 0 && lines.length > 0) {
    const bankLine = lines.find((l) => l.accountCode === '2110');
    if (bankLine) bankLine.credit += diff;
  }
  const finalDebit = lines.reduce((s, l) => s + l.debit, 0);
  const finalCredit = lines.reduce((s, l) => s + l.credit, 0);
  return {
    cycle,
    headcount,
    totalDebit: finalDebit,
    totalCredit: finalCredit,
    balanced: finalDebit === finalCredit,
    lines,
  };
};
const csvCell = (v: string | number | undefined | null): string =>
  `"${String(v ?? '').replace(/"/g, '""')}"`;
export const buildInternalSalaryJvCsv = (jv: InternalSalaryJvSummary): { filename: string; content: string } => {
  const hdr = 'Cycle,AccountCode,AccountName,Department,DebitINR,CreditINR,Narration';
  const rows = jv.lines.map((l) =>
    [csvCell(jv.cycle), csvCell(l.accountCode), csvCell(l.accountName), csvCell(l.department), l.debit, l.credit, csvCell(l.narration)].join(',')
  );
  rows.push([csvCell(jv.cycle), '', csvCell('TOTAL'), '', jv.totalDebit, jv.totalCredit, csvCell(jv.balanced ? 'BALANCED' : 'CHECK')].join(','));
  return {
    filename: `Apxio_Internal_Salary_JV_${jv.cycle.replace(/\s+/g, '_')}.csv`,
    content: [hdr, ...rows].join('\n'),
  };
};
export const buildConsultantPayoutCsv = (
  payouts: readonly ConsultantPayoutRow[],
  cycle: PayrollCycle
): { filename: string; content: string } => {
  const hdr = 'Cycle,Code,ConsultantName,Department,PAN,RetainerFeeINR,ReimbursementINR,GSTINR,GrossInvoiceINR,TDS194JRatePct,TDS194JINR,NetPayableINR,ClientServiceFeeINR,ReimbServiceFeeINR,ClientBillableTotalINR,Form16A,BankAccount,IFSC';
  const rows = payouts.map((p) =>
    [
      csvCell(p.cycle), csvCell(p.empCode), csvCell(p.fullName), csvCell(p.department),
      csvCell(p.panNumber), p.retainerFee, p.reimbursementAmount, p.gstAmount, p.grossInvoiceValue,
      p.tds194jRate, p.tds194jAmount, p.netPayable, p.clientServiceFee, p.reimbursementServiceFee, p.clientBillableTotal, 'YES (Quarterly 26Q)',
      csvCell(p.bankAccountNumber), csvCell(p.ifscCode),
    ].join(',')
  );
  return {
    filename: `Apxio_Consultant_194J_Payout_${cycle.replace(/\s+/g, '_')}.csv`,
    content: [hdr, ...rows].join('\n'),
  };
};
/**
 * Generates an independent Consultancy / Retainer Agreement (suitable for 60+ advisors & specialists).
 * Strictly distinguishes contractor relationship from regular employment.
 */
export const buildConsultancyAgreementText = (
  asc: Associate,
  agency: AgencyProfile = AGENCY_PROFILE
): string => {
  const today = getTodayIso();
  const fee = asc.monthlyRetainerFee ?? asc.monthlyGross ?? 0;
  const tdsRate = asc.tds194jRate ?? 10;
  const ref = asc.empCode || asc.applicationRef || 'CNS-DRAFT';
  return [
    `CONSULTANCY & RETAINER AGREEMENT`,
    `====================================================================`,
    `Agreement Ref: APX/CNS/${ref} | Date: ${today}`,
    `Between: ${agency.legalName} ("Company")`,
    `And    : ${asc.fullName} ("Independent Consultant") | PAN: ${asc.panNumber || '—'}`,
    `--------------------------------------------------------------------`,
    `1. INDEPENDENT CONTRACTOR STATUS (NO EMPLOYMENT RELATIONSHIP)`,
    `   The Consultant is engaged strictly as an independent advisor/specialist for`,
    `   "${asc.role}" (${asc.department || 'Advisory'}). Nothing herein creates an`,
    `   employer-employee relationship, agency, or partnership. No daily biometric`,
    `   punch-in, fixed shift mandate, or exclusive employment control applies.`,
    `2. TERM & DELIVERABLES`,
    `   Effective ${asc.joiningDate} through ${asc.contractEndDate}, renewable by`,
    `   mutual written agreement.`,
    `3. RETAINER FEE, GST & TDS U/S 194J`,
    `   Monthly Retainer Fee : ${inr(fee)} (plus 18% GST if registered${asc.consultantGstin ? `, GSTIN: ${asc.consultantGstin}` : ''})`,
    `   Invoicing & Payout   : Payable against Consultant's monthly tax invoice.`,
    `   Statutory TDS        : Subject to ${tdsRate}% TDS u/s 194J of the Income-tax Act`,
    `                          (quarterly Form 16A issued; no Form 16 or Payslip).`,
    `4. STATUTORY EXCLUSIONS`,
    `   Being an independent contractor, the Consultant is not covered under EPF,`,
    `   EPS, EDLI, ESIC, PT, LWF, Gratuity, Statutory Bonus, or Leave Encashment.`,
    `5. CONFIDENTIALITY, IP & TERMINATION`,
    `   Perpetual confidentiality and DPDP Act 2023 compliance apply to all Company`,
    `   and client records. Either party may terminate on 30 days' written notice.`,
    `--------------------------------------------------------------------`,
    `For ${agency.legalName}: ${agency.signatoryName} (${agency.hrEmail})`,
    `Consultant Signature: ________________________   Date: ${today}`,
  ].join('\n');
};