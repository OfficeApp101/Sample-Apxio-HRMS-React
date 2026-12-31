import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { ClientInvoice, CreditDebitNote, PaymentEntry } from '../../types/hrms.types';

export interface VanClientLike {
  id: string;
  name: string;
  clientCode?: string;
}
import { getFyQuarterLabel, getTodayIso } from '../../config/statutory.config';
import { downloadFile, inr } from '../../engine/formatters';
import { getInvoiceFinancials } from '../../engine/billing.engine';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';

export const getClientVan = (client: VanClientLike): string => {
  const raw = (client.clientCode || client.id || client.name)
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
  return `APXIO${raw.slice(-8).padStart(6, '0')}`;
};

interface VanAnd26AsReconModalProps {
  dark: boolean;
  clients: VanClientLike[];
  invoices: ClientInvoice[];
  notes: CreditDebitNote[];
  onApplyFifoPayments: (
    allocations: { invoiceId: string; entry: PaymentEntry }[],
    summary: string
  ) => void;
  onApply26AsMatches: (
    updates: { invoiceId: string; certNo: string; quarter: string }[],
    summary: string
  ) => void;
  onClose: () => void;
}

const SAMPLE_BANK_CSV = [
  'ClientVAN_or_Name,PaymentDate,CashAmountINR,TDSAmountINR,UTRRef',
  'APXIO00CL01,2026-12-24,250000,5000,HDFCR52026122400112',
].join('\n');

const SAMPLE_26AS_CSV = [
  'ClientName_or_TAN,Quarter,TDSDepositedINR,CertNo',
  `HDFC Bank Ltd,${getFyQuarterLabel(getTodayIso())},5000,TRACES-26AS-8821`,
].join('\n');

