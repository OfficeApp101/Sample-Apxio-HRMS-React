import React, { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Download,
  Lock,
  Printer,
  Unlock,
} from 'lucide-react';
import type { AgencyProfile, ClientInvoice } from '../../types/hrms.types';
import {
  buildNetPaySheetCsv,
  buildNetPaySheetPrintHtml,
  downloadNetPaySheetXlsx,
  type NetPayReviewSheet,
} from '../../engine/netPaySheet.engine';
import { downloadFile, inr } from '../../engine/formatters';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { Modal } from './Modal';

interface NetPaySheetReviewModalProps {
  sheet: NetPayReviewSheet;
  invoice?: ClientInvoice;
  agencyProfile: AgencyProfile;
  viewerMode: 'agency' | 'client';
  isSuperAdmin: boolean;
  canViewMargins?: boolean;
  dark: boolean;
  onClose: () => void;
  onApprove?: (remark: string) => void;
  onSuperAdminUnlock?: () => void;
}

export const NetPaySheetReviewModal: React.FC<NetPaySheetReviewModalProps> = ({
  sheet,
  invoice,
  agencyProfile,
  viewerMode,
  isSuperAdmin,
  canViewMargins,
  dark,
  onClose,
  onApprove,
  onSuperAdminUnlock,
}) => {
  const { bdr, muted, inp } = getThemeClasses(dark);
  const [remark, setRemark] = useState(sheet.clientRemark ?? '');

  const sType = sheet.sheetType ?? 'Salary';
  const showMargins = viewerMode === 'agency' && (canViewMargins ?? isSuperAdmin);
  const isApproved = sheet.status === 'Client Approved' || sheet.lockedByClientApproval;
  const isFinalIrn = invoice?.workflowStage === 'Final IRN';

  const typeBadgeCls =
    sType === 'Reimbursement'
      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
      : sType === 'F&F'
      ? 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/40'
      : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40';

  const handleExportExcel = (): void => {
    downloadNetPaySheetXlsx(sheet, showMargins);
  };

  const handleExportCsv = (): void => {
    const res = buildNetPaySheetCsv(sheet, showMargins);
    downloadFile(res.filename, res.content, 'text/csv');
  };

  const handlePrint = (): void => {
    const html = buildNetPaySheetPrintHtml(sheet, agencyProfile, showMargins);
    const win = window.open('', '_blank', 'width=1160,height=760');
    if (!win) return;
    win.document.write(html);
    win.document.close();
  };

  const visibleSummaryRows = (sheet.billingSummary ?? []).filter(
    (row) => showMargins || !row.isInternalMargin
  );

  return (
    <Modal
      title={`${sType} NetPay & Billing Sheet — ${sheet.invoiceNo}`}
      subtitle={`${sheet.agencyName || agencyProfile.legalName} • ${sheet.cycle} • ${sheet.clientName}`}
      onClose={onClose}
      dark={dark}
      maxW="max-w-5xl"
    >
      <div className="space-y-4">
        <div className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${bdr} ${dark ? 'bg-slate-900/70' : 'bg-slate-50'}`}>
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Building2 className="w-4 h-4 text-indigo-400 shrink-0" />
              <span className="font-extrabold text-sm">
                {sheet.agencyName || agencyProfile.legalName}
              </span>
              <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${typeBadgeCls}`}>
                {sType} NetPay Sheet
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  isApproved
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                }`}
              >
                {isApproved && <Lock className="w-3 h-3" />}
                {isApproved ? 'Client Approved — Locked' : 'Draft — Awaiting Review'}
              </span>
            </div>
            <div className={`text-[11px] ${muted}`}>
              Month: <strong className="font-mono text-indigo-400">{sheet.cycle}</strong> • Billing Office:{' '}
              <strong>{sheet.officeLabel || `${agencyProfile.city} (${agencyProfile.state})`}</strong> • GSTIN:{' '}
              <span className="font-mono">{sheet.officeGstin || agencyProfile.gstin}</span>
              {sheet.poNumber ? ` • PO ${sheet.poNumber}` : ''}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-white shadow cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold cursor-pointer ${bdr}`}
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" /> CSV
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-1.5 text-[11px] font-bold text-white shadow cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Official PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
          <div className={`rounded-xl border p-3 ${bdr}`}>
            <div className={`font-sans text-[10px] font-bold uppercase ${muted}`}>
              {sType === 'Reimbursement' ? 'Total Base Claims' : sType === 'F&F' ? 'Total Terminal Earnings' : 'Total Earned Gross'}
            </div>
            <div className="text-sm font-extrabold mt-0.5">{inr(sheet.totals.earnedGross)}</div>
          </div>
          <div className={`rounded-xl border p-3 ${bdr}`}>
            <div className={`font-sans text-[10px] font-bold uppercase ${muted}`}>Total Net Payout</div>
            <div className="text-sm font-extrabold text-emerald-400 mt-0.5">{inr(sheet.totals.netPay)}</div>
          </div>
          <div className={`rounded-xl border p-3 ${bdr}`}>
            <div className={`font-sans text-[10px] font-bold uppercase ${muted}`}>Taxable Invoice Value</div>
            <div className="text-sm font-extrabold text-cyan-400 mt-0.5">{inr(sheet.totals.taxableValue)}</div>
            {sheet.totals.setupFees > 0 && (
              <div className={`font-sans text-[9px] ${muted}`}>Incl. {inr(sheet.totals.setupFees)} Setup Fee</div>
            )}
          </div>
          <div className={`rounded-xl border p-3 ${bdr}`}>
            <div className={`font-sans text-[10px] font-bold uppercase ${muted}`}>
              Total Incl. {sheet.gstType === 'SEZ-LUT (0%)' ? '0% SEZ' : `${sheet.gstRate}% GST`}
            </div>
            <div className="text-sm font-extrabold text-indigo-400 mt-0.5">{inr(sheet.totals.invoiceTotal)}</div>
          </div>
        </div>

        <div className={`rounded-xl border overflow-hidden ${bdr}`}>
          <div className="overflow-x-auto max-h-[38vh]">
            {sType === 'Reimbursement' && sheet.reimbursementLines ? (
              <table className="w-full text-left text-[11px]">
                <thead className={`sticky top-0 border-b ${bdr} ${dark ? 'bg-slate-900' : 'bg-slate-100'} ${muted}`}>
                  <tr>
                    <th className="px-3 py-2.5">Claim ID &amp; Associate</th>
                    <th className="px-2 py-2.5">Category</th>
                    <th className="px-2 py-2.5">Bill Date / Receipt</th>
                    <th className="px-2 py-2.5 text-right">Base</th>
                    <th className="px-2 py-2.5 text-right">Bill GST</th>
                    <th className="px-2 py-2.5 text-right">Total Payout</th>
                    <th className="px-3 py-2.5">Mode / Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40 font-mono">
                  {sheet.reimbursementLines.map((l) => (
                    <tr key={l.claimId} className="hover:bg-indigo-500/5">
                      <td className="px-3 py-2 font-sans">
                        <div className="font-bold">{l.associateName} <span className="font-mono font-normal text-indigo-400">({l.empCode})</span></div>
                        <div className={`text-[10px] font-mono ${muted}`}>{l.claimId}</div>
                      </td>
                      <td className="px-2 py-2 font-sans">{l.category}</td>
                      <td className="px-2 py-2">{l.billDate} • {l.receiptRef}</td>
                      <td className="px-2 py-2 text-right">{inr(l.baseAmount)}</td>
                      <td className="px-2 py-2 text-right">{inr(l.gstAmount)}</td>
                      <td className="px-2 py-2 text-right font-bold text-emerald-400">{inr(l.totalAmount)}</td>
                      <td className="px-3 py-2 font-sans">{l.payoutMode} • {l.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : sType === 'F&F' && sheet.fnfLines ? (
              <table className="w-full text-left text-[11px]">
                <thead className={`sticky top-0 border-b ${bdr} ${dark ? 'bg-slate-900' : 'bg-slate-100'} ${muted}`}>
                  <tr>
                    <th className="px-3 py-2.5">Associate &amp; Exit</th>
                    <th className="px-2 py-2.5">LWD / Days</th>
                    <th className="px-2 py-2.5 text-right">Track-1</th>
                    <th className="px-2 py-2.5 text-right">EL/Bonus/Grat</th>
                    <th className="px-2 py-2.5 text-right">Reimb</th>
                    <th className="px-2 py-2.5 text-right">Stat &amp; Rec</th>
                    <th className="px-2 py-2.5 text-right">Net F&amp;F</th>
                    <th className="px-3 py-2.5">NOC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40 font-mono">
                  {sheet.fnfLines.map((l) => (
                    <tr key={l.fnfId} className="hover:bg-indigo-500/5">
                      <td className="px-3 py-2 font-sans">
                        <div className="font-bold">{l.fullName} <span className="font-mono font-normal text-indigo-400">({l.empCode})</span></div>
                        <div className={`text-[10px] ${muted}`}>{l.exitReason} • {l.exitMode}</div>
                      </td>
                      <td className="px-2 py-2">{l.lastWorkingDay}<div className={`text-[9px] font-sans ${muted}`}>{l.workedDays}d / {l.unavailedLeaveDays}d EL</div></td>
                      <td className="px-2 py-2 text-right text-cyan-400">{inr(l.track1NetWages)}</td>
                      <td className="px-2 py-2 text-right">{inr(l.leaveEncashment + l.bonus + l.gratuity)}</td>
                      <td className="px-2 py-2 text-right text-emerald-300">{inr(l.reimbursements)}</td>
                      <td className="px-2 py-2 text-right text-rose-300">-{inr(l.epfAndVpf + l.ptAndTds + l.noticeRecovery + l.advanceAndAssetRecovery)}</td>
                      <td className={`px-2 py-2 text-right font-bold ${l.netPayable >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{inr(l.netPayable)}</td>
                      <td className="px-3 py-2 font-sans">{l.nocCleared ? '6/6 OK' : 'Pending'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-[11px]">
                <thead className={`sticky top-0 border-b ${bdr} ${dark ? 'bg-slate-900' : 'bg-slate-100'} ${muted}`}>
                  <tr>
                    <th className="px-3 py-2.5">Associate &amp; Site / PO</th>
                    <th className="px-2 py-2.5 text-center">Pay / Bill</th>
                    <th className="px-2 py-2.5 text-right">Earned Gross</th>
                    <th className="px-2 py-2.5 text-right">EE Ded. (incl VPF)</th>
                    <th className="px-2 py-2.5 text-right">Reimb.</th>
                    <th className="px-2 py-2.5 text-right">Net Pay</th>
                    <th className="px-2 py-2.5 text-right">ER Stat + Ins</th>
                    <th className="px-2 py-2.5 text-right">Setup</th>
                    <th className="px-3 py-2.5 text-right">Taxable Bill</th>
                    {showMargins && <th className="px-3 py-2.5 text-right">Fee / Margin</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40 font-mono">
                  {sheet.lines.map((l) => (
                    <tr key={l.associateId} className="hover:bg-indigo-500/5">
                      <td className="px-3 py-2 font-sans">
                        <div className="font-bold">
                          {l.fullName} <span className="font-mono font-normal text-indigo-400">({l.empCode})</span>
                        </div>
                        <div className={`text-[10px] ${muted}`}>
                          {l.location} {l.poNumber ? `• PO ${l.poNumber}` : ''}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-center">
                        {l.payableDays}/{l.billableDays}d
                      </td>
                      <td className="px-2 py-2 text-right">{inr(l.earnedGross)}</td>
                      <td className="px-2 py-2 text-right text-rose-300">
                        -{inr(l.employeeStatutoryTotal + l.otherRecoveries)}
                        {(l.vpfEmployee ?? 0) > 0 && (
                          <span className="block font-sans text-[9px] text-indigo-300">
                            VPF {inr(l.vpfEmployee ?? 0)}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right text-emerald-300">
                        {l.reimbursementPayout > 0 ? `+${inr(l.reimbursementPayout)}` : '—'}
                      </td>
                      <td className="px-2 py-2 text-right font-bold text-emerald-400">
                        {inr(l.netPay)}
                        {l.salaryHold && (
                          <span className="block font-sans text-[9px] text-rose-400">HELD</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right">
                        {inr(l.employerStatutoryTotal + l.insuranceCost)}
                      </td>
                      <td className="px-2 py-2 text-right text-teal-400">
                        {l.setupFee > 0 ? inr(l.setupFee) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-indigo-400">
                        {inr(l.totalTaxable)}
                      </td>
                      {showMargins && (
                        <td className="px-3 py-2 text-right text-cyan-300">
                          {inr(l.agencyFee)} ({l.grossMarginPct}%)
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {visibleSummaryRows.length > 0 && (
          <div className={`rounded-xl border overflow-hidden ${bdr}`}>
            <div className={`px-3.5 py-2 border-b text-[11px] font-extrabold uppercase tracking-wider text-indigo-400 ${bdr} ${dark ? 'bg-slate-900/80' : 'bg-slate-100'}`}>
              Detailed Client Billing Summary — {sType} ({sheet.cycle})
            </div>
            <div className="divide-y divide-slate-800/30 text-xs font-mono">
              {visibleSummaryRows.map((row) => (
                <div
                  key={row.label}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2 ${
                    row.isTotal ? (dark ? 'bg-indigo-500/10 font-extrabold text-indigo-300' : 'bg-indigo-50 font-extrabold text-indigo-900') : ''
                  }`}
                >
                  <span className="font-sans">
                    {row.label}
                    {row.note && <span className={`ml-2 text-[10px] font-normal ${muted}`}>• {row.note}</span>}
                  </span>
                  <span className="shrink-0">{inr(row.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {!isApproved && onApprove && viewerMode === 'client' && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-inherit">
            <input
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder="Optional approval remark (e.g. Verified against biometric report)..."
              className={`flex-1 min-w-[220px] rounded-xl border px-3 py-2 text-xs ${inp}`}
            />
            <button
              type="button"
              onClick={() => onApprove(remark)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 py-2 text-xs font-bold text-white shadow cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" /> Approve Draft Invoice &amp; NetPay Sheet
            </button>
          </div>
        )}

        {isApproved && !isFinalIrn && isSuperAdmin && onSuperAdminUnlock && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-inherit">
            <span className="text-[11px] text-amber-300 font-semibold">
              Approved records are locked for Clients &amp; regular staff. As Super Admin, you can unlock for revision.
            </span>
            <button
              type="button"
              onClick={onSuperAdminUnlock}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              <Unlock className="w-3.5 h-3.5" /> Super Admin Unlock
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
};
