// ============================================================================
// Apxio HRMS — Balanced Monthly Payroll JV (Tally Prime / Zoho Books),
// Client-Wise P&L Reconciliation & GSTR-1 Portal JSON (B2B, CDNR, SEZWOP)
// 100% Pure TypeScript (Zero React imports — reusable in Node/Cloud Backend)
// ============================================================================

import type {
  AgencyProfile,
  Associate,
  ClientAccount,
  ClientInvoice,
  CreditDebitNote,
  PayrollCycle,
  PayrollRow,
} from '../types/hrms.types';
import {
  STATE_GST_CODES,
  getCycleMeta,
  getTodayIso,
  parseCycle,
} from '../config/statutory.config';
import { getInvoiceFinancials } from './billing.engine';
import { csvQuote as csvEsc, escHtml as esc } from './formatters';

// ============================================================================
// 1. BALANCED MONTHLY PAYROLL JOURNAL VOUCHER (Dr === Cr)
// ============================================================================

export interface PayrollJvLine {
  ledgerName: string;
  ledgerGroup: 'Expense' | 'Liability' | 'Asset / Recovery' | 'Adjustment';
  side: 'Dr' | 'Cr';
  amount: number;
  narration: string;
}

export interface PayrollJvSummary {
  cycle: PayrollCycle;
  voucherDate: string;
  voucherRef: string;
  headcount: number;
  lines: PayrollJvLine[];
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
}

const pushLine = (
  lines: PayrollJvLine[],
  ledgerName: string,
  ledgerGroup: PayrollJvLine['ledgerGroup'],
  side: 'Dr' | 'Cr',
  amount: number,
  narration: string
): void => {
  const rounded = Math.round(amount);
  if (rounded <= 0) return;
  lines.push({ ledgerName, ledgerGroup, side, amount: rounded, narration });
};

