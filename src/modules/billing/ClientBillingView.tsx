import React, { useMemo, useState } from 'react';
import {
  Trash2,
  Layers,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FileJson,
  FileSpreadsheet,
  Lock,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Upload,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  ClientInvoice,
  CreditDebitNote,
  InvoiceCategory,
  InvoiceWorkflowStage,
  PaymentEntry,
} from '../../types/hrms.types';
import { getFinancialYearLabel, getFyQuarterLabel, getTodayIso } from '../../config/statutory.config';
import { readMasterRules } from '../../services/masterRules.store';
import { addMonths, compactInr, downloadFile, inr } from '../../engine/formatters';
import {
  buildAssociateBillingBackupCsv,
  buildTallyZohoAccountingCsv,
  checkCreditNoteEligibility,
  checkDuplicatePayrollInvoice,
  computeAutoBillingAmount,
  computeReceivablesAging,
  getInvoiceFinancials,
  resolveClientBillingMeta,
} from '../../engine/billing.engine';
import { buildNicEInvoiceJsonV11 } from '../../engine/exporters.engine';
import { buildRcmEInvoicePayload, evaluateImsComplianceSummary, type RcmDocumentType } from '../../engine/gstRcmAndIms.engine';
import { useConsultants } from '../../services/consultants.store';
import { openBrandedPrintWindow } from '../../engine/brandedPrint.engine';
import { buildEnterpriseCreditDebitNotePdfHtml, buildEnterpriseInvoicePdfHtml } from '../../engine/invoicePrint.engine';
import { buildGstr1Json } from '../../engine/accountingJv.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { KpiCard } from '../../components/ui/KpiCard';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { StatusPill } from '../../components/ui/StatusPill';
import { SavedFilterPresetsBar } from '../../components/shared/SavedFilterPresetsBar';
import { useBillingActions } from './useBillingActions';
import { useNetPaySheets } from '../../services/finance.store';
import { buildFnfNetPaySheet, buildNetPayReviewSheet, buildReimbursementNetPaySheet } from '../../engine/netPaySheet.engine';
import { NetPaySheetReviewModal } from '../../components/ui/NetPaySheetReviewModal';
import { DatePicker } from '../../components/ui/DatePicker';
import { NumberInput } from '../../components/ui/NumberInput';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { VanAnd26AsReconModal } from './VanAnd26AsReconModal';
type BillingTabKey = 'all' | InvoiceCategory | 'cndn' | 'form16a';
type BillingStatusFilterKey =
  | 'ALL'
  | 'Proforma'
  | 'Unpaid'
  | 'Partial'
  | 'Overdue'
  | 'Paid'
  | 'Cancelled';
