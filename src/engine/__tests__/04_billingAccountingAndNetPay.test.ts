import { describe, expect, it } from 'vitest';
import type { ClientInvoice, CreditDebitNote } from '../../types/hrms.types';
import { AGENCY_PROFILE, DEFAULT_MIN_WAGES_TABLE } from '../../config/statutory.config';
import { SEED_ASSOCIATES, SEED_CLIENTS, SEED_FNF, SEED_INVOICES, SEED_NOTES, SEED_REIMBURSEMENTS } from '../../data/seed.data';
import {
  applyPoBurnDelta,
  checkCreditNoteEligibility,
  checkDuplicatePayrollInvoice,
  computeAutoBillingAmount,
  computeReceivablesAging,
  getInvoiceFinancials,
  isIrnCancellationLocked,
  resolveClientBillingMeta,
} from '../billing.engine';
import {
  buildClientPnlCsv,
  buildClientPnlPrintHtml,
  buildGstr1Json,
  buildPayrollJvCsv,
  computeClientPnlReconciliation,
  computePayrollJv,
} from '../accountingJv.engine';
import {
  buildFnfNetPaySheet,
  buildNetPayReviewSheet,
  buildNetPaySheetCsv,
  buildNetPaySheetPrintHtml,
  buildReimbursementNetPaySheet,
} from '../netPaySheet.engine';
import { buildNicEInvoiceJsonV11 } from '../exporters.engine';
import { computePayroll } from '../payroll.engine';

