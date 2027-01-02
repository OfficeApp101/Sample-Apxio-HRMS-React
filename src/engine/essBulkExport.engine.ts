// ============================================================================
// Apxio HRMS — Phase 6 Unified Self-Service Bulk Export Engine (ZIP / CSV)
// Shared across Associate ESS, Core Team ESS & Advisor Portal.
// Uses zero-dependency PKZIP (`zipUtils.ts`). Masks bank numbers to last 4.
// ============================================================================
import type {
  AgencyProfile,
  Associate,
  PayrollRow,
} from '../types/hrms.types';
import type {
  AdvisorInvoiceRecord,
  AdvisorReimbursementRecord,
} from '../services/consultants.store';

export interface ExportableLetterLike {
  letterKey: string;
  occurrenceNo?: number;
  version?: number;
  status: string;
  issuedText?: string;
  issuedOn?: string;
  releasedOn?: string;
}

export interface ExportableClaimLike {
  billDate: string;
  category: string;
  customCategory?: string;
  receiptRef?: string;
  amount: number;
  gstAmount?: number;
  payoutMode?: string;
  status: string;
  notes?: string;
}
import { getTodayIso } from '../config/statutory.config';
import { csvEsc } from './formatters';
import {
  buildZipBlobFromTextEntries,
  downloadBlobFile,
  type ZipTextEntry,
} from './zipUtils';

/**
 * CLRA Act 1970 / OSH&WC Code 2020 Sec. 45-47 applies strictly to contract labour
 * deployed to Principal Employers — NEVER to direct on-roll Core Team staff.
 */
export const shouldShowClraTab = (compScope: 'all' | 'associates' | 'coreTeam'): boolean =>
  compScope !== 'coreTeam';

export interface MemberPayslipZipInput {
  member: Associate;
  fyLabel: string;
  agency: AgencyProfile;
  publishedSlips: Array<{
    cycle: string;
    payroll: PayrollRow;
    payslipText: string;
  }>;
}

export const buildMemberFyPayslipZipEntries = (input: MemberPayslipZipInput): ZipTextEntry[] => {
  const { member, fyLabel, agency, publishedSlips } = input;
  const safeCode = (member.empCode || member.applicationRef || member.id).replace(/[^A-Za-z0-9_-]/g, '');
  const entries: ZipTextEntry[] = [];

  const summaryHeader = [
    'Cycle',
    'EmpCode',
    'FullName',
    'PayableDays',
    'TotalDays',
    'EarnedGross',
    'EpfEmployee',
    'EsicEmployee',
    'ProfessionalTax',
    'LwfEmployee',
    'TdsDeducted',
    'TotalDeductions',
    'ReimbursementPayout',
    'NetTakeHome',
    'BankAccountMasked',
  ].join(',');

  const summaryRows = publishedSlips.map(({ cycle, payroll }) =>
    [
      csvEsc(cycle),
      csvEsc(member.empCode || safeCode),
      csvEsc(member.fullName),
      payroll.payableDays,
      payroll.totalDays,
      payroll.earnedGross,
      payroll.epfEmployee,
      payroll.esicEmployee,
      payroll.professionalTax,
      payroll.lwfEmployee,
      payroll.tdsEstimated,
      payroll.totalDeductions,
      payroll.reimbursementPayout,
      payroll.netTakeHome,
      csvEsc(member.bankAccountLast4 ? `XXXX${member.bankAccountLast4}` : 'MASKED'),
    ].join(',')
  );

  entries.push({
    name: `00_${fyLabel.replace(/\s+/g, '_')}_Payslip_Summary.csv`,
    content: [summaryHeader, ...summaryRows].join('\r\n'),
  });

  publishedSlips.forEach(({ cycle, payslipText }) => {
    entries.push({
      name: `Payslips/${safeCode}_${cycle.replace(/\s+/g, '_')}_Payslip.txt`,
      content: payslipText,
    });
  });

  entries.push({
    name: 'README_INDEX.txt',
    content: [
      `APXIO HRMS — SELF-SERVICE PAYSLIP & TAX PACK (${fyLabel})`,
      `Employee: ${member.fullName} (${member.empCode || safeCode})`,
      `Employer: ${agency.legalName}`,
      `Generated On: ${getTodayIso()}`,
      `Published Payslips Included: ${publishedSlips.length}`,
      `Note: Only locked & published cycles are included. Bank details are masked per DPDP Act 2023.`,
    ].join('\r\n'),
  });

  return entries;
};

export const downloadMemberFyPayslipZip = (input: MemberPayslipZipInput): { filename: string; count: number } => {
  const entries = buildMemberFyPayslipZipEntries(input);
  const safeCode = (input.member.empCode || input.member.id).replace(/[^A-Za-z0-9_-]/g, '');
  const filename = `Apxio_FY_Payslip_Pack_${safeCode}_${input.fyLabel.replace(/\s+/g, '_')}.zip`;
  const blob = buildZipBlobFromTextEntries(entries);
  downloadBlobFile(filename, blob);
  return { filename, count: input.publishedSlips.length };
};