export const VanAnd26AsReconModal: React.FC<VanAnd26AsReconModalProps> = ({
  dark,
  clients,
  invoices,
  notes,
  onApplyFifoPayments,
  onApply26AsMatches,
  onClose,
}) => {
  const { bdr, muted, inp } = getThemeClasses(dark);
  const [tab, setTab] = useState<'van' | '26as'>('van');
  const [bankCsv, setBankCsv] = useState('');
  const [csv26As, setCsv26As] = useState('');
  const [copiedVan, setCopiedVan] = useState<string | null>(null);

  const clientByVanOrName = useMemo(() => {
    const list = clients.map((c) => ({ client: c, van: getClientVan(c) }));
    return (token: string) => {
      const clean = token.trim().toLowerCase();
      if (!clean) return null;
      return (
        list.find(
          (x) =>
            x.van.toLowerCase() === clean ||
            x.client.name.toLowerCase() === clean ||
            x.client.name.toLowerCase().includes(clean) ||
            (x.client.clientCode ?? '').toLowerCase() === clean
        )?.client ?? null
      );
    };
  }, [clients]);

  // Dry-run FIFO Bank Credit Allocation
  const bankPreview = useMemo(() => {
    const lines = bankCsv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const data = lines[0]?.toLowerCase().includes('utr') ? lines.slice(1) : lines;

    // Track remaining balance per open Final IRN invoice
    const openBal = new Map<string, number>();
    const openInvsByClient = new Map<string, ClientInvoice[]>();
    invoices.forEach((inv) => {
      const fin = getInvoiceFinancials(inv, notes);
      if (fin.workflowStage === 'Final IRN' && fin.outstanding > 0) {
        openBal.set(inv.id, fin.outstanding);
        const arr = openInvsByClient.get(inv.clientId) ?? [];
        arr.push(inv);
        openInvsByClient.set(inv.clientId, arr);
      }
    });
    // Sort oldest issueDate first (FIFO)
    openInvsByClient.forEach((arr) =>
      arr.sort((a, b) => a.issueDate.localeCompare(b.issueDate))
    );

    const allocations: { invoiceId: string; invoiceNo: string; clientName: string; entry: PaymentEntry }[] = [];
    const unmatched: string[] = [];

    data.forEach((line, idx) => {
      const sep = line.includes('\t') ? '\t' : ',';
      const [vanOrName = '', dt = getTodayIso(), cashRaw = '0', tdsRaw = '0', utr = `VAN-UTR-${idx + 1}`] =
        line.split(sep).map((s) => s.replace(/^"|"$/g, '').trim());
      const cli = clientByVanOrName(vanOrName);
      if (!cli) {
        unmatched.push(`Row ${idx + 1}: Unknown client/VAN "${vanOrName}"`);
        return;
      }
      let remCash = Math.max(0, Math.round(Number(cashRaw.replace(/[^0-9.]/g, '')) || 0));
      let remTds = Math.max(0, Math.round(Number(tdsRaw.replace(/[^0-9.]/g, '')) || 0));
      if (remCash + remTds <= 0) return;

      const cliInvs = openInvsByClient.get(cli.id) ?? [];
      for (const inv of cliInvs) {
        const due = openBal.get(inv.id) ?? 0;
        if (due <= 0 || remCash + remTds <= 0) continue;
        const allocTds = Math.min(due, remTds);
        const allocCash = Math.min(due - allocTds, remCash);
        if (allocCash + allocTds > 0) {
          allocations.push({
            invoiceId: inv.id,
            invoiceNo: inv.invoiceNo,
            clientName: cli.name,
            entry: {
              id: `pay-van-${(dt || 'nd').replace(/\D/g, '')}-${idx}-${inv.id.slice(-4)}`,
              date: dt || getTodayIso(),
              amount: allocCash,
              tdsDeducted: allocTds,
              utrRef: utr.toUpperCase(),
              mode: 'NEFT/RTGS',
            },
          });
          openBal.set(inv.id, due - allocCash - allocTds);
          remCash -= allocCash;
          remTds -= allocTds;
        }
      }
      if (remCash + remTds > 0) {
        unmatched.push(
          `Row ${idx + 1} (${cli.name}): Unallocated advance credit ${inr(remCash + remTds)} after clearing open invoices`
        );
      }
    });

    return { allocations, unmatched };
  }, [bankCsv, invoices, notes, clientByVanOrName]);

  // Dry-run Form 26AS / AIS Reconciliation
  const recon26As = useMemo(() => {
    const lines = csv26As
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const data = lines[0]?.toLowerCase().includes('tds') ? lines.slice(1) : lines;

    return data.map((line, idx) => {
      const sep = line.includes('\t') ? '\t' : ',';
      const [cliToken = '', quarter = getFyQuarterLabel(getTodayIso()), depRaw = '0', certNo = `26AS-${idx + 1}`] =
        line.split(sep).map((s) => s.replace(/^"|"$/g, '').trim());
      const cli = clientByVanOrName(cliToken);
      const deposited = Math.max(0, Math.round(Number(depRaw.replace(/[^0-9.]/g, '')) || 0));
      const matchingInvs = cli
        ? invoices.filter((inv) => inv.clientId === cli.id && getInvoiceFinancials(inv, notes).tdsTotal > 0)
        : [];
      const bookedTds = matchingInvs.reduce((s, inv) => s + getInvoiceFinancials(inv, notes).tdsTotal, 0);
      const diff = deposited - bookedTds;
      return {
        rowNo: idx + 1,
        clientName: cli?.name ?? cliToken,
        matchedClient: Boolean(cli),
        quarter,
        certNo,
        bookedTds,
        deposited,
        diff,
        invoiceIds: matchingInvs.map((i) => i.id),
      };
    });
  }, [csv26As, invoices, notes, clientByVanOrName]);

  const readFileInto = (setter: (val: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setter(String(reader.result ?? ''));
    reader.readAsText(f);
  };

  return (
    <Modal
      title="AR & Tax Reconciliation — Client VAN + Form 26AS"
      subtitle="Auto-match incoming NEFT bank credits (FIFO) via unique Client VANs & reconcile TRACES Form 26AS TDS deductions"
      onClose={onClose}
      dark={dark}
      maxW="max-w-4xl"
    >
      <div className="space-y-4 text-xs">
        <div className={`inline-flex rounded-xl border p-1 ${bdr}`}>
          <button
            type="button"
            onClick={() => setTab('van')}
            className={`rounded-lg px-3.5 py-1.5 font-bold cursor-pointer ${
              tab === 'van' ? 'bg-indigo-600 text-white' : muted
            }`}
          >
            1. Client VAN &amp; Bank FIFO Auto-Match
          </button>
          <button
            type="button"
            onClick={() => setTab('26as')}
            className={`rounded-lg px-3.5 py-1.5 font-bold cursor-pointer ${
              tab === '26as' ? 'bg-emerald-600 text-white' : muted
            }`}
          >
            2. Form 26AS / AIS TDS Reconciler
          </button>
        </div>

        {tab === 'van' && (
          <div className="space-y-3.5">
            {/* Client VAN Directory Strip */}
            <div className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
              <div className="font-extrabold text-indigo-400">
                Active Client Virtual Account Numbers (VANs — Share on Invoices for Zero-Touch NEFT Matching)
              </div>
              <div className="flex flex-wrap gap-2 max-h-24 overflow-y-auto">
                {clients.slice(0, 12).map((c) => {
                  const van = getClientVan(c);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(van).catch(() => {});
                        setCopiedVan(van);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-mono cursor-pointer ${bdr} hover:border-indigo-500`}
                      title="Click to copy VAN"
                    >
                      <span className="font-sans font-bold">{c.name}:</span>
                      <span className="text-cyan-400 font-bold">{van}</span>
                      <Copy className="w-3 h-3 opacity-60" />
                      {copiedVan === van && <span className="text-emerald-400 font-sans text-[9px]">Copied</span>}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bank Statement CSV Upload / Paste */}
            <div className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">Upload Bank Credit CSV (Auto-Allocates Oldest Open Invoices First — FIFO)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadFile('Apxio_Bank_VAN_Credits_Sample.csv', SAMPLE_BANK_CSV, 'text/csv')}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
                  >
                    <Download className="w-3 h-3 text-emerald-400" /> Sample CSV
                  </button>
                  <label className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[11px] font-bold text-indigo-400 cursor-pointer">
                    <Upload className="w-3 h-3" /> Choose CSV
                    <input type="file" accept=".csv,.tsv,.txt" className="hidden" onChange={readFileInto(setBankCsv)} />
                  </label>
                </div>
              </div>
              <textarea
                rows={4}
                value={bankCsv}
                onChange={(e) => setBankCsv(e.target.value)}
                placeholder="ClientVAN_or_Name, PaymentDate (YYYY-MM-DD), CashAmountINR, TDSAmountINR, UTRRef"
                className={`w-full rounded-xl border p-2.5 font-mono text-[11px] outline-none ${inp}`}
              />
            </div>

            {bankPreview.allocations.length > 0 && (
              <div className={`rounded-xl border overflow-hidden ${bdr}`}>
                <div className={`px-3 py-2 border-b font-bold text-emerald-400 ${bdr}`}>
                  FIFO Match Preview: {bankPreview.allocations.length} Invoice Receipt(s) Ready
                </div>
                <div className="max-h-40 overflow-y-auto">
                  <table className="w-full text-left text-[11px] font-mono">
                    <thead className={`border-b font-sans ${bdr} ${muted}`}>
                      <tr>
                        <th className="px-3 py-1.5">Invoice</th>
                        <th className="px-2 py-1.5">Client</th>
                        <th className="px-2 py-1.5">UTR</th>
                        <th className="px-2 py-1.5 text-right">Cash</th>
                        <th className="px-3 py-1.5 text-right">TDS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/40">
                      {bankPreview.allocations.map((a, i) => (
                        <tr key={i}>
                          <td className="px-3 py-1.5 font-bold text-indigo-400">{a.invoiceNo}</td>
                          <td className="px-2 py-1.5 font-sans">{a.clientName}</td>
                          <td className="px-2 py-1.5">{a.entry.utrRef}</td>
                          <td className="px-2 py-1.5 text-right text-emerald-400 font-bold">{inr(a.entry.amount)}</td>
                          <td className="px-3 py-1.5 text-right text-amber-400">{inr(a.entry.tdsDeducted)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {bankPreview.unmatched.length > 0 && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-300 space-y-1">
                {bankPreview.unmatched.map((u, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {u}
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
              <button type="button" onClick={onClose} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>
                Close
              </button>
              <button
                type="button"
                disabled={bankPreview.allocations.length === 0}
                onClick={() => {
                  onApplyFifoPayments(
                    bankPreview.allocations.map((a) => ({ invoiceId: a.invoiceId, entry: a.entry })),
                    `Applied ${bankPreview.allocations.length} FIFO VAN bank credit(s)`
                  );
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-5 py-2 font-bold text-white cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Commit FIFO Credits ({bankPreview.allocations.length})
              </button>
            </div>
          </div>
        )}

        {tab === '26as' && (
          <div className="space-y-3.5">
            <div className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                  Upload TRACES Form 26AS / AIS CSV to Reconcile Client TDS
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadFile('Apxio_Form26AS_Sample.csv', SAMPLE_26AS_CSV, 'text/csv')}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
                  >
                    <Download className="w-3 h-3 text-emerald-400" /> Sample CSV
                  </button>
                  <label className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 px-2.5 py-1 text-[11px] font-bold text-emerald-400 cursor-pointer">
                    <Upload className="w-3 h-3" /> Choose CSV
                    <input type="file" accept=".csv,.tsv,.txt" className="hidden" onChange={readFileInto(setCsv26As)} />
                  </label>
                </div>
              </div>
              <textarea
                rows={4}
                value={csv26As}
                onChange={(e) => setCsv26As(e.target.value)}
                placeholder="ClientName_or_TAN, Quarter, TDSDepositedINR, CertNo"
                className={`w-full rounded-xl border p-2.5 font-mono text-[11px] outline-none ${inp}`}
              />
            </div>

            {recon26As.length > 0 && (
              <div className={`rounded-xl border overflow-hidden ${bdr}`}>
                <table className="w-full text-left text-[11px] font-mono">
                  <thead className={`border-b font-sans ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-3 py-2">Client &amp; Quarter</th>
                      <th className="px-2 py-2 text-right">Booked TDS</th>
                      <th className="px-2 py-2 text-right">26AS Deposited</th>
                      <th className="px-2 py-2 text-right">Variance</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40">
                    {recon26As.map((r) => (
                      <tr key={r.rowNo}>
                        <td className="px-3 py-2 font-sans">
                          <div className="font-bold">{r.clientName}</div>
                          <div className={`text-[10px] ${muted}`}>{r.quarter} • {r.certNo}</div>
                        </td>
                        <td className="px-2 py-2 text-right">{inr(r.bookedTds)}</td>
                        <td className="px-2 py-2 text-right font-bold text-emerald-400">{inr(r.deposited)}</td>
                        <td className={`px-2 py-2 text-right font-bold ${r.diff < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                          {r.diff >= 0 ? `+${inr(r.diff)}` : `-${inr(Math.abs(r.diff))}`}
                        </td>
                        <td className="px-3 py-2 font-sans">
                          {!r.matchedClient ? (
                            <span className="text-rose-400 font-bold">Client Not Found</span>
                          ) : r.diff >= 0 && r.bookedTds > 0 ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                              <CheckCircle2 className="w-3 h-3" /> Matched ({r.invoiceIds.length} inv)
                            </span>
                          ) : (
                            <span className="text-amber-400 font-bold">TDS Shortfall</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
              <button type="button" onClick={onClose} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>
                Close
              </button>
              <button
                type="button"
                disabled={recon26As.every((r) => !r.matchedClient || r.diff < 0 || r.invoiceIds.length === 0)}
                onClick={() => {
                  const updates: { invoiceId: string; certNo: string; quarter: string }[] = [];
                  recon26As.forEach((r) => {
                    if (r.matchedClient && r.diff >= 0 && r.invoiceIds.length > 0) {
                      r.invoiceIds.forEach((invoiceId) =>
                        updates.push({ invoiceId, certNo: r.certNo, quarter: r.quarter })
                      );
                    }
                  });
                  onApply26AsMatches(updates, `Matched ${updates.length} invoice(s) against Form 26AS CSV`);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-5 py-2 font-bold text-white cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Mark Matched 26AS
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
