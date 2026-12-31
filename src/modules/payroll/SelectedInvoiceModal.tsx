import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Send,
} from 'lucide-react';
import type { ClientInvoice, PayrollRow } from '../../types/hrms.types';
import { getTodayIso } from '../../config/statutory.config';
import { readMasterRules } from '../../services/masterRules.store';
import { addMonths, inr } from '../../engine/formatters';
import { getInvoiceWorkflowStage, resolveClientBillingMeta } from '../../engine/billing.engine';
import { buildNetPayReviewSheet } from '../../engine/netPaySheet.engine';
import { useNetPaySheets } from '../../services/finance.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { useBillingActions } from '../billing/useBillingActions';

interface SelectedInvoiceModalProps {
  dark: boolean;
  selectedRows: PayrollRow[];
  onClose: () => void;
  onSuccess: () => void;
}

export const SelectedInvoiceModal: React.FC<SelectedInvoiceModalProps> = ({
  dark,
  selectedRows,
  onClose,
  onSuccess,
}) => {
  const {
    activeCycle,
    clients,
    associates,
    invoices,
    getClientBillingOffice,
    mintInvoiceNo,
    activeUser,
    logAudit,
    toast,
  } = useWorkspace();
  const { issueClientInvoice } = useBillingActions();
  const { updateSheets } = useNetPaySheets();
  const { bdr, muted } = getThemeClasses(dark);

  const [dueDate, setDueDate] = useState(addMonths(getTodayIso(), 1));
  const [includeSetupFees, setIncludeSetupFees] = useState(true);
  const [allowRebillOverride, setAllowRebillOverride] = useState(false);

  // Group selected payroll rows by Client Account (auto-splits if multiple clients selected!)
  const clientGroups = useMemo(() => {
    const ascMap = new Map(associates.map((a) => [a.id, a]));
    const activePayrollInvoices = invoices.filter(
      (i) => i.category === 'Payroll' && getInvoiceWorkflowStage(i) !== 'Cancelled' && i.billingMonth === activeCycle
    );

    const grouped = new Map<string, PayrollRow[]>();
    selectedRows.forEach((r) => {
      const asc = ascMap.get(r.associateId);
      if (!asc) return;
      const list = grouped.get(asc.clientId) ?? [];
      list.push(r);
      grouped.set(asc.clientId, list);
    });

    return Array.from(grouped.entries()).map(([clientId, rows]) => {
      const client = clients.find((c) => c.id === clientId);
      const cliInvs = activePayrollInvoices.filter((i) => i.clientId === clientId);
      const billedAscInvoiceMap = new Map<string, string[]>();
      cliInvs.forEach((inv) => {
        const invLabel = `${inv.invoiceNo} (${getInvoiceWorkflowStage(inv)})`;
        (inv.sourceIds ?? []).forEach((id) => {
          const prev = billedAscInvoiceMap.get(id) ?? [];
          if (!prev.includes(invLabel)) prev.push(invLabel);
          billedAscInvoiceMap.set(id, prev);
        });
      });

      const legacyWholeInvs = cliInvs.filter((i) => !i.sourceIds || i.sourceIds.length === 0);
      const legacyWholeInvoiceLabels = legacyWholeInvs.map(
        (i) => `${i.invoiceNo} (${getInvoiceWorkflowStage(i)})`
      );
      const hasLegacyWholeInv = legacyWholeInvs.length > 0;

      const unbilledRows = rows.filter((r) => !billedAscInvoiceMap.has(r.associateId));
      const alreadyBilledRows = rows.filter((r) => billedAscInvoiceMap.has(r.associateId));
      const alreadyBilledCount = alreadyBilledRows.length;
      const alreadyBilledInvoiceLabels = Array.from(
        new Set(alreadyBilledRows.flatMap((r) => billedAscInvoiceMap.get(r.associateId) ?? []))
      );
      const effectiveRows = allowRebillOverride ? rows : unbilledRows;

      // Determine unique location / PO / SEZ status from the selected rows
      const uniqueLocs = Array.from(
        new Set(effectiveRows.map((r) => ascMap.get(r.associateId)?.location ?? '').filter(Boolean))
      );
      const uniquePos = Array.from(
        new Set(effectiveRows.map((r) => ascMap.get(r.associateId)?.poNumber ?? '').filter(Boolean))
      );
      const billMeta = client
        ? resolveClientBillingMeta(
            client,
            getClientBillingOffice(clientId),
            uniqueLocs.length === 1 ? uniqueLocs[0] : undefined,
            uniquePos.length === 1 ? uniquePos[0] : undefined
          )
        : null;
      const billingState = billMeta?.statePrefixInput || client?.state || client?.gstin;
      const gstType: 'CGST+SGST' | 'IGST' | 'SEZ-LUT (0%)' = billMeta?.gstType ?? 'IGST';
      const gstRate = billMeta?.gstRate ?? 18;

      const previewSheet = client
        ? buildNetPayReviewSheet({
            invoiceId: 'preview',
            invoiceNo: 'PREVIEW',
            client,
            cycle: activeCycle,
            payrollRows: effectiveRows,
            associates,
            includeSetupFees,
            gstType,
            gstRate,
            generatedBy: activeUser.fullName,
            poNumber: uniquePos.length === 1 ? uniquePos[0] : undefined,
            locationLabel: uniqueLocs.length === 1 ? uniqueLocs[0] : undefined,
            agency: getClientBillingOffice(clientId),
          })
        : null;

      return {
        clientId,
        client,
        selectedCount: rows.length,
        effectiveRows,
        alreadyBilledCount,
        alreadyBilledInvoiceLabels,
        hasLegacyWholeInv,
        legacyWholeInvoiceLabels,
        billingState,
        gstType,
        gstRate,
        locationLabel: uniqueLocs.length === 1 ? uniqueLocs[0] : undefined,
        poNumber: uniquePos.length === 1 ? uniquePos[0] : undefined,
        previewSheet,
      };
    });
  }, [selectedRows, associates, clients, invoices, activeCycle, includeSetupFees, allowRebillOverride, activeUser.fullName, getClientBillingOffice]);

  const actionableGroups = clientGroups.filter(
    (g) => g.client && g.effectiveRows.length > 0 && g.previewSheet
  );
  const grandTotal = actionableGroups.reduce(
    (s, g) => s + (g.previewSheet?.totals.invoiceTotal ?? 0),
    0
  );

  const handleGenerate = (): void => {
    if (actionableGroups.length === 0) {
      toast(
        'Nothing Eligible to Invoice',
        'All selected associates are already billed for this cycle.',
        'warning'
      );
      return;
    }

    let createdCount = 0;
    const todayIso = getTodayIso();

    actionableGroups.forEach((g, idx) => {
      if (!g.client || !g.previewSheet) return;
      const invNo = mintInvoiceNo('Payroll', activeCycle, g.billingState);
      const invId = `inv-sel-${Date.now()}-${idx}`;
      const sheet = buildNetPayReviewSheet({
        invoiceId: invId,
        invoiceNo: invNo,
        client: g.client,
        cycle: activeCycle,
        payrollRows: g.effectiveRows,
        associates,
        includeSetupFees,
        gstType: g.gstType,
        gstRate: g.gstRate,
        generatedBy: activeUser.fullName,
        poNumber: g.poNumber,
        locationLabel: g.locationLabel,
        agency: getClientBillingOffice(g.client.id),
      });

      const draftInvoice: ClientInvoice = {
        id: invId,
        invoiceNo: invNo,
        clientId: g.client.id,
        clientName: g.client.name,
        category: 'Payroll',
        billingMonth: activeCycle,
        issueDate: todayIso,
        dueDate: dueDate || addMonths(todayIso, 1),
        sacCode: readMasterRules().commercial.defaultSacCode,
        baseValue: sheet.totals.employerCtc,
        serviceFeeAmount: sheet.totals.agencyFees,
        taxableValue: sheet.totals.taxableValue,
        gstType: g.gstType,
        gstRate: g.gstRate,
        gstAmount: sheet.totals.gstAmount,
        totalAmount: sheet.totals.invoiceTotal,
        workflowStage: 'Proforma',
        irnStatus: 'Pending IRN',
        locationLabel: g.locationLabel,
        poNumber: g.poNumber,
        sourceIds: g.effectiveRows.map((r) => r.associateId),
        setupFeesIncluded: sheet.totals.setupFees || undefined,
        payments: [],
        lineSummary: `Selected Manpower (${sheet.totals.headcount} Associates${
          g.poNumber ? ` • PO ${g.poNumber}` : ''
        }) + Auto NetPay Sheet`,
      };

      // Associate-level guard is already enforced above, so pass allowDuplicateOverride: true for split/Batch-2 billing
      const ok = issueClientInvoice({
        invoice: draftInvoice,
        allowDuplicateOverride: true,
      });
      if (ok) {
        updateSheets((prev) => [sheet, ...prev]);
        logAudit(
          activeUser.fullName,
          `Sent Draft Invoice ${invNo} + Auto NetPay Sheet (${sheet.totals.headcount} assoc.) to ${g.client.name} Client Portal`
        );
        createdCount += 1;
      }
    });

    if (createdCount > 0) {
      toast(
        `Sent ${createdCount} Draft Invoice${createdCount === 1 ? '' : 's'} + NetPay Sheet`,
        'Ready in Client Billing AND Client Portal → 4. Invoices & Proforma for client review & approval!'
      );
      onSuccess();
    }
  };

  return (
    <Modal
      title={`Raise Draft Invoice + Auto NetPay Sheet (${selectedRows.length} Selected)`}
      subtitle="Auto-splits per client, attaches itemized NetPay Review Sheet & pushes directly to Client Portal for approval"
      onClose={onClose}
      dark={dark}
      maxW="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div>
            <label className={`block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>
              Invoice Payment Due Date *
            </label>
            <DatePicker value={dueDate} onChange={setDueDate} dark={dark} />
          </div>
          <button
            type="button"
            role="checkbox"
            aria-checked={includeSetupFees}
            onClick={() => setIncludeSetupFees((v) => !v)}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition cursor-pointer ${
              includeSetupFees
                ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-200'
                : `${bdr} ${muted}`
            }`}
          >
            <span
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-md border ${
                includeSetupFees
                  ? 'border-indigo-400 bg-indigo-500 text-white'
                  : 'border-slate-500/60'
              }`}
            >
              {includeSetupFees && <CheckCircle2 className="w-3 h-3" />}
            </span>
            <span>Include New-Joinee Setup Fees</span>
          </button>
        </div>

        {/* Per-Client Draft Previews */}
        <div className="space-y-2.5">
          {clientGroups.map((g) => (
            <div key={g.clientId} className={`rounded-xl border p-3.5 space-y-2 text-xs ${bdr}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-extrabold text-sm flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-indigo-400" />
                    {g.client?.name ?? 'Unknown Client'}
                  </div>
                  <div className={`text-[10px] ${muted}`}>
                    {g.effectiveRows.length} associate(s) included
                    {g.poNumber ? ` • PO ${g.poNumber}` : ' • Multi/All POs'} • {g.gstType} ({g.gstRate}%)
                  </div>
                </div>
                {g.previewSheet && (
                  <div className="text-right font-mono">
                    <div className="font-extrabold text-indigo-400">
                      {inr(g.previewSheet.totals.invoiceTotal)}
                    </div>
                    <div className={`text-[10px] ${muted}`}>
                      CTC {inr(g.previewSheet.totals.employerCtc)} • Fee {inr(g.previewSheet.totals.agencyFees)}
                      {g.previewSheet.totals.setupFees > 0
                        ? ` • Setup ${inr(g.previewSheet.totals.setupFees)}`
                        : ''}
                    </div>
                  </div>
                )}
              </div>

              {g.alreadyBilledCount > 0 && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Double-Billing Guard skipped <strong>{g.alreadyBilledCount}</strong> associate(s) already billed in {activeCycle} under Invoice{' '}
                    <strong className="font-mono text-amber-200">
                      {g.alreadyBilledInvoiceLabels.join(', ')}
                    </strong>.
                  </span>
                </div>
              )}

              {g.hasLegacyWholeInv && (
                <div className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-300">
                  Note: Existing full-client Payroll invoice{' '}
                  <strong className="font-mono text-cyan-200">
                    {g.legacyWholeInvoiceLabels.join(', ')}
                  </strong>{' '}
                  already exists for {activeCycle}. Verify before sending.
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
            <span>Manual Override: Include already-billed associates (use only for supplementary re-billing)</span>
          </button>
        )}

        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            Creating {actionableGroups.length} Proforma Invoice(s) + Auto NetPay Review Sheet(s)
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