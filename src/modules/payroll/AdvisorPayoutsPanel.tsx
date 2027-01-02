// ============================================================================
// Apxio HRMS — Advisor Retainers (194J) Payout Ledger Panel (Phase F4)
// Company: Apxio PeopleTech Pvt Ltd
// Extracted from PayrollEngineView.tsx for modular payout scope separation.
// ============================================================================
import React from 'react';
import { Download, Trash2 } from 'lucide-react';
import type { PayrollCycle, UserAccount } from '../../types/hrms.types';
import { getTodayIso } from '../../config/statutory.config';
import { canApproveEntity } from '../../config/rbac.config';
import { downloadFile, inr } from '../../engine/formatters';
import {
  buildConsultantPayoutCsv,
  type ConsultantPayoutRow,
} from '../../engine/internalAndConsultant.engine';
import { useConsultants, type AdvisorInvoiceRecord } from '../../services/consultants.store';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { KpiCard } from '../../components/ui/KpiCard';
import { StatusPill } from '../../components/ui/StatusPill';
export interface AdvisorPayoutsPanelProps {
  dark: boolean;
  activeCycle: PayrollCycle;
  activeUser: UserAccount;
  advisorPayoutPreviews: ConsultantPayoutRow[];
  headerSlot: React.ReactNode;
  onToast: (title: string, desc: string, tone?: 'success' | 'warning') => void;
}
export const AdvisorPayoutsPanel: React.FC<AdvisorPayoutsPanelProps> = ({
  dark,
  activeCycle,
  activeUser,
  advisorPayoutPreviews,
  headerSlot,
  onToast,
}) => {
  const { invoices: advisorInvoices, updateBundle: updateConsultants } = useConsultants();
  const { card, bdr, muted } = getThemeClasses(dark);
  const canApproveAdv = canApproveEntity(activeUser, 'advisor');
  const isSa = activeUser.role === 'Super Admin';
  const totRet = advisorPayoutPreviews.reduce((s, p) => s + p.retainerFee, 0);
  const totTds = advisorPayoutPreviews.reduce((s, p) => s + p.tds194jAmount, 0);
  const totNet = advisorPayoutPreviews.reduce((s, p) => s + p.netPayable, 0);
  // Detect duplicate non-Rejected invoices for the same advisor in activeCycle
  const cycleNonRej = advisorInvoices.filter((i) => i.cycle === activeCycle && i.status !== 'Rejected');
  const seenAdv = new Set<string>();
  const dupInvIds = new Set<string>();
  const statusRank: Record<AdvisorInvoiceRecord['status'], number> = { Paid: 4, Approved: 3, Submitted: 2, 'Revision Requested': 1, Rejected: 0 };
  const sortedCycle = [...cycleNonRej].sort(
    (a, b) => (statusRank[b.status] ?? 0) - (statusRank[a.status] ?? 0)
  );
  for (const inv of sortedCycle) {
    if (seenAdv.has(inv.advisorId)) dupInvIds.add(inv.id);
    else seenAdv.add(inv.advisorId);
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Payroll &amp; Payouts — Advisor Retainers (194J)</h1>
          <p className={`text-xs ${muted}`}>
            Isolated independent consultant payouts for {activeCycle} — TDS u/s 194J &amp; Form 16A (zero EPF/ESIC/Client Billing leak).
          </p>
        </div>
        {headerSlot}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard label="Monthly Retainer Pool" value={inr(totRet)} sub={`${advisorPayoutPreviews.length} active advisor(s)`} cardCls={card} mutedCls={muted} />
        <KpiCard label="TDS u/s 194J" value={inr(totTds)} sub="Quarterly 26Q / Form 16A" accent="text-amber-400" cardCls={card} mutedCls={muted} />
        <KpiCard label="Net Advisor Payout" value={inr(totNet)} sub="Post-TDS bank NEFT payable" accent="text-emerald-400" cardCls={card} mutedCls={muted} />
      </div>
      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
          <span className="text-xs font-extrabold text-cyan-400">Advisor Retainer &amp; Invoice Payout Ledger ({activeCycle})</span>
          <div className="flex flex-wrap items-center gap-2">
            {dupInvIds.size > 0 && (canApproveAdv || isSa) && (
              <button
                type="button"
                onClick={() => {
                  updateConsultants((prev) => ({
                    ...prev,
                    invoices: prev.invoices.filter((x) => !dupInvIds.has(x.id)),
                  }));
                  onToast(
                    'Duplicate Invoices Cleaned',
                    `Removed ${dupInvIds.size} duplicate invoice(s) for ${activeCycle} (kept 1 active invoice per advisor).`
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clean {dupInvIds.size} Duplicate{dupInvIds.size === 1 ? '' : 's'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const csv = buildConsultantPayoutCsv(advisorPayoutPreviews, activeCycle);
                downloadFile(csv.filename, csv.content, 'text/csv;charset=utf-8;');
                onToast('Advisor Payout CSV Exported', `${advisorPayoutPreviews.length} advisor row(s) downloaded.`);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export 194J Payout CSV
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className={`border-b ${bdr} ${muted}`}>
              <tr>
                <th className="px-4 py-3">Advisor &amp; ID</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Retainer</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">GST</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">TDS 194J</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Net Payable</th>
                <th className="px-4 py-3 text-right">Submitted Invoices ({activeCycle})</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'} font-mono`}>
              {advisorPayoutPreviews.length === 0 ? (
                <tr>
                  <td colSpan={6} className={`px-4 py-8 text-center font-sans ${muted}`}>
                    No active advisors registered yet. Add consultants under Workforce &amp; Clients → Advisors.
                  </td>
                </tr>
              ) : (
                advisorPayoutPreviews.map((p) => {
                  const invs = advisorInvoices.filter(
                    (i) => i.advisorId === p.associateId && i.cycle === activeCycle && !dupInvIds.has(i.id)
                  );
                  return (
                    <tr key={p.associateId} className="align-top">
                      <td className="px-4 py-3 font-sans">
                        <div className="font-bold">{p.fullName}</div>
                        <div className={`font-mono text-[10px] ${muted}`}>{p.empCode} • {p.department}</div>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">{inr(p.retainerFee)}</td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">{inr(p.gstAmount)}</td>
                      <td className="px-3 py-3 text-right whitespace-nowrap text-amber-400">-{inr(p.tds194jAmount)}</td>
                      <td className="px-3 py-3 text-right whitespace-nowrap font-extrabold text-emerald-400">{inr(p.netPayable)}</td>
                      <td className="px-4 py-3 text-right font-sans">
                        {invs.length === 0 ? (
                          <span className={muted}>No invoice for {activeCycle}</span>
                        ) : (
                          <div className="flex flex-col items-end gap-1.5">
                            {invs.map((inv) => (
                              <div key={inv.id} className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                <span className={`font-mono text-[10px] ${muted}`}>{inv.invoiceNo}</span>
                                <StatusPill status={inv.status} />
                                {inv.status === 'Submitted' && canApproveAdv && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateConsultants((prev) => ({
                                        ...prev,
                                        invoices: prev.invoices.map((x) =>
                                          x.id === inv.id ? { ...x, status: 'Approved' } : x
                                        ),
                                      }));
                                      onToast('Advisor Invoice Approved', `${inv.invoiceNo} approved.`);
                                    }}
                                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                                  >
                                    Approve
                                  </button>
                                )}
                                {inv.status === 'Approved' && canApproveAdv && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateConsultants((prev) => ({
                                        ...prev,
                                        invoices: prev.invoices.map((x) =>
                                          x.id === inv.id ? { ...x, status: 'Paid', paidOn: getTodayIso() } : x
                                        ),
                                      }));
                                      onToast('Advisor Invoice Paid', `${inv.invoiceNo} marked Paid.`);
                                    }}
                                    className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                                  >
                                    Mark Paid
                                  </button>
                                )}
                                {isSa && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateConsultants((prev) => ({
                                        ...prev,
                                        invoices: prev.invoices.filter((x) => x.id !== inv.id),
                                      }));
                                      onToast('Invoice Removed', `Removed ${inv.invoiceNo}.`, 'warning');
                                    }}
                                    title="Delete Invoice (Super Admin only)"
                                    className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 p-1 text-rose-400 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};