export const buildMemberLettersVaultZipEntries = (params: {
  member: Associate;
  letters: ExportableLetterLike[];
}): ZipTextEntry[] => {
  const { member, letters } = params;
  const safeCode = (member.empCode || member.applicationRef || member.id).replace(/[^A-Za-z0-9_-]/g, '');
  const entries: ZipTextEntry[] = [];

  const indexLines = [
    `APXIO HRMS — HR LETTERS & DOCUMENT ARCHIVE`,
    `Employee: ${member.fullName} (${safeCode})`,
    `Exported On: ${getTodayIso()}`,
    `Total Issued Letters: ${letters.length}`,
    '',
    ...letters.map(
      (l, idx) =>
        `${idx + 1}. ${l.letterKey} (#${l.occurrenceNo ?? 1} v${l.version ?? 1}) | Issued: ${l.issuedOn || l.releasedOn || '—'} | Status: ${l.status}`
    ),
  ];
  entries.push({ name: '00_Letters_Index.txt', content: indexLines.join('\r\n') });

  letters.forEach((l, idx) => {
    const safeKey = l.letterKey.replace(/[^A-Za-z0-9_-]/g, '_');
    const dateStamp = l.issuedOn || l.releasedOn || getTodayIso();
    entries.push({
      name: `Letters/${String(idx + 1).padStart(2, '0')}_${safeKey}_v${l.version ?? 1}.txt`,
      content: l.issuedText || `${l.letterKey} — Issued on ${dateStamp}`,
    });
  });

  return entries;
};

export const downloadMemberLettersVaultZip = (params: {
  member: Associate;
  letters: ExportableLetterLike[];
}): { filename: string; count: number } => {
  const entries = buildMemberLettersVaultZipEntries(params);
  const safeCode = (params.member.empCode || params.member.id).replace(/[^A-Za-z0-9_-]/g, '');
  const filename = `Apxio_Letters_Archive_${safeCode}_${getTodayIso()}.zip`;
  const blob = buildZipBlobFromTextEntries(entries);
  downloadBlobFile(filename, blob);
  return { filename, count: params.letters.length };
};

export const buildMemberClaimsCsv = (claims: ExportableClaimLike[]): string => {
  const header = [
    'BillDate',
    'Category',
    'ReceiptRef',
    'BaseAmount',
    'GstAmount',
    'TotalAmount',
    'PayoutMode',
    'Status',
    'Notes',
  ].join(',');
  const rows = claims.map((c) => {
    const gst = c.gstAmount ?? 0;
    return [
      csvEsc(c.billDate),
      csvEsc(c.category === 'Other' && c.customCategory ? `Other — ${c.customCategory}` : c.category),
      csvEsc(c.receiptRef || ''),
      c.amount,
      gst,
      c.amount + gst,
      csvEsc(c.payoutMode || 'Internal'),
      csvEsc(c.status),
      csvEsc(c.notes || ''),
    ].join(',');
  });
  return [header, ...rows].join('\r\n');
};

export const buildAdvisorFyTaxPackEntries = (params: {
  advisor: Associate;
  invoices: AdvisorInvoiceRecord[];
  reimbursements: AdvisorReimbursementRecord[];
  agreementText: string;
  fyLabel: string;
}): ZipTextEntry[] => {
  const { advisor, invoices, reimbursements, agreementText, fyLabel } = params;
  const invHeader = [
    'InvoiceNo',
    'Cycle',
    'InvoiceDate',
    'RetainerFee',
    'GstAmount',
    'GrossValue',
    'Tds194jRatePct',
    'Tds194jAmount',
    'NetPayable',
    'Status',
    'Form131Quarter',
    'Form131Status',
    'ApprovalCertRef',
    'UtrRef',
  ].join(',');
  const invRows = invoices.map((inv) =>
    [
      csvEsc(inv.invoiceNo),
      csvEsc(inv.cycle),
      csvEsc(inv.invoiceDate),
      inv.retainerFee,
      inv.gstAmount,
      inv.grossInvoiceValue,
      inv.tdsRate,
      inv.tdsAmount,
      inv.netPayable,
      csvEsc(inv.status),
      csvEsc(inv.form16AQuarter || ''),
      csvEsc(inv.form16AStatus || 'Pending'),
      csvEsc(inv.approvalCertRef || ''),
      csvEsc(inv.utrRef || ''),
    ].join(',')
  );

  const reimbHeader = ['ExpenseDate', 'Cycle', 'Category', 'Description', 'Amount', 'Status', 'UtrRef'].join(',');
  const reimbRows = reimbursements.map((r) =>
    [
      csvEsc(r.expenseDate),
      csvEsc(r.cycle),
      csvEsc(r.category),
      csvEsc(r.description),
      r.amount,
      csvEsc(r.status),
      csvEsc(r.utrRef || ''),
    ].join(',')
  );

  return [
    {
      name: `01_${fyLabel.replace(/\s+/g, '_')}_Advisor_Invoices_Form131.csv`,
      content: [invHeader, ...invRows].join('\r\n'),
    },
    {
      name: `02_${fyLabel.replace(/\s+/g, '_')}_Advisor_Reimbursements.csv`,
      content: [reimbHeader, ...reimbRows].join('\r\n'),
    },
    {
      name: `03_Consultancy_Agreement_${(advisor.empCode || advisor.id).replace(/[^A-Za-z0-9_-]/g, '')}.txt`,
      content: agreementText,
    },
  ];
};

export const downloadAdvisorFyTaxPackZip = (params: {
  advisor: Associate;
  invoices: AdvisorInvoiceRecord[];
  reimbursements: AdvisorReimbursementRecord[];
  agreementText: string;
  fyLabel: string;
}): { filename: string; invoiceCount: number } => {
  const entries = buildAdvisorFyTaxPackEntries(params);
  const safeCode = (params.advisor.empCode || params.advisor.id).replace(/[^A-Za-z0-9_-]/g, '');
  const filename = `Apxio_Advisor_TaxPack_${safeCode}_${params.fyLabel.replace(/\s+/g, '_')}.zip`;
  const blob = buildZipBlobFromTextEntries(entries);
  downloadBlobFile(filename, blob);
  return { filename, invoiceCount: params.invoices.length };
};