export const ClientBillingView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    clients,
    associates,
    payrollRows,
    claims,
    fnfs,
    invoices,
    setInvoices,
    deleteInvoices,
    notes,
    setNotes,
    agencyProfile,
    toast,
  } = useWorkspace();
  const {
    issueClientInvoice,
    advanceInvoiceStage,
    issueCreditDebitNote,
    updateInvoiceForm16A,
  } = useBillingActions();
  const { updateSheets: updateNetPaySheets, getSheetForInvoice } = useNetPaySheets();
  const { activeUser, effectivePermissions, logAudit, mintInvoiceNo, mintNoteNo, getClientBillingOffice, raiseFlag } = useWorkspace();
  const [reviewSheetInvId, setReviewSheetInvId] = useState<string | null>(null);
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const [billingTab, setBillingTab] = useState<BillingTabKey>('all');
  const [billingStatusFilter, setBillingStatusFilter] = useState<BillingStatusFilterKey>('ALL');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 180);
  const [clientFilter, setClientFilter] = useState('ALL');
  const [previewInvId, setPreviewInvId] = useState<string | null>(null);
  const [genInvOpen, setGenInvOpen] = useState(false);
  const [payInvId, setPayInvId] = useState<string | null>(null);
  const [payAdviceTab, setPayAdviceTab] = useState<'add' | 'manage'>('add');
  const [editingPayId, setEditingPayId] = useState<string | null>(null);
  const [cnDnOpen, setCnDnOpen] = useState(false);
  const [allowExcessDn, setAllowExcessDn] = useState(false);
  const [form16AInvId, setForm16AInvId] = useState<string | null>(null);
  const [vanReconOpen, setVanReconOpen] = useState(false);
  const [editInv, setEditInv] = useState<{
    id: string;
    invoiceNo: string;
    clientName: string;
    taxableValue: number;
    gstRate: number;
    gstType: ClientInvoice['gstType'];
    dueDate: string;
    poNumber: string;
    lineSummary: string;
  } | null>(null);
  const [invoiceSnapshots, setInvoiceSnapshots] = useState<
    Record<string, { taxableValue: number; gstRate: number; gstAmount: number; totalAmount: number; dueDate: string; poNumber?: string; lineSummary: string; savedAt: string; flagTicketNo?: string }>
  >({});
  const [bulkGstOpen, setBulkGstOpen] = useState(false);
  const { advisors: allAdvisors } = useConsultants();
  const [rcmModalOpen, setRcmModalOpen] = useState(false);
  const [rcmForm, setRcmForm] = useState<{
    sourceMode: 'advisor' | 'adhoc';
    advisorId: string;
    docType: RcmDocumentType;
    supplierName: string;
    sacCode: string;
    taxableValue: number;
    gstRate: number;
    description: string;
  }>({
    sourceMode: 'advisor',
    advisorId: '',
    docType: 'RCMDOM',
    supplierName: '',
    sacCode: '998513',
    taxableValue: 0,
    gstRate: 18,
    description: '',
  });
  const [selInvIds, setSelInvIds] = useState<string[]>([]);
  const handleDeleteInvoicesWithSequenceReclaim = (targetIds: string[]): void => {
    if (targetIds.length === 0) return;
    const { deleted, skippedFinal } = deleteInvoices(targetIds);
    if (deleted.length === 0) {
      toast(
        'Cannot Delete Finalized Invoices',
        'Only Draft Proforma invoices (or Client Approved via Super Admin) can be deleted. Final IRN invoices must use Cancel or Credit Note (GST Rule 48).',
        'warning'
      );
      return;
    }
    const delIdSet = new Set(deleted.map((i) => i.id));
    updateNetPaySheets((prev) => prev.filter((s) => !delIdSet.has(s.invoiceId)));
    logAudit(
      activeUser.fullName,
      `Deleted ${deleted.length} invoice(s) & reclaimed sequence: ${deleted.map((i) => i.invoiceNo).join(', ')}`
    );
    toast(
      'Invoice Deleted & Sequence Preserved',
      skippedFinal > 0
        ? `Deleted ${deleted.length} draft(s) (sequence reclaimed & claims/F&F released); protected ${skippedFinal} Final IRN invoice(s).`
        : `Removed ${deleted.map((i) => i.invoiceNo).join(', ')}. Sequence auto-reclaimed cleanly with zero gap.`,
      'warning'
    );
    setSelInvIds((prev) => prev.filter((id) => !delIdSet.has(id)));
  };
  const handleBulkDeleteDraftInvoices = (): void => {
    handleDeleteInvoicesWithSequenceReclaim(selInvIds);
  };
  const [bulkGstCsv, setBulkGstCsv] = useState(
    'InvoiceNo,ClientGSTIN,TaxableValue,GSTPercent,IRN,AckNo,AckDate\nMHPAY100012627,27AAACH2702H1Z0,150000,18,8f2d9b4e1c0a7766554433221100aabbccddeeff00112233445566778899aabb,112610001234567,2026-12-20'
  );
  const [bulkGstReport, setBulkGstReport] = useState<
    { invoiceNo: string; gstinOk: boolean; amountOk: boolean; duplicateIrn: boolean; matchedInvId?: string; message: string }[]
  >([]);
  const todayIso = getTodayIso();
  const [genInvForm, setGenInvForm] = useState<{
    clientId: string;
    category: InvoiceCategory;
    workflowStage: 'Proforma' | 'Final IRN';
    locationLabel: string;
    poNumber: string;
    includeSetupFees: boolean;
    allowDuplicateOverride: boolean;
    billingMonth: string;
    dueDate: string;
    baseValue: number;
    serviceFeeAmount: number;
    taxableValue: number;
    gstRate: number;
    lineSummary: string;
    sourceIds: string[];
    setupFeesIncluded: number;
    skippedAlreadyBilledCount: number;
  }>({
    clientId: clients[0]?.id ?? '',
    category: 'Payroll',
    workflowStage: 'Proforma',
    locationLabel: '',
    poNumber: '',
    includeSetupFees: true,
    allowDuplicateOverride: false,
    billingMonth: activeCycle,
    dueDate: addMonths(todayIso, 1),
    baseValue: 0,
    serviceFeeAmount: 0,
    taxableValue: 0,
    gstRate: 18,
    lineSummary: `Monthly Manpower Supply — ${activeCycle}`,
    sourceIds: [],
    setupFeesIncluded: 0,
    skippedAlreadyBilledCount: 0,
  });
  const [payForm, setPayForm] = useState<{
    date: string;
    amount: number;
    tdsDeducted: number;
    utrRef: string;
    mode: PaymentEntry['mode'];
    remark: string;
  }>({
    date: todayIso,
    amount: 0,
    tdsDeducted: 0,
    utrRef: '',
    mode: 'NEFT/RTGS',
    remark: '',
  });
  const [cnDnForm, setCnDnForm] = useState<{
    type: 'CN' | 'DN';
    invoiceId: string;
    issueDate: string;
    reason: string;
    taxableAmount: number;
    gstRate: number;
  }>({
    type: 'CN',
    invoiceId: invoices[0]?.id ?? '',
    issueDate: todayIso,
    reason: 'Attendance / LOP Billing Adjustment',
    taxableAmount: 5_000,
    gstRate: 18,
  });
  const [f16Form, setF16Form] = useState<{
    certNo: string;
    quarter: string;
    status: 'Pending' | 'Received' | 'Matched 26AS';
  }>(() => {
    const m = new Date().getMonth() + 1;
    const q = Math.ceil((m >= 4 ? m - 3 : m + 9) / 3);
    return {
      certNo: '',
      quarter: `Q${q} ${getFinancialYearLabel(activeCycle)}`,
      status: 'Received',
    };
  });
  // Enriched invoices with 3-stage workflow & financials
  const enrichedInvoices = useMemo(
    () => invoices.map((inv) => ({ inv, fin: getInvoiceFinancials(inv, notes) })),
    [invoices, notes]
  );
  const clientScoped = useMemo(
    () => enrichedInvoices.filter(({ inv }) => clientFilter === 'ALL' || inv.clientId === clientFilter),
    [enrichedInvoices, clientFilter]
  );
  const scopedNotes = useMemo(
    () => notes.filter((n) => clientFilter === 'ALL' || n.clientId === clientFilter),
    [notes, clientFilter]
  );
  // Portfolio KPIs (excludes Cancelled; Proformas tracked separately so AR isn't inflated)
  const finalScoped = clientScoped.filter((x) => x.fin.workflowStage === 'Final IRN');
  const proformaCount = clientScoped.filter(
    (x) => x.fin.workflowStage === 'Proforma' || x.fin.workflowStage === 'Client Approved'
  ).length;
  const totalNetBilled = finalScoped.reduce((s, x) => s + x.fin.netReceivable, 0);
  const totalCollected = finalScoped.reduce((s, x) => s + x.fin.totalSettled, 0);
  const totalCashOnly = finalScoped.reduce((s, x) => s + x.fin.cashReceived, 0);
  const totalTdsOnly = finalScoped.reduce((s, x) => s + x.fin.tdsTotal, 0);
  const totalOutstanding = finalScoped.reduce((s, x) => s + x.fin.outstanding, 0);
  const partialCount = finalScoped.filter((x) => x.fin.status === 'Partial').length;
  const overdueCount = finalScoped.filter((x) => x.fin.status === 'Overdue').length;
  const totalCN = scopedNotes.filter((n) => n.type === 'CN').reduce((s, n) => s + n.totalAmount, 0);
  const totalDN = scopedNotes.filter((n) => n.type === 'DN').reduce((s, n) => s + n.totalAmount, 0);
  const netCnDn = totalDN - totalCN;
  const aging = useMemo(
    () =>
      computeReceivablesAging(
        clientScoped.map((x) => x.inv),
        notes
      ),
    [clientScoped, notes]
  );
  const tdsInvoices = useMemo(
    () => clientScoped.filter((x) => x.fin.tdsTotal > 0),
    [clientScoped]
  );
  const visibleInvoices = useMemo(() => {
    return clientScoped.filter(({ inv, fin }) => {
      if (
        billingTab !== 'all' &&
        billingTab !== 'cndn' &&
        billingTab !== 'form16a' &&
        inv.category !== billingTab
      ) {
        return false;
      }
      if (billingStatusFilter !== 'ALL' && fin.status !== billingStatusFilter) return false;
      if (
        debouncedSearch.trim() &&
        !`${inv.invoiceNo} ${inv.clientName} ${inv.category} ${inv.poNumber ?? ''} ${inv.locationLabel ?? ''} ${inv.lineSummary}`
          .toLowerCase()
          .includes(debouncedSearch.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [clientScoped, billingTab, billingStatusFilter, debouncedSearch]);
  const categoryCounts: Record<InvoiceCategory, number> = {
    Payroll: clientScoped.filter((x) => x.inv.category === 'Payroll').length,
    Reimbursement: clientScoped.filter((x) => x.inv.category === 'Reimbursement').length,
    'F&F': clientScoped.filter((x) => x.inv.category === 'F&F').length,
    Advisor: clientScoped.filter((x) => x.inv.category === 'Advisor').length,
  };
  const categoryBadge = (cat: InvoiceCategory): string =>
    cat === 'Payroll'
      ? 'bg-indigo-500/15 text-indigo-400'
      : cat === 'Reimbursement'
      ? 'bg-cyan-500/15 text-cyan-400'
      : cat === 'Advisor'
      ? 'bg-amber-500/15 text-amber-400'
      : 'bg-fuchsia-500/15 text-fuchsia-400';
  const stageBadge = (stage: InvoiceWorkflowStage): string => {
    if (stage === 'Final IRN') return 'bg-emerald-500/15 text-emerald-400';
    if (stage === 'Client Approved') return 'bg-cyan-500/15 text-cyan-400';
    if (stage === 'Cancelled') return 'bg-slate-500/20 text-slate-400 line-through';
    return 'bg-amber-500/15 text-amber-300';
  };
  /** Recomputes auto-billing fields whenever Client, Stream, Site, PO, Cycle, or Setup Fee toggle changes */
  const recalcInvoiceForm = (
    nextClientId: string,
    nextCategory: InvoiceCategory,
    nextLoc: string,
    nextPo: string,
    nextIncludeSetup: boolean,
    nextMonth: string
  ) => {
    const auto = computeAutoBillingAmount(
      nextClientId,
      nextCategory,
      clients,
      associates,
      payrollRows,
      claims,
      fnfs,
      {
        locationLabel: nextLoc || undefined,
        poNumber: nextPo || undefined,
        includeSetupFees: nextIncludeSetup,
        billingMonth: nextMonth,
        existingInvoices: invoices,
      }
    );
    return {
      baseValue: auto.baseValue,
      serviceFeeAmount: auto.serviceFeeAmount,
      taxableValue: auto.taxable,
      gstRate: nextCategory === 'Reimbursement' ? (auto.isSezLut ? 0 : 18) : (auto.isSezLut ? 0 : 18),
      lineSummary: auto.summary,
      sourceIds: auto.sourceIds,
      setupFeesIncluded: auto.setupFeeTotal,
      skippedAlreadyBilledCount: auto.skippedAlreadyBilledCount,
    };
  };
  const openGenerateInvoiceModal = (defaultCategory: InvoiceCategory = 'Payroll'): void => {
    if (clients.length === 0) {
      toast(
        'Onboard a Client First',
        'Please onboard a Client in Client 360° before generating GST invoices.',
        'warning'
      );
      return;
    }
    const cid =
      clientFilter !== 'ALL' && clients.some((c) => c.id === clientFilter)
        ? clientFilter
        : clients[0].id;
    const calc = recalcInvoiceForm(cid, defaultCategory, '', '', true, activeCycle);
    setGenInvForm({
      clientId: cid,
      category: defaultCategory,
      workflowStage: 'Proforma',
      locationLabel: '',
      poNumber: '',
      includeSetupFees: true,
      allowDuplicateOverride: false,
      billingMonth: activeCycle,
      dueDate: addMonths(todayIso, 1),
      ...calc,
    });
    setGenInvOpen(true);
  };
  const openRecordPaymentModal = (
    inv: ClientInvoice,
    entry?: PaymentEntry,
    defaultTab: 'add' | 'manage' = 'add'
  ): void => {
    const fin = getInvoiceFinancials(inv, notes);
    if (entry) {
      setEditingPayId(entry.id);
      setPayAdviceTab('add');
      setPayForm({
        date: entry.date,
        amount: entry.amount,
        tdsDeducted: entry.tdsDeducted,
        utrRef: entry.utrRef,
        mode: entry.mode,
        remark: entry.remark ?? '',
      });
    } else {
      setEditingPayId(null);
      setPayAdviceTab(fin.outstanding > 0 ? defaultTab : 'manage');
      setPayForm({
        date: todayIso,
        amount: Math.round(fin.outstanding * 0.5),
        tdsDeducted: 0,
        utrRef: '',
        mode: 'NEFT/RTGS',
        remark: '',
      });
    }
    setPayInvId(inv.id);
  };
  const openCnDnModal = (defaultInvId?: string, defaultType: 'CN' | 'DN' = 'CN'): void => {
    const finalizedList = invoices.filter(
      (i) => getInvoiceFinancials(i, notes).workflowStage === 'Final IRN'
    );
    if (finalizedList.length === 0) {
      toast(
        'No Finalized Invoices Yet',
        'Issue at least one Final IRN Tax Invoice before raising a GST Credit / Debit Note.',
        'warning'
      );
      return;
    }
    const safeInvId =
      defaultInvId && finalizedList.some((i) => i.id === defaultInvId)
        ? defaultInvId
        : finalizedList[0].id;
    setCnDnForm({
      type: defaultType,
      invoiceId: safeInvId,
      issueDate: todayIso,
      reason:
        defaultType === 'CN'
          ? 'Attendance / LOP Billing Adjustment'
          : 'Additional Overtime / Rate Revision',
      taxableAmount: 5_000,
      gstRate: 18,
    });
    setAllowExcessDn(false);
    setCnDnOpen(true);
  };
  const downloadBackupAnnexure = (inv: ClientInvoice): void => {
    const res = buildAssociateBillingBackupCsv(inv, associates, payrollRows);
    if (res.rowCount === 0) {
      toast(
        'No Associate Backup Rows',
        'No matching payroll rows found for this invoice scope (or invoice is non-payroll).',
        'warning'
      );
      return;
    }
    downloadFile(res.filename, res.content, 'text/csv');
    toast(
      'Billing Backup Annexure Exported',
      `${res.rowCount} associate line(s) saved (${res.filename}).`
    );
  };
  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  return (
    <>
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Client Billing &amp; GST Invoicing</h1>
          <PageInfoPopover
            dark={dark}
            summary="Proforma → Client Approved → Final IRN (24h Lock) • AR Aging & Form 131 / 168 (ex-16A/26AS)"
            items={[
              'Separate Billing Streams for Payroll, Reimbursements & F&F with Site/PO split and Double-Billing Guard',
              'Auto-syncs Client PO Burn-Rate on Final IRN & Credit/Debit Notes (with 24-hour NIC IRN lock)',
              'Exports NIC e-Invoice JSON v1.1, GSTR-1 JSON, Tally Prime, Zoho Books & Associate Backup Annexures',
              'Tracks Receivables Aging (0–30 / 31–60 / 61+ days), Weighted DSO & Form 131 / Form 168 (ex-16A / 26AS) TDS reconciliation',
            ]}
          />
        </div>
        <div className="flex items-center gap-2">
          <ActionMenu
            label={selInvIds.length > 0 ? `Batch Studio (${selInvIds.length})` : 'Batch Studio'}
            icon={<Layers className="w-3.5 h-3.5 text-cyan-400" />}
            dark={dark}
            items={[
              {
                label: 'Bulk GST / IRN Upload (CSV)',
                subtitle: 'Import IRP IRN hashes, Ack Nos & batch GST updates',
                icon: <Upload className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () => {
                  setBulkGstReport([]);
                  setBulkGstOpen(true);
                },
              },
              {
                label: selInvIds.length > 0 ? `Delete Selected Drafts (${selInvIds.length})` : 'Delete Selected Drafts (Select rows first)',
                subtitle: 'Deletes Proforma Drafts only; Final IRN protected under GST Rule 48',
                icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                disabled: selInvIds.length === 0,
                onClick: handleBulkDeleteDraftInvoices,
              },
              {
                label: 'NIC e-Invoice Bulk JSON (v1.1)',
                subtitle: 'Finalized B2B & SEZWOP Invoices + CN/DN for Govt. IRP',
                icon: <FileJson className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () => {
                  const finalInvs = finalScoped.map((x) => x.inv);
                  if (finalInvs.length === 0 && scopedNotes.length === 0) {
                    toast('Nothing to Export', 'Finalize at least one Tax Invoice first.', 'warning');
                    return;
                  }
                  const res = buildNicEInvoiceJsonV11(
                    finalInvs,
                    scopedNotes,
                    clients,
                    undefined,
                    agencyProfile
                  );
                  downloadFile(res.filename, res.content, res.mimeType);
                  toast(
                    'NIC e-Invoice JSON v1.1 Exported',
                    `Exported ${res.rowCount} Finalized Doc(s) ready for IRP upload.`
                  );
                },
              },
              {
                label: 'GSTR-1 Portal JSON (B2B / CDNR / SEZWOP)',
                subtitle: 'GSTN v3.1.4 JSON ready for GST Offline Tool upload',
                icon: <FileJson className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => {
                  const finalInvs = finalScoped.map((x) => x.inv);
                  if (finalInvs.length === 0 && scopedNotes.length === 0) {
                    toast('Nothing to Export', 'Finalize at least one Tax Invoice or CN/DN first.', 'warning');
                    return;
                  }
                  const res = buildGstr1Json({
                    invoices: finalInvs,
                    notes: scopedNotes,
                    clients,
                    agency: agencyProfile,
                    cycle: activeCycle,
                  });
                  downloadFile(res.filename, res.content, res.mimeType);
                  logAudit(
                    activeUser.fullName,
                    `Exported GSTR-1 JSON (${res.filename}: ${res.b2bCount} B2B, ${res.cdnrCount} CDNR, ${res.sezwopCount} SEZWOP)`
                  );
                  toast(
                    'GSTR-1 JSON Exported',
                    `${res.b2bCount} B2B • ${res.cdnrCount} CDNR • ${res.sezwopCount} SEZWOP doc(s).`
                  );
                },
              },
              {
                label: 'Tally Prime Vouchers (.csv)',
                subtitle: 'Sales, Receipts (with TDS) & Credit/Debit Notes',
                icon: <FileSpreadsheet className="w-3.5 h-3.5 text-amber-400" />,
                onClick: () => {
                  const res = buildTallyZohoAccountingCsv(
                    'tally',
                    clientScoped.map((x) => x.inv),
                    scopedNotes,
                    clients
                  );
                  if (res.rowCount === 0) {
                    toast('No Finalized Vouchers', 'Issue a Final IRN invoice first.', 'warning');
                    return;
                  }
                  downloadFile(res.filename, res.content, 'text/csv');
                  toast('Tally Prime CSV Exported', `${res.rowCount} voucher row(s) downloaded.`);
                },
              },
              {
                label: 'Zoho Books Ledger (.csv)',
                subtitle: 'Invoices & CN/DN formatted for Zoho Books import',
                icon: <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-400" />,
                onClick: () => {
                  const res = buildTallyZohoAccountingCsv(
                    'zoho',
                    clientScoped.map((x) => x.inv),
                    scopedNotes,
                    clients
                  );
                  if (res.rowCount === 0) {
                    toast('No Finalized Entries', 'Issue a Final IRN invoice first.', 'warning');
                    return;
                  }
                  downloadFile(res.filename, res.content, 'text/csv');
                  toast('Zoho Books CSV Exported', `${res.rowCount} entry row(s) downloaded.`);
                },
              },
              {
                label: 'Export Full Billing Ledger (.csv)',
                subtitle: 'Receivables, Workflow Stage, PO, CN/DN, Cash & TDS',
                icon: <Download className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => {
                  if (clientScoped.length === 0) {
                    toast('No Invoices', 'Generate at least one invoice to export.', 'warning');
                    return;
                  }
                  const rows = clientScoped.map(({ inv, fin }) =>
                    [
                      inv.invoiceNo,
                      `"${inv.clientName}"`,
                      inv.category,
                      `"${fin.workflowStage}"`,
                      `"${inv.poNumber ?? ''}"`,
                      inv.billingMonth,
                      inv.issueDate,
                      inv.dueDate,
                      inv.taxableValue,
                      inv.gstType,
                      inv.gstAmount,
                      inv.totalAmount,
                      fin.cnTotal,
                      fin.dnTotal,
                      fin.netReceivable,
                      fin.cashReceived,
                      fin.tdsTotal,
                      fin.outstanding,
                      fin.status,
                    ].join(',')
                  );
                  downloadFile(
                    `Apxio_Client_Billing_Ledger_${activeCycle.replace(' ', '_')}.csv`,
                    [
                      'InvoiceNo,Client,Category,WorkflowStage,PONumber,BillingMonth,IssueDate,DueDate,TaxableINR,GSTType,GSTINR,GrossTotalINR,CreditNotesINR,DebitNotesINR,NetReceivableINR,CashReceivedINR,TDSDeductedINR,OutstandingINR,Status',
                      ...rows,
                    ].join('\n')
                  );
                  toast(
                    'Billing Ledger Exported',
                    `Exported ${clientScoped.length} invoice(s) with PO & workflow stage.`
                  );
                },
              },
            ]}
          />
          <button
            type="button"
            onClick={() => setVanReconOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr}`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" /> VAN / 26AS Recon
          </button>
          <button
            type="button"
            onClick={() => {
              setBulkGstReport([]);
              setBulkGstOpen(true);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr}`}
          >
            <Upload className="w-3.5 h-3.5 text-cyan-400" /> Bulk GST Upload
          </button>
          <button
            type="button"
            onClick={() => openCnDnModal(undefined, 'CN')}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr}`}
          >
            <Edit3 className="w-3.5 h-3.5 text-amber-400" /> CN / DN
          </button>
          <button
            type="button"
            onClick={() =>
              openGenerateInvoiceModal(
                billingTab === 'Payroll' || billingTab === 'Reimbursement' || billingTab === 'F&F'
                  ? billingTab
                  : 'Payroll'
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <Plus className="w-4 h-4" /> New Invoice
          </button>
        </div>
      </div>
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label="Finalized Net Billed"
          value={compactInr(totalNetBilled)}
          sub={`${finalScoped.length} Final IRN • ${proformaCount} Proforma Drafts`}
          accent="text-indigo-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Total Collected (Cash + TDS)"
          value={compactInr(totalCollected)}
          sub={`Cash ${compactInr(totalCashOnly)} • TDS ${inr(totalTdsOnly)} (${
            totalNetBilled > 0 ? Math.round((totalCollected / totalNetBilled) * 100) : 0
          }%)`}
          accent="text-emerald-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Outstanding Receivable"
          value={compactInr(totalOutstanding)}
          sub={`${partialCount} Partial • ${overdueCount} Overdue`}
          accent="text-rose-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="CN / DN Net Adjustment"
          value={`${netCnDn >= 0 ? '+' : '-'}${inr(Math.abs(netCnDn))}`}
          sub={`CN: -${inr(totalCN)} • DN: +${inr(totalDN)}`}
          accent={netCnDn >= 0 ? 'text-cyan-400' : 'text-amber-400'}
          cardCls={card}
          mutedCls={muted}
        />
      </div>
      {/* Phase 4: GST IMS Reconciliation & Jan 2027 RCMDOM / RCMIMP Readiness Bar */}
      {(() => {
        const ims = evaluateImsComplianceSummary(
          clientScoped.map((x) => x.inv),
          scopedNotes
        );
        return (
          <div className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${card}`}>
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-cyan-400">
                <ShieldCheck className="w-4 h-4" /> GST IMS &amp; RCM v1.2 (Eff. 1 Jan 2027)
              </span>
              <span className={muted}>
                IMS Accepted: <strong className="font-mono text-emerald-400">{ims.acceptedCount}/{ims.totalInvoices}</strong>
              </span>
              <span className={muted}>
                Pending IMS Action: <strong className="font-mono text-amber-300">{ims.pendingActionCount}</strong>
              </span>
              {ims.pendingCreditNotesCount > 0 && (
                <span className="rounded-full bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-300">
                  {ims.pendingCreditNotesCount} CN Pending IMS ({inr(ims.creditNoteItcAtRiskInr)} ITC risk)
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const rcmAdvisors = allAdvisors.filter(
                    (a) => a.advisorRcmMode === 'RCMDOM' || a.advisorRcmMode === 'RCMIMP' || !a.consultantGstRegistered
                  );
                  const firstAdv = rcmAdvisors[0];
                  setRcmForm({
                    sourceMode: firstAdv ? 'advisor' : 'adhoc',
                    advisorId: firstAdv?.id ?? '',
                    docType: firstAdv?.advisorRcmMode === 'RCMIMP' ? 'RCMIMP' : 'RCMDOM',
                    supplierName: firstAdv?.fullName ?? '',
                    sacCode: firstAdv?.advisorRcmMode === 'RCMIMP' ? '998314' : '998211',
                    taxableValue: firstAdv ? (firstAdv.monthlyRetainerFee ?? firstAdv.monthlyGross ?? 0) : 0,
                    gstRate: 18,
                    description: firstAdv ? `Advisory Retainer (${activeCycle})` : `RCM Supply (${activeCycle})`,
                  });
                  setRcmModalOpen(true);
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1 text-[11px] font-bold cursor-pointer ${bdr} hover:border-cyan-500 text-cyan-400`}
              >
                <FileJson className="w-3.5 h-3.5" /> Generate RCMDOM / RCMIMP v1.2
              </button>
            </div>
          </div>
        );
      })()}
      {/* Aging & DSO Strip */}
      <div className={`grid grid-cols-2 lg:grid-cols-4 gap-3 rounded-2xl border p-3.5 text-xs ${card}`}>
        <div>
          <div className={muted}>Aging 0–30 Days (Current)</div>
          <div className="font-mono font-extrabold text-emerald-400 mt-0.5">{compactInr(aging.d0_30)}</div>
        </div>
        <div>
          <div className={muted}>Aging 31–60 Days</div>
          <div className="font-mono font-extrabold text-amber-400 mt-0.5">{compactInr(aging.d31_60)}</div>
        </div>
        <div>
          <div className={muted}>Aging 61–90+ Days (Risk)</div>
          <div className="font-mono font-extrabold text-rose-400 mt-0.5">{compactInr(aging.d61_plus)}</div>
        </div>
        <div>
          <div className={muted}>Weighted Avg. DSO (Final IRN)</div>
          <div className="font-mono font-extrabold text-indigo-400 mt-0.5">{aging.avgDso} Days</div>
        </div>
      </div>
      {/* Unified Segmented Stream Tabs */}
      <div
        className={`inline-flex flex-wrap items-center gap-1 rounded-xl border p-1 ${
          dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        {(
          [
            ['all', `All Invoices (${clientScoped.length})`],
            ['Payroll', `Payroll (${categoryCounts.Payroll})`],
            ['Reimbursement', `Reimbursements (${categoryCounts.Reimbursement})`],
            ['F&F', `F&F (${categoryCounts['F&F']})`],
            ['Advisor', `Advisors (${categoryCounts.Advisor})`],
            ['cndn', `CN / DN Register (${scopedNotes.length})`],
            ['form16a', `Form 131 / 168 TDS (${tdsInvoices.length})`],
          ] as const
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            onClick={() => setBillingTab(tabKey)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
              billingTab === tabKey ? 'bg-indigo-600 text-white shadow-sm' : `${muted} hover:text-indigo-400`
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <SavedFilterPresetsBar
        dark={dark}
        moduleKey="client_billing"
        currentFilters={{
          search,
          clientFilter,
          billingStatusFilter,
          billingTab,
        }}
        defaultPresets={[
          { id: 'def-all', name: 'All Invoices', filters: { search: '', clientFilter: 'ALL', billingStatusFilter: 'ALL', billingTab: 'all' } },
          { id: 'def-overdue', name: 'Overdue AR', filters: { search: '', clientFilter: 'ALL', billingStatusFilter: 'Overdue', billingTab: 'all' } },
          { id: 'def-proforma', name: 'Draft Proformas', filters: { search: '', clientFilter: 'ALL', billingStatusFilter: 'Proforma', billingTab: 'all' } },
        ]}
        onApplyPreset={(f) => {
          setSearch(f.search ?? '');
          setClientFilter(f.clientFilter ?? 'ALL');
          if (f.billingStatusFilter) setBillingStatusFilter(f.billingStatusFilter as BillingStatusFilterKey);
          if (f.billingTab) setBillingTab(f.billingTab as typeof billingTab);
        }}
      />
      {/* Search & Filters */}
      <div className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3.5 ${card}`}>
        <div className="relative flex-1 min-w-[200px]">
          <Search className={`w-4 h-4 absolute left-3 top-2.5 ${muted}`} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Invoice No, Client, PO Number, Site or Description..."
            className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs outline-none ${inp}`}
          />
        </div>
        <select
          value={clientFilter}
          onChange={(e) => setClientFilter(e.target.value)}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
        >
          <option value="ALL">All Clients</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        {billingTab !== 'cndn' && billingTab !== 'form16a' && (
          <select
            value={billingStatusFilter}
            onChange={(e) => setBillingStatusFilter(e.target.value as BillingStatusFilterKey)}
            className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
          >
            <option value="ALL">All Statuses</option>
            <option value="Proforma">Proforma / Draft</option>
            <option value="Unpaid">Unpaid</option>
            <option value="Partial">Partial</option>
            <option value="Overdue">Overdue</option>
            <option value="Paid">Paid</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        )}
      </div>
      {/* ====================================================================
          VIEW 1: INVOICE LEDGER (PROFORMA -> APPROVED -> FINAL IRN)
         ==================================================================== */}
      {billingTab !== 'cndn' && billingTab !== 'form16a' && (
        <div className="space-y-3">
          {selInvIds.length > 0 && (() => {
            const selectedProformaCount = visibleInvoices.filter(
              ({ inv, fin }) => selInvIds.includes(inv.id) && fin.workflowStage === 'Proforma'
            ).length;
            return (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/40 bg-indigo-600/10 px-4 py-2.5 text-xs">
                <div className="font-bold text-indigo-300">
                  {selInvIds.length} invoice{selInvIds.length > 1 ? 's' : ''} selected
                  {selectedProformaCount > 0 ? ` (${selectedProformaCount} Proforma)` : ''}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedProformaCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const targets = visibleInvoices.filter(
                          ({ inv, fin }) =>
                            selInvIds.includes(inv.id) && fin.workflowStage === 'Proforma'
                        );
                        targets.forEach(({ inv }) => {
                          advanceInvoiceStage(inv.id, 'Client Approved');
                        });
                        setSelInvIds([]);
                        toast(
                          `Bulk Approved (${targets.length})`,
                          `${targets.length} Proforma invoice(s) marked Client Approved (ready for IRN).`
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Bulk Approve Proformas ({selectedProformaCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleBulkDeleteDraftInvoices}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete Selected Drafts ({selInvIds.length})
                  </button>
                </div>
              </div>
            );
          })()}
        <div className={`rounded-2xl border overflow-hidden ${card}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="px-3 py-3.5 w-8">
                    <input
                      type="checkbox"
                      checked={visibleInvoices.length > 0 && visibleInvoices.every(({ inv }) => selInvIds.includes(inv.id))}
                      onChange={(e) =>
                        setSelInvIds(e.target.checked ? visibleInvoices.map(({ inv }) => inv.id) : [])
                      }
                      aria-label="Select all visible invoices"
                    />
                  </th>
                  <th className="px-4 py-3.5 font-bold">Invoice, Stream &amp; Stage</th>
                  <th className="px-3 py-3.5 font-bold">Client, PO &amp; Due</th>
                  <th className="px-3 py-3.5 font-bold text-right">Invoice + GST</th>
                  <th className="px-3 py-3.5 font-bold text-right">CN / DN</th>
                  <th className="px-3 py-3.5 font-bold text-right">Net Receivable</th>
                  <th className="px-3 py-3.5 font-bold">Received vs. Balance</th>
                  <th className="px-3 py-3.5 font-bold">Status</th>
                  <th className="px-4 py-3.5 font-bold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {visibleInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={9} className={`px-4 py-10 text-center ${muted}`}>
                      {invoices.length === 0
                        ? 'No invoices generated yet. Click "+ New Invoice" to start with a Proforma or Final Tax Invoice.'
                        : 'No invoices found for the selected stream and filters.'}
                    </td>
                  </tr>
                ) : (
                  visibleInvoices.map(({ inv, fin }) => {
                    const isFinal = fin.workflowStage === 'Final IRN';
                    const isCancelled = fin.workflowStage === 'Cancelled';
                    return (
                      <tr key={inv.id} className={`hover:bg-indigo-500/5 ${isCancelled ? 'opacity-55' : ''}`}>
                        <td className="px-3 py-3.5">
                          <input
                            type="checkbox"
                            checked={selInvIds.includes(inv.id)}
                            onChange={(e) =>
                              setSelInvIds((prev) =>
                                e.target.checked
                                  ? Array.from(new Set([...prev, inv.id]))
                                  : prev.filter((id) => id !== inv.id)
                              )
                            }
                            aria-label={`Select invoice ${inv.invoiceNo}`}
                          />
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold">{inv.invoiceNo}</span>
                            <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${categoryBadge(inv.category)}`}>
                              {inv.category}
                            </span>
                            <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${stageBadge(fin.workflowStage)}`}>
                              {fin.workflowStage}
                            </span>
                          </div>
                          <div className={`text-[10px] mt-0.5 ${muted}`}>
                            {inv.billingMonth} • {inv.gstType}
                            {fin.irnLocked24h && (
                              <span className="ml-1.5 inline-flex items-center gap-0.5 text-emerald-400 font-semibold">
                                <Lock className="w-2.5 h-2.5" /> 24h Locked
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="font-bold">{inv.clientName}</div>
                          <div className={`text-[10px] font-mono ${muted}`}>
                            Due: {inv.dueDate}
                            {inv.poNumber ? ` • PO ${inv.poNumber}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono">
                          <div className="font-bold">{inr(inv.totalAmount)}</div>
                          <div className={`text-[10px] ${muted}`}>
                            Tax {inr(inv.taxableValue)} + {inv.gstType === 'SEZ-LUT (0%)' ? '0%' : `${inv.gstRate}%`}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-[11px]">
                          {fin.cnTotal === 0 && fin.dnTotal === 0 ? (
                            <span className={muted}>—</span>
                          ) : (
                            <div className="space-y-0.5">
                              {fin.cnTotal > 0 && <div className="text-rose-400 font-bold">-{inr(fin.cnTotal)}</div>}
                              {fin.dnTotal > 0 && <div className="text-cyan-400 font-bold">+{inr(fin.dnTotal)}</div>}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono font-extrabold text-indigo-400">
                          {inr(fin.netReceivable)}
                        </td>
                        <td className="px-3 py-3.5 min-w-[170px]">
                          {!isFinal ? (
                            <span className={`text-[11px] ${muted}`}>
                              {isCancelled ? 'Voided / Cancelled' : 'Awaiting Client Sign-Off & IRN'}
                            </span>
                          ) : (
                            <>
                              <div className="flex justify-between font-mono text-[11px] mb-1">
                                <span className="text-emerald-400 font-bold">{inr(fin.totalSettled)}</span>
                                <span className={fin.outstanding > 0 ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                                  Bal {inr(fin.outstanding)}
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    fin.paidPct === 100
                                      ? 'bg-emerald-500'
                                      : fin.paidPct > 0
                                      ? 'bg-indigo-500'
                                      : 'bg-rose-500/50'
                                  }`}
                                  style={{ width: `${fin.paidPct}%` }}
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => openRecordPaymentModal(inv, undefined, 'manage')}
                                title="Click to manage or add partial payment advices"
                                className={`text-[10px] mt-1 hover:underline cursor-pointer ${muted}`}
                              >
                                {inv.payments.length} advice{inv.payments.length === 1 ? '' : 's'}
                                {fin.tdsTotal > 0 ? ` • TDS ${inr(fin.tdsTotal)}` : ''} ({fin.paidPct}%)
                              </button>
                            </>
                          )}
                        </td>
                        <td className="px-3 py-3.5 space-y-1">
                          <StatusPill status={fin.status} />
                          {fin.workflowStage === 'Final IRN' && (
                            <select
                              aria-label={`IMS Status for ${inv.invoiceNo}`}
                              value={inv.imsStatus ?? 'Pending Action'}
                              onChange={(e) => {
                                const nextIms = e.target.value as NonNullable<ClientInvoice['imsStatus']>;
                                setInvoices((prev) =>
                                  prev.map((x) => (x.id === inv.id ? { ...x, imsStatus: nextIms } : x))
                                );
                                toast('IMS Status Updated', `${inv.invoiceNo} marked ${nextIms}.`);
                              }}
                              className={`block rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${inp}`}
                            >
                              <option value="Pending Action">IMS: Pending</option>
                              <option value="Accepted">IMS: Accepted</option>
                              <option value="Deemed Accepted">IMS: Deemed</option>
                              <option value="Rejected">IMS: Rejected</option>
                            </select>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {fin.workflowStage === 'Proforma' && (
                              <button
                                type="button"
                                onClick={() => advanceInvoiceStage(inv.id, 'Client Approved')}
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                                title="Mark Proforma Approved by Client AP"
                              >
                                Approve <ArrowRight className="w-3 h-3" />
                              </button>
                            )}
                            {fin.workflowStage === 'Client Approved' && (
                              <button
                                type="button"
                                onClick={() => advanceInvoiceStage(inv.id, 'Final IRN')}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                                title="Generate Final IRN & Auto-Sync Client PO Burn"
                              >
                                Final IRN
                              </button>
                            )}
                            {isFinal && (fin.outstanding > 0 || inv.payments.length > 0) && (
                              <button
                                type="button"
                                onClick={() => openRecordPaymentModal(inv, undefined, fin.outstanding > 0 ? 'add' : 'manage')}
                                title="Log partial/full payment advice or manage existing advices"
                                className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer whitespace-nowrap"
                              >
                                {fin.outstanding > 0
                                  ? inv.payments.length > 0
                                    ? `Advices (${inv.payments.length})`
                                    : '+ Pay'
                                  : `Advices (${inv.payments.length})`}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setPreviewInvId(inv.id)}
                              className="rounded-lg bg-indigo-500/15 px-2.5 py-1 text-[11px] font-bold text-indigo-400 hover:bg-indigo-500/25 cursor-pointer"
                            >
                              View
                            </button>
                            {(() => {
                              const canEditDraft =
                                fin.workflowStage === 'Proforma' ||
                                (fin.workflowStage === 'Client Approved' && activeUser.role === 'Super Admin');
                              const hasSnap = Boolean(invoiceSnapshots[inv.id] && !isFinal);
                              const rowItems = [
                                ...(canEditDraft
                                  ? [
                                      {
                                        label:
                                          fin.workflowStage === 'Client Approved'
                                            ? 'Edit Approved Draft (Admin)'
                                            : 'Edit Proforma Draft',
                                        icon: <Edit3 className="w-3.5 h-3.5 text-indigo-400" />,
                                        onClick: () =>
                                          setEditInv({
                                            id: inv.id,
                                            invoiceNo: inv.invoiceNo,
                                            clientName: inv.clientName,
                                            taxableValue: inv.taxableValue,
                                            gstRate: inv.gstRate,
                                            gstType: inv.gstType,
                                            dueDate: inv.dueDate,
                                            poNumber: inv.poNumber ?? '',
                                            lineSummary: inv.lineSummary,
                                          }),
                                      },
                                    ]
                                  : []),
                                ...(hasSnap
                                  ? [
                                      {
                                        label: 'Revert to Snapshot',
                                        subtitle: `Saved ${invoiceSnapshots[inv.id].savedAt}`,
                                        icon: <RotateCcw className="w-3.5 h-3.5 text-amber-400" />,
                                        onClick: () => {
                                          const snap = invoiceSnapshots[inv.id];
                                          setInvoices((prev) =>
                                            prev.map((x) =>
                                              x.id === inv.id
                                                ? {
                                                    ...x,
                                                    taxableValue: snap.taxableValue,
                                                    gstRate: snap.gstRate,
                                                    gstAmount: snap.gstAmount,
                                                    totalAmount: snap.totalAmount,
                                                    dueDate: snap.dueDate,
                                                    poNumber: snap.poNumber,
                                                    lineSummary: snap.lineSummary,
                                                  }
                                                : x
                                            )
                                          );
                                          setInvoiceSnapshots((prev) => {
                                            const next = { ...prev };
                                            delete next[inv.id];
                                            return next;
                                          });
                                          logAudit(
                                            activeUser.fullName,
                                            `Reverted Invoice ${inv.invoiceNo} to pre-amendment snapshot (${inr(snap.totalAmount)})`
                                          );
                                          toast('Invoice Reverted', `Restored ${inv.invoiceNo} to pre-amendment snapshot.`);
                                        },
                                      },
                                    ]
                                  : []),
                                ...(isFinal
                                  ? [
                                      {
                                        label: 'Issue Credit / Debit Note',
                                        subtitle: 'GST Sec 34 CN / DN adjustment',
                                        icon: <Receipt className="w-3.5 h-3.5 text-amber-400" />,
                                        onClick: () => openCnDnModal(inv.id, 'CN'),
                                      },
                                    ]
                                  : []),
                                ...(canEditDraft || activeUser.role === 'Super Admin'
                                  ? [
                                      {
                                        label: canEditDraft ? 'Delete Draft & Reclaim Seq' : 'Delete Invoice (Super Admin)',
                                        icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                                        onClick: () => handleDeleteInvoicesWithSequenceReclaim([inv.id]),
                                      },
                                    ]
                                  : []),
                              ];
                              if (rowItems.length === 0) return null;
                              return <ActionMenu label="•••" dark={dark} items={rowItems} />;
                            })()}
                          </div>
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
      )}
      {/* ====================================================================
          VIEW 2: CREDIT / DEBIT NOTE REGISTER
         ==================================================================== */}
      {billingTab === 'cndn' && (
        <div className={`rounded-2xl border overflow-hidden ${card}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="px-4 py-3.5 font-bold">Note No &amp; Type</th>
                  <th className="px-3 py-3.5 font-bold">Linked Invoice, PO &amp; Client</th>
                  <th className="px-3 py-3.5 font-bold">Adjustment Reason</th>
                  <th className="px-3 py-3.5 font-bold text-right">Taxable + GST</th>
                  <th className="px-3 py-3.5 font-bold text-right">Total Impact</th>
                  <th className="px-4 py-3.5 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {scopedNotes.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={`px-4 py-10 text-center ${muted}`}>
                      No Credit or Debit Notes issued yet.
                    </td>
                  </tr>
                ) : (
                  scopedNotes.map((n) => (
                    <tr key={n.id} className="hover:bg-indigo-500/5">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold">{n.noteNo}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              n.type === 'CN' ? 'bg-rose-500/15 text-rose-400' : 'bg-cyan-500/15 text-cyan-400'
                            }`}
                          >
                            {n.type === 'CN' ? 'Credit Note (-)' : 'Debit Note (+)'}
                          </span>
                        </div>
                        <div className={`text-[10px] mt-0.5 ${muted}`}>Issued: {n.issueDate} • {n.irnStatus}</div>
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="font-bold">{n.clientName}</div>
                        <div className={`font-mono text-[11px] ${muted}`}>
                          Ref: {n.invoiceNo} ({n.category}) {n.poNumber ? `• PO ${n.poNumber}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3.5">{n.reason}</td>
                      <td className="px-3 py-3.5 text-right font-mono">
                        <div>{inr(n.taxableAmount)}</div>
                        <div className={`text-[10px] ${muted}`}>{n.gstType} ({n.gstRate}%): {inr(n.gstAmount)}</div>
                      </td>
                      <td className={`px-3 py-3.5 text-right font-mono font-extrabold ${n.type === 'CN' ? 'text-rose-400' : 'text-cyan-400'}`}>
                        {n.type === 'CN' ? '-' : '+'}{inr(n.totalAmount)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {activeUser.role === 'Super Admin' && (
                            <button
                              type="button"
                              onClick={() => {
                                setNotes((prev) => prev.filter((x) => x.id !== n.id));
                                logAudit(activeUser.fullName, `Super Admin deleted ${n.type} ${n.noteNo} (${inr(n.totalAmount)})`);
                                toast('Note Deleted', `Removed ${n.noteNo} from CN/DN Register.`, 'warning');
                              }}
                              title="Delete Credit/Debit Note (Super Admin only)"
                              className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 p-1 text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const cliObj = clients.find((c) => c.id === n.clientId);
                              if (!cliObj) return;
                              const linkedInvObj = invoices.find((i) => i.id === n.invoiceId);
                              openBrandedPrintWindow(
                                buildEnterpriseCreditDebitNotePdfHtml({
                                  note: n,
                                  linkedInvoice: linkedInvObj,
                                  client: cliObj,
                                  agency: getClientBillingOffice(n.clientId),
                                })
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                          >
                            <Printer className="w-3 h-3" /> PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const res = buildNicEInvoiceJsonV11(
                                [],
                                [n],
                                clients,
                                `${n.noteNo.replace(/\//g, '_')}_NIC_v1.1.json`,
                                getClientBillingOffice(n.clientId)
                              );
                              downloadFile(res.filename, res.content, res.mimeType);
                              toast(`${n.type} NIC JSON Exported`, `${n.noteNo} ready for IRP upload.`);
                            }}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
                          >
                            <FileJson className="w-3 h-3 text-cyan-400" /> JSON
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {/* ====================================================================
          VIEW 3: FORM 16A / 26AS TDS CERTIFICATE RECONCILIATION TRACKER
         ==================================================================== */}
      {billingTab === 'form16a' && (
        <div className={`rounded-2xl border overflow-hidden ${card}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="px-4 py-3.5 font-bold">Invoice &amp; Client</th>
                  <th className="px-3 py-3.5 font-bold">TDS Section</th>
                  <th className="px-3 py-3.5 font-bold text-right">TDS Deducted</th>
                  <th className="px-3 py-3.5 font-bold">Form 16A Cert No. &amp; Quarter</th>
                  <th className="px-3 py-3.5 font-bold">26AS Status</th>
                  <th className="px-4 py-3.5 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {tdsInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={`px-4 py-10 text-center ${muted}`}>
                      No client TDS deductions logged yet. Record a payment with TDS u/s 194C / 194J to track Form 16A certificates here.
                    </td>
                  </tr>
                ) : (
                  tdsInvoices.map(({ inv, fin }) => {
                    const cli = clients.find((c) => c.id === inv.clientId);
                    const f16Status = inv.form16AStatus ?? 'Pending';
                    const ageDays = Math.floor(
                      (new Date(`${getTodayIso()}T00:00:00`).getTime() -
                        new Date(`${inv.issueDate}T00:00:00`).getTime()) /
                        86_400_000
                    );
                    const f16Overdue = f16Status === 'Pending' && ageDays > 45;
                    return (
                      <tr key={inv.id} className="hover:bg-indigo-500/5">
                        <td className="px-4 py-3.5">
                          <div className="font-mono font-bold">{inv.invoiceNo}</div>
                          <div className={`text-[11px] ${muted}`}>{inv.clientName} • {inv.billingMonth}</div>
                        </td>
                        <td className="px-3 py-3.5 font-mono text-amber-400 font-bold">
                          u/s {cli?.tdsSection ?? '194C'} ({cli?.tdsRate ?? 2}%)
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono font-extrabold text-emerald-400">
                          {inr(fin.tdsTotal)}
                        </td>
                        <td className="px-3 py-3.5 font-mono">
                          <div>{inv.form16ACertNo || 'Awaiting Certificate'}</div>
                          <div className={`text-[10px] font-sans ${muted}`}>{inv.form16AQuarter || '—'}</div>
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                f16Status === 'Matched 26AS'
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : f16Status === 'Received'
                                  ? 'bg-cyan-500/15 text-cyan-400'
                                  : f16Overdue
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-amber-500/15 text-amber-400'
                              }`}
                            >
                              {f16Overdue ? `Overdue (${ageDays}d)` : f16Status}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {f16Overdue && (
                            <button
                              type="button"
                              onClick={() => {
                                const email = `To: ${cli?.contactEmail || 'accounts@client.com'}\nSubject: Reminder — Form 16A Certificate Pending (${inv.invoiceNo} • ${inv.billingMonth})\n\nDear ${cli?.contactName || 'Finance Team'},\n\nOur records indicate TDS of ${inr(fin.tdsTotal)} u/s ${cli?.tdsSection ?? '194C'} was deducted against Tax Invoice ${inv.invoiceNo} (${inv.billingMonth}). Please share the TRACES Form 16A certificate at your earliest convenience so we can reconcile Form 26AS.\n\nWarm regards,\n${agencyProfile.legalName} Finance Desk`;
                                navigator.clipboard?.writeText(email).catch(() => {});
                                toast('Follow-Up Email Copied', `Ready to send to ${cli?.contactEmail || inv.clientName}.`);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 px-2 py-1 text-[10px] font-bold text-rose-300 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" /> Follow-Up
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setF16Form({
                                certNo: inv.form16ACertNo ?? '',
                                quarter: inv.form16AQuarter ?? `Q3 ${getFinancialYearLabel(activeCycle)}`,
                                status: inv.form16AStatus ?? 'Received',
                              });
                              setForm16AInvId(inv.id);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                          >
                            <Receipt className="w-3 h-3" /> Update 16A
                          </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {/* ====================================================================
          INVOICE PREVIEW MODAL (3-STAGE WORKFLOW + BACKUP ANNEXURE + 24H LOCK)
         ==================================================================== */}
      {previewInvId && (() => {
        const inv = invoices.find((i) => i.id === previewInvId);
        if (!inv) return null;
        const fin = getInvoiceFinancials(inv, notes);
        const cli = clients.find((c) => c.id === inv.clientId);
        const isFinal = fin.workflowStage === 'Final IRN';
        const isCancelled = fin.workflowStage === 'Cancelled';
        return (
          <Modal
            title={`${isFinal ? 'Tax Invoice' : fin.workflowStage} — ${inv.invoiceNo}`}
            subtitle={`${inv.category} • ${inv.clientName} • GSTIN: ${cli?.gstin ?? 'N/A'} • SAC ${inv.sacCode}${
              inv.poNumber ? ` • PO: ${inv.poNumber}` : ''
            }`}
            onClose={() => setPreviewInvId(null)}
            dark={dark}
            maxW="max-w-xl"
          >
            {/* Stage Progress & 24-Hr IRN Lock Strip */}
            <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${bdr}`}>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0" />
                <span className="font-bold">Stage:</span>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${stageBadge(fin.workflowStage)}`}>
                  {fin.workflowStage}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {fin.workflowStage === 'Proforma' && (
                  <button
                    type="button"
                    onClick={() => advanceInvoiceStage(inv.id, 'Client Approved')}
                    className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Mark Client Approved
                  </button>
                )}
                {(fin.workflowStage === 'Proforma' || fin.workflowStage === 'Client Approved') && (
                  <button
                    type="button"
                    onClick={() => advanceInvoiceStage(inv.id, 'Final IRN')}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Issue Final IRN &amp; Sync PO Burn
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const cliObj = clients.find((c) => c.id === inv.clientId);
                    if (!cliObj) return;
                    const invAscCnt = associates.filter(
                      (a) =>
                        a.clientId === inv.clientId &&
                        a.status !== 'Exited' &&
                        a.status !== 'Pre-Joining' &&
                        (!inv.locationLabel || a.location === inv.locationLabel) &&
                        (!inv.poNumber || a.poNumber === inv.poNumber)
                    ).length;
                    openBrandedPrintWindow(
                      buildEnterpriseInvoicePdfHtml({
                        inv,
                        fin,
                        client: cliObj,
                        agency: getClientBillingOffice(inv.clientId),
                        linkedNotes: fin.linkedNotes,
                        associateCount: invAscCnt,
                      })
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                >
                  <Printer className="w-3 h-3" /> {isFinal ? 'IRN PDF' : 'Draft PDF'}
                </button>
                {!isCancelled && (
                  <button
                    type="button"
                    disabled={fin.irnLocked24h}
                    onClick={() => advanceInvoiceStage(inv.id, 'Cancelled')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                      fin.irnLocked24h
                        ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 cursor-pointer'
                    }`}
                    title={
                      fin.irnLocked24h
                        ? '24-Hour NIC IRN cancellation window expired — issue a GST Credit Note instead'
                        : 'Cancel invoice (within 24-hour IRN window) & restore PO burn'
                    }
                  >
                    {fin.irnLocked24h ? <Lock className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                    {fin.irnLocked24h ? 'IRN Locked (>24h)' : 'Cancel'}
                  </button>
                )}
              </div>
            </div>
            <div className={`rounded-xl border p-3.5 space-y-2 font-mono ${bdr}`}>
              <div className="font-sans text-xs font-bold text-indigo-400">{inv.lineSummary}</div>
              {inv.setupFeesIncluded && inv.setupFeesIncluded > 0 ? (
                <div className="text-[11px] font-sans text-teal-400">
                  Includes {inr(inv.setupFeesIncluded)} One-Time Onboarding / Transfer Setup Fee(s)
                </div>
              ) : null}
              {(inv.baseValue !== undefined || (inv.serviceFeeAmount ?? 0) > 0) && (
                <>
                  <div className="flex justify-between">
                    <span>Principal / Pass-Through Value</span>
                    <span>
                      {inr(
                        inv.baseValue ??
                          Math.max(0, inv.taxableValue - (inv.serviceFeeAmount ?? 0) - (inv.setupFeesIncluded ?? 0))
                      )}
                    </span>
                  </div>
                  {(inv.serviceFeeAmount ?? 0) > 0 && (
                    <div className="flex justify-between text-cyan-400">
                      <span>Agency Service / Management Fee</span>
                      <span>+{inr(inv.serviceFeeAmount ?? 0)}</span>
                    </div>
                  )}
                </>
              )}
              <div className="flex justify-between pt-1 border-t border-inherit font-bold">
                <span>Total Taxable Value (Before GST)</span>
                <span>{inr(inv.taxableValue)}</span>
              </div>
              {inv.gstType === 'SEZ-LUT (0%)' ? (
                <div className="flex justify-between text-cyan-400">
                  <span>IGST @ 0% (SEZWOP — LUT {agencyProfile.lutNumber || 'Active'})</span>
                  <span>₹0</span>
                </div>
              ) : inv.gstType === 'CGST+SGST' ? (
                <>
                  <div className="flex justify-between"><span>CGST @ {inv.gstRate / 2}%</span><span>{inr(inv.gstAmount / 2)}</span></div>
                  <div className="flex justify-between"><span>SGST @ {inv.gstRate / 2}%</span><span>{inr(inv.gstAmount / 2)}</span></div>
                </>
              ) : (
                <div className="flex justify-between"><span>IGST @ {inv.gstRate}%</span><span>{inr(inv.gstAmount)}</span></div>
              )}
              <div className="flex justify-between pt-2 border-t border-inherit font-bold">
                <span>Invoice Gross Total</span><span>{inr(inv.totalAmount)}</span>
              </div>
              {fin.cnTotal > 0 && <div className="flex justify-between text-rose-400"><span>Less: Credit Notes</span><span>-{inr(fin.cnTotal)}</span></div>}
              {fin.dnTotal > 0 && <div className="flex justify-between text-cyan-400"><span>Add: Debit Notes</span><span>+{inr(fin.dnTotal)}</span></div>}
              <div className="flex justify-between pt-2 border-t border-inherit font-extrabold text-sm text-indigo-400">
                <span>Net Receivable</span><span>{inr(fin.netReceivable)}</span>
              </div>
              {isFinal && (
                <>
                  <div className="flex justify-between text-emerald-400">
                    <span>Settled (Cash {inr(fin.cashReceived)} + TDS {inr(fin.tdsTotal)})</span><span>-{inr(fin.totalSettled)}</span>
                  </div>
                  <div className="flex justify-between font-extrabold text-rose-400">
                    <span>Outstanding Balance</span><span>{inr(fin.outstanding)}</span>
                  </div>
                </>
              )}
            </div>
            {inv.payments.length > 0 && (
              <div className={`rounded-xl border p-3 space-y-1.5 ${bdr}`}>
                <div className="font-bold text-emerald-400">Payment Receipt History ({inv.payments.length})</div>
                {inv.payments.map((p, pIdx) => (
                  <div key={p.id} className="rounded-lg border border-slate-700/50 px-2.5 py-1.5 space-y-1">
                    <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px]">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[9px] font-bold text-indigo-300">
                          Advice #{pIdx + 1}
                        </span>
                        {p.isPartial && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                            Partial
                          </span>
                        )}
                        {(p.revisionCount ?? 0) >= 1 && (
                          <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                            Revised 1/1
                          </span>
                        )}
                        <span>{p.date} • {p.mode} • {p.utrRef}</span>
                      </span>
                      <span className="text-emerald-400 font-bold">
                        Cash {inr(p.amount)} {p.tdsDeducted > 0 ? `+ TDS ${inr(p.tdsDeducted)}` : ''}
                      </span>
                    </div>
                    {p.remark && (
                      <div className="rounded bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[10px] font-sans text-amber-200">
                        Remark: {p.remark}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {inv.category === 'Payroll' && (
                <button
                  type="button"
                  onClick={() => downloadBackupAnnexure(inv)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" /> Associate Backup (.csv)
                </button>
              )}
              {inv.category !== 'Advisor' && (
              <button
                type="button"
                onClick={() => {
                  const existing = getSheetForInvoice(inv.id);
                  if (!existing && cli) {
                    if (inv.category === 'Reimbursement') {
                      const matchedClaims = claims.filter((c) => c.billedInvoiceNo === inv.invoiceNo || (inv.sourceIds ?? []).includes(c.id));
                      const pool = matchedClaims.length > 0 ? matchedClaims : claims.filter((c) => c.clientName === cli.name && c.billableToClient && c.status !== 'Rejected');
                      const built = buildReimbursementNetPaySheet({
                        invoiceId: inv.id,
                        invoiceNo: inv.invoiceNo,
                        client: cli,
                        cycle: inv.billingMonth,
                        claims: pool,
                        associates,
                        gstType: inv.gstType,
                        gstRate: inv.gstRate,
                        generatedBy: activeUser.fullName,
                        poNumber: inv.poNumber,
                        serviceFeeAmount: inv.serviceFeeAmount,
                        agency: getClientBillingOffice(cli.id),
                      });
                      updateNetPaySheets((prev) => [built, ...prev]);
                    } else if (inv.category === 'F&F') {
                      const matchedFnfs = fnfs.filter((f) => f.billedInvoiceNo === inv.invoiceNo || (inv.sourceIds ?? []).includes(f.id));
                      const pool = matchedFnfs.length > 0 ? matchedFnfs : fnfs.filter((f) => f.clientName === cli.name);
                      const built = buildFnfNetPaySheet({
                        invoiceId: inv.id,
                        invoiceNo: inv.invoiceNo,
                        client: cli,
                        cycle: inv.billingMonth,
                        fnfs: pool,
                        associates,
                        gstType: inv.gstType,
                        gstRate: inv.gstRate,
                        generatedBy: activeUser.fullName,
                        poNumber: inv.poNumber,
                        serviceFeeAmount: inv.serviceFeeAmount,
                        agency: getClientBillingOffice(cli.id),
                      });
                      updateNetPaySheets((prev) => [built, ...prev]);
                    } else {
                      const ascMap = new Map(associates.map((a) => [a.id, a]));
                      const scoped = payrollRows.filter((r) => ascMap.get(r.associateId)?.clientId === cli.id);
                      const built = buildNetPayReviewSheet({
                        invoiceId: inv.id,
                        invoiceNo: inv.invoiceNo,
                        client: cli,
                        cycle: inv.billingMonth,
                        payrollRows: scoped,
                        associates,
                        includeSetupFees: Boolean(inv.setupFeesIncluded),
                        gstType: inv.gstType,
                        gstRate: inv.gstRate,
                        generatedBy: activeUser.fullName,
                        poNumber: inv.poNumber,
                        locationLabel: inv.locationLabel,
                        agency: getClientBillingOffice(cli.id),
                      });
                      updateNetPaySheets((prev) => [built, ...prev]);
                    }
                  }
                  setReviewSheetInvId(inv.id);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-2 font-bold text-white cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> {inv.category} NetPay Sheet
              </button>
              )}
              {isFinal && (
                <button
                  type="button"
                  onClick={() => {
                    const res = buildNicEInvoiceJsonV11(
                      [inv],
                      fin.linkedNotes,
                      clients,
                      `${inv.invoiceNo.replace(/\//g, '_')}_NIC_v1.1.json`,
                      getClientBillingOffice(inv.clientId)
                    );
                    downloadFile(res.filename, res.content, res.mimeType);
                    toast('NIC JSON Exported', `Exported ${inv.invoiceNo} (+ ${fin.linkedNotes.length} notes).`);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  <FileJson className="w-3.5 h-3.5 text-cyan-400" /> NIC JSON v1.1
                </button>
              )}
              {isFinal && (fin.outstanding > 0 || inv.payments.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewInvId(null);
                    openRecordPaymentModal(inv, undefined, fin.outstanding > 0 ? 'add' : 'manage');
                  }}
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 font-bold text-white cursor-pointer"
                >
                  {fin.outstanding > 0 ? '+ Payment Advice' : `Manage Advices (${inv.payments.length})`}
                </button>
              )}
              {isFinal && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewInvId(null);
                    openCnDnModal(inv.id, 'CN');
                  }}
                  className="rounded-xl bg-amber-500/15 px-3.5 py-2 font-bold text-amber-400 cursor-pointer"
                >
                  Issue CN / DN
                </button>
              )}
            </div>
          </Modal>
        );
      })()}
      {/* ====================================================================
          GENERATE SEPARATE INVOICE MODAL (PROFORMA, PO SPLIT, DOUBLE-BILL GUARD)
         ==================================================================== */}
      {genInvOpen && (() => {
        const cli = clients.find((c) => c.id === genInvForm.clientId) ?? clients[0];
        if (!cli) return null;
        const siteLocations = cli.workLocations;
        const scopedPos = genInvForm.locationLabel
          ? siteLocations.find((l) => l.label === genInvForm.locationLabel)?.pos ?? []
          : siteLocations.flatMap((l) => l.pos);
        const matchedSite = genInvForm.locationLabel
          ? siteLocations.find((l) => l.label === genInvForm.locationLabel)
          : genInvForm.poNumber
          ? siteLocations.find((l) => l.pos.some((p) => p.poNumber === genInvForm.poNumber))
          : undefined;
        const isSezSelected = matchedSite
          ? Boolean(matchedSite.isSezLut)
          : siteLocations.some((l) => l.isSezLut);
        const billMeta = resolveClientBillingMeta(
          cli,
          getClientBillingOffice(cli.id),
          genInvForm.locationLabel || undefined,
          genInvForm.poNumber || undefined
        );
        const gstType: 'CGST+SGST' | 'IGST' | 'SEZ-LUT (0%)' =
          genInvForm.gstRate === 0 && (isSezSelected || billMeta.isSezLut)
            ? 'SEZ-LUT (0%)'
            : billMeta.billingState === getClientBillingOffice(cli.id).state
            ? 'CGST+SGST'
            : 'IGST';
        const gstAmt =
          gstType === 'SEZ-LUT (0%)' ? 0 : Math.round((genInvForm.taxableValue * genInvForm.gstRate) / 100);
        const total = genInvForm.taxableValue + gstAmt;
        const duplicateHit =
          genInvForm.category === 'Payroll'
            ? checkDuplicatePayrollInvoice(
                invoices,
                cli.id,
                genInvForm.billingMonth,
                genInvForm.poNumber || undefined
              )
            : null;
        return (
          <Modal
            title="Generate Separate Client Invoice"
            subtitle="Double-Billing Guard • PO / Site Split • Proforma Sign-Off • Auto PO Burn"
            onClose={() => setGenInvOpen(false)}
            dark={dark}
            maxW="max-w-xl"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (genInvForm.taxableValue <= 0) {
                  toast('Invalid Taxable Value', 'Enter a positive taxable amount.', 'warning');
                  return;
                }
                const billLocState = billMeta.statePrefixInput;
                const invNo = mintInvoiceNo(genInvForm.category, genInvForm.billingMonth, billLocState);
                const created: ClientInvoice = {
                  id: `inv-${Date.now()}`,
                  invoiceNo: invNo,
                  clientId: cli.id,
                  clientName: cli.name,
                  category: genInvForm.category,
                  billingMonth: genInvForm.billingMonth,
                  issueDate: todayIso,
                  dueDate: genInvForm.dueDate,
                  sacCode: readMasterRules().commercial.defaultSacCode,
                  baseValue: genInvForm.baseValue,
                  serviceFeeAmount: genInvForm.serviceFeeAmount,
                  taxableValue: genInvForm.taxableValue,
                  gstType,
                  gstRate: gstType === 'SEZ-LUT (0%)' ? 0 : genInvForm.gstRate,
                  gstAmount: gstAmt,
                  totalAmount: total,
                  workflowStage: genInvForm.workflowStage,
                  irnStatus: genInvForm.workflowStage === 'Final IRN' ? 'IRN Generated' : 'Pending IRN',
                  locationLabel: genInvForm.locationLabel || undefined,
                  poNumber: genInvForm.poNumber || undefined,
                  sourceIds: genInvForm.sourceIds,
                  setupFeesIncluded: genInvForm.setupFeesIncluded || undefined,
                  payments: [],
                  lineSummary: genInvForm.lineSummary.trim() || `${genInvForm.category} Billing`,
                };
                const ok = issueClientInvoice({
                  invoice: created,
                  allowDuplicateOverride: genInvForm.allowDuplicateOverride,
                });
                if (ok) {
                  if (created.category === 'Reimbursement') {
                    const matched = claims.filter((c) => (created.sourceIds ?? []).includes(c.id));
                    if (matched.length > 0) {
                      updateNetPaySheets((prev) => [
                        buildReimbursementNetPaySheet({
                          invoiceId: created.id,
                          invoiceNo: created.invoiceNo,
                          client: cli,
                          cycle: created.billingMonth,
                          claims: matched,
                          associates,
                          gstType: created.gstType,
                          gstRate: created.gstRate,
                          generatedBy: activeUser.fullName,
                          poNumber: created.poNumber,
                          serviceFeeAmount: created.serviceFeeAmount,
                          agency: getClientBillingOffice(cli.id),
                        }),
                        ...prev,
                      ]);
                    }
                  } else if (created.category === 'F&F') {
                    const matched = fnfs.filter((f) => (created.sourceIds ?? []).includes(f.id));
                    if (matched.length > 0) {
                      updateNetPaySheets((prev) => [
                        buildFnfNetPaySheet({
                          invoiceId: created.id,
                          invoiceNo: created.invoiceNo,
                          client: cli,
                          cycle: created.billingMonth,
                          fnfs: matched,
                          associates,
                          gstType: created.gstType,
                          gstRate: created.gstRate,
                          generatedBy: activeUser.fullName,
                          poNumber: created.poNumber,
                          serviceFeeAmount: created.serviceFeeAmount,
                          agency: getClientBillingOffice(cli.id),
                        }),
                        ...prev,
                      ]);
                    }
                  }
                  setGenInvOpen(false);
                }
              }}
              className="space-y-3.5"
            >
              {/* Stream + Initial Stage */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={fieldLabelCls}>Billing Stream *</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['Payroll', 'Reimbursement', 'F&F'] as const).map((cat) => (
                      <button
                        type="button"
                        key={cat}
                        onClick={() => {
                          const calc = recalcInvoiceForm(
                            genInvForm.clientId,
                            cat,
                            genInvForm.locationLabel,
                            genInvForm.poNumber,
                            genInvForm.includeSetupFees,
                            genInvForm.billingMonth
                          );
                          setGenInvForm((f) => ({ ...f, category: cat, ...calc }));
                        }}
                        className={`rounded-lg py-1.5 text-[11px] font-bold cursor-pointer ${
                          genInvForm.category === cat ? 'bg-indigo-600 text-white shadow' : `border ${bdr} ${muted}`
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className={fieldLabelCls}>Issue As *</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['Proforma', 'Final IRN'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setGenInvForm((f) => ({ ...f, workflowStage: st }))}
                        className={`rounded-lg py-1.5 text-[11px] font-bold cursor-pointer ${
                          genInvForm.workflowStage === st
                            ? st === 'Final IRN'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-amber-600 text-white'
                            : `border ${bdr} ${muted}`
                        }`}
                      >
                        {st === 'Proforma' ? 'Proforma Draft' : 'Final IRN'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className={fieldLabelCls}>Client Account *</label>
                  <select
                    value={genInvForm.clientId}
                    onChange={(e) => {
                      const nextCid = e.target.value;
                      const calc = recalcInvoiceForm(
                        nextCid,
                        genInvForm.category,
                        '',
                        '',
                        genInvForm.includeSetupFees,
                        genInvForm.billingMonth
                      );
                      setGenInvForm((f) => ({
                        ...f,
                        clientId: nextCid,
                        locationLabel: '',
                        poNumber: '',
                        ...calc,
                      }));
                    }}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.state} — {c.state === getClientBillingOffice(c.id).state ? 'CGST+SGST' : 'IGST'})
                      </option>
                    ))}
                  </select>
                </div>
                {/* Site-Wise & PO-Wise Split Selectors */}
                <div>
                  <label className={fieldLabelCls}>Split by Work Location (Optional)</label>
                  <select
                    value={genInvForm.locationLabel}
                    onChange={(e) => {
                      const nextLoc = e.target.value;
                      const calc = recalcInvoiceForm(
                        genInvForm.clientId,
                        genInvForm.category,
                        nextLoc,
                        '',
                        genInvForm.includeSetupFees,
                        genInvForm.billingMonth
                      );
                      setGenInvForm((f) => ({
                        ...f,
                        locationLabel: nextLoc,
                        poNumber: '',
                        ...calc,
                      }));
                    }}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    <option value="">All Work Locations</option>
                    {siteLocations.map((l) => (
                      <option key={l.id} value={l.label}>
                        {l.label} ({l.state}){l.isSezLut ? ' — SEZ 0%' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>Split by PO / SOW (Auto-Syncs PO Burn)</label>
                  <select
                    value={genInvForm.poNumber}
                    onChange={(e) => {
                      const nextPo = e.target.value;
                      const calc = recalcInvoiceForm(
                        genInvForm.clientId,
                        genInvForm.category,
                        genInvForm.locationLabel,
                        nextPo,
                        genInvForm.includeSetupFees,
                        genInvForm.billingMonth
                      );
                      setGenInvForm((f) => ({ ...f, poNumber: nextPo, ...calc }));
                    }}
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  >
                    <option value="">All Mapped POs</option>
                    {scopedPos.map((po) => (
                      <option key={po.id} value={po.poNumber}>
                        {po.poNumber} ({po.poType})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>Billing Period / Cycle</label>
                  <input
                    value={genInvForm.billingMonth}
                    onChange={(e) => {
                      const nextMonth = e.target.value;
                      const calc = recalcInvoiceForm(
                        genInvForm.clientId,
                        genInvForm.category,
                        genInvForm.locationLabel,
                        genInvForm.poNumber,
                        genInvForm.includeSetupFees,
                        nextMonth
                      );
                      setGenInvForm((f) => ({ ...f, billingMonth: nextMonth, ...calc }));
                    }}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Payment Due Date *</label>
                  <DatePicker
                    value={genInvForm.dueDate}
                    onChange={(iso) => setGenInvForm({ ...genInvForm, dueDate: iso })}
                    dark={dark}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>
                    {genInvForm.category === 'Reimbursement'
                      ? 'Reimbursement Pass-Through (₹) *'
                      : genInvForm.category === 'F&F'
                      ? 'F&F Principal Payouts (₹) *'
                      : 'Manpower Employer CTC (₹) *'}
                  </label>
                  <NumberInput
                    min={0}
                    value={genInvForm.baseValue}
                    onValueChange={(__num) => {
                      const nextBase = Math.max(0, __num || 0);
                      setGenInvForm((f) => ({
                        ...f,
                        baseValue: nextBase,
                        taxableValue: nextBase + f.serviceFeeAmount + (f.category === 'Payroll' ? f.setupFeesIncluded : 0),
                      }));
                    }}
                    className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1 text-cyan-400">
                    Agency Service Fee (₹ — Pre-GST{genInvForm.category === 'Reimbursement' ? `, Default ${cli.reimbursementServiceFeePercent ?? 0}%` : genInvForm.category === 'F&F' ? ', Same as Payroll' : ''})
                  </label>
                  <NumberInput
                    min={0}
                    value={genInvForm.serviceFeeAmount}
                    onValueChange={(__num) => {
                      const nextFee = Math.max(0, __num || 0);
                      setGenInvForm((f) => ({
                        ...f,
                        serviceFeeAmount: nextFee,
                        taxableValue: f.baseValue + nextFee + (f.category === 'Payroll' ? f.setupFeesIncluded : 0),
                      }));
                    }}
                    className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Total Taxable Value Before GST (₹)</label>
                  <div className={`w-full rounded-xl border px-3 py-2 font-mono font-extrabold text-indigo-400 ${bdr}`}>
                    {inr(genInvForm.taxableValue)}
                  </div>
                </div>
                <div>
                  <label className={fieldLabelCls}>GST Rate (SAC {readMasterRules().commercial.defaultSacCode})</label>
                  <select
                    value={genInvForm.gstRate}
                    onChange={(e) => setGenInvForm({ ...genInvForm, gstRate: Number(e.target.value) })}
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  >
                    <option value={18}>18% (Standard / Full Taxable Reimbursement)</option>
                    <option value={0}>0% (SEZ / LUT — SEZWOP / Pure Agent)</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className={fieldLabelCls}>Line Item Description</label>
                  <input
                    value={genInvForm.lineSummary}
                    onChange={(e) => setGenInvForm({ ...genInvForm, lineSummary: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>
              </div>
              {/* 1-Click Setup Fee Auto-Pickup (Payroll Stream) */}
              {genInvForm.category === 'Payroll' && (
                <label className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs cursor-pointer ${bdr}`}>
                  <span className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={genInvForm.includeSetupFees}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        const calc = recalcInvoiceForm(
                          genInvForm.clientId,
                          genInvForm.category,
                          genInvForm.locationLabel,
                          genInvForm.poNumber,
                          checked,
                          genInvForm.billingMonth
                        );
                        setGenInvForm((f) => ({ ...f, includeSetupFees: checked, ...calc }));
                      }}
                    />
                    Auto-include One-Time Sourcing Onboarding &amp; Transfer Setup Fees (New Cycle Joinees)
                  </span>
                  <span className="font-mono font-bold text-teal-400">
                    +{inr(genInvForm.setupFeesIncluded)}
                  </span>
                </label>
              )}
              {/* Double-Billing Guard Feedback */}
              {genInvForm.skippedAlreadyBilledCount > 0 && (
                <div className="rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 text-[11px] text-cyan-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
                  Double-Billing Guard: Automatically excluded{' '}
                  <strong>{genInvForm.skippedAlreadyBilledCount}</strong> already-billed{' '}
                  {genInvForm.category} item(s).
                </div>
              )}
              {duplicateHit && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 space-y-2">
                  <div className="font-bold text-rose-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    Double-Billing Guard: {duplicateHit.invoiceNo} already exists for {cli.name} ({genInvForm.billingMonth}
                    {duplicateHit.poNumber ? ` • PO ${duplicateHit.poNumber}` : ''})
                  </div>
                  <label className="inline-flex items-center gap-2 text-[11px] cursor-pointer text-amber-300">
                    <input
                      type="checkbox"
                      checked={genInvForm.allowDuplicateOverride}
                      onChange={(e) =>
                        setGenInvForm((f) => ({ ...f, allowDuplicateOverride: e.target.checked }))
                      }
                    />
                    Manual Override: Allow Supplementary Payroll Invoice for this cycle
                  </label>
                </div>
              )}
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 font-mono flex justify-between items-center">
                <span>
                  {gstType} ({gstType === 'SEZ-LUT (0%)' ? 0 : genInvForm.gstRate}%): {inr(gstAmt)}
                </span>
                <span className="font-extrabold text-sm text-indigo-400">Total: {inr(total)}</span>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setGenInvOpen(false)}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
                >
                  {genInvForm.workflowStage === 'Proforma'
                    ? `Create Proforma (${genInvForm.category})`
                    : `Issue Final IRN (${genInvForm.category})`}
                </button>
              </div>
            </form>
          </Modal>
        );
      })()}
      {/* MULTIPLE / PARTIAL PAYMENT ADVICES MODAL */}
      {payInvId && (() => {
        const inv = invoices.find((i) => i.id === payInvId);
        if (!inv) return null;
        const fin = getInvoiceFinancials(inv, notes);
        const cli = clients.find((c) => c.id === inv.clientId);
        const tdsSec = cli?.tdsSection ?? '194C';
        const tdsRate = cli?.tdsRate ?? 2;
        const isSa = activeUser.role === 'Super Admin';
        const editingEntry = editingPayId ? inv.payments.find((p) => p.id === editingPayId) : undefined;
        const prevContribution = editingEntry ? editingEntry.amount + editingEntry.tdsDeducted : 0;
        const availBalance = fin.outstanding + prevContribution;
        const thisTotal = Math.max(0, payForm.amount) + Math.max(0, payForm.tdsDeducted);
        const overpaid = thisTotal > availBalance;
        const projectedRemaining = Math.max(0, availBalance - thisTotal);
        const isPartialNow = projectedRemaining > 0;
        return (
          <Modal
            title={`Payment Advices — ${inv.invoiceNo}`}
            subtitle={`${inv.clientName} (${inv.category}) • Net ${inr(fin.netReceivable)} • Settled ${inr(fin.totalSettled)} • Bal ${inr(fin.outstanding)}`}
            onClose={() => {
              setPayInvId(null);
              setEditingPayId(null);
            }}
            dark={dark}
            maxW="max-w-xl"
          >
            <div className="space-y-4">
              <div className={`inline-flex rounded-xl border p-1 gap-1 text-xs ${bdr}`}>
                <button
                  type="button"
                  onClick={() => {
                    if (editingEntry) setEditingPayId(null);
                    setPayAdviceTab('add');
                  }}
                  className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                    payAdviceTab === 'add' ? 'bg-emerald-600 text-white shadow' : muted
                  }`}
                >
                  {editingEntry ? 'Edit Selected Advice' : '+ Add Payment Advice'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingPayId(null);
                    setPayAdviceTab('manage');
                  }}
                  className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                    payAdviceTab === 'manage' ? 'bg-indigo-600 text-white shadow' : muted
                  }`}
                >
                  Manage &amp; Edit Advices ({inv.payments.length})
                </button>
              </div>
              {payAdviceTab === 'manage' ? (
                <div className="space-y-3 text-xs">
                  {inv.payments.length === 0 ? (
                    <div className={`rounded-xl border border-dashed p-6 text-center ${bdr} ${muted}`}>
                      No payment advices logged yet for {inv.invoiceNo}. Switch to &ldquo;+ Add Payment Advice&rdquo; to record a full or partial tranche.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                      {inv.payments.map((p, pIdx) => {
                        const revUsed = (p.revisionCount ?? 0) >= 1;
                        const canEdit = isSa || !revUsed;
                        return (
                          <div key={p.id} className={`rounded-xl border p-3 space-y-1.5 ${card}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-mono text-[10px] font-extrabold text-indigo-300">
                                  Advice #{pIdx + 1}
                                </span>
                                {p.isPartial && (
                                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                                    Partial Tranche
                                  </span>
                                )}
                                {revUsed && (
                                  <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                                    Revised 1/1
                                  </span>
                                )}
                                <span className="font-mono font-bold text-emerald-400">
                                  {inr(p.amount + p.tdsDeducted)}
                                </span>
                                <span className={`font-mono text-[10px] ${muted}`}>
                                  (Cash {inr(p.amount)}{p.tdsDeducted > 0 ? ` + TDS ${inr(p.tdsDeducted)}` : ''})
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {canEdit ? (
                                  <button
                                    type="button"
                                    onClick={() => openRecordPaymentModal(inv, p)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 px-2.5 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                                  >
                                    <Edit3 className="w-3 h-3" /> {isSa ? 'Admin Edit' : 'Edit Once'}
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-300">
                                    <Lock className="w-3 h-3" /> Locked (1/1)
                                  </span>
                                )}
                                {isSa && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInvoices((prev) =>
                                        prev.map((x) =>
                                          x.id === inv.id
                                            ? { ...x, payments: x.payments.filter((item) => item.id !== p.id) }
                                            : x
                                        )
                                      );
                                      logAudit(
                                        activeUser.fullName,
                                        `Deleted Payment Advice #${pIdx + 1} (${p.utrRef}, ${inr(p.amount + p.tdsDeducted)}) on ${inv.invoiceNo}`
                                      );
                                      toast('Advice Deleted', `Removed receipt ${p.utrRef} from ${inv.invoiceNo}.`, 'warning');
                                    }}
                                    className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 p-1 text-rose-400 cursor-pointer"
                                    title="Delete mistaken receipt (Super Admin only)"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className={`font-mono text-[10px] ${muted}`}>
                              Date: {p.date} • Mode: {p.mode} • UTR:{' '}
                              <strong className={dark ? 'text-slate-200' : 'text-slate-800'}>{p.utrRef}</strong>
                              {p.editedAt ? ` • Edited ${p.editedAt}` : ''}
                            </div>
                            {p.remark && (
                              <div className="rounded-lg bg-amber-500/15 border border-amber-500/35 px-2.5 py-1 text-[11px] font-semibold text-amber-200">
                                Remark: {p.remark}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className="flex justify-between items-center pt-2 border-t border-inherit">
                    {fin.outstanding > 0 ? (
                      <button
                        type="button"
                        onClick={() => openRecordPaymentModal(inv, undefined, 'add')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 font-bold text-white cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5" /> + Add Partial Advice (Bal {inr(fin.outstanding)})
                      </button>
                    ) : (
                      <span className="text-emerald-400 font-bold">Invoice Fully Settled</span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setPayInvId(null);
                        setEditingPayId(null);
                      }}
                      className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                    >
                      Close
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (thisTotal <= 0 || !payForm.utrRef.trim()) {
                      toast('Invalid Payment', 'Enter a positive amount/TDS and valid UTR reference.', 'warning');
                      return;
                    }
                    if (overpaid) {
                      toast(
                        'Amount Exceeds Balance',
                        `Total (${inr(thisTotal)}) exceeds available balance (${inr(availBalance)}).`,
                        'warning'
                      );
                      return;
                    }
                    const cleanRemark = payForm.remark.trim();
                    if (editingEntry) {
                      const updatedEntry: PaymentEntry = {
                        ...editingEntry,
                        date: payForm.date || todayIso,
                        amount: Math.max(0, payForm.amount),
                        tdsDeducted: Math.max(0, payForm.tdsDeducted),
                        utrRef: payForm.utrRef.trim().toUpperCase(),
                        mode: payForm.mode,
                        remark: cleanRemark || undefined,
                        isPartial: isPartialNow,
                        revisionCount: (editingEntry.revisionCount ?? 0) + (isSa ? 0 : 1),
                        editedAt: todayIso,
                      };
                      setInvoices((p) =>
                        p.map((x) =>
                          x.id === inv.id
                            ? { ...x, payments: x.payments.map((item) => (item.id === editingEntry.id ? updatedEntry : item)) }
                            : x
                        )
                      );
                      logAudit(
                        activeUser.fullName,
                        `Updated Payment Advice on ${inv.invoiceNo}: Cash ${inr(updatedEntry.amount)} + TDS ${inr(updatedEntry.tdsDeducted)} (${updatedEntry.utrRef})`
                      );
                      toast('Payment Advice Updated', `Updated ${updatedEntry.utrRef} on ${inv.invoiceNo}.`);
                      setEditingPayId(null);
                      setPayAdviceTab('manage');
                    } else {
                      const entry: PaymentEntry = {
                        id: `pay-${Date.now()}`,
                        date: payForm.date || todayIso,
                        amount: Math.max(0, payForm.amount),
                        tdsDeducted: Math.max(0, payForm.tdsDeducted),
                        utrRef: payForm.utrRef.trim().toUpperCase(),
                        mode: payForm.mode,
                        remark: cleanRemark || undefined,
                        isPartial: isPartialNow,
                        revisionCount: 0,
                      };
                      setInvoices((p) => p.map((x) => (x.id === inv.id ? { ...x, payments: [...x.payments, entry] } : x)));
                      logAudit(
                        activeUser.fullName,
                        `Logged ${isPartialNow ? 'Partial ' : ''}Payment Advice #${inv.payments.length + 1} on ${inv.invoiceNo}: Cash ${inr(entry.amount)} + TDS ${inr(entry.tdsDeducted)} (${entry.utrRef})`
                      );
                      toast(
                        projectedRemaining === 0 ? 'Invoice Settled in Full' : 'Partial Advice Logged',
                        `${inr(entry.amount + entry.tdsDeducted)} credited against ${inv.invoiceNo}.`
                      );
                      setPayAdviceTab('manage');
                    }
                  }}
                  className="space-y-3.5"
                >
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const tdsAmt = Math.round((inv.taxableValue * tdsRate) / 100);
                        setPayForm((f) => ({ ...f, amount: Math.max(0, availBalance - tdsAmt), tdsDeducted: tdsAmt }));
                      }}
                      className="rounded-lg bg-indigo-500/15 px-2.5 py-1 text-[11px] font-bold text-indigo-400 cursor-pointer"
                    >
                      Full Balance (with {tdsRate}% TDS {tdsSec})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayForm((f) => ({ ...f, amount: Math.round(availBalance * 0.5), tdsDeducted: 0 }))}
                      className="rounded-lg bg-cyan-500/15 px-2.5 py-1 text-[11px] font-bold text-cyan-400 cursor-pointer"
                    >
                      50% Partial Payment
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={fieldLabelCls}>Cash Received in Bank (₹) *</label>
                      <NumberInput
                        min={0}
                        value={payForm.amount}
                        onValueChange={(__num) => setPayForm({ ...payForm, amount: Math.max(0, __num || 0) })}
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>TDS Deducted by Client (₹ — {tdsSec})</label>
                      <NumberInput
                        min={0}
                        value={payForm.tdsDeducted}
                        onValueChange={(__num) => setPayForm({ ...payForm, tdsDeducted: Math.max(0, __num || 0) })}
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Receipt Date *</label>
                      <DatePicker value={payForm.date} onChange={(iso) => setPayForm({ ...payForm, date: iso })} dark={dark} />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Payment Mode</label>
                      <select
                        value={payForm.mode}
                        onChange={(e) => setPayForm({ ...payForm, mode: e.target.value as PaymentEntry['mode'] })}
                        className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                      >
                        <option>NEFT/RTGS</option>
                        <option>IMPS</option>
                        <option>Cheque</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className={fieldLabelCls}>Bank UTR / Payment Reference *</label>
                      <input
                        required
                        placeholder="e.g. HDFCR52026121200891"
                        value={payForm.utrRef}
                        onChange={(e) => setPayForm({ ...payForm, utrRef: e.target.value })}
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={fieldLabelCls}>Payment Remark (Shown on Invoice Row)</label>
                      <input
                        placeholder="e.g. Tranche 1 against approved attendance / balance on site sign-off"
                        value={payForm.remark}
                        onChange={(e) => setPayForm({ ...payForm, remark: e.target.value })}
                        className={`w-full rounded-xl border px-3 py-2 text-xs ${inp}`}
                      />
                    </div>
                  </div>
                  {overpaid && (
                    <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300">
                      Total ({inr(thisTotal)}) exceeds available invoice balance ({inr(availBalance)}).
                    </div>
                  )}
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 font-mono flex justify-between">
                    <span>Post-Advice Balance:</span>
                    <strong className={projectedRemaining === 0 ? 'text-emerald-400' : 'text-amber-400'}>
                      {inr(projectedRemaining)} ({projectedRemaining === 0 ? 'Paid' : 'Partial'})
                    </strong>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPayInvId(null);
                        setEditingPayId(null);
                      }}
                      className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={overpaid}
                      className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-5 py-2 font-bold text-white cursor-pointer"
                    >
                      {editingEntry ? 'Save Advice Update' : 'Log Payment Advice'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </Modal>
        );
      })()}
      {/* ISSUE CREDIT NOTE / DEBIT NOTE MODAL (AUTO-SYNCS PO BURN!) */}
      {cnDnOpen && (() => {
        const finalList = invoices.filter(
          (i) => getInvoiceFinancials(i, notes).workflowStage === 'Final IRN'
        );
        const linkedInv = finalList.find((i) => i.id === cnDnForm.invoiceId) ?? finalList[0];
        if (!linkedInv) return null;
        const isSez = linkedInv.gstType === 'SEZ-LUT (0%)';
        const effectiveRate = isSez ? 0 : cnDnForm.gstRate;
        const gstAmt = Math.round((cnDnForm.taxableAmount * effectiveRate) / 100);
        const total = cnDnForm.taxableAmount + gstAmt;
        const linkedFin = getInvoiceFinancials(linkedInv, notes);
        const cnCheck = checkCreditNoteEligibility(linkedInv, notes, cnDnForm.taxableAmount);
        const cnOverLimit =
          cnDnForm.type === 'CN' &&
          (!cnCheck.allowed || cnDnForm.taxableAmount > linkedFin.eligibleCnTaxable);
        const dnOverInvoice =
          cnDnForm.type === 'DN' && cnDnForm.taxableAmount > linkedInv.taxableValue;
        const dnBlocked = dnOverInvoice && !allowExcessDn;
        return (
          <Modal
            title="Issue Credit Note (CN) / Debit Note (DN)"
            subtitle="Auto-adjusts mapped Client PO utilization & net invoice receivable"
            onClose={() => setCnDnOpen(false)}
            dark={dark}
            maxW="max-w-lg"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (cnDnForm.taxableAmount <= 0 || !cnDnForm.reason.trim()) {
                  toast('Incomplete Details', 'Select an invoice, positive amount, and reason.', 'warning');
                  return;
                }
                if (cnOverLimit) {
                  toast('CN Exceeds Eligible Value', `Max Credit Note allowed is ${inr(linkedFin.eligibleCnTaxable)}.`, 'warning');
                  return;
                }
                if (dnBlocked) {
                  toast('DN Exceeds Original Invoice', 'Confirm supplementary GST Sec 34(3) upward revision to exceed the invoice taxable value.', 'warning');
                  return;
                }
                const linkedCli = clients.find((c) => c.id === linkedInv.clientId);
                const noteNo = mintNoteNo(cnDnForm.type, linkedInv.billingMonth, linkedCli?.state || linkedCli?.gstin);
                const created: CreditDebitNote = {
                  id: `${cnDnForm.type.toLowerCase()}-${Date.now()}`,
                  noteNo,
                  type: cnDnForm.type,
                  invoiceId: linkedInv.id,
                  invoiceNo: linkedInv.invoiceNo,
                  clientId: linkedInv.clientId,
                  clientName: linkedInv.clientName,
                  category: linkedInv.category,
                  issueDate: cnDnForm.issueDate,
                  reason: cnDnForm.reason.trim(),
                  taxableAmount: cnDnForm.taxableAmount,
                  gstType: linkedInv.gstType,
                  gstRate: effectiveRate,
                  gstAmount: gstAmt,
                  totalAmount: total,
                  irnStatus: 'IRN Generated',
                  poNumber: linkedInv.poNumber,
                };
                if (issueCreditDebitNote(created)) setCnDnOpen(false);
              }}
              className="space-y-3.5"
            >
              <div>
                <label className={fieldLabelCls}>Note Type *</label>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setCnDnForm((f) => ({ ...f, type: 'CN' }))} className={`rounded-xl py-2 font-bold cursor-pointer ${cnDnForm.type === 'CN' ? 'bg-rose-600 text-white' : `border ${bdr} ${muted}`}`}>
                    Credit Note (CN −)
                  </button>
                  <button type="button" onClick={() => setCnDnForm((f) => ({ ...f, type: 'DN' }))} className={`rounded-xl py-2 font-bold cursor-pointer ${cnDnForm.type === 'DN' ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`}`}>
                    Debit Note (DN +)
                  </button>
                </div>
              </div>
              <div>
                <label className={fieldLabelCls}>Linked Finalized Invoice *</label>
                <select value={linkedInv.id} onChange={(e) => setCnDnForm({ ...cnDnForm, invoiceId: e.target.value })} className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}>
                  {finalList.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNo} — {inv.clientName} ({inv.category})
                      {inv.poNumber ? ` • PO ${inv.poNumber}` : ''}
                    </option>
                  ))}
                </select>
                <div className={`mt-2 rounded-xl border p-2.5 text-[11px] font-mono grid grid-cols-2 sm:grid-cols-4 gap-2 ${bdr}`}>
                  <div><span className={`block font-sans text-[9px] ${muted}`}>Original Taxable</span><strong>{inr(linkedInv.taxableValue)}</strong></div>
                  <div><span className={`block font-sans text-[9px] ${muted}`}>CNs Raised</span><strong className="text-rose-400">-{inr(linkedFin.cnTaxableTotal)}</strong></div>
                  <div><span className={`block font-sans text-[9px] ${muted}`}>DNs Raised</span><strong className="text-cyan-400">+{inr(linkedFin.dnTaxableTotal)}</strong></div>
                  <div><span className={`block font-sans text-[9px] ${muted}`}>CN Eligible Left</span><strong className={linkedFin.eligibleCnTaxable > 0 ? 'text-emerald-400' : 'text-rose-400'}>{inr(linkedFin.eligibleCnTaxable)}</strong></div>
                </div>
                {cnOverLimit && (
                  <div className="mt-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300 font-semibold flex flex-wrap items-center justify-between gap-2">
                    <span>⚠ {cnCheck.reason || `Credit Note cannot exceed ${inr(linkedFin.eligibleCnTaxable)}.`}</span>
                    {linkedFin.eligibleCnTaxable > 0 && (
                      <button
                        type="button"
                        onClick={() => setCnDnForm((f) => ({ ...f, taxableAmount: linkedFin.eligibleCnTaxable }))}
                        className="rounded bg-rose-500/25 hover:bg-rose-500/35 px-2 py-0.5 text-[10px] font-bold text-rose-200 cursor-pointer"
                      >
                        Use Max CN ({inr(linkedFin.eligibleCnTaxable)})
                      </button>
                    )}
                  </div>
                )}
                {dnOverInvoice && (
                  <label className="mt-1.5 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowExcessDn}
                      onChange={(e) => setAllowExcessDn(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      <strong>Supplementary DN &gt; Original Invoice ({inr(linkedInv.taxableValue)}):</strong> Confirm upward GST Sec 34(3) revision.
                    </span>
                  </label>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className={fieldLabelCls}>Issue Date</label>
                  <DatePicker
                    value={cnDnForm.issueDate}
                    onChange={(iso) => setCnDnForm({ ...cnDnForm, issueDate: iso })}
                    dark={dark}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Taxable Amount (₹) *</label>
                  <NumberInput min={1} max={cnDnForm.type === 'CN' ? Math.max(0, linkedFin.eligibleCnTaxable) : undefined} value={cnDnForm.taxableAmount} onValueChange={(__num) => setCnDnForm({ ...cnDnForm, taxableAmount: Math.max(0, __num || 0) })} className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`} />
                </div>
                <div>
                  <label className={fieldLabelCls}>GST Rate</label>
                  <select
                    disabled={isSez}
                    value={effectiveRate}
                    onChange={(e) => setCnDnForm({ ...cnDnForm, gstRate: Number(e.target.value) })}
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  >
                    <option value={18}>18% ({linkedInv.gstType})</option>
                    <option value={0}>0% (SEZ / Non-GST)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className={fieldLabelCls}>Adjustment Reason / Narration *</label>
                <input required value={cnDnForm.reason} onChange={(e) => setCnDnForm({ ...cnDnForm, reason: e.target.value })} placeholder="e.g. 2 Days LOP Adjustment / Overtime Differential" className={`w-full rounded-xl border px-3 py-2 ${inp}`} />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCnDnOpen(false)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
                <button
                  type="submit"
                  disabled={cnOverLimit || dnBlocked}
                  className={`rounded-xl px-5 py-2 font-bold text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${cnDnForm.type === 'CN' ? 'bg-rose-600 hover:bg-rose-500' : 'bg-indigo-600 hover:bg-indigo-500'}`}
                >
                  Issue {cnDnForm.type} ({inr(total)})
                </button>
              </div>
            </form>
          </Modal>
        );
      })()}
      {/* UPDATE FORM 16A / 26AS TDS CERTIFICATE MODAL */}
      {form16AInvId && (() => {
        const inv = invoices.find((i) => i.id === form16AInvId);
        if (!inv) return null;
        return (
          <Modal
            title={`Form 16A / 26AS Reconciliation — ${inv.invoiceNo}`}
            subtitle={`${inv.clientName} • Track quarterly TRACES TDS certificates`}
            onClose={() => setForm16AInvId(null)}
            dark={dark}
            maxW="max-w-md"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateInvoiceForm16A(inv.id, {
                  form16ACertNo: f16Form.certNo,
                  form16AQuarter: f16Form.quarter,
                  form16AStatus: f16Form.status,
                });
                setForm16AInvId(null);
              }}
              className="space-y-3"
            >
              <div>
                <label className={fieldLabelCls}>TRACES Form 16A Certificate Number</label>
                <input
                  placeholder="e.g. AABCA9921K-Q3-2627"
                  value={f16Form.certNo}
                  onChange={(e) => setF16Form({ ...f16Form, certNo: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Assessment Quarter</label>
                <input
                  placeholder={`e.g. ${getFyQuarterLabel(activeCycle)}`}
                  value={f16Form.quarter}
                  onChange={(e) => setF16Form({ ...f16Form, quarter: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Reconciliation Status</label>
                <select
                  value={f16Form.status}
                  onChange={(e) =>
                    setF16Form({
                      ...f16Form,
                      status: e.target.value as 'Pending' | 'Received' | 'Matched 26AS',
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
                >
                  <option value="Pending">Pending from Client</option>
                  <option value="Received">Certificate Received</option>
                  <option value="Matched 26AS">Matched in Form 26AS / AIS</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setForm16AInvId(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
                <button type="submit" className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 py-2 font-bold text-white cursor-pointer">
                  Save Form 16A
                </button>
              </div>
            </form>
          </Modal>
        );
      })()}
         {reviewSheetInvId && (() => {
     const sheet = getSheetForInvoice(reviewSheetInvId);
     const inv = invoices.find((i) => i.id === reviewSheetInvId);
     if (!sheet) return null;
     return (
       <NetPaySheetReviewModal
         sheet={sheet}
         invoice={inv}
         agencyProfile={getClientBillingOffice(inv?.clientId)}
         viewerMode="agency"
         isSuperAdmin={activeUser.role === 'Super Admin'}
         canViewMargins={effectivePermissions.viewCommercialMargins}
         dark={dark}
         onClose={() => setReviewSheetInvId(null)}
         onSuperAdminUnlock={() => {
           updateNetPaySheets((prev) =>
             prev.map((s) =>
               s.id === sheet.id
                 ? { ...s, status: 'Draft', lockedByClientApproval: false }
                 : s
             )
           );
           if (inv) advanceInvoiceStage(inv.id, 'Proforma');
           logAudit(activeUser.fullName, `Super Admin unlocked NetPay Sheet & Proforma ${sheet.invoiceNo}`);
           setReviewSheetInvId(null);
         }}
       />
     );
   })()}
      {editInv && (
        <Modal
          title={`Edit Draft Invoice — ${editInv.invoiceNo}`}
          subtitle={`${editInv.clientName} • Editable prior to Final IRN generation`}
          onClose={() => setEditInv(null)}
          dark={dark}
          maxW="max-w-lg"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleanTaxable = Math.max(0, Math.round(editInv.taxableValue));
              const effRate = editInv.gstType === 'SEZ-LUT (0%)' ? 0 : editInv.gstRate;
              const gstAmt = Math.round((cleanTaxable * effRate) / 100);
              const prevInv = invoices.find((x) => x.id === editInv.id);
              const flag = raiseFlag({
                channel: 'Internal Flag',
                category: 'Client Billing / Invoice Amendment',
                priority: 'High',
                title: `Invoice Updated: ${editInv.invoiceNo} (${editInv.clientName})`,
                description: `Taxable changed from ${inr(prevInv?.taxableValue ?? 0)} to ${inr(cleanTaxable)}. Snapshot saved for 1-click Revert prior to Final IRN.`,
                assignedToRole: 'Payroll Maker',
                linkedModule: 'billing',
                linkedEntityRef: editInv.invoiceNo,
                linkedEntityName: editInv.clientName,
                clientName: editInv.clientName,
              });
              if (prevInv) {
                setInvoiceSnapshots((prev) => ({
                  ...prev,
                  [prevInv.id]: {
                    taxableValue: prevInv.taxableValue,
                    gstRate: prevInv.gstRate,
                    gstAmount: prevInv.gstAmount,
                    totalAmount: prevInv.totalAmount,
                    dueDate: prevInv.dueDate,
                    poNumber: prevInv.poNumber,
                    lineSummary: prevInv.lineSummary,
                    savedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
                    flagTicketNo: flag.ticketNo,
                  },
                }));
              }
              setInvoices((prev) =>
                prev.map((x) =>
                  x.id === editInv.id
                    ? {
                        ...x,
                        taxableValue: cleanTaxable,
                        gstRate: effRate,
                        gstAmount: gstAmt,
                        totalAmount: cleanTaxable + gstAmt,
                        dueDate: editInv.dueDate || x.dueDate,
                        poNumber: editInv.poNumber.trim() || undefined,
                        lineSummary: editInv.lineSummary.trim() || x.lineSummary,
                      }
                    : x
                )
              );
              logAudit(
                activeUser.fullName,
                `[${flag.ticketNo}] Amended Draft Invoice ${editInv.invoiceNo}: Taxable ${inr(prevInv?.taxableValue ?? 0)} -> ${inr(cleanTaxable)} (Revert snapshot saved)`
              );
              setEditInv(null);
            }}
            className="space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Taxable Value (₹) *</label>
                <NumberInput
                  min={1}
                  value={editInv.taxableValue}
                  onValueChange={(__num) =>
                    setEditInv({ ...editInv, taxableValue: Math.max(0, __num || 0) })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>GST Rate (%)</label>
                <select
                  value={editInv.gstRate}
                  onChange={(e) => setEditInv({ ...editInv, gstRate: Number(e.target.value) })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                >
                  <option value={18}>18% ({editInv.gstType})</option>
                  <option value={0}>0% (SEZ / LUT / Pure Agent)</option>
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>Payment Due Date *</label>
                <DatePicker
                  value={editInv.dueDate}
                  onChange={(iso) => setEditInv({ ...editInv, dueDate: iso })}
                  dark={dark}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>PO / SOW Reference</label>
                <input
                  value={editInv.poNumber}
                  onChange={(e) => setEditInv({ ...editInv, poNumber: e.target.value })}
                  placeholder="Optional PO Ref"
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={fieldLabelCls}>Line Item Description *</label>
                <input
                  required
                  value={editInv.lineSummary}
                  onChange={(e) => setEditInv({ ...editInv, lineSummary: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
              <button
                type="button"
                onClick={() => setEditInv(null)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
              >
                Save Draft Changes
              </button>
            </div>
          </form>
        </Modal>
      )}
      {bulkGstOpen && (
        <Modal
          title="Bulk Government GST / IRN Invoice Validation"
          subtitle="Upload or paste CSV to validate GSTIN checksum, taxable values & duplicate IRNs in one batch"
          onClose={() => setBulkGstOpen(false)}
          dark={dark}
          maxW="max-w-2xl"
        >
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}>
                <Upload className="w-3.5 h-3.5 text-cyan-400" /> Load .csv File
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result === 'string' && reader.result.trim()) {
                        setBulkGstCsv(reader.result);
                      }
                    };
                    reader.readAsText(f);
                    e.target.value = '';
                  }}
                />
              </label>
              <span className={`text-[10px] font-mono ${muted}`}>
                InvoiceNo,ClientGSTIN,TaxableValue,GSTPercent,IRN,AckNo,AckDate
              </span>
            </div>
            <textarea
              rows={5}
              value={bulkGstCsv}
              onChange={(e) => setBulkGstCsv(e.target.value)}
              className={`w-full rounded-xl border p-3 font-mono text-[11px] outline-none ${inp}`}
            />
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const lines = bulkGstCsv
                    .split(/\r?\n/)
                    .map((l) => l.trim())
                    .filter(Boolean);
                  const dataLines = lines[0]?.toLowerCase().startsWith('invoiceno') ? lines.slice(1) : lines;
                  const seenIrn = new Set<string>();
                  const gstinRe = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
                  const report = dataLines.map((line) => {
                    const cols = line.split(',').map((c) => c.trim());
                    const [invNo, gstin = '', taxStr = '0', , irn = ''] = cols;
                    const taxVal = Number(taxStr) || 0;
                    const matched = invoices.find((i) => i.invoiceNo.toLowerCase() === (invNo || '').toLowerCase());
                    const gstinOk = gstinRe.test(gstin.toUpperCase());
                    const amountOk = matched ? Math.abs(matched.taxableValue - taxVal) <= 5 : taxVal > 0;
                    const dupIrn = irn ? seenIrn.has(irn.toLowerCase()) : false;
                    if (irn) seenIrn.add(irn.toLowerCase());
                    const ok = gstinOk && amountOk && !dupIrn;
                    return {
                      invoiceNo: invNo || 'UNKNOWN',
                      gstinOk,
                      amountOk,
                      duplicateIrn: dupIrn,
                      matchedInvId: matched?.id,
                      message: ok
                        ? matched
                          ? `Valid — matches ${matched.invoiceNo}`
                          : 'Valid format (no matching invoice in local ledger)'
                        : dupIrn
                        ? 'Duplicate IRN detected'
                        : !gstinOk
                        ? 'Invalid 15-char GSTIN'
                        : 'Taxable value mismatch',
                    };
                  });
                  setBulkGstReport(report);
                }}
                className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                Validate Batch ({bulkGstCsv.split(/\r?\n/).filter((l) => l.trim() && !l.toLowerCase().startsWith('invoiceno')).length})
              </button>
              {bulkGstReport.some((r) => r.matchedInvId && r.gstinOk && r.amountOk && !r.duplicateIrn) && (
                <button
                  type="button"
                  onClick={() => {
                    const validIds = new Set(
                      bulkGstReport
                        .filter((r) => r.matchedInvId && r.gstinOk && r.amountOk && !r.duplicateIrn)
                        .map((r) => r.matchedInvId!)
                    );
                    setInvoices((prev) =>
                      prev.map((inv) =>
                        validIds.has(inv.id)
                          ? { ...inv, workflowStage: 'Final IRN', irnStatus: 'IRN Generated' }
                          : inv
                      )
                    );
                    logAudit(activeUser.fullName, `Bulk GST validated & stamped ${validIds.size} invoice(s) to Final IRN`);
                    toast('Bulk GST Stamped', `Stamped ${validIds.size} valid invoice(s) to Final IRN.`);
                    setBulkGstOpen(false);
                  }}
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 font-bold text-white cursor-pointer"
                >
                  Stamp Valid to Final IRN
                </button>
              )}
            </div>
            {bulkGstReport.length > 0 && (
              <div className={`rounded-xl border divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'} max-h-48 overflow-y-auto ${bdr}`}>
                {bulkGstReport.map((r, i) => (
                  <div key={`${r.invoiceNo}-${i}`} className="px-3 py-2 flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-bold">{r.invoiceNo}</span>
                    <span className={r.gstinOk && r.amountOk && !r.duplicateIrn ? 'text-emerald-400' : 'text-rose-400'}>
                      {r.message}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
      {vanReconOpen && (
        <VanAnd26AsReconModal
          dark={dark}
          clients={clients}
          invoices={invoices}
          notes={notes}
          onApplyFifoPayments={(allocs, summary) => {
            const byInv = new Map<string, PaymentEntry[]>();
            allocs.forEach((a) => {
              const arr = byInv.get(a.invoiceId) ?? [];
              arr.push(a.entry);
              byInv.set(a.invoiceId, arr);
            });
            setInvoices((prev) =>
              prev.map((inv) => {
                const add = byInv.get(inv.id);
                return add ? { ...inv, payments: [...inv.payments, ...add] } : inv;
              })
            );
            logAudit(activeUser.fullName, summary);
            toast('VAN FIFO Credits Applied', summary);
          }}
          onApply26AsMatches={(updates, summary) => {
            updates.forEach((u) =>
              updateInvoiceForm16A(u.invoiceId, {
                form16ACertNo: u.certNo,
                form16AQuarter: u.quarter,
                form16AStatus: 'Matched 26AS',
              })
            );
            logAudit(activeUser.fullName, summary);
            toast('Form 26AS Reconciled', summary);
          }}
          onClose={() => setVanReconOpen(false)}
        />
      )}
      {rcmModalOpen && (
        <Modal
          title="GST RCM Self-Invoice Builder (Schema v1.2 — Eff. 1 Jan 2027)"
          subtitle="Auto-fill from Unregistered / Overseas Advisors OR enter an Ad-Hoc Domestic/Import Vendor"
          onClose={() => setRcmModalOpen(false)}
          dark={dark}
          maxW="max-w-xl"
        >
          {(() => {
            const rcmAdvisors = allAdvisors.filter(
              (a) => a.advisorRcmMode === 'RCMDOM' || a.advisorRcmMode === 'RCMIMP' || !a.consultantGstRegistered
            );
            return (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRcmForm((p) => ({ ...p, sourceMode: 'advisor' }))}
                    className={`rounded-xl py-2 font-bold cursor-pointer ${
                      rcmForm.sourceMode === 'advisor' ? 'bg-cyan-600 text-white' : `border ${bdr} ${muted}`
                    }`}
                  >
                    From Unregistered / Overseas Advisor ({rcmAdvisors.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRcmForm((p) => ({ ...p, sourceMode: 'adhoc', advisorId: '' }))}
                    className={`rounded-xl py-2 font-bold cursor-pointer ${
                      rcmForm.sourceMode === 'adhoc' ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                    }`}
                  >
                    Ad-Hoc Domestic / Overseas Vendor
                  </button>
                </div>
                {rcmForm.sourceMode === 'advisor' && (
                  <div>
                    <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Select Advisor</label>
                    <select
                      value={rcmForm.advisorId}
                      onChange={(e) => {
                        const chosen = rcmAdvisors.find((a) => a.id === e.target.value);
                        if (!chosen) return;
                        setRcmForm((p) => ({
                          ...p,
                          advisorId: chosen.id,
                          docType: chosen.advisorRcmMode === 'RCMIMP' ? 'RCMIMP' : 'RCMDOM',
                          supplierName: chosen.fullName,
                          sacCode: chosen.advisorRcmMode === 'RCMIMP' ? '998314' : '998211',
                          taxableValue: chosen.monthlyRetainerFee ?? chosen.monthlyGross ?? 0,
                          description: `${chosen.role || 'Advisory'} Retainer (${activeCycle})`,
                        }));
                      }}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    >
                      {rcmAdvisors.length === 0 ? (
                        <option value="">No unregistered/overseas advisors found — switch to Ad-Hoc</option>
                      ) : (
                        rcmAdvisors.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.fullName} ({a.advisorRcmMode || 'RCMDOM'}) — {inr(a.monthlyRetainerFee ?? a.monthlyGross)}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={`block text-[11px] font-bold mb-1 ${muted}`}>RCM Document Type</label>
                    <select
                      value={rcmForm.docType}
                      onChange={(e) => setRcmForm((p) => ({ ...p, docType: e.target.value as RcmDocumentType }))}
                      className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                    >
                      <option value="RCMDOM">RCMDOM (Domestic Unregistered)</option>
                      <option value="RCMIMP">RCMIMP (Import of Services)</option>
                    </select>
                  </div>
                  <div>
                    <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Supplier / Vendor Legal Name *</label>
                    <input
                      value={rcmForm.supplierName}
                      onChange={(e) => setRcmForm((p) => ({ ...p, supplierName: e.target.value }))}
                      placeholder="e.g. AWS EMEA / Legal Counsel"
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-[11px] font-bold mb-1 ${muted}`}>SAC / HSN Code</label>
                    <input
                      value={rcmForm.sacCode}
                      onChange={(e) => setRcmForm((p) => ({ ...p, sacCode: e.target.value }))}
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Taxable Value (₹) *</label>
                    <NumberInput
                      min={1}
                      value={rcmForm.taxableValue}
                      onValueChange={(v) => setRcmForm((p) => ({ ...p, taxableValue: Math.max(0, v || 0) }))}
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-[11px] font-bold mb-1 ${muted}`}>GST Rate (%)</label>
                    <select
                      value={rcmForm.gstRate}
                      onChange={(e) => setRcmForm((p) => ({ ...p, gstRate: Number(e.target.value) }))}
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                    >
                      <option value={18}>18%</option>
                      <option value={12}>12%</option>
                      <option value={5}>5%</option>
                    </select>
                  </div>
                  <div>
                    <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Service Narration</label>
                    <input
                      value={rcmForm.description}
                      onChange={(e) => setRcmForm((p) => ({ ...p, description: e.target.value }))}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
                  <button
                    type="button"
                    onClick={() => setRcmModalOpen(false)}
                    className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!rcmForm.supplierName.trim() || rcmForm.taxableValue <= 0}
                    onClick={() => {
                      const selfNo = `${rcmForm.docType}/${getTodayIso().slice(0, 7).replace('-', '')}/${String(Date.now()).slice(-3)}`;
                      const payload = buildRcmEInvoicePayload({
                        docType: rcmForm.docType,
                        selfInvoiceNo: selfNo,
                        docDateIso: getTodayIso(),
                        supplierName: rcmForm.supplierName.trim(),
                        sacCode: rcmForm.sacCode.trim() || '998513',
                        description: rcmForm.description.trim() || `RCM Supply (${activeCycle})`,
                        taxableValue: rcmForm.taxableValue,
                        gstRate: rcmForm.gstRate,
                        agency: agencyProfile,
                      });
                      downloadFile(
                        `Apxio_${rcmForm.docType}_v1.2_${getTodayIso()}.json`,
                        JSON.stringify(payload, null, 2),
                        'application/json'
                      );
                      logAudit(activeUser.fullName, `Exported ${rcmForm.docType} v1.2 self-invoice (${selfNo}) for ${rcmForm.supplierName} (${inr(rcmForm.taxableValue)})`);
                      toast(`${rcmForm.docType} v1.2 Exported`, `${selfNo} • Taxable ${inr(rcmForm.taxableValue)} + ${rcmForm.gstRate}% GST.`);
                      setRcmModalOpen(false);
                    }}
                    className="rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 px-4 py-2 font-bold text-white cursor-pointer"
                  >
                    Export {rcmForm.docType} v1.2 JSON
                  </button>
                </div>
              </div>
            );
          })()}
        </Modal>
      )}
    </>
  );
};