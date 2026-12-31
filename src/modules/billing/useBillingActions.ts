// ============================================================================
// Apxio HRMS — Atomic Enterprise Billing Actions Hook
// Wires: Double-Billing Guard, Proforma -> Approved -> Final IRN (24-Hr Lock),
//        Auto PO Burn (`poUtilized`) + Auto Flagging, CN/DN Sync, Form 16A &
//        Typed Domain Event Emission (`invoice.irn_generated`).
// ============================================================================

import type {
  ClientInvoice,
  CreditDebitNote,
  InvoiceWorkflowStage,
} from '../../types/hrms.types';
import { getTodayIso } from '../../config/statutory.config';
import {
  applyPoBurnDelta,
  checkCreditNoteEligibility,
  checkDuplicatePayrollInvoice,
  getInvoiceWorkflowStage,
  isIrnCancellationLocked,
} from '../../engine/billing.engine';
import { inr } from '../../engine/formatters';
import { emitDomainEvent } from '../../services/eventBus';
import { useWorkspace } from '../../store/WorkspaceContext';

export interface IssueInvoiceParams {
  invoice: ClientInvoice;
  /** Override duplicate-billing block manually when legitimately issuing a supplementary bill */
  allowDuplicateOverride?: boolean;
}

export const useBillingActions = () => {
  const {
    clients,
    setClients,
    setClaims,
    setFnfs,
    invoices,
    setInvoices,
    notes,
    setNotes,
    activeUser,
    logAudit,
    raiseFlag,
    toast,
  } = useWorkspace();

  /** Internal helper to adjust PO utilization & raise a Flag if PO crosses 90% burn */
  const syncPoBurn = (
    clientId: string,
    poNumber: string | undefined,
    deltaAmount: number,
    refDocNo: string,
    clientName: string
  ): void => {
    const res = applyPoBurnDelta(clients, clientId, poNumber, deltaAmount);
    if (!res.updated) {
      const cli = clients.find((c) => c.id === clientId);
      const poCount = cli?.workLocations.reduce((s, l) => s + l.pos.length, 0) ?? 0;
      if (poCount > 1 && !poNumber) {
        toast(
          'PO Burn Not Synced (Select a PO)',
          `${clientName} has ${poCount} POs — ${refDocNo} had no specific PO mapped, so poUtilized was not updated automatically.`,
          'warning'
        );
      }
      return;
    }

    setClients(res.nextClients);
    logAudit(
      activeUser.fullName,
      `Auto-synced PO ${res.matchedPoNumber} burn (${deltaAmount >= 0 ? '+' : ''}${inr(
        deltaAmount
      )}) from ${refDocNo} → ${res.newBurnPct}% utilized`
    );

    if (res.burnAlertTriggered) {
      raiseFlag({
        channel: 'Internal Flag',
        category: 'Client PO Exhausted / Expired',
        priority: res.newBurnPct >= 100 ? 'Urgent' : 'High',
        title: `PO ${res.matchedPoNumber} at ${res.newBurnPct}% Burn (${clientName})`,
        description: `Issued ${refDocNo} (${inr(deltaAmount)}). PO utilization reached ${inr(
          res.newUtilized
        )} of ${inr(res.budget)} budget. Request PO amendment/renewal immediately.`,
        assignedToRole: 'Finance Checker',
        linkedModule: 'billing',
        linkedEntityRef: res.matchedPoNumber,
        linkedEntityName: refDocNo,
        clientName,
      });
    }
  };

  /**
   * Issues a new Invoice (Proforma or Final IRN) with:
   *  1. Double-Billing Guard on Payroll Cycle + PO
   *  2. Automatic `billedInvoiceNo` stamping on Reimbursements & F&F
   *  3. Auto PO Burn sync + `invoice.irn_generated` event when created directly as `Final IRN`
   */
  const issueClientInvoice = ({
    invoice,
    allowDuplicateOverride = false,
  }: IssueInvoiceParams): boolean => {
    if (invoice.category === 'Payroll' && !allowDuplicateOverride) {
      const dup = checkDuplicatePayrollInvoice(
        invoices,
        invoice.clientId,
        invoice.billingMonth,
        invoice.poNumber
      );
      if (dup) {
        toast(
          'Double-Billing Guard Triggered',
          `${dup.invoiceNo} already covers ${invoice.clientName} (${invoice.billingMonth}${
            dup.poNumber ? ` • PO ${dup.poNumber}` : ''
          }). Issue a Debit Note or enable Supplementary Override.`,
          'warning'
        );
        return false;
      }
    }

    const stage = getInvoiceWorkflowStage(invoice);
    const stampedInvoice: ClientInvoice = {
      ...invoice,
      workflowStage: stage,
      irnStatus: stage === 'Final IRN' ? 'IRN Generated' : 'Pending IRN',
      irnIssuedAt: stage === 'Final IRN' ? new Date().toISOString() : undefined,
      form16AStatus: invoice.form16AStatus ?? 'Pending',
    };

    setInvoices((prev) => [stampedInvoice, ...prev]);

    const srcIds = stampedInvoice.sourceIds ?? [];
    if (srcIds.length > 0 && stampedInvoice.category === 'Reimbursement') {
      setClaims((prev) =>
        prev.map((c) =>
          srcIds.includes(c.id) ? { ...c, billedInvoiceNo: stampedInvoice.invoiceNo } : c
        )
      );
    }
    if (srcIds.length > 0 && stampedInvoice.category === 'F&F') {
      setFnfs((prev) =>
        prev.map((f) =>
          srcIds.includes(f.id) ? { ...f, billedInvoiceNo: stampedInvoice.invoiceNo } : f
        )
      );
    }

    if (stage === 'Final IRN') {
      syncPoBurn(
        stampedInvoice.clientId,
        stampedInvoice.poNumber,
        stampedInvoice.taxableValue,
        stampedInvoice.invoiceNo,
        stampedInvoice.clientName
      );
      emitDomainEvent({
        type: 'invoice.irn_generated',
        actor: activeUser.fullName,
        tenantClientId: stampedInvoice.clientId,
        payload: {
          invoiceId: stampedInvoice.id,
          invoiceNo: stampedInvoice.invoiceNo,
          category: stampedInvoice.category,
          billingMonth: stampedInvoice.billingMonth,
          totalAmount: stampedInvoice.totalAmount,
        },
      });
    }

    logAudit(
      activeUser.fullName,
      `Created ${stage} Invoice ${stampedInvoice.invoiceNo} (${stampedInvoice.category} • ${inr(
        stampedInvoice.totalAmount
      )}) for ${stampedInvoice.clientName}`
    );
    toast(
      stage === 'Proforma' ? 'Proforma Invoice Created' : 'Final Tax Invoice Issued',
      `${stampedInvoice.invoiceNo} (${inr(stampedInvoice.totalAmount)}) saved for ${
        stampedInvoice.clientName
      }.`
    );
    return true;
  };

  /**
   * Advances invoice stage: Proforma -> Client Approved -> Final IRN (or Cancelled within 24h)
   */
  const advanceInvoiceStage = (
    invoiceId: string,
    nextStage: InvoiceWorkflowStage
  ): boolean => {
    const inv = invoices.find((i) => i.id === invoiceId);
    if (!inv) return false;

    const currentStage = getInvoiceWorkflowStage(inv);
    if (currentStage === nextStage) return true;

    if (nextStage === 'Cancelled' && isIrnCancellationLocked(inv)) {
      toast(
        '24-Hour IRN Lock Active',
        `${inv.invoiceNo} exceeded the 24-hour NIC cancellation window. Issue a GST Credit Note (CN) instead.`,
        'warning'
      );
      return false;
    }

    const becameFinal = currentStage !== 'Final IRN' && nextStage === 'Final IRN';
    const cancelledFromFinal = currentStage === 'Final IRN' && nextStage === 'Cancelled';

    setInvoices((prev) =>
      prev.map((x) =>
        x.id === invoiceId
          ? {
              ...x,
              workflowStage: nextStage,
              irnStatus: nextStage === 'Final IRN' ? 'IRN Generated' : 'Pending IRN',
              irnIssuedAt: becameFinal ? new Date().toISOString() : x.irnIssuedAt,
            }
          : x
      )
    );

    if (becameFinal) {
      syncPoBurn(inv.clientId, inv.poNumber, inv.taxableValue, inv.invoiceNo, inv.clientName);
      emitDomainEvent({
        type: 'invoice.irn_generated',
        actor: activeUser.fullName,
        tenantClientId: inv.clientId,
        payload: {
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          category: inv.category,
          billingMonth: inv.billingMonth,
          totalAmount: inv.totalAmount,
        },
      });
    }

    if (nextStage === 'Cancelled') {
      if (cancelledFromFinal) {
        syncPoBurn(inv.clientId, inv.poNumber, -inv.taxableValue, `${inv.invoiceNo} (Cancelled)`, inv.clientName);
      }
      if (inv.category === 'Reimbursement') {
        setClaims((prev) =>
          prev.map((c) =>
            c.billedInvoiceNo === inv.invoiceNo ? { ...c, billedInvoiceNo: undefined } : c
          )
        );
      }
      if (inv.category === 'F&F') {
        setFnfs((prev) =>
          prev.map((f) =>
            f.billedInvoiceNo === inv.invoiceNo ? { ...f, billedInvoiceNo: undefined } : f
          )
        );
      }
    }

    logAudit(
      activeUser.fullName,
      `Moved invoice ${inv.invoiceNo} from ${currentStage} → ${nextStage}`
    );
    toast(
      `Invoice ${nextStage}`,
      `${inv.invoiceNo} updated to ${nextStage}.${
        becameFinal ? ' PO Burn synced & 24-hr IRN window started.' : ''
      }`,
      nextStage === 'Cancelled' ? 'warning' : 'success'
    );
    return true;
  };

  /** Issues a Credit Note (CN -, capped at remaining eligible balance) or Debit Note (DN +) and auto-adjusts mapped PO utilization */
  const issueCreditDebitNote = (note: CreditDebitNote): boolean => {
    const linkedInv = invoices.find((i) => i.id === note.invoiceId);
    if (!linkedInv) {
      toast('Invoice Not Found', 'Select a valid finalized invoice first.', 'warning');
      return false;
    }
    if (note.type === 'CN') {
      const check = checkCreditNoteEligibility(linkedInv, notes, note.taxableAmount);
      if (!check.allowed) {
        toast('Credit Note Cap Exceeded', check.reason ?? 'Amount exceeds remaining eligible balance.', 'warning');
        return false;
      }
    }

    setNotes((prev) => [note, ...prev]);

    const poToSync = note.poNumber || linkedInv.poNumber;
    const delta = note.type === 'CN' ? -note.taxableAmount : note.taxableAmount;

    syncPoBurn(note.clientId, poToSync, delta, note.noteNo, note.clientName);
    logAudit(
      activeUser.fullName,
      `Issued ${note.type} ${note.noteNo} (${inr(note.totalAmount)}) against ${note.invoiceNo}`
    );
    toast(
      `${note.type} Issued & PO Synced`,
      `${note.noteNo} (${inr(note.totalAmount)}) linked to ${note.invoiceNo}.`
    );
    return true;
  };

  /** Updates Form 16A / 26AS TDS Certificate tracking on an invoice */
  const updateInvoiceForm16A = (
    invoiceId: string,
    patch: {
      form16ACertNo?: string;
      form16AQuarter?: string;
      form16AStatus: 'Pending' | 'Received' | 'Matched 26AS';
    }
  ): void => {
    setInvoices((prev) =>
      prev.map((inv) =>
        inv.id === invoiceId
          ? {
              ...inv,
              form16ACertNo: patch.form16ACertNo?.trim().toUpperCase() || inv.form16ACertNo,
              form16AQuarter: patch.form16AQuarter || inv.form16AQuarter || getTodayIso().slice(0, 7),
              form16AStatus: patch.form16AStatus,
            }
          : inv
      )
    );
    toast('Form 16A Updated', `TDS certificate status set to ${patch.form16AStatus}.`);
  };

  return {
    issueClientInvoice,
    advanceInvoiceStage,
    issueCreditDebitNote,
    updateInvoiceForm16A,
  };
};
