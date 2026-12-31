import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Send,
} from 'lucide-react';
import type {
  ClientInvoice,
  FnfRecord,
  ReimbursementClaim,
} from '../../types/hrms.types';
import { getTodayIso } from '../../config/statutory.config';
import { readMasterRules } from '../../services/masterRules.store';
import { computeFnfServiceFeeForClient, resolveClientBillingMeta } from '../../engine/billing.engine';
import { calcFnf } from '../../engine/fnf.engine';
import { addMonths, inr } from '../../engine/formatters';
import {
  buildFnfNetPaySheet,
  buildReimbursementNetPaySheet,
} from '../../engine/netPaySheet.engine';
import { useNetPaySheets } from '../../services/finance.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';
import { useBillingActions } from './useBillingActions';

interface SelectedStreamInvoiceModalProps {
  dark: boolean;
  stream: 'Reimbursement' | 'F&F';
  selectedClaims?: ReimbursementClaim[];
  selectedFnfs?: FnfRecord[];
  onClose: () => void;
  onSuccess: () => void;
}

export const SelectedStreamInvoiceModal: React.FC<SelectedStreamInvoiceModalProps> = ({
  dark,
  stream,
  selectedClaims = [],
  selectedFnfs = [],
  onClose,
  onSuccess,
}) => {
  const {
    activeCycle,
    clients,
    associates,
    getClientBillingOffice,
    mintInvoiceNo,
    activeUser,
    logAudit,
    toast,
  } = useWorkspace();
  const { issueClientInvoice } = useBillingActions();
  const { updateSheets } = useNetPaySheets();
  const { bdr, muted, inp } = getThemeClasses(dark);

  const [dueDate, setDueDate] = useState(addMonths(getTodayIso(), 1));
  const [allowRebillOverride, setAllowRebillOverride] = useState(false);
  const [feeOverrides, setFeeOverrides] = useState<Record<string, number>>({});

  const totalSelected = stream === 'Reimbursement' ? selectedClaims.length : selectedFnfs.length;

  const clientGroups = useMemo(() => {
    const ascMap = new Map(associates.map((a) => [a.id, a]));
    const cliByName = new Map(clients.map((c) => [c.name, c]));

    if (stream === 'Reimbursement') {
      const grouped = new Map<string, ReimbursementClaim[]>();
      selectedClaims.forEach((c) => {
        const cli = cliByName.get(c.clientName);
        const key = cli?.id ?? c.clientName;
        const list = grouped.get(key) ?? [];
        list.push(c);
        grouped.set(key, list);
      });

      return Array.from(grouped.entries()).map(([key, items]) => {
        const client = clients.find((c) => c.id === key) ?? cliByName.get(items[0]?.clientName ?? '');
        const ineligibleItems = items.filter((c) => !c.billableToClient || c.status === 'Rejected');
        const billableItems = items.filter((c) => c.billableToClient && c.status !== 'Rejected');
        const alreadyBilledItems = billableItems.filter((c) => Boolean(c.billedInvoiceNo));
        const unbilledItems = billableItems.filter((c) => !c.billedInvoiceNo);
        const alreadyBilledInvoiceNos = Array.from(
          new Set(alreadyBilledItems.map((c) => c.billedInvoiceNo!).filter(Boolean))
        );
        const effectiveClaims = allowRebillOverride ? billableItems : unbilledItems;

        const uniqueLocs = Array.from(
          new Set(effectiveClaims.map((c) => ascMap.get(c.associateId)?.location ?? '').filter(Boolean))
        );
        const uniquePos = Array.from(
          new Set(effectiveClaims.map((c) => ascMap.get(c.associateId)?.poNumber ?? '').filter(Boolean))
        );
        const billMeta = client
          ? resolveClientBillingMeta(
              client,
              getClientBillingOffice(client.id),
              uniqueLocs.length === 1 ? uniqueLocs[0] : undefined,
              uniquePos.length === 1 ? uniquePos[0] : undefined
            )
          : null;
        const billingState = billMeta?.statePrefixInput || client?.state || client?.gstin;
        const gstType: 'CGST+SGST' | 'IGST' | 'SEZ-LUT (0%)' = billMeta?.gstType ?? 'IGST';
        const gstRate = billMeta?.gstRate ?? 18;

        const baseValue = effectiveClaims.reduce((s, c) => s + Math.round(c.amount), 0);
        const defaultPct = Math.max(0, Number(client?.reimbursementServiceFeePercent) || 0);
        const defaultServiceFee = defaultPct > 0 ? Math.round((baseValue * defaultPct) / 100) : 0;
        const serviceFeeAmount =
          feeOverrides[key] !== undefined ? Math.max(0, feeOverrides[key]) : defaultServiceFee;
        const taxableValue = baseValue + serviceFeeAmount;
        const gstAmount = gstRate === 0 ? 0 : Math.round((taxableValue * gstRate) / 100);
        const invoiceTotal = taxableValue + gstAmount;

        return {
          groupKey: key,
          client,
          selectedCount: items.length,
          ineligibleCount: ineligibleItems.length,
          alreadyBilledCount: alreadyBilledItems.length,
          alreadyBilledInvoiceNos,
          effectiveClaims,
          effectiveFnfs: [] as FnfRecord[],
          effectiveCount: effectiveClaims.length,
          locationLabel: uniqueLocs.length === 1 ? uniqueLocs[0] : undefined,
          poNumber: uniquePos.length === 1 ? uniquePos[0] : undefined,
          billingState,
          gstType,
          gstRate,
          baseValue,
          defaultServiceFee,
          serviceFeeAmount,
          taxableValue,
          gstAmount,
          invoiceTotal,
          feeHint: defaultPct > 0 ? `Default ${defaultPct}%` : 'Default 0%',
        };
      });
    }

    // F&F Settlement Stream (same Service Fee rules as Payroll)
    const grouped = new Map<string, FnfRecord[]>();
    selectedFnfs.forEach((f) => {
      const cli = cliByName.get(f.clientName);
      const key = cli?.id ?? f.clientName;
      const list = grouped.get(key) ?? [];
      list.push(f);
      grouped.set(key, list);
    });

    return Array.from(grouped.entries()).map(([key, items]) => {
      const client = clients.find((c) => c.id === key) ?? cliByName.get(items[0]?.clientName ?? '');
      const alreadyBilledItems = items.filter((f) => Boolean(f.billedInvoiceNo));
      const unbilledItems = items.filter((f) => !f.billedInvoiceNo);
      const alreadyBilledInvoiceNos = Array.from(
        new Set(alreadyBilledItems.map((f) => f.billedInvoiceNo!).filter(Boolean))
      );
      const effectiveFnfs = allowRebillOverride ? items : unbilledItems;

      const uniqueLocs = Array.from(
        new Set(effectiveFnfs.map((f) => ascMap.get(f.associateId)?.location ?? '').filter(Boolean))
      );
      const uniquePos = Array.from(
        new Set(effectiveFnfs.map((f) => ascMap.get(f.associateId)?.poNumber ?? '').filter(Boolean))
      );
      const billMeta = client
        ? resolveClientBillingMeta(
            client,
            getClientBillingOffice(client.id),
            uniqueLocs.length === 1 ? uniqueLocs[0] : undefined,
            uniquePos.length === 1 ? uniquePos[0] : undefined
          )
        : null;
      const billingState = billMeta?.statePrefixInput || client?.state || client?.gstin;
      const gstType: 'CGST+SGST' | 'IGST' | 'SEZ-LUT (0%)' = billMeta?.gstType ?? 'IGST';
      const gstRate = billMeta?.gstRate ?? 18;

      let baseValue = 0;
      let defaultServiceFee = 0;
      effectiveFnfs.forEach((f) => {
        const principal = Math.max(0, calcFnf(f, associates).earnings);
        const asc = ascMap.get(f.associateId);
        baseValue += principal;
        if (client) {
          defaultServiceFee += computeFnfServiceFeeForClient(
            client,
            principal,
            asc?.engagementType ?? 'Sourcing'
          );
        }
      });

      const serviceFeeAmount =
        feeOverrides[key] !== undefined ? Math.max(0, feeOverrides[key]) : defaultServiceFee;
      const taxableValue = baseValue + serviceFeeAmount;
      const gstAmount = gstRate === 0 ? 0 : Math.round((taxableValue * gstRate) / 100);
      const invoiceTotal = taxableValue + gstAmount;

      return {
        groupKey: key,
        client,
        selectedCount: items.length,
        ineligibleCount: 0,
        alreadyBilledCount: alreadyBilledItems.length,
        alreadyBilledInvoiceNos,
        effectiveClaims: [] as ReimbursementClaim[],
        effectiveFnfs,
        effectiveCount: effectiveFnfs.length,
        locationLabel: uniqueLocs.length === 1 ? uniqueLocs[0] : undefined,
        poNumber: uniquePos.length === 1 ? uniquePos[0] : undefined,
        billingState,
        gstType,
        gstRate,
        baseValue,
        defaultServiceFee,
        serviceFeeAmount,
        taxableValue,
        gstAmount,
        invoiceTotal,
        feeHint: client ? `Same as Payroll (${client.serviceFeeType})` : 'Same as Payroll',
      };
    });
  }, [
    stream,
    selectedClaims,
    selectedFnfs,
    clients,
    associates,
    allowRebillOverride,
    feeOverrides,
    getClientBillingOffice,
  ]);

  const actionableGroups = clientGroups.filter((g) => g.client && g.effectiveCount > 0 && g.taxableValue > 0);
  const grandTotal = actionableGroups.reduce((s, g) => s + g.invoiceTotal, 0);

  const handleGenerate = (): void => {
    if (actionableGroups.length === 0) {
      toast(
        'Nothing Eligible to Invoice',
        `All selected ${stream} items are either non-billable, rejected, or already billed.`,
        'warning'
      );
      return;
    }

    let createdCount = 0;
    const todayIso = getTodayIso();

    actionableGroups.forEach((g, idx) => {
      if (!g.client) return;
      const invNo = mintInvoiceNo(stream, activeCycle, g.billingState);
      const invId = `inv-${stream === 'Reimbursement' ? 'rmb' : 'fnf'}-${Date.now()}-${idx}`;
      const sourceIds =
        stream === 'Reimbursement'
          ? g.effectiveClaims.map((c) => c.id)
          : g.effectiveFnfs.map((f) => f.id);

      const lineSummary =
        stream === 'Reimbursement'
          ? `Selected Expense Pass-Through (${g.effectiveCount} Claim${g.effectiveCount === 1 ? '' : 's'}${
              g.serviceFeeAmount > 0 ? ' + Agency Service Fee' : ''
            }${g.poNumber ? ` • PO ${g.poNumber}` : ''}) + Auto NetPay Sheet`
          : `Selected F&F Terminal Settlement (${g.effectiveCount} Exit${g.effectiveCount === 1 ? '' : 's'}${
              g.serviceFeeAmount > 0 ? ' + Agency Service Fee' : ''
            }${g.poNumber ? ` • PO ${g.poNumber}` : ''}) + Auto NetPay Sheet`;

      const draftInvoice: ClientInvoice = {
        id: invId,
        invoiceNo: invNo,
        clientId: g.client.id,
        clientName: g.client.name,
        category: stream,
        billingMonth: activeCycle,
        issueDate: todayIso,
        dueDate: dueDate || addMonths(todayIso, 1),
        sacCode: readMasterRules().commercial.defaultSacCode,
        baseValue: g.baseValue,
        serviceFeeAmount: g.serviceFeeAmount,
        taxableValue: g.taxableValue,
        gstType: g.gstType,
        gstRate: g.gstRate,
        gstAmount: g.gstAmount,
        totalAmount: g.invoiceTotal,
        workflowStage: 'Proforma',
        irnStatus: 'Pending IRN',
        locationLabel: g.locationLabel,
        poNumber: g.poNumber,
        sourceIds,
        payments: [],
        lineSummary,
      };

      const ok = issueClientInvoice({
        invoice: draftInvoice,
        allowDuplicateOverride: true,
      });

      if (ok) {
        const sheet =
          stream === 'Reimbursement'
            ? buildReimbursementNetPaySheet({
                invoiceId: invId,
                invoiceNo: invNo,
                client: g.client,
                cycle: activeCycle,
                claims: g.effectiveClaims,
                associates,
                gstType: g.gstType,
                gstRate: g.gstRate,
                generatedBy: activeUser.fullName,
                poNumber: g.poNumber,
                serviceFeeAmount: g.serviceFeeAmount,
                agency: getClientBillingOffice(g.client.id),
              })
            : buildFnfNetPaySheet({
                invoiceId: invId,
                invoiceNo: invNo,
                client: g.client,
                cycle: activeCycle,
                fnfs: g.effectiveFnfs,
                associates,
                gstType: g.gstType,
                gstRate: g.gstRate,
                generatedBy: activeUser.fullName,
                poNumber: g.poNumber,
                serviceFeeAmount: g.serviceFeeAmount,
                agency: getClientBillingOffice(g.client.id),
              });
        updateSheets((prev) => [sheet, ...prev]);
        logAudit(
          activeUser.fullName,
          `Sent ${stream} Draft Invoice ${invNo} (Principal ${inr(g.baseValue)}, Service Fee ${inr(
            g.serviceFeeAmount
          )}, Total ${inr(g.invoiceTotal)}) to ${g.client.name} Client Portal`
        );
        createdCount += 1;
      }
    });

    if (createdCount > 0) {
      toast(
        `Sent ${createdCount} ${stream} Draft Invoice${createdCount === 1 ? '' : 's'} + NetPay Sheet`,
        'Ready in Client Billing AND Client Portal → 4. Invoices & Proforma for client review & approval!'
      );
      onSuccess();
    }
  };

  return (
    <Modal
      title={`Raise ${stream} Draft Invoice + Auto NetPay Sheet (${totalSelected} Selected)`}
      subtitle="Auto-splits per client, shows Service Fee separately before GST & pushes directly to Client Portal"
      onClose={onClose}
      dark={dark}
      maxW="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="max-w-xs">
          <label className={`block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>
            Invoice Payment Due Date *
          </label>
          <DatePicker value={dueDate} onChange={setDueDate} dark={dark} />
        </div>

        <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
          {clientGroups.map((g) => (
            <div key={g.groupKey} className={`rounded-xl border p-3.5 space-y-2.5 text-xs ${bdr}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-extrabold text-sm flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-indigo-400" />
                    {g.client?.name ?? g.groupKey}
                  </div>
                  <div className={`text-[10px] ${muted}`}>
                    {g.effectiveCount} {stream === 'Reimbursement' ? 'claim(s)' : 'exit(s)'} included
                    {g.poNumber ? ` • PO ${g.poNumber}` : ' • Multi/All POs'} • {g.gstType} ({g.gstRate}%)
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="font-extrabold text-indigo-400">{inr(g.invoiceTotal)}</div>
                  <div className={`text-[10px] ${muted}`}>
                    Taxable {inr(g.taxableValue)} + GST {inr(g.gstAmount)}
                  </div>
                </div>
              </div>

              {g.effectiveCount > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <div className={`rounded-lg border px-2.5 py-1.5 ${bdr}`}>
                    <div className={`text-[10px] ${muted}`}>
                      {stream === 'Reimbursement' ? 'Pass-Through Base' : 'F&F Principal'}
                    </div>
                    <div className="font-mono font-bold text-xs">{inr(g.baseValue)}</div>
                  </div>
                  <div className={`rounded-lg border px-2.5 py-1 ${bdr}`}>
                    <div className="text-[10px] font-bold text-cyan-400">
                      Service Fee (₹ • {g.feeHint})
                    </div>
                    <NumberInput
                      min={0}
                      value={g.serviceFeeAmount}
                      onValueChange={(v) =>
                        setFeeOverrides((prev) => ({
                          ...prev,
                          [g.groupKey]: Math.max(0, Math.round(v || 0)),
                        }))
                      }
                      className={`w-full rounded border px-2 py-0.5 mt-0.5 font-mono text-xs font-bold ${inp}`}
                    />
                  </div>
                  <div className={`rounded-lg border px-2.5 py-1.5 ${bdr}`}>
                    <div className={`text-[10px] ${muted}`}>Pre-GST Taxable</div>
                    <div className="font-mono font-extrabold text-emerald-400 text-xs">
                      {inr(g.taxableValue)}
                    </div>
                  </div>
                </div>
              )}

              {g.ineligibleCount > 0 && (
                <div className="rounded-lg border border-slate-500/40 bg-slate-500/10 px-2.5 py-1.5 text-[11px] text-slate-300">
                  Skipped <strong>{g.ineligibleCount}</strong> non-billable or rejected claim(s).
                </div>
              )}

              {g.alreadyBilledCount > 0 && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Double-Billing Guard skipped <strong>{g.alreadyBilledCount}</strong> item(s) already billed under Invoice{' '}
                    <strong className="font-mono text-amber-200">
                      {g.alreadyBilledInvoiceNos.join(', ')}
                    </strong>.
                  </span>
                </div>
              )}
            </div>
          ))}
        </div>

        {clientGroups.some((g) => g.alreadyBilledCount > 0) && (
          <button
            type="button"
            role="checkbox"
            aria-checked={allowRebillOverride}
            onClick={() => setAllowRebillOverride((v) => !v)}
            className={`w-full flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-[11px] font-semibold transition cursor-pointer ${
              allowRebillOverride
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                : 'border-amber-500/30 bg-amber-500/5 text-amber-300'
            }`}
          >
            <span
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-md border ${
                allowRebillOverride
                  ? 'border-amber-400 bg-amber-500 text-slate-950'
                  : 'border-amber-400/50'
              }`}
            >
              {allowRebillOverride && <CheckCircle2 className="w-3 h-3" />}
            </span>
            <span>Manual Override: Include already-billed items (use only for supplementary re-billing)</span>
          </button>
        )}

        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            Creating {actionableGroups.length} {stream} Proforma Invoice(s) + Auto NetPay Sheet(s)
          </span>
          <strong className="font-mono text-sm text-emerald-400">{inr(grandTotal)}</strong>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
          <button
            type="button"
            onClick={onClose}
            className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={actionableGroups.length === 0}
            onClick={handleGenerate}
            className={`inline-flex items-center gap-1.5 rounded-xl px-5 py-2 font-bold text-white ${
              actionableGroups.length === 0
                ? 'bg-slate-700 opacity-45 cursor-not-allowed'
                : 'bg-gradient-to-r from-indigo-600 to-violet-600 cursor-pointer'
            }`}
          >
            <Send className="w-3.5 h-3.5" /> Send to Client Portal &amp; Billing
          </button>
        </div>
      </div>
    </Modal>
  );
};