export const computePayrollJv = (
  payrollRows: PayrollRow[],
  cycle: PayrollCycle,
  voucherDate = getTodayIso()
): PayrollJvSummary => {
  const activeRows = payrollRows.filter((r) => r.earnedGross > 0 || r.reimbursementPayout > 0);
  const meta = getCycleMeta(cycle);
  const ymTag = meta.firstDayIso.slice(0, 7).replace('-', '');
  const lines: PayrollJvLine[] = [];

  const sumGross = activeRows.reduce((s, r) => s + r.earnedGross, 0);
  const sumReimb = activeRows.reduce((s, r) => s + r.reimbursementPayout, 0);
  const sumErEpf = activeRows.reduce((s, r) => s + r.epfEmployer, 0);
  const sumEdli = activeRows.reduce((s, r) => s + r.edliAndAdmin, 0);
  const sumErEsic = activeRows.reduce((s, r) => s + r.esicEmployer, 0);
  const sumErLwf = activeRows.reduce((s, r) => s + r.lwfEmployer, 0);
  const sumBonus = activeRows.reduce((s, r) => s + r.bonusProvision, 0);
  const sumGratuity = activeRows.reduce((s, r) => s + r.gratuityProvision, 0);
  const sumInsurance = activeRows.reduce((s, r) => s + r.insuranceCost, 0);

  const sumEeEpf = activeRows.reduce((s, r) => s + r.epfEmployee, 0);
  const sumVpf = activeRows.reduce((s, r) => s + (r.vpfEmployee ?? 0), 0);
  const sumEeEsic = activeRows.reduce((s, r) => s + r.esicEmployee, 0);
  const sumPt = activeRows.reduce((s, r) => s + r.professionalTax, 0);
  const sumEeLwf = activeRows.reduce((s, r) => s + r.lwfEmployee, 0);
  const sumTds = activeRows.reduce((s, r) => s + r.tdsEstimated, 0);
  const sumAdv = activeRows.reduce((s, r) => s + r.advanceRecovery, 0);
  const sumAdhoc = activeRows.reduce((s, r) => s + r.adhocRecovery, 0);

  const sumNetPayReleased = activeRows
    .filter((r) => !r.salaryHold)
    .reduce((s, r) => s + r.netTakeHome, 0);
  const sumNetPayHeld = activeRows
    .filter((r) => r.salaryHold)
    .reduce((s, r) => s + r.netTakeHome, 0);

  // ---- DEBITS (Expenses & Reimbursements) ----
  pushLine(lines, 'Salaries & Wages — Associates', 'Expense', 'Dr', sumGross, `Earned Gross (${activeRows.length} assoc.) • ${cycle}`);
  pushLine(lines, 'Reimbursements — With Payroll', 'Expense', 'Dr', sumReimb, `Approved tax-free expense pass-through • ${cycle}`);
  pushLine(lines, 'Employer EPF Contribution (12%)', 'Expense', 'Dr', sumErEpf, `ER EPF/EPS Expense • ${cycle}`);
  pushLine(lines, 'EPFO EDLI & Admin Charges (1%)', 'Expense', 'Dr', sumEdli, `EDLI/Admin Expense • ${cycle}`);
  pushLine(lines, 'Employer ESIC Contribution (3.25%)', 'Expense', 'Dr', sumErEsic, `ER ESIC Expense • ${cycle}`);
  pushLine(lines, 'Employer LWF Contribution', 'Expense', 'Dr', sumErLwf, `State LWF Employer Share • ${cycle}`);
  pushLine(lines, 'Statutory Bonus / Ex-Gratia Provision', 'Expense', 'Dr', sumBonus, `Monthly 8.33% Accrual • ${cycle}`);
  pushLine(lines, 'Gratuity Provision Expense', 'Expense', 'Dr', sumGratuity, `Monthly 4.81% Actuarial Accrual • ${cycle}`);
  pushLine(lines, 'Group Insurance (GMC / GPA / WC / GTL)', 'Expense', 'Dr', sumInsurance, `100% Employer Funded Insurance • ${cycle}`);

  // ---- CREDITS (Payables & Recoveries) ----
  pushLine(lines, 'Net Salary Payable (NEFT Batch)', 'Liability', 'Cr', sumNetPayReleased, `Net take-home payable (active release) • ${cycle}`);
  pushLine(lines, 'Salary Payable — On Hold', 'Liability', 'Cr', sumNetPayHeld, `Held pending BGV / Timesheet clearance • ${cycle}`);
  pushLine(lines, 'EPFO Payable — EE & VPF', 'Liability', 'Cr', sumEeEpf + sumVpf, `EE PF ${Math.round(sumEeEpf)} + VPF ${Math.round(sumVpf)}`);
  pushLine(lines, 'EPFO Payable — Employer & EDLI', 'Liability', 'Cr', sumErEpf + sumEdli, `ER PF ${Math.round(sumErEpf)} + EDLI/Admin ${Math.round(sumEdli)}`);
  pushLine(lines, 'ESIC Payable — EE & ER (4.00%)', 'Liability', 'Cr', sumEeEsic + sumErEsic, `EE ${Math.round(sumEeEsic)} + ER ${Math.round(sumErEsic)}`);
  pushLine(lines, 'Professional Tax Payable (State PT)', 'Liability', 'Cr', sumPt, `Pan-India PT liability • ${cycle}`);
  pushLine(lines, 'LWF Payable — EE & ER', 'Liability', 'Cr', sumEeLwf + sumErLwf, `State LWF combined liability • ${cycle}`);
  pushLine(lines, 'TDS Payable u/s 192 (Salaries)', 'Liability', 'Cr', sumTds, `Monthly Income Tax deduction • ${cycle}`);
  pushLine(lines, 'Staff Advances / Imprest Recovered', 'Asset / Recovery', 'Cr', sumAdv, `EMI recovery against advances • ${cycle}`);
  pushLine(lines, 'Ad-Hoc Deductions & Recoveries', 'Asset / Recovery', 'Cr', sumAdhoc, `Uniform / asset / penalty recovery • ${cycle}`);
  pushLine(lines, 'Bonus / Ex-Gratia Provision Payable', 'Liability', 'Cr', sumBonus, `Accrued bonus liability • ${cycle}`);
  pushLine(lines, 'Gratuity Provision Payable', 'Liability', 'Cr', sumGratuity, `Accrued gratuity liability • ${cycle}`);
  pushLine(lines, 'Group Insurance Payable', 'Liability', 'Cr', sumInsurance, `Insurer premium payable • ${cycle}`);

  const drRaw = lines.filter((l) => l.side === 'Dr').reduce((s, l) => s + l.amount, 0);
  const crRaw = lines.filter((l) => l.side === 'Cr').reduce((s, l) => s + l.amount, 0);
  const diff = drRaw - crRaw;

  if (diff !== 0) {
    lines.push({
      ledgerName: 'Payroll Rounding Adjustment',
      ledgerGroup: 'Adjustment',
      side: diff > 0 ? 'Cr' : 'Dr',
      amount: Math.abs(diff),
      narration: `Auto-balance rupee rounding diff (${cycle})`,
    });
  }

  const totalDebit = lines.filter((l) => l.side === 'Dr').reduce((s, l) => s + l.amount, 0);
  const totalCredit = lines.filter((l) => l.side === 'Cr').reduce((s, l) => s + l.amount, 0);

  return {
    cycle,
    voucherDate,
    voucherRef: `APX/JV/${ymTag}/PAY`,
    headcount: activeRows.length,
    lines,
    totalDebit,
    totalCredit,
    isBalanced: totalDebit === totalCredit,
  };
};