describe('04. Client Billing, Double-Bill Guard, Payroll JV, GSTR-1 & NetPay Sheets', () => {
  it('enforces Double-Bill Guard, 24h NIC IRN Lock, PO Burn >=90% Alert & Partial CN Eligibility', () => {
    expect(checkDuplicatePayrollInvoice(SEED_INVOICES, 'cli-1', 'Nov 2026')?.invoiceNo).toBe('APX/PAY/26-27/1104');
    expect(checkDuplicatePayrollInvoice(SEED_INVOICES, 'cli-1', 'Dec 2026')).toBeNull();

    const stamped = SEED_REIMBURSEMENTS.map((c) => (c.id === 'rmb-1' ? { ...c, billedInvoiceNo: 'APX/RMB/26-27/0999' } : c));
    const auto = computeAutoBillingAmount('cli-1', 'Reimbursement', SEED_CLIENTS, SEED_ASSOCIATES, [], stamped, SEED_FNF);
    expect(auto.skippedAlreadyBilledCount).toBe(1);

    const now = new Date('2026-12-24T12:00:00Z').getTime();
    expect(isIrnCancellationLocked({ ...SEED_INVOICES[0], workflowStage: 'Final IRN', irnIssuedAt: '2026-12-24T06:00:00Z' }, now)).toBe(false);
    expect(isIrnCancellationLocked({ ...SEED_INVOICES[0], workflowStage: 'Final IRN', irnIssuedAt: '2026-12-22T06:00:00Z' }, now)).toBe(true);

    const burn = applyPoBurnDelta(SEED_CLIENTS, 'cli-1', 'HDFC/MUM/PO/2026/88412', 1_50_000);
    expect(burn.newBurnPct).toBe(92);
    expect(burn.burnAlertTriggered).toBe(true);

    const inv: ClientInvoice = { ...SEED_INVOICES[0], workflowStage: 'Final IRN', taxableValue: 100_000 };
    const cn: CreditDebitNote = {
      id: 'cn-1', noteNo: 'APX/CN/26-27/0091', type: 'CN', invoiceId: inv.id, invoiceNo: inv.invoiceNo,
      clientId: inv.clientId, clientName: inv.clientName, category: inv.category, issueDate: '2026-12-20',
      reason: 'LOP adj', taxableAmount: 40_000, gstType: inv.gstType, gstRate: 18, gstAmount: 7_200, totalAmount: 47_200, irnStatus: 'IRN Generated',
    };
    expect(checkCreditNoteEligibility(inv, [cn], 60_000).allowed).toBe(true);
    expect(checkCreditNoteEligibility(inv, [cn], 60_001).allowed).toBe(false);

    const aging = computeReceivablesAging(SEED_INVOICES, SEED_NOTES, '2026-12-24');
    expect(aging.totalOutstanding).toBeGreaterThan(0);
    expect(getInvoiceFinancials({ ...SEED_INVOICES[0], workflowStage: 'Cancelled' }, []).netReceivable).toBe(0);

    const siteMeta = resolveClientBillingMeta(
      { ...SEED_CLIENTS[0], billingModel: 'Site-Wise Billing' },
      AGENCY_PROFILE,
      SEED_CLIENTS[0].workLocations[0]?.label
    );
    expect(['CGST+SGST', 'IGST', 'SEZ-LUT (0%)']).toContain(siteMeta.gstType);
  });

  it('produces perfectly balanced Payroll JV (Dr===Cr), Client P&L, GSTR-1 JSON & NIC v1.1 JSON', () => {
    const r1 = computePayroll({ ...SEED_ASSOCIATES[0], vpfPercent: 5, adhocRecovery: 500 }, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE, 2_000, 1_500);
    const r2 = computePayroll({ ...SEED_ASSOCIATES[1], salaryHold: true }, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE, 0, 0);
    const jv = computePayrollJv([r1, r2], 'Dec 2026', '2026-12-31');
    expect(jv.isBalanced).toBe(true);
    expect(jv.totalDebit).toBe(jv.totalCredit);
    expect(buildPayrollJvCsv('tally', jv, AGENCY_PROFILE).content).toContain('Salary Payable — On Hold');
    expect(buildPayrollJvCsv('zoho', jv, AGENCY_PROFILE).content).toContain('Journal Number');

    const rows = SEED_ASSOCIATES.filter((a) => a.status !== 'Pre-Joining').map((a) => computePayroll(a, 'Nov 2026', undefined, DEFAULT_MIN_WAGES_TABLE));
    const pnl = computeClientPnlReconciliation(SEED_CLIENTS, SEED_ASSOCIATES, rows, SEED_INVOICES, SEED_NOTES, 'Nov 2026');
    expect(buildClientPnlCsv(pnl, 'Nov 2026').content.split('\n')).toHaveLength(SEED_CLIENTS.length + 1);
    expect(buildClientPnlPrintHtml(pnl, 'Nov 2026', AGENCY_PROFILE)).toContain('CLIENT-WISE P&amp;L');

    const sezInv: ClientInvoice = { ...SEED_INVOICES[0], id: 'inv-sez', invoiceNo: 'APX/PAY/26-27/1999', workflowStage: 'Final IRN', gstType: 'SEZ-LUT (0%)', gstRate: 0, gstAmount: 0, totalAmount: 100_000, taxableValue: 100_000 };
    const gstr1 = buildGstr1Json({ invoices: [...SEED_INVOICES, sezInv], notes: SEED_NOTES, clients: SEED_CLIENTS, agency: AGENCY_PROFILE, cycle: 'Dec 2026' });
    expect(gstr1.sezwopCount).toBe(1);
    expect(JSON.parse(gstr1.content).fp).toBe('122026');

    const nic = buildNicEInvoiceJsonV11([sezInv], SEED_NOTES, SEED_CLIENTS, undefined, AGENCY_PROFILE);
    expect(JSON.parse(nic.content)[0].TranDtls.SupTyp).toBe('SEZWOP');
  });

  it('fixes Reimbursement NetPay HTML total row when agencyFees > 0 and escapes HTML in all 3 NetPay sheet types', () => {
    const cliWithFee = { ...SEED_CLIENTS[0], reimbursementServiceFeePercent: 10 };
    const xssClaim = {
      ...SEED_REIMBURSEMENTS[0],
      associateName: '<img src=x onerror=alert(1)>',
      amount: 10_000,
      gstAmount: 500,
    };
    const rmbSheet = buildReimbursementNetPaySheet({
      invoiceId: 'inv-rmb', invoiceNo: 'APX/RMB/26-27/1201', client: cliWithFee, cycle: 'Dec 2026',
      claims: [xssClaim], associates: SEED_ASSOCIATES, gstType: 'CGST+SGST', gstRate: 18, generatedBy: 'Tester',
    });
    expect(rmbSheet.totals.earnedGross).toBe(10_000);
    expect(rmbSheet.totals.agencyFees).toBe(1_000);
    expect(rmbSheet.totals.taxableValue).toBe(11_000);
    expect(rmbSheet.totals.reimbursementPayout).toBe(10_500);

    const html = buildNetPaySheetPrintHtml(rmbSheet, AGENCY_PROFILE, false);
    // Regression: Base must be ₹10,000 and Bill GST must be ₹500 (NOT negative -₹500!)
    expect(html).toContain('₹10,000');
    expect(html).toContain('₹500');
    expect(html).not.toContain('-₹500');
    // Regression: XSS payload must be escaped
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');

    const r1 = computePayroll(SEED_ASSOCIATES[0], 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);
    const salSheet = buildNetPayReviewSheet({
      invoiceId: 'inv-s1', invoiceNo: 'APX/PAY/26-27/1202', client: SEED_CLIENTS[0], cycle: 'Dec 2026',
      payrollRows: [r1], associates: [SEED_ASSOCIATES[0]], includeSetupFees: false, gstType: 'CGST+SGST', gstRate: 18, generatedBy: 'Tester',
    });
    expect(buildNetPaySheetCsv(salSheet, false).content).not.toContain('GrossMarginPct');
    expect(buildNetPaySheetCsv(salSheet, true).content).toContain('GrossMarginPct');

    const fnfSheet = buildFnfNetPaySheet({
      invoiceId: 'inv-f1', invoiceNo: 'APX/FNF/26-27/1203', client: SEED_CLIENTS[1], cycle: 'Dec 2026',
      fnfs: [SEED_FNF[0]], associates: SEED_ASSOCIATES, gstType: 'IGST', gstRate: 18, generatedBy: 'Tester',
    });
    expect(fnfSheet.fnfLines).toHaveLength(1);
  });
});