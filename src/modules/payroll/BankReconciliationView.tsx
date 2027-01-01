import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  FileSpreadsheet,
  Flag,
  Landmark,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { getTodayIso } from '../../config/statutory.config';
import { downloadMultiSheetXlsx } from '../../engine/attendanceExport.engine';
import { getInvoiceFinancials } from '../../engine/billing.engine';
import { inr } from '../../engine/formatters';
import { parseBankReverseFeedCsv, type BankReverseFeedRow } from '../../engine/misReports.engine';
import { stampBankUtrsForCycle } from '../../services/finance.store';
import { storageRepo } from '../../services/storageRepository';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { PageShell } from '../../components/shared/PageShell';
import { Modal } from '../../components/ui/Modal';
const BANK_FEED_STORAGE_KEY = 'apxio_bank_reverse_feed_v1';
const loadSavedFeed = (): Record<string, BankReverseFeedRow[]> => {
  try {
    const raw = storageRepo.getItem(BANK_FEED_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, BankReverseFeedRow[]>;
  } catch {
    return {};
  }
};
export const BankReconciliationView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    activeUser,
    associates,
    invoices,
    notes,
    setInvoices,
    patchCycleOverride,
    raiseFlag,
    logAudit,
    toast,
  } = useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const [tab, setTab] = useState<'outgoing' | 'incoming'>('outgoing');
  const [feedByCycle, setFeedByCycle] = useState<Record<string, BankReverseFeedRow[]>>(loadSavedFeed);
  const [reverseCsv, setReverseCsv] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const handleBankFileUpload = async (file: File | null): Promise<void> => {
    if (!file) return;
    try {
      const text = await file.text();
      setReverseCsv(text);
      setUploadedFileName(file.name);
      toast('Bank Feed File Loaded', `Loaded ${file.name}. Click "Reconcile Feed" to process UTRs.`);
    } catch {
      toast('File Read Error', 'Unable to read the selected CSV/TXT file.', 'warning');
    }
  };
  const [receiptModalInvId, setReceiptModalInvId] = useState<string | null>(null);
  const [receiptForm, setReceiptForm] = useState({
    date: getTodayIso(),
    amount: 0,
    tdsDeducted: 0,
    utrRef: '',
    mode: 'NEFT/RTGS' as 'NEFT/RTGS' | 'IMPS' | 'Cheque',
    remark: '',
  });
  const cycleFeedRows = feedByCycle[activeCycle] ?? [];
  const outgoingStats = useMemo(() => {
    let credited = 0;
    let bounced = 0;
    let creditedAmt = 0;
    let bouncedAmt = 0;
    cycleFeedRows.forEach((r) => {
      if (r.status === 'Credited') {
        credited += 1;
        creditedAmt += r.amount;
      } else if (r.status === 'Bounced') {
        bounced += 1;
        bouncedAmt += r.amount;
      }
    });
    return { credited, bounced, creditedAmt, bouncedAmt };
  }, [cycleFeedRows]);
  const incomingRows = useMemo(() => {
    return invoices
      .map((inv) => {
        const fin = getInvoiceFinancials(inv, notes);
        const paid = fin.cashReceived;
        const tds = fin.tdsTotal;
        const settled = fin.totalSettled;
        const balance = Math.max(0, Math.round(fin.outstanding));
        const reconStatus =
          fin.workflowStage === 'Cancelled'
            ? 'Cancelled'
            : balance === 0
            ? 'Matched'
            : settled > 0
            ? 'Partial / Short-Paid'
            : 'Awaiting Credit';
        return { inv, netReceivable: fin.netReceivable, paid, tds, balance, reconStatus };
      })
      .filter((r) => r.reconStatus !== 'Cancelled');
  }, [invoices, notes]);
  const incomingStats = useMemo(() => {
    let totalBilled = 0;
    let totalReceived = 0;
    let totalTds = 0;
    let totalPending = 0;
    incomingRows.forEach((r) => {
      totalBilled += r.netReceivable;
      totalReceived += r.paid;
      totalTds += r.tds;
      totalPending += r.balance;
    });
    return { totalBilled, totalReceived, totalTds, totalPending };
  }, [incomingRows]);
  const handleParseReverseFeed = (): void => {
    const parsed = parseBankReverseFeedCsv(reverseCsv, associates);
    if (parsed.length === 0) {
      toast('Empty Reverse Feed', 'Paste at least one valid bank MIS CSV row.', 'warning');
      return;
    }
    const next = { ...feedByCycle, [activeCycle]: parsed };
    setFeedByCycle(next);
    storageRepo.setItem(BANK_FEED_STORAGE_KEY, JSON.stringify(next));
    const utrStamped = stampBankUtrsForCycle(
      activeCycle,
      parsed
        .filter((r) => r.status === 'Credited' || r.status === 'Bounced')
        .map((r) => ({
          empCode: r.empCode,
          utrRef: r.utrRef,
          amount: r.amount,
          status: r.status as 'Credited' | 'Bounced',
        }))
    );
    logAudit(activeUser.fullName, `Reconciled ${parsed.length} outgoing bank NEFT rows for ${activeCycle} (${utrStamped} UTRs stamped to payslips)`);
    toast('Outgoing Feed Reconciled', `Matched ${parsed.length} row(s) and stamped ${utrStamped} UTR(s) onto payslips for ${activeCycle}.`);
  };
  const queueAllBouncedToBatch2 = (): void => {
    const bounced = cycleFeedRows.filter((r) => r.status === 'Bounced' && r.matchedAssociateId);
    if (bounced.length === 0) {
      toast('No Bounced Rows', 'Zero matched bounced salary rows to queue into Batch 2.', 'warning');
      return;
    }
    bounced.forEach((r) => {
      if (r.matchedAssociateId) {
        patchCycleOverride(r.matchedAssociateId, {
          supplementaryBatch: true,
          salaryHold: false,
        });
      }
    });
    logAudit(activeUser.fullName, `Queued ${bounced.length} bounced bank NEFT row(s) into Payroll Batch 2 (${activeCycle})`);
    toast('Queued to Batch 2', `Moved ${bounced.length} bounced payout(s) to Batch 2 Supplementary.`);
  };
  const handleFlagBounced = (row: BankReverseFeedRow): void => {
    raiseFlag({
      channel: 'Internal Flag',
      category: 'Missing Bank A/C or UAN Before Payroll',
      priority: 'High',
      title: `Salary Bounced in Bank NEFT: ${row.associateName} (${row.empCode}) — ${inr(row.amount)}`,
      description: `Bank UTR ${row.utrRef || 'N/A'} bounced in ${activeCycle}. Reason: ${row.reason || 'IFSC/Account mismatch'}. Verify updated bank proof before Batch 2 payout.`,
      linkedModule: 'bank_recon',
      linkedEntityRef: row.empCode,
      linkedEntityName: row.associateName,
      assignedToRole: 'Payroll Maker',
    });
    toast('Bounced Payout Flagged', `Raised high-priority flag for ${row.associateName}.`, 'warning');
  };
  const openReceiptModal = (invId: string, suggestedBalance: number): void => {
    setReceiptModalInvId(invId);
    setReceiptForm({
      date: getTodayIso(),
      amount: suggestedBalance,
      tdsDeducted: 0,
      utrRef: '',
      mode: 'NEFT/RTGS',
      remark: '',
    });
  };
  const handleSaveReceipt = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!receiptModalInvId || !receiptForm.utrRef.trim()) {
      toast('UTR Required', 'Enter the incoming Bank UTR / Reference number.', 'warning');
      return;
    }
    const target = invoices.find((i) => i.id === receiptModalInvId);
    if (!target) return;
    const cleanUtr = receiptForm.utrRef.trim().toUpperCase();
    const isDupUtr = invoices.some((inv) =>
      inv.payments.some((p) => p.utrRef.trim().toUpperCase() === cleanUtr)
    );
    if (isDupUtr) {
      toast('Duplicate UTR Blocked', `UTR ${cleanUtr} is already recorded against an invoice.`, 'warning');
      return;
    }
    const fin = getInvoiceFinancials(target, notes);
    const cashAmt = Math.max(0, Math.round(receiptForm.amount));
    const tdsAmt = Math.max(0, Math.round(receiptForm.tdsDeducted));
    if (cashAmt + tdsAmt <= 0) {
      toast('Invalid Receipt', 'Cash received + TDS must be greater than ₹0.', 'warning');
      return;
    }
    if (cashAmt + tdsAmt > fin.outstanding) {
      toast(
        'Over-Payment Blocked',
        `Receipt (${inr(cashAmt + tdsAmt)}) exceeds open net receivable (${inr(fin.outstanding)}).`,
        'warning'
      );
      return;
    }
    const isPartial = cashAmt + tdsAmt < fin.outstanding;
    setInvoices((prev) =>
      prev.map((inv) =>
        inv.id === receiptModalInvId
          ? {
              ...inv,
              payments: [
                ...inv.payments,
                {
                  id: `pay-${Date.now()}`,
                  date: receiptForm.date,
                  amount: Math.max(0, Math.round(receiptForm.amount)),
                  tdsDeducted: Math.max(0, Math.round(receiptForm.tdsDeducted)),
                  utrRef: receiptForm.utrRef.trim(),
                  mode: receiptForm.mode,
                  remark: receiptForm.remark.trim() || undefined,
                  isPartial,
                },
              ],
            }
          : inv
      )
    );
    logAudit(
      activeUser.fullName,
      `Recorded incoming client bank receipt ${receiptForm.utrRef.trim()} (${inr(receiptForm.amount)} + TDS ${inr(receiptForm.tdsDeducted)}) against ${target.invoiceNo}`
    );
    toast('Client Receipt Matched', `Updated ${target.invoiceNo} with UTR ${receiptForm.utrRef.trim()}.`);
    setReceiptModalInvId(null);
  };
  const handleExportReconExcel = (): void => {
    downloadMultiSheetXlsx(`Apxio_Bank_Reconciliation_${activeCycle.replace(/\s+/g, '_')}.xlsx`, [
      {
        name: 'Outgoing_Salary_UTRs',
        headers: ['EmpCode', 'Name', 'Client', 'AmountINR', 'UTR', 'Status', 'BankRemark'],
        rows: cycleFeedRows.map((r) => [
          r.empCode,
          r.associateName,
          r.clientName || '—',
          r.amount,
          r.utrRef,
          r.status,
          r.reason,
        ]),
      },
      {
        name: 'Incoming_Client_Receipts',
        headers: ['InvoiceNo', 'Client', 'Cycle', 'Category', 'TotalBilledINR', 'BankReceivedINR', 'TdsDeductedINR', 'BalanceINR', 'Status'],
        rows: incomingRows.map((r) => [
          r.inv.invoiceNo,
          r.inv.clientName,
          r.inv.billingMonth,
          r.inv.category,
          r.inv.totalAmount,
          r.paid,
          r.tds,
          r.balance,
          r.reconStatus,
        ]),
      },
    ]);
    logAudit(activeUser.fullName, `Exported Two-Way Bank Reconciliation Excel (${activeCycle})`);
    toast('Reconciliation Exported', 'Downloaded Outgoing + Incoming Bank Reconciliation Excel workbook.');
  };
  return (
    <PageShell
      dark={dark}
      title="Two-Way Bank Reconciliation"
      subtitle={`Outgoing salary/reimb/F&F UTR matching & Incoming client invoice receipts (${activeCycle})`}
      highlights={[
        'Outgoing Payouts: Upload bank NEFT reverse feed, auto-detect bounces, and queue into Payroll Batch 2',
        'Incoming Receipts: Match client bank credits, 194C/194J TDS deductions, and partial short-payments against invoices',
        'One-click Two-Way Reconciliation Excel workbook for Finance audit',
      ]}
      metaBadge={activeCycle}
      kpis={[
        {
          label: 'Outgoing Credited',
          value: `${outgoingStats.credited} (${inr(outgoingStats.creditedAmt)})`,
          sub: `Cycle ${activeCycle}`,
          accent: 'text-emerald-400',
        },
        {
          label: 'Outgoing Bounced',
          value: `${outgoingStats.bounced} (${inr(outgoingStats.bouncedAmt)})`,
          sub: 'Needs Batch 2 / Bank fix',
          accent: outgoingStats.bounced > 0 ? 'text-rose-400' : 'text-emerald-400',
        },
        {
          label: 'Client Cash + TDS Received',
          value: inr(incomingStats.totalReceived + incomingStats.totalTds),
          sub: `Cash ${inr(incomingStats.totalReceived)} • TDS ${inr(incomingStats.totalTds)}`,
          accent: 'text-cyan-400',
        },
        {
          label: 'Client Receivable Balance',
          value: inr(incomingStats.totalPending),
          sub: `Across ${invoices.length} invoice(s)`,
          accent: incomingStats.totalPending > 0 ? 'text-amber-400' : 'text-emerald-400',
        },
      ]}
      primaryAction={
        <button
          type="button"
          onClick={handleExportReconExcel}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-bold text-white shadow cursor-pointer"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" /> Export Recon (.xlsx)
        </button>
      }
    >
      {/* Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTab('outgoing')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${
            tab === 'outgoing' ? 'bg-indigo-600 text-white shadow' : `border ${bdr} ${muted}`
          }`}
        >
          <ArrowUpRight className="w-3.5 h-3.5" /> Outgoing Payouts ({cycleFeedRows.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('incoming')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${
            tab === 'incoming' ? 'bg-emerald-600 text-white shadow' : `border ${bdr} ${muted}`
          }`}
        >
          <ArrowDownLeft className="w-3.5 h-3.5" /> Incoming Client Receipts ({incomingRows.length})
        </button>
      </div>
      {tab === 'outgoing' && (
        <div className="space-y-4">
          <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-cyan-400 flex items-center gap-1.5">
                <Upload className="w-4 h-4" /> Paste Bank NEFT Reverse-Feed CSV ({activeCycle})
              </div>
              <div className="flex flex-wrap gap-2">
                {outgoingStats.bounced > 0 && (
                  <button
                    type="button"
                    onClick={queueAllBouncedToBatch2}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Queue All Bounced → Batch 2 ({outgoingStats.bounced})
                  </button>
                )}
                <label
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer hover:border-cyan-500 text-cyan-300 ${bdr}`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadedFileName ? `Loaded: ${uploadedFileName}` : 'Upload Bank CSV (.csv/.txt)'}</span>
                  <input
                    type="file"
                    accept=".csv,.txt,text/csv,text/plain"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      void handleBankFileUpload(file);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={handleParseReverseFeed}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Reconcile Feed
                </button>
              </div>
            </div>
            <textarea
              rows={4}
              value={reverseCsv}
              onChange={(e) => setReverseCsv(e.target.value)}
              placeholder="EmpCode, Name, Amount, UTR, Status (Credited/Bounced), BankRemark"
              className={`w-full rounded-xl border p-3 font-mono text-xs ${inp}`}
            />
          </div>
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b text-[11px] uppercase ${bdr} ${muted}`}>
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Bank UTR</th>
                    <th className="px-4 py-3">Status &amp; Remark</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/60' : 'divide-slate-200'}`}>
                  {cycleFeedRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className={`px-4 py-10 text-center ${muted}`}>
                        <Landmark className="w-6 h-6 mx-auto mb-2 opacity-40" />
                        No outgoing bank reverse-feed reconciled for {activeCycle} yet.
                      </td>
                    </tr>
                  ) : (
                    cycleFeedRows.map((row, idx) => (
                      <tr key={`${row.empCode}-${idx}`}>
                        <td className="px-4 py-2.5">
                          <div className="font-bold">{row.associateName}</div>
                          <div className={`font-mono text-[10px] ${muted}`}>{row.empCode}</div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold">
                          {inr(row.amount)}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">{row.utrRef || '—'}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              row.status === 'Credited'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : row.status === 'Bounced'
                                ? 'bg-rose-500/15 text-rose-400'
                                : 'bg-amber-500/15 text-amber-400'
                            }`}
                          >
                            {row.status}
                          </span>
                          {row.reason && <div className={`text-[10px] mt-0.5 ${muted}`}>{row.reason}</div>}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {row.status === 'Bounced' ? (
                            <button
                              type="button"
                              onClick={() => handleFlagBounced(row)}
                              className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[10px] font-bold text-rose-400 cursor-pointer"
                            >
                              <Flag className="w-3 h-3" /> Flag Bank Fix
                            </button>
                          ) : (
                            <span className={`text-[10px] ${muted}`}>Verified</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {tab === 'incoming' && (
        <div className={`rounded-2xl border overflow-hidden ${card}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b text-[11px] uppercase ${bdr} ${muted}`}>
                <tr>
                  <th className="px-4 py-3">Invoice &amp; Client</th>
                  <th className="px-4 py-3">Cycle / Stream</th>
                  <th className="px-4 py-3 text-right">Billed Total</th>
                  <th className="px-4 py-3 text-right">Cash Received</th>
                  <th className="px-4 py-3 text-right">TDS Deducted</th>
                  <th className="px-4 py-3 text-right">Open Balance</th>
                  <th className="px-4 py-3">Recon Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/60' : 'divide-slate-200'}`}>
                {incomingRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className={`px-4 py-10 text-center ${muted}`}>
                      No client invoices available to reconcile yet.
                    </td>
                  </tr>
                ) : (
                  incomingRows.map(({ inv, paid, tds, balance, reconStatus }) => (
                    <tr key={inv.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-bold font-mono">{inv.invoiceNo}</div>
                        <div className={`text-[11px] ${muted}`}>{inv.clientName}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{inv.billingMonth}</div>
                        <div className={`text-[10px] ${muted}`}>{inv.category}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold">
                        {inr(inv.totalAmount)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-400">
                        {inr(paid)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-cyan-400">
                        {inr(tds)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums font-bold ${
                          balance > 0 ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      >
                        {inr(balance)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            reconStatus === 'Matched'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : reconStatus === 'Partial / Short-Paid'
                              ? 'bg-amber-500/15 text-amber-400'
                              : 'bg-slate-500/15 text-slate-400'
                          }`}
                        >
                          {reconStatus === 'Partial / Short-Paid' && <AlertTriangle className="w-3 h-3" />}
                          {reconStatus}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {balance > 0 ? (
                          <button
                            type="button"
                            onClick={() => openReceiptModal(inv.id, balance)}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Match Receipt
                          </button>
                        ) : (
                          <span className="text-[10px] font-bold text-emerald-400">Settled</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {receiptModalInvId && (
        <Modal
          title="Record Incoming Client Bank Receipt"
          subtitle="Match incoming NEFT/RTGS credit and TDS deduction against invoice balance"
          onClose={() => setReceiptModalInvId(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form onSubmit={handleSaveReceipt} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Credit Date</label>
                <input
                  type="date"
                  value={receiptForm.date}
                  onChange={(e) => setReceiptForm({ ...receiptForm, date: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Payment Mode</label>
                <select
                  value={receiptForm.mode}
                  onChange={(e) =>
                    setReceiptForm({
                      ...receiptForm,
                      mode: e.target.value as 'NEFT/RTGS' | 'IMPS' | 'Cheque',
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  <option value="NEFT/RTGS">NEFT/RTGS</option>
                  <option value="IMPS">IMPS</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Bank Cash Received (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={receiptForm.amount}
                  onChange={(e) => setReceiptForm({ ...receiptForm, amount: Number(e.target.value) || 0 })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${muted}`}>TDS Deducted (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={receiptForm.tdsDeducted}
                  onChange={(e) => setReceiptForm({ ...receiptForm, tdsDeducted: Number(e.target.value) || 0 })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
            </div>
            <div>
              <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Bank UTR / Reference *</label>
              <input
                required
                value={receiptForm.utrRef}
                onChange={(e) => setReceiptForm({ ...receiptForm, utrRef: e.target.value })}
                placeholder="e.g. HDFCR520261231001234"
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
            <div>
              <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Payment Advice Remark</label>
              <input
                value={receiptForm.remark}
                onChange={(e) => setReceiptForm({ ...receiptForm, remark: e.target.value })}
                placeholder="Optional short-payment / deduction note"
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReceiptModalInvId(null)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                Save &amp; Match UTR
              </button>
            </div>
          </form>
        </Modal>
      )}
    </PageShell>
  );
};