export const buildPayrollJvCsv = (
  format: 'tally' | 'zoho',
  jv: PayrollJvSummary,
  agency: AgencyProfile
): { filename: string; content: string } => {
  const safeCycle = jv.cycle.replace(/\s+/g, '_');

  if (format === 'tally') {
    const header =
      'VoucherType,VoucherNo,VoucherDate,Company,LedgerName,DrCr,DebitINR,CreditINR,Narration';
    const rows = jv.lines.map((l) =>
      [
        'Journal',
        jv.voucherRef,
        jv.voucherDate,
        csvEsc(agency.legalName),
        csvEsc(l.ledgerName),
        l.side,
        l.side === 'Dr' ? l.amount : 0,
        l.side === 'Cr' ? l.amount : 0,
        csvEsc(l.narration),
      ].join(',')
    );
    return {
      filename: `Apxio_Tally_Payroll_JV_${safeCycle}.csv`,
      content: [header, ...rows].join('\n'),
    };
  }

  const header =
    'Journal Number,Journal Date,Currency,Account Name,Description,Debit,Credit,Status,Entity';
  const rows = jv.lines.map((l) =>
    [
      jv.voucherRef,
      jv.voucherDate,
      'INR',
      csvEsc(l.ledgerName),
      csvEsc(l.narration),
      l.side === 'Dr' ? l.amount.toFixed(2) : '0.00',
      l.side === 'Cr' ? l.amount.toFixed(2) : '0.00',
      'Published',
      csvEsc(agency.legalName),
    ].join(',')
  );
  return {
    filename: `Apxio_Zoho_Payroll_JV_${safeCycle}.csv`,
    content: [header, ...rows].join('\n'),
  };
};

// ============================================================================
// 2. CLIENT-WISE P&L RECONCILIATION
// ============================================================================

export interface ClientPnlRow {
  clientId: string;
  clientName: string;
  headcount: number;
  payrollGross: number;
  employerStatutoryAndIns: number;
  employerCtc: number;
  payrollBillablePreGst: number;
  grossMarginInr: number;
  grossMarginPct: number;
  invoicedNetPreGst: number;
  billingVarianceInr: number;
}

export const computeClientPnlReconciliation = (
  clients: ClientAccount[],
  associates: Associate[],
  payrollRows: PayrollRow[],
  invoices: ClientInvoice[],
  notes: CreditDebitNote[],
  cycle: PayrollCycle
): ClientPnlRow[] => {
  const ascClientMap = new Map(associates.map((a) => [a.id, a.clientId]));

  return clients.map((cli) => {
    const cliRows = payrollRows.filter((r) => ascClientMap.get(r.associateId) === cli.id);
    const payrollGross = cliRows.reduce((s, r) => s + r.earnedGross, 0);
    const employerCtc = cliRows.reduce((s, r) => s + r.totalEmployerCTC, 0);
    const employerStatutoryAndIns = Math.max(0, employerCtc - payrollGross);
    const payrollBillablePreGst = cliRows.reduce((s, r) => s + r.billAmount, 0);
    const grossMarginInr = payrollBillablePreGst - employerCtc;
    const grossMarginPct =
      payrollBillablePreGst > 0
        ? Math.round((grossMarginInr / payrollBillablePreGst) * 1000) / 10
        : 0;

    const cliInvs = invoices.filter(
      (i) => i.clientId === cli.id && i.billingMonth === cycle && i.category === 'Payroll'
    );
    const invoicedNetPreGst = cliInvs.reduce((s, inv) => {
      const fin = getInvoiceFinancials(inv, notes);
      if (fin.workflowStage === 'Cancelled') return s;
      return s + Math.max(0, inv.taxableValue - fin.cnTaxableTotal + fin.dnTaxableTotal);
    }, 0);

    return {
      clientId: cli.id,
      clientName: cli.name,
      headcount: cliRows.length,
      payrollGross: Math.round(payrollGross),
      employerStatutoryAndIns: Math.round(employerStatutoryAndIns),
      employerCtc: Math.round(employerCtc),
      payrollBillablePreGst: Math.round(payrollBillablePreGst),
      grossMarginInr: Math.round(grossMarginInr),
      grossMarginPct,
      invoicedNetPreGst: Math.round(invoicedNetPreGst),
      billingVarianceInr: Math.round(invoicedNetPreGst - payrollBillablePreGst),
    };
  });
};

