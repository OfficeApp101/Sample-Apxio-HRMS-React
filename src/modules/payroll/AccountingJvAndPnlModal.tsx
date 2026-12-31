import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Printer,
  TrendingUp,
} from 'lucide-react';
import {
  buildClientPnlCsv,
  buildClientPnlPrintHtml,
  buildPayrollJvCsv,
  computeClientPnlReconciliation,
  computePayrollJv,
} from '../../engine/accountingJv.engine';
import type { Associate, PayrollRow } from '../../types/hrms.types';
import { downloadFile, inr } from '../../engine/formatters';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';

export const AccountingJvAndPnlModal: React.FC<{
  dark: boolean;
  onClose: () => void;
  membersOverride?: Associate[];
  payrollRowsOverride?: PayrollRow[];
  isInternal?: boolean;
}> = ({ dark, onClose, membersOverride, payrollRowsOverride, isInternal = false }) => {
  const {
    activeCycle,
    clients,
    associates: wsAssociates,
    payrollRows: wsPayrollRows,
    invoices,
    notes,
    agencyProfile,
    activeUser,
    effectivePermissions,
    logAudit,
    toast,
  } = useWorkspace();
  const associates = membersOverride ?? wsAssociates;
  const payrollRows = payrollRowsOverride ?? wsPayrollRows;
  const { bdr, muted } = getThemeClasses(dark);

  const [tab, setTab] = useState<'jv' | 'pnl'>('jv');
  const canSeeMargins = !isInternal && effectivePermissions.viewCommercialMargins;

  const jv = useMemo(
    () => computePayrollJv(payrollRows, activeCycle),
    [payrollRows, activeCycle]
  );

  const pnlRows = useMemo(
    () =>
      computeClientPnlReconciliation(
        clients,
        associates,
        payrollRows,
        invoices,
        notes,
        activeCycle
      ),
    [clients, associates, payrollRows, invoices, notes, activeCycle]
  );

  const pnlTotals = useMemo(
    () =>
      pnlRows.reduce(
        (acc, r) => ({
          ctc: acc.ctc + r.employerCtc,
          bill: acc.bill + r.payrollBillablePreGst,
          margin: acc.margin + r.grossMarginInr,
          invoiced: acc.invoiced + r.invoicedNetPreGst,
        }),
        { ctc: 0, bill: 0, margin: 0, invoiced: 0 }
      ),
    [pnlRows]
  );

  const exportJv = (format: 'tally' | 'zoho'): void => {
    const res = buildPayrollJvCsv(format, jv, agencyProfile);
    downloadFile(res.filename, res.content, 'text/csv');
    logAudit(activeUser.fullName, `Exported ${format.toUpperCase()} Payroll JV (${activeCycle})`);
    toast(
      `${format === 'tally' ? 'Tally Prime' : 'Zoho Books'} JV Exported`,
      `${res.filename} — Balanced ${inr(jv.totalDebit)} Dr / Cr.`
    );
  };

  return (
    <Modal
      title={`Monthly Payroll JV & Client-Wise P&L — ${activeCycle}`}
      subtitle={`${jv.voucherRef} • ${jv.headcount} active payroll associate(s) • Exact Debit / Credit balance verification`}
      onClose={onClose}
      dark={dark}
      maxW="max-w-5xl"
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('jv')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-bold cursor-pointer ${
                tab === 'jv' ? 'bg-indigo-600 text-white shadow' : `border ${bdr} ${muted}`
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Balanced Payroll JV
            </button>
            {canSeeMargins && (
              <button
                type="button"
                onClick={() => setTab('pnl')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-bold cursor-pointer ${
                  tab === 'pnl' ? 'bg-emerald-600 text-white shadow' : `border ${bdr} ${muted}`
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" /> Client-Wise P&amp;L ({pnlRows.length})
              </button>
            )}
          </div>

          {tab === 'jv' ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={jv.lines.length === 0}
                onClick={() => exportJv('tally')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Tally Prime JV (.csv)
              </button>
              <button
                type="button"
                disabled={jv.lines.length === 0}
                onClick={() => exportJv('zoho')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Zoho Books JV (.csv)
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pnlRows.length === 0}
                onClick={() => {
                  const res = buildClientPnlCsv(pnlRows, activeCycle);
                  downloadFile(res.filename, res.content, 'text/csv');
                  logAudit(activeUser.fullName, `Exported Client P&L CSV (${activeCycle})`);
                  toast('Client P&L Exported', `Downloaded ${res.filename}.`);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold cursor-pointer disabled:opacity-40 ${bdr}`}
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" /> Export P&amp;L (.csv)
              </button>
              <button
                type="button"
                disabled={pnlRows.length === 0}
                onClick={() => {
                  const html = buildClientPnlPrintHtml(pnlRows, activeCycle, agencyProfile);
                  const win = window.open('', '_blank', 'width=1160,height=760');
                  if (!win) return;
                  win.document.write(html);
                  win.document.close();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 disabled:opacity-40 px-3.5 py-1.5 font-bold text-white shadow cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Official PDF
              </button>
            </div>
          )}
        </div>

        {tab === 'jv' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono">
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <span className={`block font-sans text-[10px] ${muted}`}>Total Debits (Expenses)</span>
                <strong className="text-base text-cyan-400">{inr(jv.totalDebit)}</strong>
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <span className={`block font-sans text-[10px] ${muted}`}>Total Credits (Payables &amp; Rec.)</span>
                <strong className="text-base text-indigo-400">{inr(jv.totalCredit)}</strong>
              </div>
              <div className={`rounded-xl border p-3 flex items-center justify-between ${jv.isBalanced ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-rose-500/40 bg-rose-500/10'}`}>
                <div>
                  <span className={`block font-sans text-[10px] ${muted}`}>Double-Entry Parity</span>
                  <strong className={`text-sm ${jv.isBalanced ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {jv.isBalanced ? 'BALANCED (₹0 Diff)' : `DIFF ${inr(jv.totalDebit - jv.totalCredit)}`}
                  </strong>
                </div>
                {jv.isBalanced && <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />}
              </div>
            </div>

            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              <div className="max-h-[46vh] overflow-auto">
                <table className="w-full text-left text-[11px] font-mono">
                  <thead className={`sticky top-0 border-b font-sans ${bdr} ${dark ? 'bg-slate-900' : 'bg-slate-100'} ${muted}`}>
                    <tr>
                      <th className="px-3.5 py-2.5">Ledger / Account Head</th>
                      <th className="px-2 py-2.5">Group</th>
                      <th className="px-2 py-2.5 text-right">Debit (₹)</th>
                      <th className="px-2 py-2.5 text-right">Credit (₹)</th>
                      <th className="px-3.5 py-2.5">Narration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40">
                    {jv.lines.length === 0 ? (
                      <tr>
                        <td colSpan={5} className={`px-4 py-8 text-center font-sans ${muted}`}>
                          No payroll earnings found for {activeCycle}.
                        </td>
                      </tr>
                    ) : (
                      jv.lines.map((l, idx) => (
                        <tr key={`${l.ledgerName}-${idx}`}>
                          <td className="px-3.5 py-2 font-sans font-bold">{l.ledgerName}</td>
                          <td className="px-2 py-2 font-sans text-[10px]">{l.ledgerGroup}</td>
                          <td className="px-2 py-2 text-right font-bold text-cyan-300">
                            {l.side === 'Dr' ? inr(l.amount) : '—'}
                          </td>
                          <td className="px-2 py-2 text-right font-bold text-indigo-300">
                            {l.side === 'Cr' ? inr(l.amount) : '—'}
                          </td>
                          <td className={`px-3.5 py-2 font-sans text-[10px] ${muted}`}>{l.narration}</td>
                        </tr>
                      ))
                    )}
                    {jv.lines.length > 0 && (
                      <tr className={dark ? 'bg-indigo-500/10 font-extrabold' : 'bg-indigo-50 font-extrabold'}>
                        <td colSpan={2} className="px-3.5 py-2 font-sans">JOURNAL TOTAL</td>
                        <td className="px-2 py-2 text-right text-cyan-300">{inr(jv.totalDebit)}</td>
                        <td className="px-2 py-2 text-right text-indigo-300">{inr(jv.totalCredit)}</td>
                        <td className="px-3.5 py-2 font-sans text-emerald-400">
                          {jv.isBalanced ? 'Exact Dr = Cr Match' : 'Check Variance'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <span className={`block font-sans text-[10px] ${muted}`}>Total Employer CTC</span>
                <strong className="text-base">{inr(pnlTotals.ctc)}</strong>
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <span className={`block font-sans text-[10px] ${muted}`}>Billable Revenue (Pre-GST)</span>
                <strong className="text-base text-cyan-400">{inr(pnlTotals.bill)}</strong>
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <span className={`block font-sans text-[10px] ${muted}`}>Gross Margin</span>
                <strong className={`text-base ${pnlTotals.margin >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {inr(pnlTotals.margin)} ({pnlTotals.bill > 0 ? ((pnlTotals.margin / pnlTotals.bill) * 100).toFixed(1) : '0.0'}%)
                </strong>
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <span className={`block font-sans text-[10px] ${muted}`}>Invoiced Net (Excl. GST)</span>
                <strong className="text-base text-indigo-400">{inr(pnlTotals.invoiced)}</strong>
              </div>
            </div>

            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              <div className="max-h-[46vh] overflow-auto">
                <table className="w-full text-left text-[11px] font-mono">
                  <thead className={`sticky top-0 border-b font-sans ${bdr} ${dark ? 'bg-slate-900' : 'bg-slate-100'} ${muted}`}>
                    <tr>
                      <th className="px-3.5 py-2.5">Client</th>
                      <th className="px-2 py-2.5 text-right">HC</th>
                      <th className="px-2 py-2.5 text-right">Gross</th>
                      <th className="px-2 py-2.5 text-right">ER Stat+Ins</th>
                      <th className="px-2 py-2.5 text-right">CTC</th>
                      <th className="px-2 py-2.5 text-right">Billable</th>
                      <th className="px-2 py-2.5 text-right">Margin</th>
                      <th className="px-2 py-2.5 text-right">Invoiced Net</th>
                      <th className="px-3.5 py-2.5 text-right">Variance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40">
                    {pnlRows.map((r) => (
                      <tr key={r.clientId}>
                        <td className="px-3.5 py-2 font-sans font-bold">{r.clientName}</td>
                        <td className="px-2 py-2 text-right">{r.headcount}</td>
                        <td className="px-2 py-2 text-right">{inr(r.payrollGross)}</td>
                        <td className="px-2 py-2 text-right">{inr(r.employerStatutoryAndIns)}</td>
                        <td className="px-2 py-2 text-right font-bold">{inr(r.employerCtc)}</td>
                        <td className="px-2 py-2 text-right text-cyan-300">{inr(r.payrollBillablePreGst)}</td>
                        <td className={`px-2 py-2 text-right font-bold ${r.grossMarginInr >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {inr(r.grossMarginInr)} ({r.grossMarginPct}%)
                        </td>
                        <td className="px-2 py-2 text-right text-indigo-300">{inr(r.invoicedNetPreGst)}</td>
                        <td className={`px-3.5 py-2 text-right font-bold ${r.billingVarianceInr === 0 ? 'text-emerald-400' : 'text-amber-300'}`}>
                          {inr(r.billingVarianceInr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