export const buildClientPnlCsv = (
  rows: ClientPnlRow[],
  cycle: PayrollCycle
): { filename: string; content: string } => {
  const header =
    'Cycle,Client,Headcount,PayrollGrossINR,EmployerStatAndInsINR,EmployerCTC_INR,BillablePreGST_INR,GrossMarginINR,GrossMarginPct,InvoicedNetPreGST_INR,BillingVarianceINR';
  const lines = rows.map((r) =>
    [
      csvEsc(cycle),
      csvEsc(r.clientName),
      r.headcount,
      r.payrollGross,
      r.employerStatutoryAndIns,
      r.employerCtc,
      r.payrollBillablePreGst,
      r.grossMarginInr,
      `${r.grossMarginPct}%`,
      r.invoicedNetPreGst,
      r.billingVarianceInr,
    ].join(',')
  );
  return {
    filename: `Apxio_Client_PnL_${cycle.replace(/\s+/g, '_')}.csv`,
    content: [header, ...lines].join('\n'),
  };
};

export const buildClientPnlPrintHtml = (
  rows: ClientPnlRow[],
  cycle: PayrollCycle,
  agency: AgencyProfile
): string => {
  const fmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const tot = rows.reduce(
    (acc, r) => ({
      hc: acc.hc + r.headcount,
      gross: acc.gross + r.payrollGross,
      er: acc.er + r.employerStatutoryAndIns,
      ctc: acc.ctc + r.employerCtc,
      bill: acc.bill + r.payrollBillablePreGst,
      margin: acc.margin + r.grossMarginInr,
      inv: acc.inv + r.invoicedNetPreGst,
      variance: acc.variance + r.billingVarianceInr,
    }),
    { hc: 0, gross: 0, er: 0, ctc: 0, bill: 0, margin: 0, inv: 0, variance: 0 }
  );
  const totMarginPct = tot.bill > 0 ? ((tot.margin / tot.bill) * 100).toFixed(1) : '0.0';

  const body = rows
    .map(
      (r) => `<tr>
        <td><strong>${esc(r.clientName)}</strong></td>
        <td class="num">${r.headcount}</td>
        <td class="num">${fmt(r.payrollGross)}</td>
        <td class="num">${fmt(r.employerStatutoryAndIns)}</td>
        <td class="num">${fmt(r.employerCtc)}</td>
        <td class="num">${fmt(r.payrollBillablePreGst)}</td>
        <td class="num" style="color:${r.grossMarginInr >= 0 ? '#059669' : '#e11d48'};font-weight:700">${fmt(r.grossMarginInr)} (${r.grossMarginPct}%)</td>
        <td class="num">${fmt(r.invoicedNetPreGst)}</td>
        <td class="num" style="color:${r.billingVarianceInr === 0 ? '#059669' : '#d97706'}">${fmt(r.billingVarianceInr)}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html><html><head><title>Client-Wise P&amp;L — ${esc(cycle)}</title>
    <style>
      @page{size:A4 landscape;margin:11mm}
      body{font-family:Inter,system-ui,sans-serif;color:#0f172a;margin:0;padding:12px;font-size:10px}
      .ribbon{height:5px;background:linear-gradient(90deg,#4f46e5,#10b981);margin-bottom:10px}
      .hdr{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #4f46e5;padding-bottom:8px;margin-bottom:12px}
      table{width:100%;border-collapse:collapse}
      th,td{border:1px solid #cbd5e1;padding:5px 7px;text-align:left}
      th{background:#f1f5f9;font-size:9px;text-transform:uppercase;color:#334155}
      .num{text-align:right;font-family:ui-monospace,monospace}
      .tot td{background:#eef2ff;font-weight:800}
      .ftr{margin-top:14px;display:flex;justify-content:space-between;font-size:9px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:6px}
      .pbar{display:flex;justify-content:flex-end;gap:8px;margin-bottom:10px} .pbtn{background:#4f46e5;color:#fff;border:0;border-radius:6px;padding:6px 14px;font-weight:700;font-size:11px;cursor:pointer} @media print{.pbar{display:none!important}}
    </style></head><body><div class="pbar"><button type="button" class="pbtn" onclick="window.print()">Print / Save PDF</button><button type="button" class="pbtn" style="background:#334155" onclick="window.close()">Close</button></div>
    <div class="ribbon"></div>
    <div class="hdr">
      <div style="display:flex;align-items:center;gap:12px">
        <img src="${origin}/brand/apxio-logo-primary.svg" alt="Apxio" style="height:34px"/>
        <div>
          <div style="font-size:14px;font-weight:900;color:#1e1b4b">CLIENT-WISE P&amp;L RECONCILIATION — ${esc(cycle.toUpperCase())}</div>
          <div style="font-size:9.5px;color:#475569">Internal Commercial Report • Revenue vs. Employer CTC vs. Net Invoiced Taxable (Excl. GST)</div>
        </div>
      </div>
      <div style="text-align:right;font-size:9.5px">
        <strong>${esc(agency.legalName)}</strong><br/>GSTIN: ${esc(agency.gstin)}
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th>Client</th><th class="num">HC</th><th class="num">Payroll Gross</th><th class="num">ER Stat + Ins</th>
          <th class="num">Employer CTC</th><th class="num">Billable Pre-GST</th><th class="num">Gross Margin</th>
          <th class="num">Invoiced Net</th><th class="num">Variance</th>
        </tr>
      </thead>
      <tbody>
        ${body}
        <tr class="tot">
          <td>TOTAL</td><td class="num">${tot.hc}</td><td class="num">${fmt(tot.gross)}</td><td class="num">${fmt(tot.er)}</td>
          <td class="num">${fmt(tot.ctc)}</td><td class="num">${fmt(tot.bill)}</td>
          <td class="num">${fmt(tot.margin)} (${totMarginPct}%)</td>
          <td class="num">${fmt(tot.inv)}</td><td class="num">${fmt(tot.variance)}</td>
        </tr>
      </tbody>
    </table>
    <div class="ftr">
      <span>Generated: ${getTodayIso()} • Confidential Internal Finance Report</span>
      <span>${esc(agency.signatoryName)} (${esc(agency.hrEmail)})</span>
    </div>
    </body></html>`;
};

// ============================================================================
// 3. GSTR-1 PORTAL JSON EXPORT (B2B, CDNR, SEZWOP)
// ============================================================================

const toGstrDate = (iso: string): string => {
  const parts = (iso || '').split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
};

const toGstrFp = (cycle: PayrollCycle): string => {
  const { monthIndex, year } = parseCycle(cycle);
  return `${String(monthIndex).padStart(2, '0')}${year}`;
};

export interface Gstr1ExportResult {
  filename: string;
  content: string;
  mimeType: string;
  b2bCount: number;
  cdnrCount: number;
  sezwopCount: number;
}

export const buildGstr1Json = (params: {
  invoices: ClientInvoice[];
  notes: CreditDebitNote[];
  clients: ClientAccount[];
  agency: AgencyProfile;
  cycle: PayrollCycle;
}): Gstr1ExportResult => {
  const { invoices, notes, clients, agency, cycle } = params;
  const cliMap = new Map(clients.map((c) => [c.id, c]));
  const fp = toGstrFp(cycle);

  const finalInvs = invoices.filter((i) => getInvoiceFinancials(i, notes).workflowStage === 'Final IRN');
  const b2bMap = new Map<string, { ctin: string; inv: Record<string, unknown>[] }>();
  const cdnrMap = new Map<string, { ctin: string; nt: Record<string, unknown>[] }>();
  const sezwopInvList: Record<string, unknown>[] = [];

  finalInvs.forEach((inv) => {
    const cli = cliMap.get(inv.clientId);
    const ctin = (cli?.gstin ?? '').trim().toUpperCase();
    const pos = STATE_GST_CODES[cli?.state ?? agency.state] ?? '27';
    const isSez = inv.gstType === 'SEZ-LUT (0%)';
    const isIntra = inv.gstType === 'CGST+SGST';
    const taxVal = Number(inv.taxableValue.toFixed(2));
    const gstAmt = Number(inv.gstAmount.toFixed(2));
    const totVal = Number(inv.totalAmount.toFixed(2));

    if (isSez) {
      sezwopInvList.push({
        inum: inv.invoiceNo,
        idt: toGstrDate(inv.issueDate),
        val: totVal,
        ctin,
        pos,
        exp_typ: 'SEZWOP',
        itms: [
          {
            num: 1,
            itm_det: {
              txval: taxVal,
              rt: 0,
              iamt: 0,
              csamt: 0,
            },
          },
        ],
      });
      return;
    }

    const bucket = b2bMap.get(ctin) ?? { ctin, inv: [] };
    bucket.inv.push({
      inum: inv.invoiceNo,
      idt: toGstrDate(inv.issueDate),
      val: totVal,
      pos,
      rchrg: 'N',
      inv_typ: 'R',
      itms: [
        {
          num: 1,
          itm_det: {
            txval: taxVal,
            rt: inv.gstRate,
            iamt: isIntra ? 0 : gstAmt,
            camt: isIntra ? Number((gstAmt / 2).toFixed(2)) : 0,
            samt: isIntra ? Number((gstAmt / 2).toFixed(2)) : 0,
            csamt: 0,
          },
        },
      ],
    });
    b2bMap.set(ctin, bucket);
  });

  notes.forEach((n) => {
    const cli = cliMap.get(n.clientId);
    const ctin = (cli?.gstin ?? '').trim().toUpperCase();
    const pos = STATE_GST_CODES[cli?.state ?? agency.state] ?? '27';
    const isSez = n.gstType === 'SEZ-LUT (0%)';
    const isIntra = n.gstType === 'CGST+SGST';
    const taxVal = Number(n.taxableAmount.toFixed(2));
    const gstAmt = Number(n.gstAmount.toFixed(2));

    const bucket = cdnrMap.get(ctin) ?? { ctin, nt: [] };
    bucket.nt.push({
      ntty: n.type === 'CN' ? 'C' : 'D',
      nt_num: n.noteNo,
      nt_dt: toGstrDate(n.issueDate),
      inum: n.invoiceNo,
      pos,
      rchrg: 'N',
      inv_typ: isSez ? 'SEWOP' : 'R',
      val: Number(n.totalAmount.toFixed(2)),
      itms: [
        {
          num: 1,
          itm_det: {
            txval: taxVal,
            rt: isSez ? 0 : n.gstRate,
            iamt: isSez ? 0 : isIntra ? 0 : gstAmt,
            camt: !isSez && isIntra ? Number((gstAmt / 2).toFixed(2)) : 0,
            samt: !isSez && isIntra ? Number((gstAmt / 2).toFixed(2)) : 0,
            csamt: 0,
          },
        },
      ],
    });
    cdnrMap.set(ctin, bucket);
  });

  const payload = {
    gstin: (agency.gstin || '').trim().toUpperCase(),
    fp,
    version: 'GST3.1.4',
    b2b: Array.from(b2bMap.values()),
    cdnr: Array.from(cdnrMap.values()),
    exp: sezwopInvList.length > 0 ? [{ exp_typ: 'WOPAY', inv: sezwopInvList }] : [],
    sezwop: sezwopInvList,
  };

  return {
    filename: `Apxio_GSTR1_${fp}_${(agency.gstin || 'GSTIN').slice(0, 6)}.json`,
    content: JSON.stringify(payload, null, 2),
    mimeType: 'application/json',
    b2bCount: finalInvs.filter((i) => i.gstType !== 'SEZ-LUT (0%)').length,
    cdnrCount: notes.length,
    sezwopCount: sezwopInvList.length,
  };
};
