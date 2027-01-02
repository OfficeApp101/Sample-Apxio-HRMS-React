import React, { useMemo, useState } from 'react';
import {
  Edit3,
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Flag,
  Kanban,
  MapPin,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Upload,
  Users,
  Wallet,
} from 'lucide-react';
import type { AtsStage, FnfRecord, LetterTemplateKey, PaymentEntry } from '../../types/hrms.types';
import { LETTER_META } from '../../config/documents.config';
import { isLetterVisibleByDefault, useLetterWorkflow, type LetterWorkflowRecord } from '../../services/letterWorkflow.store';
import { useRequisitions } from '../../services/requisitions.store';
import { useResignations, type ClientFnfClearanceInput, type ResignationRequest } from '../../services/ops.store';
import {
  getCycleMeta,
  getSurroundingCycles,
  getTodayIso,
  parseCycle,
} from '../../config/statutory.config';
import { compactInr, csvEsc, downloadFile, inr } from '../../engine/formatters';
import { mintId } from '../../engine/idGenerator';
import { buildBrandedLetterHtml, openBrandedPrintWindow } from '../../engine/brandedPrint.engine';
import { buildEnterpriseCreditDebitNotePdfHtml, buildEnterpriseInvoicePdfHtml } from '../../engine/invoicePrint.engine';
import { renderAutoFilledLetter } from '../../engine/documents.engine';
import {
  buildAssociateBillingBackupCsv,
  getInvoiceFinancials,
} from '../../engine/billing.engine';
import { computeClraSiteMonitor } from '../../engine/compliance.engine';
import {
  parseClientPaymentAdviceBulkCsv,
  parseClientTimesheetBulkCsv,
} from '../../engine/clientBulkParsers.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { matchesClientScope } from '../../store/workspaceHelpers';
import { isExternalAssociate } from '../../engine/internalAndConsultant.engine';
import { KpiCard } from '../../components/ui/KpiCard';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { MobileBottomNav } from '../../components/layout/MobileBottomNav';
import { ApprovalStageBadge } from '../../components/ui/ApprovalStageBadge';
import { useSalaryRevisionApprovals, useLeaveRequests } from '../../services/approvals.store';
import { StatusPill } from '../../components/ui/StatusPill';
import { useBillingActions } from '../billing/useBillingActions';
import { ClientLeaveApprovalPanel } from './ClientLeaveApprovalPanel';
import { ClientHolidayCalendarPanel } from './ClientHolidayCalendarPanel';
import { ClientReimbApprovalPanel } from './ClientReimbApprovalPanel';
import { ClientComplianceTab } from './ClientComplianceTab';
import { ClientAdvisorsTab } from './ClientAdvisorsTab';
import { useConsultants } from '../../services/consultants.store';
import { useNetPaySheets } from '../../services/finance.store';
import { DatePicker } from '../../components/ui/DatePicker';
import { NetPaySheetReviewModal } from '../../components/ui/NetPaySheetReviewModal';
import { DailyAttendancePanel } from '../../components/ui/DailyAttendancePanel';
import { recalculateMergedAttendanceSummary, useAttendanceRegularizations, useDailyAttendance, type AttendanceRegularizationRequest } from '../../services/attendance.store';
import { isClientCycleLocked } from '../../services/auxiliaryStore';
import type { DailyAttendanceEntry } from '../../engine/attendanceAndLeave.engine';
import { NumberInput } from '../../components/ui/NumberInput';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
type ClientPortalTab =
  | 'overview'
  | 'attendance'
  | 'leaves'
  | 'billing'
  | 'reimbursements'
  | 'hiring'
  | 'roster'
  | 'advisors'
  | 'compliance';
const daysUntilIso = (isoDate?: string): number | null => {
  if (!isoDate) return null;
  const target = new Date(`${isoDate}T00:00:00`).getTime();
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - Date.now()) / 86_400_000);
};
export const ClientPortalView: React.FC<{ dark: boolean; clientId?: string }> = ({ dark, clientId }) => {
  const {
    activeCycle,
    setActiveCycle,
    cycleStatusMap,
    currentCycleStatus,
    isCycleLocked,
    clients,
    setClients,
    associates,
    setAssociates,
    resolvedAssociates,
    payrollRows,
    payrollMap,
    patchCycleOverride,
    candidates,
    setCandidates,
    claims,
    invoices,
    setInvoices,
    notes,
    compliance,
    fnfs,
    setFnfs,
    fnfLwdMap,
    letterTemplates,
    minWagesConfig,
    getClientBillingOffice,
    activeUser,
    raiseFlag,
    mintRequisitionCode,
    logAudit,
    toast,
  } = useWorkspace();
  const { advanceInvoiceStage } = useBillingActions();
  const { updateSheets: updateNetPaySheets, getSheetForInvoice } = useNetPaySheets();
  const { requestLetter, records: letterRecords, requestOfferRevision, approveOfferForEss } = useLetterWorkflow();
  const [offerRevModal, setOfferRevModal] = useState<{ rec: LetterWorkflowRecord; note: string } | null>(null);
  const [viewOfferRec, setViewOfferRec] = useState<LetterWorkflowRecord | null>(null);
  const { requisitions, updateRequisitions } = useRequisitions();
  const { resignations, updateResignations } = useResignations();
  const { revisions: allSalaryRevs, decideSalaryRevision } = useSalaryRevisionApprovals();
  const [rejectRevState, setRejectRevState] = useState<{ id: string; reason: string } | null>(null);
  const [showRevHistory, setShowRevHistory] = useState(false);
  const [selectedRevIds, setSelectedRevIds] = useState<string[]>([]);
  const [invSearch, setInvSearch] = useState('');
  const [invCategoryFilter, setInvCategoryFilter] = useState<'ALL' | 'Payroll' | 'Reimbursement' | 'F&F' | 'Advisor'>('ALL');
  const [invStageFilter, setInvStageFilter] = useState<'ALL' | 'Proforma' | 'Client Approved' | 'Final IRN'>('ALL');
  const [selectedInvIds, setSelectedInvIds] = useState<string[]>([]);
  const { regularizations, updateRegularizations } = useAttendanceRegularizations();
  const { requests: allLeaveRequests } = useLeaveRequests();
  const { advisors: allAdvisors, invoices: allAdvisorInvoices } = useConsultants();
  const { setDayEntry } = useDailyAttendance();
  const [rejectRegModal, setRejectRegModal] = useState<{ req: AttendanceRegularizationRequest; note: string } | null>(null);
  const [attViewMode, setAttViewMode] = useState<'summary' | 'daily'>('summary');
  const [bulkTsOpen, setBulkTsOpen] = useState(false);
  const [bulkTsCsv, setBulkTsCsv] = useState('EmpCode,PayableDays,BillableDays,OTHours\n');
  const [bulkPayOpen, setBulkPayOpen] = useState(false);
  const [bulkPayCsv, setBulkPayCsv] = useState('InvoiceNo,CreditDate,CashAmount,TdsDeducted,UtrRef\n');
  const [dailyAscId, setDailyAscId] = useState<string>('');
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const [tab, setTab] = useState<ClientPortalTab>('overview');
  const cycleChoices = useMemo(() => {
    const base = getSurroundingCycles(activeCycle, 11, 2);
    const known = Object.keys(cycleStatusMap);
    const set = new Set<string>([...base, ...known]);
    return Array.from(set).sort((a, b) => {
      const pa = parseCycle(a);
      const pb = parseCycle(b);
      return pb.year !== pa.year ? pb.year - pa.year : pb.monthIndex - pa.monthIndex;
    });
  }, [activeCycle, cycleStatusMap]);
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterSubView, setRosterSubView] = useState<'onroll' | 'prejoiners'>('onroll');
  const [selExtIds, setSelExtIds] = useState<string[]>([]);
  const [extReqModal, setExtReqModal] = useState<{
    associateIds: string[];
    preset: '3m' | '6m' | '12m' | 'custom';
    customEndDate: string;
    poReference: string;
    note: string;
  } | null>(null);
  const [reviewSheetInvId, setReviewSheetInvId] = useState<string | null>(null);
  const [viewInvoiceId, setViewInvoiceId] = useState<string | null>(null);
  const [viewNoteId, setViewNoteId] = useState<string | null>(null);
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [reqForm, setReqForm] = useState({
    role: '',
    openings: 3,
    location: '',
    budgetNote: '',
  });
  const [payAdviceInvId, setPayAdviceInvId] = useState<string | null>(null);
  const [editingPayAdviceId, setEditingPayAdviceId] = useState<string | null>(null);
  const [payAdviceTab, setPayAdviceTab] = useState<'add' | 'manage'>('add');
  const [revHistoryMonth, setRevHistoryMonth] = useState<string>('ALL');
  const [flagModalAsc, setFlagModalAsc] = useState<{ id: string; empCode: string; fullName: string; remark: string } | null>(null);
  const [reqLetterModal, setReqLetterModal] = useState<{
    associateId: string;
    empCode: string;
    fullName: string;
    isPreJoining?: boolean;
    letterKey: LetterTemplateKey;
    note: string;
  } | null>(null);
  const [approveResignModal, setApproveResignModal] = useState<{
    req: ResignationRequest;
    form: ClientFnfClearanceInput;
  } | null>(null);
  const [rejectResignModal, setRejectResignModal] = useState<{
    req: ResignationRequest;
    reason: string;
  } | null>(null);
  const [payAdviceForm, setPayAdviceForm] = useState<{
    date: string;
    amount: number;
    tdsDeducted: number;
    utrRef: string;
    mode: PaymentEntry['mode'];
    remark: string;
  }>({
    date: getTodayIso(),
    amount: 0,
    tdsDeducted: 0,
    utrRef: '',
    mode: 'NEFT/RTGS',
    remark: '',
  });
  const activeClient = useMemo(
    () => (clientId ? clients.find((c) => c.id === clientId) : clients[0]) ?? clients[0] ?? null,
    [clients, clientId]
  );
  const cliAssociates = useMemo(
    () => (activeClient ? resolvedAssociates.filter((a) => a.clientId === activeClient.id) : []),
    [resolvedAssociates, activeClient]
  );
  // Pre-Joiners live on `associates` (excluded from `resolvedAssociates` by the Payroll Firewall)
  const cliPreJoiners = useMemo(() => {
    if (!activeClient) return [];
    const targetName = activeClient.name.trim().toLowerCase();
    return associates.filter(
      (a) =>
        isExternalAssociate(a) &&
        a.status === 'Pre-Joining' &&
        (a.clientId === activeClient.id ||
          (a.clientName ?? '').trim().toLowerCase() === targetName)
    );
  }, [associates, activeClient]);
  const cliPayrollRows = useMemo(() => {
    const ids = new Set(cliAssociates.map((a) => a.id));
    return payrollRows.filter((r) => ids.has(r.associateId));
  }, [payrollRows, cliAssociates]);
  const cliCandidates = useMemo(
    () => (activeClient ? candidates.filter((c) => c.clientId === activeClient.id) : []),
    [candidates, activeClient]
  );
  const cliInvoices = useMemo(
    () =>
      activeClient
        ? invoices
            .filter((i) => i.clientId === activeClient.id)
            .map((inv) => ({ inv, fin: getInvoiceFinancials(inv, notes) }))
        : [],
    [invoices, notes, activeClient]
  );
  const cliNotes = useMemo(() => {
    if (!activeClient) return [];
    const invIds = new Set(cliInvoices.map((x) => x.inv.id));
    const targetName = activeClient.name.trim().toLowerCase();
    return notes.filter(
      (n) =>
        n.clientId === activeClient.id ||
        invIds.has(n.invoiceId) ||
        (n.clientName ?? '').trim().toLowerCase() === targetName
    );
  }, [notes, cliInvoices, activeClient]);
  const cliFnfs = useMemo(
    () => (activeClient ? fnfs.filter((f) => matchesClientScope(f, activeClient)) : []),
    [fnfs, activeClient]
  );
  const cliMappedAdvisors = useMemo(
    () =>
      activeClient
        ? allAdvisors.filter(
            (a) =>
              a.clientId === activeClient.id ||
              (a.clientName ?? '').trim().toLowerCase() === activeClient.name.trim().toLowerCase()
          )
        : [],
    [allAdvisors, activeClient]
  );
  const cliPendingAdvisorInvs = useMemo(() => {
    const ids = new Set(cliMappedAdvisors.map((a) => a.id));
    return allAdvisorInvoices.filter((inv) => ids.has(inv.advisorId) && inv.status === 'Submitted').length;
  }, [cliMappedAdvisors, allAdvisorInvoices]);
  const cliClraSites = useMemo(
    () => (activeClient ? computeClraSiteMonitor([activeClient], associates) : []),
    [activeClient, associates]
  );
  if (!activeClient) {
    return (
      <div className={`rounded-2xl border border-dashed p-12 text-center space-y-3 ${card}`}>
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
          <Building2 className="w-6 h-6" />
        </div>
        <div className="text-base font-extrabold">Client Portal — No Client Accounts Yet</div>
        <p className={`text-xs max-w-md mx-auto ${muted}`}>
          Onboard a client in <strong>Agency Ops → Client 360°</strong> to preview the Client Portal.
        </p>
      </div>
    );
  }
  const cycleMeta = getCycleMeta(activeCycle);
  const monthlySpend = cliPayrollRows.reduce((s, r) => s + r.billAmount, 0);
  const pendingTimesheets = cliAssociates.filter((a) => a.timesheetStatus !== 'Approved').length;
  const cliCycleRegs = regularizations.filter(
    (r) =>
      r.cycle === activeCycle &&
      (r.clientId === activeClient.id ||
        (r.clientName ?? '').trim().toLowerCase() === activeClient.name.trim().toLowerCase())
  );
  const cliPendingRegsCount = cliCycleRegs.filter((r) => r.status === 'Pending').length;
  const cliPendingLeavesCount = allLeaveRequests.filter(
    (r) =>
      r.status === 'Pending' &&
      (r.clientId === activeClient.id ||
        (r.clientName ?? '').trim().toLowerCase() === activeClient.name.trim().toLowerCase())
  ).length;
  const pendingProformas = cliInvoices.filter((x) => x.fin.workflowStage === 'Proforma').length;
  const pendingClientNocs = cliFnfs.filter((f) => !f.clientNocCleared && f.status !== 'Settled').length;
  const cliSalaryRevisions = allSalaryRevs.filter((r) => r.clientId === activeClient.id);
  const pendingSalaryRevs = cliSalaryRevisions.filter((r) => r.status === 'Pending Client Approval');
  const totalOutstanding = cliInvoices
    .filter((x) => x.fin.workflowStage === 'Final IRN')
    .reduce((s, x) => s + x.fin.outstanding, 0);
  const expiringContracts = cliAssociates.filter((a) => {
    if (a.status === 'Exited') return false;
    const d = daysUntilIso(a.contractEndDate);
    return d !== null && d <= 60;
  });
  const filteredRoster = cliAssociates.filter((a) => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return true;
    return `${a.fullName} ${a.empCode} ${a.role} ${a.location} ${a.poNumber} ${a.state}`
      .toLowerCase()
      .includes(q);
  });
  const preJoinerRoster = cliPreJoiners.filter((a) => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return true;
    return `${a.fullName} ${a.applicationRef ?? ''} ${a.empCode} ${a.role} ${a.category} ${a.location} ${a.state} ${a.mobileNumber ?? ''}`
      .toLowerCase()
      .includes(q);
  });
  const onrollRoster = filteredRoster.filter((a) => a.status !== 'Pre-Joining');
  const pendingPreJoinerOffers = cliPreJoiners.filter((pj) =>
    letterRecords.some(
      (r) =>
        r.associateId === pj.id &&
        r.letterKey === 'offer' &&
        r.status === 'Client Review Pending'
    )
  ).length;
  const exportOnrollCsv = (): void => {
    if (onrollRoster.length === 0) {
      toast('No Onroll Associates', 'No confirmed associates match the current filter.', 'warning');
      return;
    }
    const esc = (v?: string | number): string => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = 'Code,Name,Designation,Department,DateOfJoining,LatestContractEndDate,Status';
    const rows = onrollRoster.map((a) =>
      [
        esc(a.empCode),
        esc(a.fullName),
        esc(a.role),
        esc(a.category),
        esc(a.joiningDate),
        esc(a.contractEndDate),
        esc(a.status),
      ].join(',')
    );
    downloadFile(
      `Onroll_Associates_${activeClient.clientCode ?? activeClient.id}_${getTodayIso()}.csv`,
      [header, ...rows].join('\n'),
      'text/csv'
    );
    logClientAction(`Exported ${onrollRoster.length} onroll associate record(s) to CSV`);
    toast('Onroll Data Exported', `Downloaded ${onrollRoster.length} associate(s).`);
  };
  const exportPreJoinersCsv = (): void => {
    if (preJoinerRoster.length === 0) {
      toast('No Pre-Joiners', 'No pre-joiners match the current filter.', 'warning');
      return;
    }
    const esc = (v?: string | number): string => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = 'ApplicationRef,Name,Designation,Department,Location,ExpectedDOJ,OfferStatus';
    const rows = preJoinerRoster.map((pj) => {
      const offerRec = letterRecords.find((r) => r.associateId === pj.id && r.letterKey === 'offer');
      return [
        esc(pj.applicationRef || 'PRE-JOIN'),
        esc(pj.fullName),
        esc(pj.role),
        esc(pj.category),
        esc(pj.location),
        esc(pj.joiningDate),
        esc(offerRec ? `v${offerRec.version} - ${offerRec.status}` : 'Pending Draft'),
      ].join(',');
    });
    downloadFile(
      `PreJoiners_${activeClient.clientCode ?? activeClient.id}_${getTodayIso()}.csv`,
      [header, ...rows].join('\n'),
      'text/csv'
    );
    logClientAction(`Exported ${preJoinerRoster.length} pre-joiner record(s) to CSV`);
    toast('Pre-Joiners Exported', `Downloaded ${preJoinerRoster.length} pre-joiner(s).`);
  };
  const logClientAction = (action: string): void => {
    const actor = `[Client Portal] ${activeClient.name} — ${activeClient.contactName || 'Client SPOC'}`;
    logAudit(actor, action);
  };
  const approveAllTimesheets = (): void => {
    if (isCycleLocked) {
      toast('Cycle Locked', `${activeCycle} is locked by Finance.`, 'warning');
      return;
    }
    let updated = 0;
    cliAssociates.forEach((a) => {
      if (a.timesheetStatus !== 'Approved') {
        patchCycleOverride(a.id, { timesheetStatus: 'Approved' });
        updated += 1;
      }
    });
    logClientAction(`Bulk approved ${updated} pending timesheet(s) for ${activeCycle}`);
    toast('Timesheets Approved', `Approved ${updated} pending timesheet(s) for ${activeCycle}.`);
  };
  const clientUpdateCandidateStage = (candId: string, fullName: string, nextStage: AtsStage): void => {
    setCandidates((prev) => prev.map((c) => (c.id === candId ? { ...c, stage: nextStage } : c)));
    logClientAction(`Updated ATS hiring decision for ${fullName} -> ${nextStage}`);
    toast('Hiring Decision Synced', `${fullName} moved to ${nextStage}.`);
  };
  const openPaymentAdvice = (
    invId: string,
    editEntry?: PaymentEntry,
    initialTab?: 'add' | 'manage'
  ): void => {
    const found = cliInvoices.find((x) => x.inv.id === invId);
    if (!found) return;
    if (editEntry) {
      const isSa = activeUser.role === 'Super Admin';
      if ((editEntry.revisionCount ?? 0) >= 1 && !isSa) {
        toast(
          'One-Time Edit Already Used',
          'This Payment Advice was already corrected once. Only Super Admin can modify it further.',
          'warning'
        );
        return;
      }
      setEditingPayAdviceId(editEntry.id);
      setPayAdviceForm({
        date: editEntry.date,
        amount: editEntry.amount,
        tdsDeducted: editEntry.tdsDeducted,
        utrRef: editEntry.utrRef,
        mode: editEntry.mode,
        remark: editEntry.remark ?? '',
      });
      setPayAdviceTab('add');
      setPayAdviceInvId(invId);
      return;
    }
    setEditingPayAdviceId(null);
    const alreadyHadTds = found.inv.payments.some((p) => p.tdsDeducted > 0);
    const tdsEst = alreadyHadTds ? 0 : Math.round((found.inv.taxableValue * activeClient.tdsRate) / 100);
    setPayAdviceForm({
      date: getTodayIso(),
      amount: Math.max(0, found.fin.outstanding - tdsEst),
      tdsDeducted: Math.min(found.fin.outstanding, tdsEst),
      utrRef: mintId('UTR').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 13),
      mode: 'NEFT/RTGS',
      remark: '',
    });
    setPayAdviceTab(
      initialTab ?? (found.fin.outstanding <= 0 && found.inv.payments.length > 0 ? 'manage' : 'add')
    );
    setPayAdviceInvId(invId);
  };
  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  return (
    <div className="space-y-6">
      <div className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 ${card}`}>
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-lg">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-extrabold">{activeClient.name} — Client Portal</h1>
              <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-bold text-cyan-400">
                Principal Employer View
              </span>
            </div>
            <PageInfoPopover
              dark={dark}
              summary={`Powered by ${getClientBillingOffice(activeClient.id).legalName} • GSTIN: ${activeClient.gstin} • Cycle: ${activeCycle}`}
              items={[
                'Toggle Payroll Period at top to inspect any month’s attendance, proformas & compliance vault',
                'Approve timesheets, leaves, reimbursements & contract-only PO extensions online',
                'Raise Hiring Requests synced live to ATS Tracker & review shared candidate profiles by REQ',
                'Download strictly month-scoped 11-file Compliance Packs or full Financial Year (FY) archives',
              ]}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto min-w-0">
          <div className="flex items-center gap-1.5 w-full sm:w-auto min-w-0">
            <Calendar className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <select
              aria-label="Select Payroll Period"
              value={activeCycle}
              onChange={(e) => {
                setActiveCycle(e.target.value);
              }}
              className={`w-full sm:w-auto max-w-full min-w-0 truncate rounded-xl border px-3 py-2 text-xs font-mono font-bold outline-none ${inp}`}
            >
              {cycleChoices.map((cyc) => (
                <option key={cyc} value={cyc}>
                  {cyc} ({cycleStatusMap[cyc] ?? 'Draft'})
                </option>
              ))}
            </select>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-bold ${bdr} text-emerald-400`}
            title="Strict single-tenant isolation: this portal only loads data for your organization."
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" /> Tenant Isolated
          </span>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Active Deployed Workforce"
          value={`${cliAssociates.filter((a) => a.status !== 'Exited').length}`}
          sub={`${activeClient.workLocations.length} site(s) • ${cliPreJoiners.length} Pre-Join • ${expiringContracts.length} expiring ≤60d`}
          accent="text-indigo-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label={`Est. Manpower Spend (${activeCycle})`}
          value={compactInr(monthlySpend)}
          sub={`Net ${activeClient.paymentTermsDays}d • TDS u/s ${activeClient.tdsSection}`}
          accent="text-cyan-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Pending Approvals"
          value={`${pendingTimesheets + cliPendingRegsCount + cliPendingLeavesCount + pendingProformas + pendingClientNocs + pendingPreJoinerOffers + cliPendingAdvisorInvs}`}
          sub={`${pendingTimesheets} TS • ${cliPendingRegsCount} Reg • ${cliPendingLeavesCount} Leave • ${pendingProformas} Prof • ${pendingPreJoinerOffers} Off`}
          accent="text-amber-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Invoices Outstanding"
          value={compactInr(totalOutstanding)}
          sub={`${cliInvoices.length} total invoice(s)`}
          accent="text-rose-400"
          cardCls={card}
          mutedCls={muted}
        />
      </div>
      {/* Consolidated 6-Pillar Client Portal Navigation + Contextual Sub-Pills */}
      {(() => {
        const cliPendingClaimsCount = claims.filter(
          (c) => matchesClientScope(c, activeClient) && c.billableToClient && c.status === 'Pending'
        ).length;
        const activeCliPillar =
          tab === 'overview'
            ? 'overview'
            : tab === 'attendance' || tab === 'leaves'
            ? 'time_leaves'
            : tab === 'roster' || tab === 'advisors'
            ? 'workforce'
            : tab === 'hiring'
            ? 'hiring'
            : tab === 'billing' || tab === 'reimbursements'
            ? 'billing_claims'
            : 'compliance';
        const cliPillars = [
          { key: 'overview', label: 'Overview & POs', Icon: Building2, defaultTab: 'overview' as ClientPortalTab },
          {
            key: 'time_leaves',
            label: `Time & Leaves (${pendingTimesheets + cliPendingRegsCount + cliPendingLeavesCount})`,
            Icon: Clock,
            defaultTab: 'attendance' as ClientPortalTab,
          },
          {
            key: 'workforce',
            label: `Workforce (${pendingClientNocs + pendingSalaryRevs.length + pendingPreJoinerOffers + cliPendingAdvisorInvs})`,
            Icon: Users,
            defaultTab: 'roster' as ClientPortalTab,
          },
          { key: 'hiring', label: `Hiring (${cliCandidates.length})`, Icon: Kanban, defaultTab: 'hiring' as ClientPortalTab },
          {
            key: 'billing_claims',
            label: `Billing & Claims (${pendingProformas + cliPendingClaimsCount})`,
            Icon: FileText,
            defaultTab: 'billing' as ClientPortalTab,
          },
          { key: 'compliance', label: 'Compliance Vault', Icon: ShieldCheck, defaultTab: 'compliance' as ClientPortalTab },
        ];
        const cliSubPills: Array<{ key: ClientPortalTab; label: string }> =
          activeCliPillar === 'time_leaves'
            ? [
                { key: 'attendance', label: `Attendance & Regularizations (${pendingTimesheets + cliPendingRegsCount})` },
                { key: 'leaves', label: `Leaves & Holidays (${cliPendingLeavesCount})` },
              ]
            : activeCliPillar === 'workforce'
            ? [
                { key: 'roster', label: `Roster, Salary Revs & NOC (${pendingClientNocs + pendingSalaryRevs.length + pendingPreJoinerOffers})` },
                { key: 'advisors', label: `Advisors & Retainers (${cliMappedAdvisors.length}${cliPendingAdvisorInvs > 0 ? ` • ${cliPendingAdvisorInvs} Pending` : ''})` },
              ]
            : activeCliPillar === 'billing_claims'
            ? [
                { key: 'billing', label: `Invoices & Payments (${pendingProformas})` },
                { key: 'reimbursements', label: `Reimbursements (${cliPendingClaimsCount})` },
              ]
            : [];
        return (
          <div className="space-y-2">
            <div className={`flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar items-center gap-1.5 rounded-2xl border p-1.5 ${dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'}`}>
              {cliPillars.map(({ key, label, Icon, defaultTab }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(defaultTab)}
                  className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                    activeCliPillar === key ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow' : `${muted} hover:text-indigo-400`
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>
            {cliSubPills.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {cliSubPills.map((sp) => (
                  <button
                    key={sp.key}
                    type="button"
                    onClick={() => setTab(sp.key)}
                    className={`rounded-full px-3 py-1 text-[11px] font-bold transition cursor-pointer ${
                      tab === sp.key
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : `border ${bdr} ${muted} hover:text-indigo-400`
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })()}
      {tab === 'overview' && (() => {
        const jumpToApprovalTile = (item: {
          target: ClientPortalTab;
          rosterSub?: 'onroll' | 'prejoiners';
          attMode?: 'summary' | 'daily';
          invStage?: 'ALL' | 'Proforma' | 'Client Approved' | 'Final IRN';
          scrollId?: string;
        }): void => {
          setTab(item.target);
          if (item.rosterSub) setRosterSubView(item.rosterSub);
          if (item.attMode) setAttViewMode(item.attMode);
          if (item.invStage) setInvStageFilter(item.invStage);
          if (item.scrollId) {
            window.setTimeout(() => {
              document.getElementById(item.scrollId!)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 80);
          }
        };
        const pendingApprovalCards: Array<{
          label: string;
          count: number;
          target: ClientPortalTab;
          tone: string;
          rosterSub?: 'onroll' | 'prejoiners';
          attMode?: 'summary' | 'daily';
          invStage?: 'ALL' | 'Proforma' | 'Client Approved' | 'Final IRN';
          scrollId?: string;
        }> = [
          { label: 'Timesheets', count: pendingTimesheets, target: 'attendance', attMode: 'summary', tone: 'text-indigo-400' },
          { label: 'Regularizations', count: cliPendingRegsCount, target: 'attendance', attMode: 'daily', tone: 'text-cyan-400' },
          { label: 'Leave Requests', count: cliPendingLeavesCount, target: 'leaves', tone: 'text-emerald-400' },
          {
            label: 'Pre-Joiner Offers',
            count: pendingPreJoinerOffers,
            target: 'roster',
            rosterSub: 'prejoiners',
            scrollId: 'cp-roster-subtabs',
            tone: 'text-violet-400',
          },
          {
            label: 'Salary Revisions',
            count: pendingSalaryRevs.length,
            target: 'roster',
            rosterSub: 'onroll',
            tone: 'text-amber-400',
          },
          {
            label: 'Exit KT / NOC',
            count: pendingClientNocs,
            target: 'roster',
            rosterSub: 'onroll',
            scrollId: 'cp-exit-noc',
            tone: 'text-rose-400',
          },
          {
            label: 'Proforma Invoices',
            count: pendingProformas,
            target: 'billing',
            invStage: 'Proforma',
            tone: 'text-indigo-300',
          },
          {
            label: 'Expense Claims',
            count: claims.filter((c) => matchesClientScope(c, activeClient) && c.billableToClient && c.status === 'Pending').length,
            target: 'reimbursements',
            tone: 'text-amber-300',
          },
          { label: 'Advisor Invoices', count: cliPendingAdvisorInvs, target: 'advisors', tone: 'text-cyan-300' },
        ];
        const totalPendingInbox = pendingApprovalCards.reduce((s, x) => s + x.count, 0);
        return (
          <div className="space-y-5">
            {/* Unified Pending Approvals Inbox */}
            <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-extrabold text-amber-400 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" /> Pending Approvals Inbox ({totalPendingInbox})
                </div>
                <span className={`text-[11px] ${muted}`}>Click any tile to jump directly to that exact approval tab</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                {pendingApprovalCards.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => jumpToApprovalTile(item)}
                    className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                      item.count > 0 ? 'border-amber-500/40 bg-amber-500/5 hover:border-amber-400' : `${bdr} opacity-75 hover:opacity-100`
                    }`}
                  >
                    <div className={`text-[10px] font-bold uppercase ${muted}`}>{item.label}</div>
                    <div className={`text-lg font-mono font-extrabold mt-0.5 ${item.count > 0 ? item.tone : 'text-emerald-400'}`}>
                      {item.count}
                    </div>
                  </button>
                ))}
              </div>
            </div>
            {/* Work Locations, PO Burn-Rate & Expiring Contracts (merged from ClientOverviewTab) */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              <div className={`lg:col-span-2 rounded-2xl border p-5 space-y-3.5 ${card}`}>
                <div className="text-sm font-extrabold text-indigo-400 flex items-center gap-2">
                  <MapPin className="w-4 h-4" /> Work Locations &amp; PO Burn-Rate
                </div>
                {activeClient.workLocations.map((loc) => (
                  <div key={loc.id} className={`rounded-xl border p-3.5 space-y-2 ${bdr}`}>
                    <div className="font-extrabold text-xs">
                      {loc.label} <span className={`font-normal ${muted}`}>({loc.city}, {loc.state})</span>
                    </div>
                    {loc.pos.map((po) => {
                      const pct = po.poBudget > 0 ? Math.min(100, Math.round((po.poUtilized / po.poBudget) * 100)) : 0;
                      return (
                        <div key={po.id} className="space-y-1 text-[11px] font-mono">
                          <div className="flex justify-between">
                            <span>{po.poType}: {po.poNumber}</span>
                            <span className="text-emerald-400">{compactInr(po.poUtilized)} / {compactInr(po.poBudget)} ({pct}%)</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                            <div className="h-full bg-indigo-500" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              <div className={`rounded-2xl border p-5 space-y-3 ${card}`}>
                <div className="text-sm font-extrabold text-amber-400 flex items-center gap-2">
                  <Clock className="w-4 h-4" /> Expiring ≤ 60 Days ({expiringContracts.length})
                </div>
                {expiringContracts.length === 0 ? (
                  <div className={`text-xs ${muted}`}>No contracts expiring within 60 days.</div>
                ) : (
                  expiringContracts.map((a) => (
                    <div key={a.id} className={`rounded-xl border p-3 text-xs ${bdr}`}>
                      <div className="font-bold">{a.fullName}</div>
                      <div className={`text-[10px] ${muted}`}>Ends {a.contractEndDate}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}
      {tab === 'attendance' && (() => {
        const cliPendingRegs = cliPendingRegsCount;
        const activeDailyAsc =
          cliAssociates.find((a) => a.id === dailyAscId) ?? cliAssociates[0];
        const effectiveAttLocked = isCycleLocked || isClientCycleLocked(activeCycle, activeClient.id);
        const dailyGridEnabled = Boolean(activeClient.dailyAttendanceEnabled);
        const isSuperAdminUser = activeUser.role === 'Super Admin';
        const effectiveViewMode = dailyGridEnabled ? attViewMode : 'summary';
        const toggleDailyGrid = (): void => {
          if (!isSuperAdminUser) return;
          const nextEnabled = !dailyGridEnabled;
          setClients((prev) =>
            prev.map((c) =>
              c.id === activeClient.id ? { ...c, dailyAttendanceEnabled: nextEnabled } : c
            )
          );
          if (!nextEnabled) setAttViewMode('summary');
          logAudit(
            activeUser.fullName,
            nextEnabled
              ? `Super Admin enabled Daily Attendance Grid & ESS punching for ${activeClient.name}`
              : `Super Admin disabled Daily Attendance Grid (Monthly Bulk Upload mode) for ${activeClient.name}`
          );
          toast(
            nextEnabled ? 'Daily Attendance Grid Enabled' : 'Monthly Bulk Upload Mode Active',
            nextEnabled
              ? `Daily Calendar & Associate ESS punching are now ON for ${activeClient.name}.`
              : `Daily Calendar & ESS punching are OFF for ${activeClient.name}; payroll uses Monthly Summary / Bulk Upload.`
          );
        };
        return (
        <div className="space-y-3">
          {effectiveAttLocked && (
            <div className="rounded-xl border border-rose-500/45 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200 font-semibold">
              Payroll Locked ({activeCycle}) — Attendance, OT, Variable Pay &amp; Regularizations are Read-Only. Only Agency Super Admin can edit locked payroll details.
            </div>
          )}
          <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className={`inline-flex rounded-xl border p-0.5 gap-0.5 ${bdr}`}>
                <button
                  type="button"
                  onClick={() => setAttViewMode('summary')}
                  className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                    effectiveViewMode === 'summary' ? 'bg-indigo-600 text-white' : muted
                  }`}
                >
                  Monthly Summary
                </button>
                {dailyGridEnabled && (
                  <button
                    type="button"
                    onClick={() => setAttViewMode('daily')}
                    className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                      effectiveViewMode === 'daily' ? 'bg-indigo-600 text-white' : muted
                    }`}
                  >
                    Daily Calendar{cliPendingRegs > 0 ? ` (${cliPendingRegs} Req)` : ''}
                  </button>
                )}
              </div>
              {isSuperAdminUser ? (
                <button
                  type="button"
                  onClick={toggleDailyGrid}
                  title="Super Admin Control: Toggle Daily Attendance Grid & ESS punching ON/OFF for this client (OFF by default)"
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold cursor-pointer ${
                    dailyGridEnabled
                      ? `${bdr} text-emerald-400 hover:border-emerald-500`
                      : 'border-amber-500/45 bg-amber-500/10 text-amber-300 hover:border-amber-400'
                  }`}
                >
                  <span>Daily Grid (Super Admin): {dailyGridEnabled ? 'ON' : 'OFF (Bulk Upload)'}</span>
                </button>
              ) : (
                <span
                  title="Attendance mode is configured by your Agency Super Admin"
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold ${bdr} ${muted}`}
                >
                  Mode: {dailyGridEnabled ? 'Daily Grid Active' : 'Monthly Bulk Upload'}
                </span>
              )}
              <span className={muted}>{activeCycle} ({cycleMeta.daysInMonth}d)</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={effectiveAttLocked}
                onClick={() => setBulkTsOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 font-bold cursor-pointer disabled:opacity-45 ${bdr} hover:border-cyan-500 text-cyan-400`}
              >
                <Upload className="w-3.5 h-3.5" /> Bulk Upload Timesheet
              </button>
              <button
                type="button"
                onClick={() => {
                  const hdr = 'EmpCode,FullName,Location,PayableDays,BillableDays,OTHours,TimesheetStatus';
                  const rows = cliAssociates.map((a) =>
                    [csvEsc(a.empCode), csvEsc(a.fullName), csvEsc(a.location), a.payableDays, a.billableDays ?? a.payableDays, a.overtimeHours, csvEsc(a.timesheetStatus)].join(',')
                  );
                  downloadFile(`Client_Timesheets_${activeClient.clientCode || activeClient.id}_${activeCycle.replace(/\s+/g, '_')}.csv`, [hdr, ...rows].join('\r\n'), 'text/csv');
                  toast('Timesheet Exported', `Exported ${cliAssociates.length} associate row(s).`);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 font-bold cursor-pointer ${bdr}`}
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" /> Export (.csv)
              </button>
              <button
                type="button"
                disabled={effectiveAttLocked || pendingTimesheets === 0}
                onClick={approveAllTimesheets}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white cursor-pointer disabled:opacity-45"
              >
                <CheckCircle2 className="w-4 h-4" /> Approve All Pending ({pendingTimesheets})
              </button>
            </div>
          </div>
          {effectiveViewMode === 'daily' && activeDailyAsc && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className={`font-bold ${muted}`}>Associate Calendar:</span>
                <SearchableSelect
                  ariaLabel="Select Associate for Daily Attendance"
                  value={activeDailyAsc.id}
                  onChange={setDailyAscId}
                  dark={dark}
                  searchPlaceholder="Search associate name, code or site..."
                  className="w-full sm:w-80"
                  options={cliAssociates.map((a) => ({
                    value: a.id,
                    label: `${a.fullName} (${a.empCode})`,
                    sublabel: `${a.location} • ${a.state}`,
                    badge: a.timesheetStatus,
                  }))}
                />
              </div>
              <DailyAttendancePanel
                dark={dark}
                mode="client"
                associate={activeDailyAsc}
                cycle={activeCycle}
                locked={effectiveAttLocked}
              />
            </div>
          )}
          <div className={`rounded-2xl border overflow-x-auto ${effectiveViewMode === 'daily' ? 'hidden' : ''} ${card}`}>
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="px-4 py-3">Associate</th>
                  <th className="px-3 py-3">Payable</th>
                  <th className="px-3 py-3">Billable</th>
                  <th className="px-3 py-3">OT (Hrs)</th>
                  <th className="px-3 py-3">Variable / Incentive (₹)</th>
                  <th className="px-3 py-3 text-right">Est. Bill</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {cliAssociates.map((a) => {
                  const pr = payrollMap.get(a.id);
                  const billDays = a.billableDays ?? a.payableDays;
                  return (
                    <tr key={a.id}>
                      <td className="px-4 py-3 font-bold">{a.fullName} ({a.empCode})</td>
                      <td className="px-3 py-3 font-mono">{a.payableDays}/{a.totalDays}d</td>
                      <td className="px-3 py-3">
                        <NumberInput
                          min={0}
                          max={cycleMeta.daysInMonth}
                          disabled={effectiveAttLocked}
                          value={billDays}
                          onValueChange={(__num) => {
                            const nextVal = __num || 0;
                            patchCycleOverride(a.id, { billableDays: nextVal });
                            logClientAction(`Updated Billable Days for ${a.fullName} (${a.empCode}) to ${nextVal}d (${activeCycle})`);
                          }}
                          className={`w-16 rounded-lg border px-2 py-1 font-mono ${inp}`}
                        />
                      </td>
                      <td className="px-3 py-3">
                        <NumberInput
                          min={0}
                          max={120}
                          disabled={effectiveAttLocked}
                          value={a.overtimeHours || 0}
                          onValueChange={(__num) => {
                            const nextOt = Math.max(0, __num || 0);
                            patchCycleOverride(a.id, { overtimeHours: nextOt });
                            logClientAction(`Updated Overtime Hours for ${a.fullName} (${a.empCode}) to ${nextOt}h (${activeCycle})`);
                          }}
                          className={`w-16 rounded-lg border px-2 py-1 font-mono ${inp}`}
                        />
                      </td>
                      <td className="px-3 py-3">
                        <NumberInput
                          min={0}
                          step={500}
                          disabled={effectiveAttLocked}
                          value={a.variableIncentive || 0}
                          onValueChange={(__num) => {
                            const nextVar = Math.max(0, __num || 0);
                            patchCycleOverride(a.id, {
                              variableIncentive: nextVar,
                              variableIncentiveLabel:
                                nextVar > 0 ? 'Client Approved Variable / Incentive' : '',
                            });
                            logClientAction(`Updated Variable Pay for ${a.fullName} (${a.empCode}) to ${inr(nextVar)} (${activeCycle})`);
                          }}
                          className={`w-24 rounded-lg border px-2 py-1 font-mono ${inp}`}
                        />
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-indigo-400">{inr(pr?.billAmount ?? 0)}</td>
                      <td className="px-3 py-3"><StatusPill status={a.timesheetStatus} /></td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {a.timesheetStatus !== 'Approved' && !effectiveAttLocked && (
                            <button
                              type="button"
                              onClick={() => {
                                patchCycleOverride(a.id, { timesheetStatus: 'Approved' });
                                logClientAction(
                                  `Approved Timesheet, OT (${a.overtimeHours || 0}h) & Variable Pay (${inr(a.variableIncentive || 0)}) for ${a.fullName} (${a.empCode}) — ${activeCycle}`
                                );
                                toast('Approved for Payroll', `${a.fullName}: ${billDays}d • ${a.overtimeHours || 0}h OT • ${inr(a.variableIncentive || 0)} Variable.`);
                              }}
                              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Approve
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setFlagModalAsc({ id: a.id, empCode: a.empCode, fullName: a.fullName, remark: '' })}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                          >
                            <Flag className="w-3 h-3" /> Flag
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {/* CENTRALIZED ASSOCIATE ATTENDANCE REGULARIZATION QUEUE */}
          {cliCycleRegs.length > 0 && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-extrabold text-amber-300 flex items-center gap-1.5">
                  <Clock className="w-4 h-4" /> Associate Attendance Regularization Requests ({cliPendingRegs} Pending / {cliCycleRegs.length} Total)
                </div>
                <span className={`text-[10px] ${muted}`}>
                  Approving immediately updates the associate&apos;s Daily Attendance Grid for {activeCycle}
                </span>
              </div>
              <div className="space-y-2">
                {cliCycleRegs.map((reg) => (
                  <div
                    key={reg.id}
                    className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${card}`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold flex flex-wrap items-center gap-1.5">
                        <span>{reg.associateName}</span>
                        <span className="font-mono text-[10px] text-indigo-400">({reg.empCode})</span>
                        <span className="font-mono text-cyan-300">• {reg.dateIso}</span>
                        <span>→ {reg.requestedStatus}</span>
                        {reg.requestedShift && reg.requestedShift !== 'Day' && (
                          <span className="text-[10px] text-fuchsia-300">({reg.requestedShift} Shift)</span>
                        )}
                        {reg.requestedOtHours > 0 && (
                          <span className="text-[10px] font-mono text-fuchsia-300">+{reg.requestedOtHours}h OT</span>
                        )}
                        {reg.workedOnHoliday && (
                          <span className="text-[10px] text-amber-300">
                            ({reg.compOffRequested ? 'Holiday Duty → Comp-Off' : 'Holiday Duty → 2× NFH'})
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                            reg.status === 'Approved'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : reg.status === 'Rejected'
                              ? 'bg-rose-500/15 text-rose-400'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {reg.status}
                        </span>
                      </div>
                      <div className={`text-[10px] mt-0.5 ${muted}`}>
                        Submitted {reg.submittedOn}: {reg.reason}
                      </div>
                      {reg.reviewNote && (
                        <div className="text-[10px] text-rose-300 mt-0.5">
                          Rejection Remark: {reg.reviewNote}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setDailyAscId(reg.associateId);
                          setAttViewMode('daily');
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                      >
                        View Calendar
                      </button>
                      {reg.status === 'Pending' && !effectiveAttLocked && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              updateRegularizations((prev) =>
                                prev.map((r) =>
                                  r.id === reg.id
                                    ? {
                                        ...r,
                                        status: 'Approved',
                                        reviewedBy: activeClient.contactName || activeClient.name,
                                        reviewedOn: getTodayIso(),
                                      }
                                    : r
                                )
                              );
                              const nextEntry: DailyAttendanceEntry = {
                                status: reg.requestedStatus,
                                otHours: reg.requestedOtHours,
                                shiftType: reg.requestedShift,
                                workedOnHoliday: reg.workedOnHoliday,
                                compOffEarned: reg.compOffRequested,
                                note: `Regularized (Client Approved): ${reg.reason}`,
                              };
                              setDayEntry(reg.cycle, reg.associateId, reg.dateIso, nextEntry);
                              const targetAsc = cliAssociates.find((a) => a.id === reg.associateId);
                              if (targetAsc && !effectiveAttLocked && reg.cycle === activeCycle) {
                                const nextSum = recalculateMergedAttendanceSummary({
                                  associate: targetAsc,
                                  cycle: activeCycle,
                                  attendanceCycleStartDay: activeClient.attendanceCycleStartDay,
                                  fnfLwd: fnfLwdMap.get(targetAsc.id),
                                  extraEntryOverride: { dateIso: reg.dateIso, entry: nextEntry },
                                });
                                patchCycleOverride(targetAsc.id, {
                                  payableDays: nextSum.computedPayableDays,
                                  billableDays: nextSum.computedBillableDays,
                                  overtimeHours: nextSum.otHours,
                                });
                              }
                              logClientAction(
                                `Approved Attendance Regularization for ${reg.associateName} (${reg.dateIso} -> ${reg.requestedStatus})`
                              );
                              toast(
                                'Regularization Approved',
                                `${reg.associateName} (${reg.dateIso}) updated to ${reg.requestedStatus} on Daily Attendance Calendar.`
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejectRegModal({ req: reg, note: '' })}
                            className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {reg.status !== 'Pending' && !effectiveAttLocked && (
                        activeUser.role === 'Super Admin' || (reg.revisionCount ?? 0) < 1 ? (
                          <button
                            type="button"
                            onClick={() => {
                              const isSa = activeUser.role === 'Super Admin';
                              updateRegularizations((prev) =>
                                prev.map((x) =>
                                  x.id === reg.id
                                    ? {
                                        ...x,
                                        status: 'Pending',
                                        revisionCount: (x.revisionCount ?? 0) + (isSa ? 0 : 1),
                                        reviewNote: `Reopened for 1-time correction by ${activeClient.contactName || activeClient.name}`,
                                      }
                                    : x
                                )
                              );
                              toast(
                                'Regularization Reopened',
                                isSa
                                  ? 'Reopened via Super Admin override.'
                                  : '1-time correction used. Re-submit your decision; further edits require Super Admin.',
                                'warning'
                              );
                            }}
                            className="rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                          >
                            {activeUser.role === 'Super Admin' ? 'Admin Reopen' : 'Revise Once (1 Left)'}
                          </button>
                        ) : (
                          <span className={`text-[10px] ${muted}`}>🔒 Locked (1/1 Used)</span>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        );
      })()}
      {tab === 'leaves' && (
        <div className="space-y-5">
          <ClientLeaveApprovalPanel dark={dark} client={activeClient} />
          <ClientHolidayCalendarPanel dark={dark} client={activeClient} />
        </div>
      )}
      {tab === 'hiring' && (() => {
        const cliReqs = requisitions.filter((r) => r.clientId === activeClient.id);
        return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-indigo-400">
              My Hiring Requests ({cliReqs.filter((r) => r.status === 'Open').length} Open) &amp; Candidate Profiles ({cliCandidates.length})
            </div>
            <button
              type="button"
              onClick={() => {
                setReqForm({ role: '', openings: 3, location: activeClient.workLocations[0]?.label ?? '', budgetNote: '' });
                setReqModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Raise Hiring Request
            </button>
          </div>
          {cliReqs.length > 0 && (
            <div className={`rounded-2xl border overflow-hidden ${card}`}>
              <div className={`px-4 py-2.5 border-b text-[11px] font-extrabold text-cyan-400 ${bdr}`}>
                Raised Hiring Requests ({cliReqs.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-4 py-2.5">Req Code</th>
                      <th className="px-3 py-2.5">Position &amp; Location</th>
                      <th className="px-3 py-2.5 text-center">Openings</th>
                      <th className="px-3 py-2.5">Assigned Team</th>
                      <th className="px-3 py-2.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                    {cliReqs.map((r) => {
                      const matchedCnt = cliCandidates.filter(
                        (c) =>
                          c.requisitionId === r.id ||
                          c.requisitionCode === r.reqCode ||
                          (!c.requisitionId && c.role.toLowerCase().includes(r.roleTitle.toLowerCase()))
                      ).length;
                      return (
                        <tr key={r.id}>
                          <td className="px-4 py-2.5 font-mono font-bold text-indigo-400">{r.reqCode}</td>
                          <td className="px-3 py-2.5">
                            <div className="font-bold">{r.roleTitle}</div>
                            <div className={`text-[10px] ${muted}`}>{r.location}{r.budgetNote ? ` • ${r.budgetNote}` : ''}</div>
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono">
                            <strong>{r.openings}</strong>
                            <span className={`block text-[10px] ${muted}`}>{matchedCnt} profile(s)</span>
                          </td>
                          <td className="px-3 py-2.5 text-[11px]">
                            <div>Recruiter: <strong>{r.assignedRecruiter || 'Pending Assignment'}</strong></div>
                            <div className={`text-[10px] ${muted}`}>HR Ops: {r.assignedHrOps || 'Pending Assignment'}</div>
                          </td>
                          <td className="px-3 py-2.5 text-right"><StatusPill status={r.status} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className={`px-4 py-2.5 border-b text-[11px] font-extrabold text-indigo-400 ${bdr}`}>
              Shared Candidate Profiles ({cliCandidates.length})
            </div>
            <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="px-4 py-3">Candidate</th>
                  <th className="px-3 py-3">Hiring Request, Position &amp; Location</th>
                  <th className="px-3 py-3">Stage</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {cliCandidates.map((c) => {
                  const linkedReq = cliReqs.find(
                    (r) =>
                      r.id === c.requisitionId ||
                      (c.requisitionCode && r.reqCode === c.requisitionCode) ||
                      (!c.requisitionId && c.role.toLowerCase().includes(r.roleTitle.toLowerCase()))
                  );
                  return (
                  <tr key={c.id}>
                    <td className="px-4 py-3">
                      <div className="font-bold">{c.fullName}</div>
                      <div className={`font-mono text-[10px] ${muted}`}>{c.applicationRef} • Recruiter: {c.recruiterName}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-bold flex flex-wrap items-center gap-1.5">
                        {(c.requisitionCode || linkedReq?.reqCode) && (
                          <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
                            {c.requisitionCode || linkedReq?.reqCode}
                          </span>
                        )}
                        <span>{c.role}</span>
                      </div>
                      <div className={`text-[10px] ${muted}`}>
                        Location: {c.location || linkedReq?.location || '—'} ({c.state})
                      </div>
                    </td>
                    <td className="px-3 py-3"><StatusPill status={c.stage} /></td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {c.stage === 'Screening' && (
                          <button
                            type="button"
                            onClick={() => clientUpdateCandidateStage(c.id, c.fullName, 'Client Interview')}
                            className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Shortlist
                          </button>
                        )}
                        {c.stage === 'Client Interview' && (
                          <button
                            type="button"
                            onClick={() => clientUpdateCandidateStage(c.id, c.fullName, 'Offer Released')}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Approve Offer
                          </button>
                        )}
                        {c.stage !== 'Joined' && c.stage !== 'Dropped' && (
                          <button
                            type="button"
                            onClick={() => clientUpdateCandidateStage(c.id, c.fullName, 'Dropped')}
                            className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[10px] font-bold text-rose-400 cursor-pointer"
                          >
                            Reject
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        </div>
        );
      })()}
      {/* TAB 4: PROFORMA SIGN-OFF & REIMBURSEMENT APPROVALS */}
      {tab === 'billing' && (() => {
        const overdueInvs = cliInvoices.filter(
          ({ inv, fin }) =>
            fin.workflowStage === 'Final IRN' &&
            fin.outstanding > 0 &&
            (daysUntilIso(inv.dueDate) ?? 0) < 0
        );
        const dueSoonInvs = cliInvoices.filter(({ inv, fin }) => {
          const d = daysUntilIso(inv.dueDate);
          return fin.workflowStage === 'Final IRN' && fin.outstanding > 0 && d !== null && d >= 0 && d <= 7;
        });
        const overdueTotal = overdueInvs.reduce((s, x) => s + x.fin.outstanding, 0);
        return (
        <div className="space-y-5">
          {(overdueInvs.length > 0 || dueSoonInvs.length > 0) && (
            <div className="rounded-2xl border border-rose-500/45 bg-rose-500/10 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>
                  {overdueInvs.length > 0
                    ? `Invoice Aging Alert: ${overdueInvs.length} overdue invoice(s) totaling ${inr(overdueTotal)} past due date.`
                    : `Upcoming Due Notice: ${dueSoonInvs.length} invoice(s) due within 7 days.`}
                  {overdueInvs.length > 0 && dueSoonInvs.length > 0
                    ? ` Plus ${dueSoonInvs.length} invoice(s) due within 7 days.`
                    : ''}
                </span>
              </div>
              <span className="rounded-full bg-rose-500/20 px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-rose-300">
                Action Required • Partial Payment Advices Supported
              </span>
            </div>
          )}
          {(() => {
            const q = invSearch.trim().toLowerCase();
            const filteredCliInvoices = cliInvoices.filter(({ inv, fin }) => {
              if (invCategoryFilter !== 'ALL' && inv.category !== invCategoryFilter) return false;
              if (invStageFilter !== 'ALL' && fin.workflowStage !== invStageFilter) return false;
              if (!q) return true;
              return (
                inv.invoiceNo.toLowerCase().includes(q) ||
                inv.category.toLowerCase().includes(q) ||
                (inv.poNumber || '').toLowerCase().includes(q) ||
                (inv.billingMonth || '').toLowerCase().includes(q) ||
                (inv.lineSummary || '').toLowerCase().includes(q)
              );
            });
            const selectableProformas = filteredCliInvoices.filter(
              ({ fin }) => fin.workflowStage === 'Proforma'
            );
            const selectedProformas = selectableProformas.filter(({ inv }) =>
              selectedInvIds.includes(inv.id)
            );
            const allProformasSelected =
              selectableProformas.length > 0 &&
              selectableProformas.every(({ inv }) => selectedInvIds.includes(inv.id));
            const handleBulkApproveProformas = (): void => {
              const targets =
                selectedProformas.length > 0 ? selectedProformas : selectableProformas;
              if (targets.length === 0) return;
              targets.forEach(({ inv }) => {
                advanceInvoiceStage(inv.id, 'Client Approved');
              });
              logClientAction(
                `Bulk Approved ${targets.length} Draft Proforma Invoice(s) for IRN: ${targets
                  .map(({ inv }) => inv.invoiceNo)
                  .join(', ')}`
              );
              setSelectedInvIds([]);
              toast(
                `Bulk Approved (${targets.length})`,
                `${targets.length} Proforma invoice(s) approved for Final IRN generation.`
              );
            };
            return (
          <>
          <div className={`rounded-2xl border p-3 flex flex-wrap items-center gap-2.5 ${card}`}>
            <div className="relative flex-1 min-w-[200px]">
              <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
              <input
                value={invSearch}
                onChange={(e) => setInvSearch(e.target.value)}
                placeholder="Search Invoice No, PO Number, Period or Description..."
                className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs outline-none ${inp}`}
              />
            </div>
            <select
              value={invCategoryFilter}
              onChange={(e) =>
                setInvCategoryFilter(
                  e.target.value as 'ALL' | 'Payroll' | 'Reimbursement' | 'F&F' | 'Advisor'
                )
              }
              className={`rounded-xl border px-2.5 py-1.5 text-xs outline-none ${inp}`}
            >
              <option value="ALL">All Streams</option>
              <option value="Payroll">Payroll</option>
              <option value="Reimbursement">Reimbursement</option>
              <option value="F&F">F&amp;F</option>
              <option value="Advisor">Advisor</option>
            </select>
            <select
              value={invStageFilter}
              onChange={(e) =>
                setInvStageFilter(
                  e.target.value as 'ALL' | 'Proforma' | 'Client Approved' | 'Final IRN'
                )
              }
              className={`rounded-xl border px-2.5 py-1.5 text-xs outline-none ${inp}`}
            >
              <option value="ALL">All Stages</option>
              <option value="Proforma">Proforma (Pending Approval)</option>
              <option value="Client Approved">Client Approved</option>
              <option value="Final IRN">Final IRN</option>
            </select>
            <button
              type="button"
              onClick={() => setBulkPayOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr} hover:border-cyan-500 text-cyan-400`}
            >
              <Upload className="w-3.5 h-3.5" /> Bulk UTR Advice
            </button>
            <button
              type="button"
              disabled={filteredCliInvoices.length === 0}
              onClick={() => {
                const hdr = 'InvoiceNo,Category,BillingMonth,IssueDate,DueDate,TotalAmount,Outstanding,WorkflowStage';
                const rows = filteredCliInvoices.map(({ inv, fin }) =>
                  [csvEsc(inv.invoiceNo), csvEsc(inv.category), csvEsc(inv.billingMonth), csvEsc(inv.issueDate), csvEsc(inv.dueDate), inv.totalAmount, fin.outstanding, csvEsc(fin.workflowStage)].join(',')
                );
                downloadFile(`Client_Billing_${activeClient.clientCode || activeClient.id}_${getTodayIso()}.csv`, [hdr, ...rows].join('\r\n'), 'text/csv');
                toast('Billing Ledger Exported', `Exported ${filteredCliInvoices.length} invoice(s) to CSV.`);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-40 ${bdr}`}
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" /> Export (.csv)
            </button>
            {selectableProformas.length > 0 && (
              <button
                type="button"
                onClick={handleBulkApproveProformas}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white shadow cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {selectedProformas.length > 0
                  ? `Bulk Approve Selected (${selectedProformas.length})`
                  : `Bulk Approve Proformas (${selectableProformas.length})`}
              </button>
            )}
          </div>
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="pl-3.5 pr-1 py-3.5 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all proforma invoices"
                        disabled={selectableProformas.length === 0}
                        checked={allProformasSelected}
                        onChange={(e) =>
                          setSelectedInvIds(
                            e.target.checked
                              ? selectableProformas.map(({ inv }) => inv.id)
                              : []
                          )
                        }
                      />
                    </th>
                    <th className="px-4 py-3.5">Invoice &amp; Stream</th>
                    <th className="px-3 py-3.5">Period &amp; PO</th>
                    <th className="px-3 py-3.5 text-right">CN / DN</th>
                    <th className="px-3 py-3.5 text-right">Net Payable</th>
                    <th className="px-3 py-3.5 text-right">Settled / Bal</th>
                    <th className="px-3 py-3.5">Ageing</th>
                    <th className="px-3 py-3.5">Status</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {filteredCliInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={9} className={`px-4 py-8 text-center ${muted}`}>
                        No invoices match your search or filter.
                      </td>
                    </tr>
                  ) : (
                  filteredCliInvoices.map(({ inv, fin }) => {
                    const daysToDue = daysUntilIso(inv.dueDate);
                    const isOverdue = fin.workflowStage === 'Final IRN' && fin.outstanding > 0 && daysToDue !== null && daysToDue < 0;
                    const isDueSoon = fin.workflowStage === 'Final IRN' && fin.outstanding > 0 && daysToDue !== null && daysToDue >= 0 && daysToDue <= 7;
                    const overdueDays = isOverdue && daysToDue !== null ? Math.abs(daysToDue) : 0;
                    const agingBucket =
                      overdueDays > 60 ? '60+d Aging' : overdueDays > 30 ? '31–60d Aging' : overdueDays > 0 ? '1–30d Overdue' : '';
                    const isProforma = fin.workflowStage === 'Proforma';
                    return (
                    <tr key={inv.id} className={isOverdue ? 'bg-rose-500/[0.04]' : undefined}>
                      <td className="pl-3.5 pr-1 py-3.5">
                        {isProforma ? (
                          <input
                            type="checkbox"
                            aria-label={`Select proforma ${inv.invoiceNo}`}
                            checked={selectedInvIds.includes(inv.id)}
                            onChange={(e) =>
                              setSelectedInvIds((prev) =>
                                e.target.checked
                                  ? [...prev, inv.id]
                                  : prev.filter((id) => id !== inv.id)
                              )
                            }
                          />
                        ) : (
                          <span className={`text-[10px] ${muted}`}>—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold">{inv.invoiceNo}</span>
                          <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-bold text-indigo-300">
                            {inv.category}
                          </span>
                          {isOverdue && (
                            <span className="rounded-full bg-rose-500/20 border border-rose-500/40 px-2 py-0.5 text-[9px] font-extrabold text-rose-300">
                              ⚠ Overdue {overdueDays}d • {agingBucket}
                            </span>
                          )}
                          {isDueSoon && (
                            <span className="rounded-full bg-amber-500/20 border border-amber-500/40 px-2 py-0.5 text-[9px] font-extrabold text-amber-300">
                              Due in {daysToDue}d
                            </span>
                          )}
                        </div>
                        {inv.lineSummary && (
                          <div className={`text-[10px] mt-0.5 ${muted}`}>{inv.lineSummary}</div>
                        )}
                        {(fin.linkedNotes.length > 0 || inv.payments.length > 0) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            {fin.linkedNotes.map((cn) => (
                              <button
                                key={cn.id}
                                type="button"
                                onClick={() => setViewNoteId(cn.id)}
                                className={`rounded-full px-2 py-0.5 text-[9px] font-mono font-bold cursor-pointer ${
                                  cn.type === 'CN'
                                    ? 'bg-rose-500/15 text-rose-400 hover:bg-rose-500/25'
                                    : 'bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                                }`}
                                title={`${cn.type}: ${cn.reason}`}
                              >
                                {cn.type} {cn.noteNo} ({cn.type === 'CN' ? '−' : '+'}{inr(cn.totalAmount)})
                              </button>
                            ))}
                            {inv.payments.length > 0 && (
                              <button
                                type="button"
                                onClick={() => openPaymentAdvice(inv.id, undefined, 'manage')}
                                className="rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 px-2 py-0.5 text-[9px] font-mono font-bold text-emerald-300 cursor-pointer"
                                title="Click to view or edit Payment Advices"
                              >
                                {inv.payments.length} Pay Advice{inv.payments.length === 1 ? '' : 's'} Logged
                              </button>
                            )}
                          </div>
                        )}
                        {(() => {
                          const latestRemark = [...inv.payments].reverse().find((p) => p.remark?.trim())?.remark;
                          if (!latestRemark) return null;
                          return (
                            <div className="mt-1 inline-block rounded-md bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                              Remark: {latestRemark}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-3.5 font-mono">
                        <div>{inv.billingMonth}</div>
                        <div className={`text-[10px] ${isOverdue ? 'text-rose-400 font-bold' : muted}`}>
                          Due: {inv.dueDate}
                        </div>
                        {inv.poNumber && <div className={`text-[10px] ${muted}`}>{inv.poNumber}</div>}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-[11px]">
                        {fin.linkedNotes.length === 0 ? (
                          <span className={muted}>—</span>
                        ) : (
                          <div className="space-y-0.5">
                            {fin.cnTotal > 0 && (
                              <div className="text-rose-400 font-bold">CN −{inr(fin.cnTotal)}</div>
                            )}
                            {fin.dnTotal > 0 && (
                              <div className="text-cyan-300 font-bold">DN +{inr(fin.dnTotal)}</div>
                            )}
                            <div className={`text-[9px] ${muted}`}>
                              {fin.linkedNotes.length} Note{fin.linkedNotes.length === 1 ? '' : 's'}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono font-extrabold text-indigo-400">{inr(fin.netReceivable)}</td>
                      <td className="px-3 py-3.5 text-right font-mono">
                        <div className="text-emerald-400">{inr(fin.totalSettled)}</div>
                        <div className={`text-[10px] ${fin.outstanding > 0 ? 'text-amber-300 font-bold' : muted}`}>
                          Bal: {inr(fin.outstanding)}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 font-mono text-[11px]">
                        {fin.outstanding <= 0 && fin.workflowStage === 'Final IRN' ? (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                            Settled
                          </span>
                        ) : isOverdue ? (
                          <div>
                            <span className="rounded-full bg-rose-500/20 border border-rose-500/40 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                              {overdueDays}d Overdue
                            </span>
                            <div className="text-[9px] text-rose-400 mt-0.5">{agingBucket}</div>
                          </div>
                        ) : daysToDue !== null ? (
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isDueSoon
                              ? 'bg-amber-500/20 text-amber-300'
                              : dark
                              ? 'bg-slate-800 text-slate-300'
                              : 'bg-slate-100 text-slate-700'
                          }`}>
                            Current • {daysToDue === 0 ? 'Due Today' : `${daysToDue}d left`}
                          </span>
                        ) : (
                          <span className={muted}>—</span>
                        )}
                      </td>
                      <td className="px-3 py-3.5">
                        <StatusPill status={fin.status} />
                        {inv.payments.length > 1 && (
                          <div className="text-[9px] font-mono text-cyan-300 mt-0.5">
                            {inv.payments.length} Partial Advices
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewInvoiceId(inv.id)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-bold cursor-pointer ${
                              fin.workflowStage === 'Final IRN'
                                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                : 'bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-300'
                            }`}
                          >
                            <FileText className="w-3 h-3" />
                            {fin.workflowStage === 'Final IRN' ? 'View IRN Invoice' : 'View Draft Invoice'}
                          </button>
                          {fin.workflowStage === 'Proforma' && (
                            <button
                              type="button"
                              onClick={() => setViewInvoiceId(inv.id)}
                              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Review &amp; Approve for IRN
                            </button>
                          )}
                          {getSheetForInvoice(inv.id) && (
                            <button
                              type="button"
                              onClick={() => setReviewSheetInvId(inv.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              <FileSpreadsheet className="w-3 h-3" /> NetPay Sheet
                            </button>
                          )}
                          {inv.category === 'Payroll' && (
                            <button
                              type="button"
                              onClick={() => {
                                const res = buildAssociateBillingBackupCsv(inv, associates, payrollRows);
                                if (res.rowCount > 0) downloadFile(res.filename, res.content, 'text/csv');
                              }}
                              className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                            >
                              Backup CSV
                            </button>
                          )}
                          {fin.workflowStage === 'Final IRN' && (fin.outstanding > 0 || inv.payments.length > 0) && (
                            <button
                              type="button"
                              onClick={() =>
                                openPaymentAdvice(
                                  inv.id,
                                  undefined,
                                  fin.outstanding > 0 ? 'add' : 'manage'
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                              title="Log new partial/full advice or manage & edit existing advices"
                            >
                              <Wallet className="w-3 h-3" />
                              {fin.outstanding > 0
                                ? inv.payments.length > 0
                                  ? `Pay Advices (${inv.payments.length})`
                                  : 'Pay Advice'
                                : `Advices (${inv.payments.length})`}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  }))}
                </tbody>
              </table>
            </div>
          </div>
          </>
            );
          })()}
          {/* CREDIT & DEBIT NOTES ISSUED AGAINST CLIENT INVOICES */}
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
              <div>
                <div className="text-xs font-extrabold text-indigo-400">
                  GST Credit &amp; Debit Notes ({cliNotes.length})
                </div>
                <div className={`text-[10px] ${muted}`}>
                  All Credit Notes (−) and Debit Notes (+) raised against your invoices with instant PDF access
                </div>
              </div>
            </div>
            {cliNotes.length === 0 ? (
              <div className={`p-6 text-center text-xs ${muted}`}>
                No Credit or Debit Notes have been raised against {activeClient.name} invoices yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-4 py-3">Note No &amp; Type</th>
                      <th className="px-3 py-3">Ref Invoice &amp; Date</th>
                      <th className="px-3 py-3">Remarks / Reason</th>
                      <th className="px-3 py-3 text-right">Taxable + GST</th>
                      <th className="px-3 py-3 text-right">Note Total</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                    {cliNotes.map((cn) => (
                      <tr key={cn.id}>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold">{cn.noteNo}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                                cn.type === 'CN'
                                  ? 'bg-rose-500/15 text-rose-400'
                                  : 'bg-cyan-500/15 text-cyan-300'
                              }`}
                            >
                              {cn.type === 'CN' ? 'Credit Note (−)' : 'Debit Note (+)'}
                            </span>
                          </div>
                          <div className={`text-[10px] mt-0.5 ${muted}`}>{cn.irnStatus}</div>
                        </td>
                        <td className="px-3 py-3 font-mono">
                          <div>{cn.invoiceNo}</div>
                          <div className={`text-[10px] ${muted}`}>Issued: {cn.issueDate}</div>
                        </td>
                        <td className="px-3 py-3">{cn.reason}</td>
                        <td className="px-3 py-3 text-right font-mono">
                          <div>{inr(cn.taxableAmount)}</div>
                          <div className={`text-[10px] ${muted}`}>
                            {cn.gstType} ({cn.gstRate}%): {inr(cn.gstAmount)}
                          </div>
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono font-extrabold ${
                            cn.type === 'CN' ? 'text-rose-400' : 'text-cyan-400'
                          }`}
                        >
                          {cn.type === 'CN' ? '−' : '+'}
                          {inr(cn.totalAmount)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewNoteId(cn.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              <FileText className="w-3 h-3" /> View {cn.type} PDF
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
        );
      })()}
      {tab === 'reimbursements' && (
        <div className="space-y-4">
          <ClientReimbApprovalPanel dark={dark} client={activeClient} />
        </div>
      )}
      {tab === 'advisors' && (
        <ClientAdvisorsTab
          dark={dark}
          activeClient={activeClient}
          logClientAction={logClientAction}
        />
      )}
      {tab === 'compliance' && (
        <ClientComplianceTab
          dark={dark}
          activeClient={activeClient}
          cliFnfs={cliFnfs}
          isCycleLocked={isCycleLocked}
          currentCycleStatus={currentCycleStatus}
          resolvedAssociates={resolvedAssociates}
          payrollRows={payrollRows}
          compliance={compliance}
          cliClraSites={cliClraSites}
          cycleStatusMap={cycleStatusMap}
          logClientAction={logClientAction}
        />
      )}
      {tab === 'roster' && (
        <div className="space-y-4">
          {/* CLIENT PORTAL SALARY REVISION APPROVAL QUEUE (SINGLE-TENANT) */}
          {(pendingSalaryRevs.length > 0 || cliSalaryRevisions.length > 0) && (
            <div className="rounded-2xl border border-indigo-500/40 bg-indigo-500/5 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-extrabold text-indigo-400">
                    Salary &amp; Bill-Rate Revision Approvals ({pendingSalaryRevs.length} Pending)
                  </div>
                  <div className={`text-[10px] ${muted}`}>
                    Revisions that increase Monthly Client Bill Rate require your portal sign-off before taking effect in payroll.
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {pendingSalaryRevs.length > 0 && (
                    <>
                      <label className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}>
                        <input
                          type="checkbox"
                          checked={
                            pendingSalaryRevs.length > 0 &&
                            pendingSalaryRevs.every((r) => selectedRevIds.includes(r.id))
                          }
                          onChange={(e) =>
                            setSelectedRevIds(
                              e.target.checked ? pendingSalaryRevs.map((r) => r.id) : []
                            )
                          }
                        />
                        <span>Select All</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const targets =
                            selectedRevIds.length > 0
                              ? pendingSalaryRevs.filter((r) => selectedRevIds.includes(r.id))
                              : pendingSalaryRevs;
                          if (targets.length === 0) return;
                          const targetMap = new Map(targets.map((r) => [r.associateId, r]));
                          setAssociates((prev) =>
                            prev.map((a) => {
                              const rev = targetMap.get(a.id);
                              if (!rev) return a;
                              return {
                                ...a,
                                monthlyGross: rev.newGross,
                                monthlyBillRate: rev.newBillRate,
                                salaryStructure: {
                                  ...a.salaryStructure,
                                  basic: rev.newBasic,
                                  hra: rev.newHra,
                                  specialAllowance: rev.newSpecial,
                                },
                              };
                            })
                          );
                          const reviewer = `${activeClient.contactName || activeClient.name} (Client)`;
                          targets.forEach((rev) => {
                            decideSalaryRevision(
                              rev.id,
                              'Client Approved',
                              reviewer,
                              'Bulk Approved via Client Portal'
                            );
                          });
                          logClientAction(
                            `Bulk Approved & Applied ${targets.length} Salary Revision(s) (${targets.map((t) => t.empCode).join(', ')})`
                          );
                          setSelectedRevIds([]);
                          toast(
                            `Bulk Approved (${targets.length})`,
                            `${targets.length} salary & bill-rate revision(s) approved and applied.`
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {selectedRevIds.length > 0
                          ? `Approve Selected (${selectedRevIds.length})`
                          : `Bulk Approve All (${pendingSalaryRevs.length})`}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const headers = [
                        'Emp Code',
                        'Associate Name',
                        'Status',
                        'Requested Date',
                        'Effective Cycle',
                        'Reviewed Date',
                        'Reviewed By',
                        'Mode',
                        'Reason',
                        'Old Basic',
                        'New Basic',
                        'Old HRA',
                        'New HRA',
                        'Old Gross',
                        'New Gross',
                        'Old Bill Rate',
                        'New Bill Rate',
                        'Bill Rate Delta',
                        'Client Remarks',
                      ];
                      const rows = cliSalaryRevisions.map((r) => [
                        r.empCode,
                        r.associateName,
                        r.status,
                        r.requestedAt || '',
                        r.effectiveCycle || '',
                        r.reviewedAt || '',
                        r.reviewedBy || '',
                        r.modeLabel || '',
                        r.reason || '',
                        r.oldBasic,
                        r.newBasic,
                        r.oldHra,
                        r.newHra,
                        r.oldGross,
                        r.newGross,
                        r.oldBillRate,
                        r.newBillRate,
                        r.billRateDelta,
                        r.clientRemarks || '',
                      ]);
                      const csv = [
                        headers.map(csvEsc).join(','),
                        ...rows.map((row) => row.map(csvEsc).join(',')),
                      ].join('\n');
                      downloadFile(
                        `Salary_Revisions_${activeClient.clientCode || activeClient.id}_${getTodayIso()}.csv`,
                        csv,
                        'text/csv'
                      );
                      toast(
                        'Revision Data Exported',
                        `Exported ${cliSalaryRevisions.length} salary revision record(s) with date audit columns.`
                      );
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr} hover:text-cyan-400`}
                  >
                    <Download className="w-3 h-3 text-cyan-400" /> Export CSV ({cliSalaryRevisions.length})
                  </button>
                  {cliSalaryRevisions.length > pendingSalaryRevs.length && (
                    <button
                      type="button"
                      onClick={() => setShowRevHistory((v) => !v)}
                      className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                    >
                      {showRevHistory
                        ? 'Hide History'
                        : `View History (${cliSalaryRevisions.length - pendingSalaryRevs.length})`}
                    </button>
                  )}
                </div>
              </div>
              {pendingSalaryRevs.length === 0 ? (
                <div className={`text-[11px] ${muted}`}>
                  All salary revision requests for {activeClient.name} have been reviewed.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pendingSalaryRevs.map((rev) => (
                    <div
                      key={rev.id}
                      className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${card}`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-bold">
                          <input
                            type="checkbox"
                            aria-label={`Select revision for ${rev.associateName}`}
                            checked={selectedRevIds.includes(rev.id)}
                            onChange={(e) =>
                              setSelectedRevIds((prev) =>
                                e.target.checked
                                  ? [...prev, rev.id]
                                  : prev.filter((id) => id !== rev.id)
                              )
                            }
                          />
                          <span>{rev.associateName}</span>
                          <span className="font-mono text-indigo-400">({rev.empCode})</span>
                          <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] text-cyan-300">
                            {rev.effectiveCycle} • {rev.modeLabel}
                          </span>
                        </div>
                        <ApprovalStageBadge
                          stage={1}
                          labels={['Proposed by HR', 'Client Approved', 'Applied']}
                        />
                        <div className={`text-[10px] ${muted}`}>
                          {rev.reason} • Requested by {rev.requestedBy} ({rev.requestedAt})
                        </div>
                        <div className="flex flex-wrap gap-3 font-mono text-[11px] pt-0.5">
                          <span>
                            Basic: {inr(rev.oldBasic)} → <strong className="text-emerald-400">{inr(rev.newBasic)}</strong>
                          </span>
                          <span>
                            HRA: {inr(rev.oldHra)} → <strong className="text-emerald-400">{inr(rev.newHra)}</strong>
                          </span>
                          <span>
                            Gross: {inr(rev.oldGross)} → <strong>{inr(rev.newGross)}</strong>
                          </span>
                          <span className="text-amber-400 font-extrabold">
                            Bill Rate: {inr(rev.oldBillRate)} → {inr(rev.newBillRate)} (+{inr(rev.billRateDelta)}/mo)
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {rejectRevState?.id === rev.id ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              value={rejectRevState.reason}
                              onChange={(e) =>
                                setRejectRevState({ ...rejectRevState, reason: e.target.value })
                              }
                              placeholder="Reason for rejection..."
                              className={`w-48 rounded-lg border px-2 py-1 text-xs ${inp}`}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const reason = rejectRevState.reason.trim() || 'Budget not approved';
                                decideSalaryRevision(
                                  rev.id,
                                  'Client Rejected',
                                  `${activeClient.contactName || activeClient.name} (Client)`,
                                  reason
                                );
                                logClientAction(
                                  `Rejected Salary Revision for ${rev.associateName} (${rev.empCode}) [Bill +${inr(rev.billRateDelta)}/mo] — Reason: ${reason}`
                                );
                                raiseFlag({
                                  channel: 'Internal Flag',
                                  category: 'Client Billing / Rate Card',
                                  priority: 'High',
                                  title: `Salary Revision Rejected by Client: ${rev.associateName} (${rev.empCode})`,
                                  description: `Client declined Bill Rate increase (+${inr(rev.billRateDelta)}/mo) for ${rev.effectiveCycle}. Reason: "${reason}". Consider Keep CTC Same restructure or renegotiation.`,
                                  assignedToRole: 'HR Ops',
                                  linkedModule: 'compliance',
                                  linkedEntityRef: rev.empCode,
                                  linkedEntityName: rev.associateName,
                                  clientName: activeClient.name,
                                });
                                setRejectRevState(null);
                                toast('Revision Rejected', `HR Ops notified for ${rev.associateName}.`, 'warning');
                              }}
                              className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                            >
                              Confirm Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectRevState(null)}
                              className={`rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${bdr}`}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setAssociates((prev) =>
                                  prev.map((a) =>
                                    a.id === rev.associateId
                                      ? {
                                          ...a,
                                          monthlyGross: rev.newGross,
                                          monthlyBillRate: rev.newBillRate,
                                          salaryStructure: {
                                            ...a.salaryStructure,
                                            basic: rev.newBasic,
                                            hra: rev.newHra,
                                            specialAllowance: rev.newSpecial,
                                          },
                                        }
                                      : a
                                  )
                                );
                                decideSalaryRevision(
                                  rev.id,
                                  'Client Approved',
                                  `${activeClient.contactName || activeClient.name} (Client)`,
                                  'Approved via Client Portal'
                                );
                                logClientAction(
                                  `Approved & Applied Salary Revision for ${rev.associateName} (${rev.empCode}): Gross ${inr(rev.oldGross)} -> ${inr(rev.newGross)}, Bill Rate ${inr(rev.oldBillRate)} -> ${inr(rev.newBillRate)}`
                                );
                                toast(
                                  'Salary Revision Approved & Applied',
                                  `${rev.associateName} updated live for ${rev.effectiveCycle}.`
                                );
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Apply
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectRevState({ id: rev.id, reason: '' })}
                              className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-3 py-1.5 text-[11px] font-bold text-rose-400 cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {showRevHistory && (() => {
                const decidedRevs = cliSalaryRevisions.filter(
                  (r) => r.status !== 'Pending Client Approval'
                );
                if (decidedRevs.length === 0) return null;
                const toMonthLabel = (iso?: string, fallbackCycle?: string): string => {
                  const m = /^(\d{4})-(\d{2})/.exec((iso ?? '').trim());
                  if (m) {
                    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                    const mo = Number(m[2]) - 1;
                    if (mo >= 0 && mo < 12) return `${names[mo]} ${m[1]}`;
                  }
                  return fallbackCycle || 'Undated';
                };
                const grouped = new Map<string, typeof decidedRevs>();
                decidedRevs.forEach((rev) => {
                  const key = toMonthLabel(rev.reviewedAt || rev.requestedAt, rev.effectiveCycle);
                  const arr = grouped.get(key) ?? [];
                  arr.push(rev);
                  grouped.set(key, arr);
                });
                const monthKeys = Array.from(grouped.keys());
                const visibleMonthKeys =
                  revHistoryMonth === 'ALL'
                    ? monthKeys
                    : monthKeys.filter((k) => k === revHistoryMonth);
                return (
                  <div className="space-y-3 pt-2.5 border-t border-inherit">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`text-[10px] font-bold uppercase tracking-wider ${muted}`}>
                        Action Logs Grouped by Month ({decidedRevs.length})
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setRevHistoryMonth('ALL')}
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold cursor-pointer ${
                            revHistoryMonth === 'ALL' ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                          }`}
                        >
                          All Months ({decidedRevs.length})
                        </button>
                        {monthKeys.map((mk) => (
                          <button
                            key={mk}
                            type="button"
                            onClick={() => setRevHistoryMonth(mk)}
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold cursor-pointer ${
                              revHistoryMonth === mk ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                            }`}
                          >
                            {mk} ({grouped.get(mk)?.length ?? 0})
                          </button>
                        ))}
                      </div>
                    </div>
                    {visibleMonthKeys.map((mk) => {
                      const items = grouped.get(mk) ?? [];
                      return (
                        <div key={mk} className="space-y-1.5">
                          <div className="text-[10px] font-extrabold text-cyan-400 uppercase tracking-wider">
                            {mk} — {items.length} Action{items.length === 1 ? '' : 's'} Taken
                          </div>
                          {items.map((rev) => (
                            <div
                              key={rev.id}
                              className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${bdr}`}
                            >
                              <div className="space-y-0.5">
                                <div>
                                  <strong>{rev.associateName}</strong> ({rev.empCode}) • Bill{' '}
                                  {inr(rev.oldBillRate)} → {inr(rev.newBillRate)} ({rev.effectiveCycle})
                                </div>
                                <div className={`text-[10px] ${muted}`}>
                                  Actioned on {rev.reviewedAt || rev.requestedAt}
                                  {rev.reviewedBy ? ` by ${rev.reviewedBy}` : ''}
                                  {rev.clientRemarks ? ` • "${rev.clientRemarks}"` : ''}
                                </div>
                              </div>
                              <ApprovalStageBadge
                                stage={rev.status === 'Client Approved' ? 3 : 'rejected'}
                                labels={['Proposed', 'Client Approved', 'Applied']}
                                rejectedLabel="Rejected"
                              />
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}
          {resignations.filter((r) => r.clientId === activeClient.id && r.status !== 'F&F Created').length > 0 && (
            <div id="cp-exit-noc" className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4 space-y-2.5 text-xs">
              <div className="font-extrabold text-amber-300">
                Associate Resignation &amp; Revocation Requests ({resignations.filter((r) => r.clientId === activeClient.id && r.status !== 'F&F Created').length})
              </div>
              {resignations
                .filter((r) => r.clientId === activeClient.id && r.status !== 'F&F Created')
                .map((req) => (
                  <div key={req.id} className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${card}`}>
                    <div>
                      <div className="font-bold">
                        {req.associateName} <span className="font-mono text-indigo-400">({req.empCode})</span>{' '}
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[9px] text-amber-300 ml-1">{req.status}</span>
                      </div>
                      <div className="mt-1">
                        <ApprovalStageBadge
                          stage={
                            req.status === 'Client Rejected' || req.status === 'Revoked'
                              ? 'rejected'
                              : req.status === 'F&F Created'
                              ? 3
                              : req.status === 'Client Approved'
                              ? 2
                              : 1
                          }
                          labels={['Submitted', 'Client Cleared', 'F&F Settled']}
                          rejectedLabel={req.status}
                        />
                      </div>
                      <div className={`text-[10px] mt-0.5 ${muted}`}>
                        Submitted: {req.submittedOn} • Proposed LWD: {req.proposedLwd} • {req.exitReason} • {req.noticeNote}
                      </div>
                      {req.revokeReason && (
                        <div className="text-[10px] text-cyan-300 mt-0.5">Revocation Note: {req.revokeReason}</div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {req.status === 'Pending Client Review' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setApproveResignModal({
                                req,
                                form: {
                                  confirmedLwd: req.proposedLwd,
                                  exitReason: req.exitReason,
                                  exitMode: 'Clean Exit',
                                  workedDaysInExitMonth: Math.max(1, Math.min(31, Number(req.proposedLwd.slice(8, 10)) || 15)),
                                  overrideUnavailedEl: false,
                                  unavailedLeaveDays: 0,
                                  noticeShortfallDays: 0,
                                  noticeRecoveryWaived: true,
                                  additionalRecovery: 0,
                                  additionalRecoveryReason: '',
                                  bonusApplicable: true,
                                  gratuityApplicable: false,
                                  clientNocCleared: true,
                                  assetCleared: true,
                                  idCardReturned: true,
                                  opsCleared: true,
                                  managerRemarks: '',
                                  approvedBy: activeClient.contactName || activeUser.fullName,
                                  approvedOn: getTodayIso(),
                                },
                              })
                            }
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Approve &amp; Fill F&amp;F Inputs
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejectResignModal({ req, reason: '' })}
                            className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[10px] font-bold text-rose-400 cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {req.status === 'Revocation Requested' && (
                        <button
                          type="button"
                          onClick={() => {
                            updateResignations((prev) =>
                              prev.map((x) => (x.id === req.id ? { ...x, status: 'Revoked' } : x))
                            );
                            logClientAction(`Approved resignation revocation for ${req.associateName} (${req.empCode})`);
                              toast('Revocation Approved', `${req.associateName} continues active deployment.`);
                          }}
                          className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                        >
                          Approve Revocation
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          )}
          <div id="cp-roster-subtabs" className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className={`p-3 border-b flex flex-wrap items-center gap-2 ${bdr}`}>
              <div className={`inline-flex rounded-xl border p-0.5 gap-0.5 text-xs ${bdr}`}>
                <button
                  type="button"
                  onClick={() => setRosterSubView('onroll')}
                  className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                    rosterSubView === 'onroll' ? 'bg-indigo-600 text-white shadow' : muted
                  }`}
                >
                  Onroll Associates ({onrollRoster.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRosterSubView('prejoiners')}
                  className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                    rosterSubView === 'prejoiners' ? 'bg-indigo-600 text-white shadow' : muted
                  }`}
                >
                  Pre-Joiners ({preJoinerRoster.length})
                </button>
              </div>
              <div className="relative flex-1 min-w-[200px]">
                <Search className={`w-4 h-4 absolute left-3 top-2.5 ${muted}`} />
                <input
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder={rosterSubView === 'prejoiners' ? 'Search pre-joiners...' : 'Search deployed roster...'}
                  className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs ${inp}`}
                />
              </div>
              {rosterSubView === 'onroll' ? (
                <>
                  <button
                    type="button"
                    disabled={selExtIds.length === 0}
                    onClick={() => {
                      const firstAsc = cliAssociates.find((x) => selExtIds.includes(x.id));
                      setExtReqModal({
                        associateIds: [...selExtIds],
                        preset: '6m',
                        customEndDate: firstAsc?.contractEndDate || getTodayIso(),
                        poReference: (firstAsc?.poNumber ?? '').replace(/\uFFFD/g, '').trim(),
                        note: '',
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    <Calendar className="w-3.5 h-3.5" /> Request Extension ({selExtIds.length} Selected)
                  </button>
                  <button
                    type="button"
                    onClick={exportOnrollCsv}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr}`}
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" /> Export Onroll ({onrollRoster.length})
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={exportPreJoinersCsv}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr}`}
                >
                  <Download className="w-3.5 h-3.5 text-violet-400" /> Export Pre-Joiners ({preJoinerRoster.length})
                </button>
              )}
            </div>
            {rosterSubView === 'prejoiners' ? (
              <div className="p-4 space-y-2.5 text-xs">
                <div className={`text-[11px] pb-1 ${muted}`}>
                  Review draft/revised Conditional Offer Letters, raise support-ticket revision requests, or approve offers for release to Associate ESS. Once HR Ops confirms Day-1 joining, associates automatically move to <strong>Onroll Associates</strong>.
                </div>
                {preJoinerRoster.length === 0 ? (
                  <div className={`rounded-xl border border-dashed p-8 text-center ${bdr} ${muted}`}>
                    No pre-joiners awaiting Day-1 confirmation for {activeClient.name}.
                  </div>
                ) : (
                  preJoinerRoster.map((pj) => {
                    const offerRec = letterRecords.find(
                      (r) => r.associateId === pj.id && r.letterKey === 'offer'
                    );
                    return (
                      <div key={pj.id} className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${bdr}`}>
                        <div className="min-w-0">
                          <div className="font-bold flex flex-wrap items-center gap-1.5">
                            <span>{pj.fullName}</span>
                            <span className="font-mono text-violet-300">({pj.applicationRef || 'PRE-JOIN'})</span>
                            {offerRec ? (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                                  offerRec.status === 'Client Review Pending'
                                    ? 'bg-violet-500/20 text-violet-200'
                                    : offerRec.status === 'Revision Requested'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-emerald-500/20 text-emerald-300'
                                }`}
                              >
                                Offer v{offerRec.version}: {offerRec.status}
                              </span>
                            ) : (
                              <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-[9px] text-slate-300">
                                Offer Draft Pending HR Ops
                              </span>
                            )}
                          </div>
                          <div className={`text-[11px] mt-0.5 ${muted}`}>
                            {pj.role} • {pj.category} • {pj.location} ({pj.state}) • Expected DOJ: {pj.joiningDate}
                          </div>
                          {offerRec?.clientReviewNote && (
                            <div className="text-[10px] text-amber-300 mt-0.5">
                              Revision Note{offerRec.linkedFlagTicketNo ? ` (${offerRec.linkedFlagTicketNo})` : ''}: {offerRec.clientReviewNote}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {offerRec && (
                            <button
                              type="button"
                              onClick={() => setViewOfferRec(offerRec)}
                              className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                            >
                              View Offer PDF
                            </button>
                          )}
                          {offerRec && offerRec.status === 'Client Review Pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  approveOfferForEss({
                                    recordId: offerRec.id,
                                    associateId: offerRec.associateId,
                                    approvedBy: activeClient.contactName || activeClient.name,
                                  });
                                  logClientAction(`Approved Offer v${offerRec.version} for ${pj.fullName} -> Released to ESS`);
                                  toast('Offer Approved & Released', `${pj.fullName}'s offer is now visible in Associate ESS.`);
                                }}
                                className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                              >
                                Approve → ESS
                              </button>
                              <button
                                type="button"
                                onClick={() => setOfferRevModal({ rec: offerRec, note: '' })}
                                className="rounded-lg bg-amber-600 hover:bg-amber-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                              >
                                Request Revision
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="px-3 py-2.5 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all onroll associates"
                        checked={
                          onrollRoster.length > 0 &&
                          onrollRoster.every((a) => selExtIds.includes(a.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelExtIds(onrollRoster.map((a) => a.id));
                          } else {
                            setSelExtIds([]);
                          }
                        }}
                      />
                    </th>
                    <th className="px-4 py-2.5">Associate &amp; Role</th>
                    <th className="px-3 py-2.5">Site &amp; PO</th>
                    <th className="px-3 py-2.5">DOJ / End</th>
                    <th className="px-3 py-2.5">BGV</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {onrollRoster.map((a) => (
                    <tr key={a.id}>
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${a.fullName}`}
                          checked={selExtIds.includes(a.id)}
                          onChange={(e) =>
                            setSelExtIds((prev) =>
                              e.target.checked
                                ? Array.from(new Set([...prev, a.id]))
                                : prev.filter((id) => id !== a.id)
                            )
                          }
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold">{a.fullName} <span className="font-mono font-normal text-indigo-400">({a.empCode})</span></div>
                        <div className={`text-[10px] ${muted}`}>{a.role}</div>
                      </td>
                      <td className="px-3 py-3">
                        <div>{a.location} ({a.state})</div>
                        <div className={`font-mono text-[10px] ${muted}`}>{a.poNumber || '—'}</div>
                      </td>
                      <td className="px-3 py-3 font-mono text-[11px]">
                        <div>{a.joiningDate}</div>
                        <div className={`text-[10px] ${muted}`}>End: {a.contractEndDate}</div>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${a.docs.bgvCleared ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-300'}`}>
                          {a.docs.bgvCleared ? 'Cleared' : 'Pending'}
                        </span>
                      </td>
                      <td className="px-3 py-3"><StatusPill status={a.status} /></td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setReqLetterModal({
                                associateId: a.id,
                                empCode: a.empCode || a.applicationRef || 'PRE-JOIN',
                                fullName: a.fullName,
                                isPreJoining: a.status === 'Pre-Joining',
                                letterKey: a.status === 'Pre-Joining' ? 'offer' : 'verificationNoc',
                                note: '',
                              })
                            }
                            className="rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 px-2.5 py-1 text-[10px] font-bold text-cyan-300 cursor-pointer"
                          >
                            Request Letter
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExtReqModal({
                                associateIds: [a.id],
                                preset: '6m',
                                customEndDate: a.contractEndDate || getTodayIso(),
                                            poReference: (a.poNumber ?? '').replace(/\uFFFD/g, '').trim(),
                                note: '',
                              })
                            }
                            className="rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                          >
                            Request Extension
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </div>
          {/* EXITED ASSOCIATES — KT & EXIT NOC CLEARANCES (BELOW ROSTER TABLE) */}
          {cliFnfs.length > 0 && (
            <div className={`rounded-2xl border overflow-hidden ${card}`}>
              <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                <div className="text-xs font-extrabold text-amber-400">
                  Exited Associates — KT &amp; Exit NOC Clearances ({pendingClientNocs} Pending / {cliFnfs.length} Total)
                </div>
                <span className={`text-[10px] ${muted}`}>
                  Client Manager clearance required before Agency releases F&amp;F Terminal Dues
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-4 py-2.5">Associate &amp; Code</th>
                      <th className="px-3 py-2.5">Exit Reason</th>
                      <th className="px-3 py-2.5">Last Working Day</th>
                      <th className="px-3 py-2.5">F&amp;F Status</th>
                      <th className="px-4 py-2.5 text-right">KT NOC Status</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                    {cliFnfs.map((rec) => (
                      <tr key={rec.id} className="hover:bg-indigo-500/5">
                        <td className="px-4 py-3 font-bold">
                          {rec.fullName} <span className="font-mono text-indigo-400">({rec.empCode})</span>
                        </td>
                        <td className="px-3 py-3">{rec.exitReason}</td>
                        <td className="px-3 py-3 font-mono">{rec.lastWorkingDay}</td>
                        <td className="px-3 py-3">
                          <StatusPill status={rec.status} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          {rec.clientNocCleared ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold text-emerald-400">
                              <CheckCircle2 className="w-3 h-3" /> KT NOC Cleared
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setFnfs((prev) =>
                                  prev.map((f) =>
                                    f.id === rec.id ? { ...f, clientNocCleared: true } : f
                                  )
                                );
                                logClientAction(
                                  `Cleared Client Manager Exit NOC for ${rec.fullName} (${rec.empCode})`
                                );
                                toast(
                                  'KT NOC Cleared',
                                  `Exit NOC approved for ${rec.fullName}.`
                                );
                              }}
                              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1 text-[11px] font-bold text-white cursor-pointer"
                            >
                              Approve KT NOC
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
      {extReqModal && (() => {
        const selectedAscs = cliAssociates.filter((a) => extReqModal.associateIds.includes(a.id));
        const clientPoOptions = activeClient.workLocations.flatMap((loc) =>
          loc.pos
            .map((po) => ({
              poNumber: (po.poNumber ?? '').replace(/\uFFFD/g, '').trim(),
              label: `${po.poType}: ${(po.poNumber ?? '').replace(/\uFFFD/g, '').trim()} — ${loc.label} (Exp ${po.poExpiryDate})`,
            }))
            .filter((o) => Boolean(o.poNumber))
        );
        const effectivePo = clientPoOptions.some((o) => o.poNumber === extReqModal.poReference)
          ? extReqModal.poReference
          : clientPoOptions[0]?.poNumber ?? '';
        const durationLabel =
          extReqModal.preset === 'custom'
            ? `Custom End Date: ${extReqModal.customEndDate}`
            : `${extReqModal.preset.toUpperCase()} Extension`;
        return (
          <Modal
            title={`Request Contract Extension (${selectedAscs.length} Associate${selectedAscs.length === 1 ? '' : 's'})`}
            subtitle={`${activeClient.name} • Select 3M, 6M, 12M or Custom End Date`}
            onClose={() => setExtReqModal(null)}
            dark={dark}
            maxW="max-w-lg"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (selectedAscs.length === 0) return;
                if (extReqModal.preset === 'custom' && !extReqModal.customEndDate) {
                  toast('End Date Required', 'Select a custom contract end date.', 'warning');
                  return;
                }
                const namesSummary = selectedAscs
                  .map((x) => `${x.fullName} (${x.empCode}, curr end ${x.contractEndDate})`)
                  .join('; ');
                const cleanPo = effectivePo;
                raiseFlag({
                  channel: 'Internal Flag',
                  category: 'Offer Validity Extension Request',
                  priority: 'Normal',
                  title:
                    selectedAscs.length === 1
                      ? `Contract Extension (${extReqModal.preset.toUpperCase()}): ${selectedAscs[0].fullName} (${selectedAscs[0].empCode})`
                      : `Bulk Contract Extension (${extReqModal.preset.toUpperCase()}): ${selectedAscs.length} Associates — ${activeClient.name}`,
                  description: [
                    `Requested Term: ${durationLabel}`,
                    cleanPo ? `PO Reference: ${cleanPo}` : null,
                    extReqModal.note.trim() ? `Remarks: ${extReqModal.note.trim()}` : null,
                    `Associates: ${namesSummary}`,
                  ]
                    .filter(Boolean)
                    .join(' • '),
                  assignedToRole: 'HR Ops',
                  linkedModule: 'associates',
                  linkedEntityRef: selectedAscs.length === 1 ? selectedAscs[0].empCode : `${selectedAscs.length} Associates`,
                  linkedEntityName: selectedAscs.length === 1 ? selectedAscs[0].fullName : activeClient.name,
                  clientName: activeClient.name,
                });
                logAudit(
                  `${activeClient.contactName || activeClient.name} (Client)`,
                  `Requested ${durationLabel} for ${selectedAscs.length} associate(s)`
                );
                setSelExtIds((prev) => prev.filter((id) => !extReqModal.associateIds.includes(id)));
                setExtReqModal(null);
              }}
              className="space-y-3.5 text-xs"
            >
              <div>
                <label className={fieldLabelCls}>Selected Associate(s)</label>
                <div className={`rounded-xl border p-2.5 max-h-28 overflow-y-auto flex flex-wrap gap-1.5 ${bdr}`}>
                  {selectedAscs.map((a) => (
                    <span
                      key={a.id}
                      className="rounded-lg bg-indigo-500/15 px-2 py-1 text-[10px] font-bold text-indigo-300"
                    >
                      {a.fullName} ({a.empCode}) • Ends {a.contractEndDate}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <label className={fieldLabelCls}>Extension Duration *</label>
                <div className="grid grid-cols-4 gap-2">
                  {(['3m', '6m', '12m', 'custom'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setExtReqModal({ ...extReqModal, preset: p })}
                      className={`rounded-xl py-2 font-bold uppercase cursor-pointer ${
                        extReqModal.preset === p
                          ? 'bg-indigo-600 text-white shadow'
                          : `border ${bdr} ${muted} hover:text-indigo-400`
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {extReqModal.preset === 'custom' && (
                  <div>
                    <label className={fieldLabelCls}>Custom New Contract End Date *</label>
                    <DatePicker
                      value={extReqModal.customEndDate}
                      onChange={(iso) => setExtReqModal({ ...extReqModal, customEndDate: iso })}
                      dark={dark}
                    />
                  </div>
                )}
                <div className={extReqModal.preset === 'custom' ? '' : 'sm:col-span-2'}>
                  <label className={fieldLabelCls}>Renewal PO (Existing Client 360° POs Only) *</label>
                  {clientPoOptions.length > 0 ? (
                    <select
                      value={effectivePo}
                      onChange={(e) =>
                        setExtReqModal({
                          ...extReqModal,
                          poReference: e.target.value,
                        })
                      }
                      className={`w-full rounded-xl border px-3 py-2 font-mono text-xs ${inp}`}
                    >
                      {clientPoOptions.map((o) => (
                        <option key={o.poNumber} value={o.poNumber}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">
                      No POs configured for {activeClient.name} in Client 360°. Please ask HR/Ops to add a PO first.
                    </div>
                  )}
                </div>
              </div>
              <div>
                <label className={fieldLabelCls}>Remarks / Approval Note (Optional)</label>
                <textarea
                  rows={2}
                  placeholder="e.g. Approved by business head; please issue contract extension addendum"
                  value={extReqModal.note}
                  onChange={(e) => setExtReqModal({ ...extReqModal, note: e.target.value })}
                  className={`w-full rounded-xl border p-2.5 ${inp}`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
                <button
                  type="button"
                  onClick={() => setExtReqModal(null)}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!effectivePo}
                  className="rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed px-5 py-2 font-bold text-white cursor-pointer"
                >
                  Submit {extReqModal.preset.toUpperCase()} Extension Request
                </button>
              </div>
            </form>
          </Modal>
        );
      })()}
      {reqModalOpen && (
        <Modal title={`Hiring Request — ${activeClient.name}`} onClose={() => setReqModalOpen(false)} dark={dark} maxW="max-w-md">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!reqForm.role.trim()) return;
              const today = getTodayIso();
              const reqCode = mintRequisitionCode(today);
              const loc = reqForm.location.trim() || activeClient.workLocations[0]?.label || 'Client Site';
              updateRequisitions((prev) => [
                {
                  id: `req-cli-${Date.now()}`,
                  reqCode,
                  clientId: activeClient.id,
                  clientName: activeClient.name,
                  roleTitle: reqForm.role.trim(),
                  location: loc,
                  openings: Math.max(1, Number(reqForm.openings) || 1),
                  budgetMonthlyCtc: 0,
                  budgetNote: reqForm.budgetNote.trim() || undefined,
                  priority: 'High',
                  targetDate: today,
                  status: 'Open',
                  requestedByClient: true,
                  createdOn: today,
                },
                ...prev,
              ]);
              raiseFlag({
                channel: 'Internal Flag',
                category: 'Salary / Budget Exception Needed',
                priority: 'High',
                title: `New Hiring Request (${reqCode}): ${reqForm.openings} × ${reqForm.role.trim()}`,
                description: `Location: ${loc}${reqForm.budgetNote.trim() ? ` • ${reqForm.budgetNote.trim()}` : ''}`,
                assignedToRole: 'Recruitment Lead',
                linkedModule: 'ats',
                linkedEntityRef: reqCode,
                linkedEntityName: reqForm.role.trim(),
                clientName: activeClient.name,
              });
              logClientAction(`Raised Hiring Request ${reqCode}: ${reqForm.role.trim()} (${reqForm.openings} opening(s), ${loc})`);
                toast('Hiring Request Raised', `${reqCode} is now live on ATS Portal for Recruitment Lead assignment.`);
              setReqModalOpen(false);
            }}
            className="space-y-3"
          >
            <div>
              <label className={fieldLabelCls}>Role Title *</label>
              <input required placeholder="e.g. Relationship Officer" value={reqForm.role} onChange={(e) => setReqForm({ ...reqForm, role: e.target.value })} className={`w-full rounded-xl border px-3 py-2 ${inp}`} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Openings *</label>
                <NumberInput min={1} value={reqForm.openings} onValueChange={(__num) => setReqForm({ ...reqForm, openings: Math.max(1, __num || 1) })} className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`} />
              </div>
              <div>
                <label className={fieldLabelCls}>Work Location</label>
                <input value={reqForm.location} onChange={(e) => setReqForm({ ...reqForm, location: e.target.value })} placeholder="Site / City" className={`w-full rounded-xl border px-3 py-2 ${inp}`} />
              </div>
            </div>
            <div>
              <label className={fieldLabelCls}>Budget / CTC Range &amp; Notes</label>
              <textarea rows={2} placeholder="e.g. ₹28k–₹35k Monthly CTC, immediate joiners preferred" value={reqForm.budgetNote} onChange={(e) => setReqForm({ ...reqForm, budgetNote: e.target.value })} className={`w-full rounded-xl border p-2.5 ${inp}`} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReqModalOpen(false)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-indigo-600 px-5 py-2 font-bold text-white cursor-pointer">Submit</button>
            </div>
          </form>
        </Modal>
      )}
      {flagModalAsc && (
        <Modal
          title={`Flag Attendance Discrepancy — ${flagModalAsc.fullName}`}
          subtitle={`${flagModalAsc.empCode} • ${activeCycle} • Sent directly to Payroll Maker`}
          onClose={() => setFlagModalAsc(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              raiseFlag({
                channel: 'Internal Flag',
                category: 'Client Timesheet Discrepancy',
                priority: 'High',
                title: `Client Flagged Attendance: ${flagModalAsc.fullName}`,
                description: flagModalAsc.remark.trim() || `${activeClient.name} flagged ${activeCycle} attendance.`,
                assignedToRole: 'Payroll Maker',
                linkedModule: 'payroll',
                linkedEntityRef: flagModalAsc.empCode,
                linkedEntityName: flagModalAsc.fullName,
                clientName: activeClient.name,
              });
              setFlagModalAsc(null);
            }}
            className="space-y-3"
          >
            <div>
              <label className={fieldLabelCls}>Discrepancy Remark *</label>
              <textarea
                required
                rows={3}
                placeholder="e.g. Absent on 14 Dec per biometric gate log"
                value={flagModalAsc.remark}
                onChange={(e) => setFlagModalAsc({ ...flagModalAsc, remark: e.target.value })}
                className={`w-full rounded-xl border p-2.5 ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setFlagModalAsc(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-amber-600 hover:bg-amber-500 px-5 py-2 font-bold text-white cursor-pointer">Raise Discrepancy Flag</button>
            </div>
          </form>
        </Modal>
      )}
      {reqLetterModal && (
        <Modal
          title={`Request Official HR Letter — ${reqLetterModal.fullName}`}
          subtitle={`${reqLetterModal.empCode} • Sent to Apxio HR Ops for verification & ESS release`}
          onClose={() => setReqLetterModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const meta = LETTER_META.find((l) => l.key === reqLetterModal.letterKey);
              if (!meta) return;
              requestLetter({
                associateId: reqLetterModal.associateId,
                empCodeOrRef: reqLetterModal.empCode,
                associateName: reqLetterModal.fullName,
                clientId: activeClient.id,
                clientName: activeClient.name,
                letterKey: meta.key,
                letterTitle: meta.title,
                requestedBy: `${activeClient.contactName} (${activeClient.name})`,
                requestNote: reqLetterModal.note,
              });
              raiseFlag({
                channel: 'Internal Flag',
                category: 'Offer Validity Extension Request',
                priority: 'Normal',
                title: `Client Letter Request: ${meta.title} (${reqLetterModal.fullName})`,
                description: reqLetterModal.note.trim() || `Requested by ${activeClient.name} via Client Portal.`,
                assignedToRole: 'HR Ops',
                linkedModule: 'associates',
                linkedEntityRef: reqLetterModal.empCode,
                linkedEntityName: reqLetterModal.fullName,
                clientName: activeClient.name,
              });
              logClientAction(`Requested HR letter ${meta.title} for ${reqLetterModal.fullName} (${reqLetterModal.empCode})`);
              setReqLetterModal(null);
                toast('Letter Requested', `${meta.title} queued for Apxio HR Ops issuance.`);
            }}
            className="space-y-3 text-xs"
          >
            <div>
              <label className={fieldLabelCls}>Letter Type *</label>
              <select
                value={reqLetterModal.letterKey}
                onChange={(e) => setReqLetterModal({ ...reqLetterModal, letterKey: e.target.value as LetterTemplateKey })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {LETTER_META.filter((l) =>
                  reqLetterModal.isPreJoining ? l.key === 'offer' : (!isLetterVisibleByDefault(l.key) && l.key !== 'extension')
                ).map((l) => (
                  <option key={l.key} value={l.key}>{l.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={fieldLabelCls}>Purpose / Specific Details</label>
              <textarea
                rows={3}
                placeholder="e.g. Revised role / Visa NOC travel dates / Transfer site address"
                value={reqLetterModal.note}
                onChange={(e) => setReqLetterModal({ ...reqLetterModal, note: e.target.value })}
                className={`w-full rounded-xl border p-2.5 ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReqLetterModal(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2 font-bold text-white cursor-pointer">Send Request to HR</button>
            </div>
          </form>
        </Modal>
      )}
      {approveResignModal && (
        <Modal
          title={`Approve Resignation & F&F Clearance — ${approveResignModal.req.associateName}`}
          subtitle={`${approveResignModal.req.empCode} • All details auto-populate Apxio Two-Track F&F Settlement`}
          onClose={() => setApproveResignModal(null)}
          dark={dark}
          maxW="max-w-2xl"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateResignations((prev) =>
                prev.map((r) =>
                  r.id === approveResignModal.req.id
                    ? { ...r, status: 'Client Approved', clientClearance: approveResignModal.form }
                    : r
                )
              );
              raiseFlag({
                channel: 'Internal Flag',
                category: 'Exit / F&F Clearance Pending',
                priority: 'High',
                title: `Client Approved Resignation (F&F Ready): ${approveResignModal.req.associateName}`,
                description: `Confirmed LWD ${approveResignModal.form.confirmedLwd} • Worked ${approveResignModal.form.workedDaysInExitMonth}d • Recovery ₹${approveResignModal.form.additionalRecovery}`,
                assignedToRole: 'Payroll Maker',
                linkedModule: 'fnf',
                linkedEntityRef: approveResignModal.req.empCode,
                linkedEntityName: approveResignModal.req.associateName,
                clientName: activeClient.name,
              });
              setApproveResignModal(null);
              logClientAction(`Approved Resignation for ${approveResignModal.req.associateName} (${approveResignModal.req.empCode}) — Confirmed LWD: ${approveResignModal.form.confirmedLwd}`);
                toast('Resignation Approved', 'F&F inputs synced to Apxio Pending Resignations queue.');
            }}
            className="space-y-3 text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={fieldLabelCls}>Confirmed LWD *</label>
                <DatePicker
                  value={approveResignModal.form.confirmedLwd}
                  onChange={(iso) =>
                    setApproveResignModal({
                      ...approveResignModal,
                      form: { ...approveResignModal.form, confirmedLwd: iso },
                    })
                  }
                  dark={dark}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Exit Reason</label>
                <select
                  value={approveResignModal.form.exitReason}
                  onChange={(e) =>
                    setApproveResignModal({
                      ...approveResignModal,
                      form: { ...approveResignModal.form, exitReason: e.target.value as FnfRecord['exitReason'] },
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  <option value="Resignation">Resignation</option>
                  <option value="Contract Completion">Contract Completion</option>
                  <option value="Termination">Termination</option>
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>Exit Mode</label>
                <select
                  value={approveResignModal.form.exitMode}
                  onChange={(e) =>
                    setApproveResignModal({
                      ...approveResignModal,
                      form: { ...approveResignModal.form, exitMode: e.target.value as NonNullable<FnfRecord['exitMode']> },
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  <option value="Clean Exit">Clean Exit</option>
                  <option value="Absconding">Absconding</option>
                  <option value="Termination">Termination</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className={fieldLabelCls}>Worked Days (Exit Mo)</label>
                <NumberInput
                  min={0}
                  max={31}
                  value={approveResignModal.form.workedDaysInExitMonth}
                  onValueChange={(v) =>
                    setApproveResignModal({
                      ...approveResignModal,
                      form: { ...approveResignModal.form, workedDaysInExitMonth: Math.min(31, Math.max(0, v)) },
                    })
                  }
                  className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Notice Shortfall (d)</label>
                <NumberInput
                  min={0}
                  max={90}
                  value={approveResignModal.form.noticeShortfallDays}
                  onValueChange={(v) =>
                    setApproveResignModal({
                      ...approveResignModal,
                      form: { ...approveResignModal.form, noticeShortfallDays: Math.max(0, v) },
                    })
                  }
                  className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Addl. Recovery (₹)</label>
                <NumberInput
                  min={0}
                  value={approveResignModal.form.additionalRecovery}
                  onValueChange={(v) =>
                    setApproveResignModal({
                      ...approveResignModal,
                      form: { ...approveResignModal.form, additionalRecovery: Math.max(0, v) },
                    })
                  }
                  className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Recovery Reason</label>
                <input
                  placeholder="Asset / Damage"
                  value={approveResignModal.form.additionalRecoveryReason}
                  onChange={(e) =>
                    setApproveResignModal({
                      ...approveResignModal,
                      form: { ...approveResignModal.form, additionalRecoveryReason: e.target.value },
                    })
                  }
                  className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
                />
              </div>
            </div>
            <div className={`rounded-xl border p-3 grid grid-cols-2 sm:grid-cols-3 gap-2 ${bdr}`}>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={approveResignModal.form.clientNocCleared}
                  onChange={(e) => setApproveResignModal({ ...approveResignModal, form: { ...approveResignModal.form, clientNocCleared: e.target.checked } })}
                />
                1. Client KT NOC
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={approveResignModal.form.assetCleared}
                  onChange={(e) => setApproveResignModal({ ...approveResignModal, form: { ...approveResignModal.form, assetCleared: e.target.checked } })}
                />
                2. IT Assets Returned
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={approveResignModal.form.idCardReturned}
                  onChange={(e) => setApproveResignModal({ ...approveResignModal, form: { ...approveResignModal.form, idCardReturned: e.target.checked } })}
                />
                3. Admin / ID Badge
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={approveResignModal.form.opsCleared}
                  onChange={(e) => setApproveResignModal({ ...approveResignModal, form: { ...approveResignModal.form, opsCleared: e.target.checked } })}
                />
                4. Ops Kit Cleared
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={approveResignModal.form.noticeRecoveryWaived}
                  onChange={(e) => setApproveResignModal({ ...approveResignModal, form: { ...approveResignModal.form, noticeRecoveryWaived: e.target.checked } })}
                />
                Waive Notice Pay
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={approveResignModal.form.bonusApplicable}
                  onChange={(e) => setApproveResignModal({ ...approveResignModal, form: { ...approveResignModal.form, bonusApplicable: e.target.checked } })}
                />
                Bonus Applicable
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={approveResignModal.form.gratuityApplicable}
                  onChange={(e) => setApproveResignModal({ ...approveResignModal, form: { ...approveResignModal.form, gratuityApplicable: e.target.checked } })}
                />
                Gratuity Applicable
              </label>
              <label className="flex items-center gap-2 cursor-pointer col-span-2">
                <input
                  type="checkbox"
                  checked={approveResignModal.form.overrideUnavailedEl}
                  onChange={(e) => setApproveResignModal({ ...approveResignModal, form: { ...approveResignModal.form, overrideUnavailedEl: e.target.checked } })}
                />
                Override EL Days:
                {approveResignModal.form.overrideUnavailedEl && (
                  <NumberInput
                    min={0}
                    max={90}
                    value={approveResignModal.form.unavailedLeaveDays}
                    onValueChange={(v) => setApproveResignModal({ ...approveResignModal, form: { ...approveResignModal.form, unavailedLeaveDays: Math.max(0, v) } })}
                    className={`w-16 rounded border px-1.5 py-0.5 font-mono ${inp}`}
                  />
                )}
              </label>
            </div>
            <input
              placeholder="Client Manager Remarks (optional)..."
              value={approveResignModal.form.managerRemarks}
              onChange={(e) => setApproveResignModal({ ...approveResignModal, form: { ...approveResignModal.form, managerRemarks: e.target.value } })}
              className={`w-full rounded-xl border px-3 py-2 ${inp}`}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setApproveResignModal(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 py-2 font-bold text-white cursor-pointer">
                Approve Resignation &amp; Send F&amp;F Inputs
              </button>
            </div>
          </form>
        </Modal>
      )}
      {rejectResignModal && (
        <Modal
          title={`Reject Resignation — ${rejectResignModal.req.associateName}`}
          onClose={() => setRejectResignModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateResignations((prev) =>
                prev.map((r) =>
                  r.id === rejectResignModal.req.id
                    ? { ...r, status: 'Client Rejected', clientRejectionReason: rejectResignModal.reason.trim() || 'Rejected by client manager' }
                    : r
                )
              );
              setRejectResignModal(null);
              logClientAction(`Rejected Resignation for ${rejectResignModal.req.associateName} (${rejectResignModal.req.empCode}) — Reason: ${rejectResignModal.reason.trim()}`);
                toast('Resignation Rejected', 'Associate notified in ESS.');
            }}
            className="space-y-3 text-xs"
          >
            <textarea
              required
              rows={3}
              placeholder="Reason for rejecting resignation / retention discussion..."
              value={rejectResignModal.reason}
              onChange={(e) => setRejectResignModal({ ...rejectResignModal, reason: e.target.value })}
              className={`w-full rounded-xl border p-2.5 ${inp}`}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectResignModal(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 font-bold text-white cursor-pointer">Confirm Reject</button>
            </div>
          </form>
        </Modal>
      )}
      {payAdviceInvId && (() => {
        const targetMatch = cliInvoices.find((x) => x.inv.id === payAdviceInvId);
        if (!targetMatch) return null;
        const { inv: paInv, fin: paFin } = targetMatch;
        const editingEntry = editingPayAdviceId
          ? paInv.payments.find((p) => p.id === editingPayAdviceId)
          : undefined;
        const prevContribution = editingEntry ? editingEntry.amount + editingEntry.tdsDeducted : 0;
        const availBalance = paFin.outstanding + prevContribution;
        const thisTotal = Math.max(0, payAdviceForm.amount) + Math.max(0, payAdviceForm.tdsDeducted);
        const projectedRem = Math.max(0, availBalance - thisTotal);
        const isPartialNow = projectedRem > 0;
        const isSa = activeUser.role === 'Super Admin';
        return (
        <Modal
          title={`Payment Advices — ${paInv.invoiceNo}`}
          subtitle={`${paInv.billingMonth} • Net Payable ${inr(paFin.netReceivable)} • Settled ${inr(paFin.totalSettled)} • Balance ${inr(paFin.outstanding)}`}
          onClose={() => {
            setPayAdviceInvId(null);
            setEditingPayAdviceId(null);
          }}
          dark={dark}
          maxW="max-w-xl"
        >
          <div className="space-y-4">
            <div className={`inline-flex rounded-xl border p-1 gap-1 text-xs ${bdr}`}>
              <button
                type="button"
                onClick={() => {
                  if (editingEntry) setEditingPayAdviceId(null);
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
                  setEditingPayAdviceId(null);
                  setPayAdviceTab('manage');
                }}
                className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                  payAdviceTab === 'manage' ? 'bg-indigo-600 text-white shadow' : muted
                }`}
              >
                Manage &amp; Edit Advices ({paInv.payments.length})
              </button>
            </div>
            {payAdviceTab === 'manage' ? (
              <div className="space-y-3 text-xs">
                {paInv.payments.length === 0 ? (
                  <div className={`rounded-xl border border-dashed p-6 text-center ${bdr} ${muted}`}>
                    No payment advices logged yet for {paInv.invoiceNo}. Switch to &ldquo;+ Add Payment Advice&rdquo; to record a full or partial tranche.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {paInv.payments.map((p, pIdx) => {
                      const revUsed = (p.revisionCount ?? 0) >= 1;
                      const canEditAdvice = isSa || !revUsed;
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
                            {canEditAdvice ? (
                              <button
                                type="button"
                                onClick={() => openPaymentAdvice(paInv.id, p)}
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 px-2.5 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" /> {isSa ? 'Admin Edit' : 'Edit Once (1 Left)'}
                              </button>
                            ) : (
                              <span className="text-[10px] font-bold text-amber-300">
                                🔒 Locked (1/1 Edited • Super Admin)
                              </span>
                            )}
                          </div>
                          <div className={`font-mono text-[10px] ${muted}`}>
                            Date: {p.date} • Mode: {p.mode} • UTR: <strong className="text-slate-200">{p.utrRef}</strong>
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
                  {paFin.outstanding > 0 ? (
                    <button
                      type="button"
                      onClick={() => openPaymentAdvice(paInv.id, undefined, 'add')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 font-bold text-white cursor-pointer"
                    >
                      <Wallet className="w-3.5 h-3.5" /> + Add Partial Advice (Bal {inr(paFin.outstanding)})
                    </button>
                  ) : (
                    <span className="text-emerald-400 font-bold">Invoice Fully Settled</span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPayAdviceInvId(null);
                      setEditingPayAdviceId(null);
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
              if (thisTotal <= 0 || !payAdviceForm.utrRef.trim()) {
                toast('Invalid Payment Advice', 'Enter a positive amount/TDS and valid UTR reference.', 'warning');
                return;
              }
              const cleanRemark = payAdviceForm.remark.trim();
              if (editingEntry) {
                const nextRev = (editingEntry.revisionCount ?? 0) + (isSa ? 0 : 1);
                const updatedEntry: PaymentEntry = {
                  ...editingEntry,
                  date: payAdviceForm.date || getTodayIso(),
                  amount: Math.max(0, payAdviceForm.amount),
                  tdsDeducted: Math.max(0, payAdviceForm.tdsDeducted),
                  utrRef: payAdviceForm.utrRef.trim().toUpperCase(),
                  mode: payAdviceForm.mode,
                  remark: cleanRemark || undefined,
                  isPartial: isPartialNow,
                  revisionCount: nextRev,
                  editedAt: getTodayIso(),
                };
                setInvoices((prev) =>
                  prev.map((x) =>
                    x.id === payAdviceInvId
                      ? { ...x, payments: x.payments.map((p) => (p.id === editingEntry.id ? updatedEntry : p)) }
                      : x
                  )
                );
                logClientAction(
                  `Revised Payment Advice on ${paInv.invoiceNo}: Cash ${inr(updatedEntry.amount)} + TDS ${inr(updatedEntry.tdsDeducted)} (UTR ${updatedEntry.utrRef})${cleanRemark ? ` • Remark: ${cleanRemark}` : ''}`
                );
                toast(
                  'Payment Advice Updated',
                  isSa
                    ? `Updated UTR ${updatedEntry.utrRef} (Super Admin).`
                    : `Updated UTR ${updatedEntry.utrRef}. One-time correction used — further edits require Super Admin.`
                );
              } else {
                const entry: PaymentEntry = {
                  id: `pay-cli-${Date.now()}`,
                  date: payAdviceForm.date || getTodayIso(),
                  amount: Math.max(0, payAdviceForm.amount),
                  tdsDeducted: Math.max(0, payAdviceForm.tdsDeducted),
                  utrRef: payAdviceForm.utrRef.trim().toUpperCase(),
                  mode: payAdviceForm.mode,
                  remark: cleanRemark || undefined,
                  isPartial: isPartialNow,
                  revisionCount: 0,
                };
                setInvoices((prev) =>
                  prev.map((x) => (x.id === payAdviceInvId ? { ...x, payments: [...x.payments, entry] } : x))
                );
                logClientAction(
                  `Logged ${isPartialNow ? 'Partial ' : ''}Payment Advice #${paInv.payments.length + 1} on ${paInv.invoiceNo}: Cash ${inr(entry.amount)} + TDS ${inr(entry.tdsDeducted)} (UTR ${entry.utrRef})${cleanRemark ? ` • Remark: ${cleanRemark}` : ''}`
                );
                toast(
                  isPartialNow ? 'Partial Payment Advice Logged' : 'Full Payment Advice Logged',
                  `UTR ${entry.utrRef} (${inr(thisTotal)}) recorded${isPartialNow ? ` • Remaining Bal ${inr(projectedRem)}` : ''}.`
                );
              }
              setPayAdviceInvId(null);
              setEditingPayAdviceId(null);
            }}
            className="space-y-3"
          >
            <div className={`rounded-xl border p-3 grid grid-cols-3 gap-2 text-xs font-mono ${bdr}`}>
              <div>
                <div className={`text-[10px] font-sans ${muted}`}>Net Invoice</div>
                <div className="font-bold text-indigo-400">{inr(paFin.netReceivable)}</div>
              </div>
              <div>
                <div className={`text-[10px] font-sans ${muted}`}>Available Bal.</div>
                <div className="font-bold text-amber-300">{inr(availBalance)}</div>
              </div>
              <div>
                <div className={`text-[10px] font-sans ${muted}`}>After This Advice</div>
                <div className={`font-extrabold ${isPartialNow ? 'text-cyan-300' : 'text-emerald-400'}`}>
                  {inr(projectedRem)} {isPartialNow ? '(Partial)' : '(Settled)'}
                </div>
              </div>
            </div>
            {editingEntry && !isSa && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                <strong>One-Time Correction Policy:</strong> Once you submit this edit, this Payment Advice locks permanently (only Super Admin can edit again).
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Cash Paid (₹) *</label>
                <NumberInput
                  min={0}
                  value={payAdviceForm.amount}
                  onValueChange={(__num) => setPayAdviceForm({ ...payAdviceForm, amount: Math.max(0, __num || 0) })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>TDS Deducted (₹)</label>
                <NumberInput
                  min={0}
                  value={payAdviceForm.tdsDeducted}
                  onValueChange={(__num) => setPayAdviceForm({ ...payAdviceForm, tdsDeducted: Math.max(0, __num || 0) })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Payment Date *</label>
                <DatePicker
                  value={payAdviceForm.date}
                  onChange={(iso) => setPayAdviceForm({ ...payAdviceForm, date: iso })}
                  dark={dark}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Payment Mode</label>
                <select
                  value={payAdviceForm.mode}
                  onChange={(e) => setPayAdviceForm({ ...payAdviceForm, mode: e.target.value as PaymentEntry['mode'] })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  <option>NEFT/RTGS</option>
                  <option>IMPS</option>
                  <option>Cheque</option>
                </select>
              </div>
            </div>
            <div>
              <label className={fieldLabelCls}>Bank UTR / Reference *</label>
              <input
                required
                placeholder="e.g. HDFCR52026121200891"
                value={payAdviceForm.utrRef}
                onChange={(e) => setPayAdviceForm({ ...payAdviceForm, utrRef: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Payment Advice Remark (Highlighted on Invoice)</label>
              <input
                placeholder="e.g. Tranche 1 (60%) released; balance held pending LOP reconciliation"
                value={payAdviceForm.remark}
                onChange={(e) => setPayAdviceForm({ ...payAdviceForm, remark: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 text-xs ${inp}`}
              />
            </div>
            {paInv.payments.length > 0 && !editingEntry && (
              <div className={`rounded-xl border p-2.5 space-y-1 text-[10px] ${bdr}`}>
                <div className={`font-bold ${muted}`}>Prior Payment Advices ({paInv.payments.length})</div>
                {paInv.payments.map((p, idx) => (
                  <div key={p.id} className="flex justify-between font-mono">
                    <span>#{idx + 1} • {p.date} • {p.utrRef}</span>
                    <span className="text-emerald-400">{inr(p.amount + p.tdsDeducted)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPayAdviceInvId(null);
                  setEditingPayAdviceId(null);
                }}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 py-2 font-bold text-white cursor-pointer"
              >
                {editingEntry ? 'Save 1-Time Correction' : isPartialNow ? 'Submit Partial Advice' : 'Submit Full Advice'}
              </button>
            </div>
          </form>
            )}
          </div>
        </Modal>
        );
      })()}
      {reviewSheetInvId && (() => {
        const sheet = getSheetForInvoice(reviewSheetInvId);
        const inv = invoices.find((i) => i.id === reviewSheetInvId);
        if (!sheet || !inv) return null;
        return (
          <NetPaySheetReviewModal
            sheet={sheet}
            invoice={inv}
            agencyProfile={getClientBillingOffice(activeClient.id)}
            viewerMode="client"
            isSuperAdmin={activeUser.role === 'Super Admin'}
            canViewMargins={false}
            dark={dark}
            onClose={() => setReviewSheetInvId(null)}
            onApprove={(remark) => {
              updateNetPaySheets((prev) =>
                prev.map((s) =>
                  s.id === sheet.id
                    ? {
                        ...s,
                        status: 'Client Approved',
                        lockedByClientApproval: true,
                        approvedBy: activeClient.contactName || `${activeClient.name} SPOC`,
                        approvedOn: getTodayIso(),
                        clientRemark: remark.trim() || 'Approved via Client Portal',
                      }
                    : s
                )
              );
              advanceInvoiceStage(inv.id, 'Client Approved');
              logClientAction(`Signed off NetPay Review Sheet & Approved Proforma ${inv.invoiceNo} (${inv.billingMonth})`);
              setReviewSheetInvId(null);
            }}
            onSuperAdminUnlock={() => {
              updateNetPaySheets((prev) =>
                prev.map((s) => (s.id === sheet.id ? { ...s, status: 'Draft', lockedByClientApproval: false } : s))
              );
              advanceInvoiceStage(inv.id, 'Proforma');
              setReviewSheetInvId(null);
            }}
          />
        );
      })()}
      {viewInvoiceId && (() => {
        const match = cliInvoices.find((x) => x.inv.id === viewInvoiceId);
        if (!match) return null;
        const { inv, fin } = match;
        const isFinalIrn = fin.workflowStage === 'Final IRN';
        const effOffice = getClientBillingOffice(activeClient.id);
        const invAscCount = cliAssociates.filter(
          (a) =>
            a.status !== 'Exited' &&
            (!inv.locationLabel || a.location === inv.locationLabel) &&
            (!inv.poNumber || a.poNumber === inv.poNumber)
        ).length;
        const invHtml = buildEnterpriseInvoicePdfHtml({
          inv,
          fin,
          client: activeClient,
          agency: effOffice,
          linkedNotes: fin.linkedNotes,
          associateCount: invAscCount,
        });
        return (
          <Modal
            title={
              isFinalIrn
                ? `Tax Invoice (IRN Copy) — ${inv.invoiceNo}`
                : `Draft / Proforma Invoice — ${inv.invoiceNo}`
            }
            subtitle={
              isFinalIrn
                ? `${inv.billingMonth} • Final IRN Verified • Net Payable ${inr(fin.netReceivable)}`
                : `${inv.billingMonth} • Stage: ${fin.workflowStage} • Review Draft before approving for IRN`
            }
            onClose={() => setViewInvoiceId(null)}
            dark={dark}
            maxW="max-w-4xl"
          >
            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-slate-700/60 bg-white overflow-hidden shadow-inner">
                <iframe
                  title={`Invoice PDF Preview — ${inv.invoiceNo}`}
                  srcDoc={invHtml}
                  className="w-full h-[65vh] bg-white"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openBrandedPrintWindow(invHtml)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 px-3.5 py-2 font-bold text-white shadow cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    {isFinalIrn ? 'Open / Save IRN PDF' : 'Open / Save Draft PDF'}
                  </button>
                  {fin.linkedNotes.map((cn) => (
                    <button
                      key={cn.id}
                      type="button"
                      onClick={() =>
                        openBrandedPrintWindow(
                          buildEnterpriseCreditDebitNotePdfHtml({
                            note: cn,
                            linkedInvoice: inv,
                            client: activeClient,
                            agency: effOffice,
                          })
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-[11px] font-bold cursor-pointer ${bdr} hover:border-indigo-500`}
                    >
                      <Printer className="w-3 h-3 text-amber-400" /> {cn.type}: {cn.noteNo}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {fin.workflowStage === 'Proforma' && (
                    <button
                      type="button"
                      onClick={() => {
                        advanceInvoiceStage(inv.id, 'Client Approved');
                        logClientAction(`Approved Draft Proforma ${inv.invoiceNo} for IRN generation (${inv.billingMonth}, ${inr(inv.totalAmount)})`);
                        setViewInvoiceId(null);
                      }}
                      className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white shadow cursor-pointer"
                    >
                      Approve Draft for IRN
                    </button>
                  )}
                  {isFinalIrn && fin.outstanding > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setViewInvoiceId(null);
                        openPaymentAdvice(inv.id);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 font-bold text-white cursor-pointer"
                    >
                      <Wallet className="w-3.5 h-3.5" /> Log Payment Advice
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setViewInvoiceId(null)}
                    className={`rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr}`}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </Modal>
        );
      })()}
      {viewNoteId && (() => {
        const cn = cliNotes.find((n) => n.id === viewNoteId);
        if (!cn) return null;
        const linkedInv = cliInvoices.find((x) => x.inv.id === cn.invoiceId)?.inv;
        const noteHtml = buildEnterpriseCreditDebitNotePdfHtml({
          note: cn,
          linkedInvoice: linkedInv,
          client: activeClient,
          agency: getClientBillingOffice(activeClient.id),
        });
        return (
          <Modal
            title={`${cn.type === 'CN' ? 'Credit Note' : 'Debit Note'} PDF — ${cn.noteNo}`}
            subtitle={`Against Invoice ${cn.invoiceNo} • Issued ${cn.issueDate} • ${cn.irnStatus}`}
            onClose={() => setViewNoteId(null)}
            dark={dark}
            maxW="max-w-4xl"
          >
            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-slate-700/60 bg-white overflow-hidden shadow-inner">
                <iframe
                  title={`${cn.type} PDF Preview — ${cn.noteNo}`}
                  srcDoc={noteHtml}
                  className="w-full h-[65vh] bg-white"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openBrandedPrintWindow(noteHtml)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 px-3.5 py-2 font-bold text-white shadow cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Open / Save {cn.type} PDF
                </button>
                <button
                  type="button"
                  onClick={() => setViewNoteId(null)}
                  className={`rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Close
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}
      {rejectRegModal && (
        <Modal
          title={`Reject Attendance Regularization — ${rejectRegModal.req.associateName}`}
          subtitle={`${rejectRegModal.req.dateIso} • Requested ${rejectRegModal.req.requestedStatus}`}
          onClose={() => setRejectRegModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleanNote = rejectRegModal.note.trim() || 'Rejected by Client SPOC';
              updateRegularizations((prev) =>
                prev.map((r) =>
                  r.id === rejectRegModal.req.id
                    ? {
                        ...r,
                        status: 'Rejected',
                        reviewedBy: activeClient.contactName || activeClient.name,
                        reviewedOn: getTodayIso(),
                        reviewNote: cleanNote,
                      }
                    : r
                )
              );
              logClientAction(
                `Rejected Attendance Regularization for ${rejectRegModal.req.associateName} (${rejectRegModal.req.dateIso}): ${cleanNote}`
              );
              toast(
                'Regularization Rejected',
                `${rejectRegModal.req.associateName} (${rejectRegModal.req.dateIso}) marked Rejected.`,
                'warning'
              );
              setRejectRegModal(null);
            }}
            className="space-y-3 text-xs"
          >
            <textarea
              required
              rows={3}
              placeholder="Enter reason for rejecting this regularization request..."
              value={rejectRegModal.note}
              onChange={(e) => setRejectRegModal({ ...rejectRegModal, note: e.target.value })}
              className={`w-full rounded-xl border p-2.5 ${inp}`}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectRegModal(null)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                Confirm Rejection
              </button>
            </div>
          </form>
        </Modal>
      )}
      {viewOfferRec && (() => {
        const pjAsc = associates.find((a) => a.id === viewOfferRec.associateId);
        const effAgency = getClientBillingOffice(activeClient.id);
        const effectiveText =
          viewOfferRec.issuedText ||
          (pjAsc
            ? renderAutoFilledLetter(
                letterTemplates.offer,
                pjAsc,
                clients,
                fnfs,
                activeCycle,
                minWagesConfig.table,
                effAgency
              )
            : 'Draft offer text not generated yet.');
        const brandedOfferHtml = pjAsc
          ? buildBrandedLetterHtml({
              letterKey: 'offer',
              renderedText: effectiveText,
              associate: pjAsc,
              cycle: activeCycle,
              agency: effAgency,
              fnfLwd: fnfLwdMap.get(pjAsc.id),
              minWagesTable: minWagesConfig.table,
            })
          : null;
        return (
          <Modal
            title={`Official Offer Letter PDF — ${viewOfferRec.associateName} (v${viewOfferRec.version})`}
            subtitle={`${viewOfferRec.empCodeOrRef} • Status: ${viewOfferRec.status}`}
            onClose={() => setViewOfferRec(null)}
            dark={dark}
            maxW="max-w-4xl"
          >
            <div className="space-y-3 text-xs">
              {brandedOfferHtml ? (
                <div className="rounded-xl border border-slate-700/60 bg-white overflow-hidden shadow-inner">
                  <iframe
                    title={`Offer Letter PDF Preview — ${viewOfferRec.associateName}`}
                    srcDoc={brandedOfferHtml}
                    className="w-full h-[65vh] bg-white"
                  />
                </div>
              ) : (
                <pre className={`whitespace-pre-wrap rounded-xl border p-4 font-mono text-[11px] max-h-96 overflow-y-auto ${bdr}`}>
                  {effectiveText}
                </pre>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  {brandedOfferHtml && (
                    <button
                      type="button"
                      onClick={() => openBrandedPrintWindow(brandedOfferHtml)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 px-3.5 py-2 font-bold text-white shadow cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" /> Open / Save PDF
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {viewOfferRec.status === 'Client Review Pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const targetRec = viewOfferRec;
                          setViewOfferRec(null);
                          setOfferRevModal({ rec: targetRec, note: '' });
                        }}
                        className="rounded-xl bg-amber-600 hover:bg-amber-500 px-3.5 py-2 font-bold text-white cursor-pointer"
                      >
                        Request Revision
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          approveOfferForEss({
                            recordId: viewOfferRec.id,
                            associateId: viewOfferRec.associateId,
                            approvedBy: activeClient.contactName || activeClient.name,
                          });
                          logClientAction(`Approved Offer v${viewOfferRec.version} for ${viewOfferRec.associateName} -> Released to ESS`);
                          toast('Offer Approved & Released', `${viewOfferRec.associateName}'s offer is now visible in Associate ESS.`);
                          setViewOfferRec(null);
                        }}
                        className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 font-bold text-white cursor-pointer"
                      >
                        Approve → ESS
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setViewOfferRec(null)}
                    className={`rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr}`}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </Modal>
        );
      })()}
      {offerRevModal && (
        <Modal
          title={`Request Offer Revision — ${offerRevModal.rec.associateName}`}
          subtitle="Auto-raises a linked Support Ticket for HR Ops; once revised, you approve before ESS release"
          onClose={() => setOfferRevModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleanNote = offerRevModal.note.trim() || 'Offer terms revision requested';
              const flag = raiseFlag({
                channel: 'Internal Flag',
                category: 'Offer Validity Extension Request',
                priority: 'High',
                title: `Offer Revision Requested: ${offerRevModal.rec.associateName} (v${offerRevModal.rec.version})`,
                description: cleanNote,
                assignedToRole: 'HR Ops',
                linkedModule: 'associates',
                linkedEntityRef: offerRevModal.rec.empCodeOrRef,
                linkedEntityName: offerRevModal.rec.associateName,
                clientName: activeClient.name,
              });
              requestOfferRevision({
                recordId: offerRevModal.rec.id,
                associateId: offerRevModal.rec.associateId,
                clientReviewNote: cleanNote,
                linkedFlagTicketNo: flag.ticketNo,
              });
              logClientAction(`Requested Offer Revision (${flag.ticketNo}) for ${offerRevModal.rec.associateName}`);
              setOfferRevModal(null);
            }}
            className="space-y-3 text-xs"
          >
            <textarea
              required
              rows={3}
              placeholder="Specify required changes in CTC, DOJ, location, or notice clause..."
              value={offerRevModal.note}
              onChange={(e) => setOfferRevModal({ ...offerRevModal, note: e.target.value })}
              className={`w-full rounded-xl border p-2.5 ${inp}`}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOfferRevModal(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2 font-bold text-white cursor-pointer">Raise Ticket &amp; Request Revision</button>
            </div>
          </form>
        </Modal>
      )}
      <MobileBottomNav
        dark={dark}
        ariaLabel="Client Portal Navigation"
        items={[
          {
            id: 'overview',
            label: 'Home',
            icon: <Building2 className="w-4 h-4" />,
            active: tab === 'overview',
            onClick: () => {
              setTab('overview');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            },
          },
          {
            id: 'attendance',
            label: 'Attend.',
            icon: <Calendar className="w-4 h-4" />,
            active: tab === 'attendance',
            badge: pendingTimesheets,
            onClick: () => {
              setTab('attendance');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            },
          },
          {
            id: 'hiring',
            label: 'Hiring',
            icon: <Kanban className="w-4 h-4" />,
            active: tab === 'hiring',
            onClick: () => {
              setTab('hiring');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            },
          },
          {
            id: 'billing',
            label: 'Billing',
            icon: <FileText className="w-4 h-4" />,
            active: tab === 'billing',
            badge: pendingProformas,
            onClick: () => {
              setTab('billing');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            },
          },
          {
            id: 'compliance',
            label: 'Vault',
            icon: <ShieldCheck className="w-4 h-4" />,
            active: tab === 'compliance',
            onClick: () => {
              setTab('compliance');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            },
          },
        ]}
      />
      {bulkTsOpen && (
        <Modal
          title={`Bulk Upload Monthly Timesheets — ${activeCycle}`}
          subtitle="Paste CSV or Excel tab-separated rows: EmpCode, PayableDays, BillableDays, OTHours"
          onClose={() => setBulkTsOpen(false)}
          dark={dark}
          maxW="max-w-2xl"
        >
          {(() => {
            const parsed = parseClientTimesheetBulkCsv(bulkTsCsv, cycleMeta.daysInMonth);
            const validRows = parsed.filter((r) => !r.error);
            const errRows = parsed.filter((r) => r.error);
            return (
              <div className="space-y-3 text-xs">
                <div className={`rounded-xl border border-dashed p-3 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                  <label className="inline-flex items-center gap-2 font-bold text-indigo-400 cursor-pointer">
                    <Upload className="w-4 h-4" />
                    <span>Upload .CSV / .TSV File</span>
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        void file.text().then((txt) => setBulkTsCsv(txt));
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const sample = [
                        'EmpCode,PayableDays,BillableDays,OTHours',
                        ...cliAssociates.slice(0, 5).map((a) => `${a.empCode},${cycleMeta.daysInMonth},${cycleMeta.daysInMonth},0`),
                      ].join('\r\n');
                      downloadFile(`Timesheet_Template_${activeCycle.replace(/\s+/g, '_')}.csv`, sample, 'text/csv');
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" /> Download Template
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={bulkTsCsv}
                  onChange={(e) => setBulkTsCsv(e.target.value)}
                  className={`w-full rounded-xl border p-3 font-mono text-[11px] outline-none ${inp}`}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-emerald-400">✓ {validRows.length} Valid Row(s)</span>
                  {errRows.length > 0 && (
                    <span className="font-bold text-rose-400">✕ {errRows.length} Error(s): {errRows[0]?.error}</span>
                  )}
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
                  <button type="button" onClick={() => setBulkTsOpen(false)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={validRows.length === 0}
                    onClick={() => {
                      const byCode = new Map(cliAssociates.map((a) => [a.empCode.trim().toLowerCase(), a]));
                      let applied = 0;
                      validRows.forEach((r) => {
                        const asc = byCode.get(r.empCode.trim().toLowerCase());
                        if (!asc) return;
                        patchCycleOverride(asc.id, {
                          payableDays: r.payableDays,
                          billableDays: r.billableDays,
                          overtimeHours: r.overtimeHours,
                          timesheetStatus: 'Approved',
                        });
                        applied += 1;
                      });
                      logClientAction(`Bulk uploaded & approved ${applied} timesheet row(s) for ${activeCycle}`);
                      toast('Timesheets Updated', `Applied ${applied} row(s) to ${activeCycle}.`);
                      setBulkTsOpen(false);
                    }}
                    className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-4 py-2 font-bold text-white cursor-pointer"
                  >
                    Apply {validRows.length} Row(s)
                  </button>
                </div>
              </div>
            );
          })()}
        </Modal>
      )}
      {bulkPayOpen && (
        <Modal
          title="Bulk Payment Advice Upload (UTR + TDS)"
          subtitle="Paste CSV / Excel rows: InvoiceNo, CreditDate (YYYY-MM-DD), CashAmount, TdsDeducted, UtrRef"
          onClose={() => setBulkPayOpen(false)}
          dark={dark}
          maxW="max-w-2xl"
        >
          {(() => {
            const parsed = parseClientPaymentAdviceBulkCsv(bulkPayCsv);
            const validRows = parsed.filter((r) => !r.error);
            const errRows = parsed.filter((r) => r.error);
            return (
              <div className="space-y-3 text-xs">
                <div className={`rounded-xl border border-dashed p-3 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                  <label className="inline-flex items-center gap-2 font-bold text-indigo-400 cursor-pointer">
                    <Upload className="w-4 h-4" />
                    <span>Upload Payment Advice (.CSV / .TSV)</span>
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        void file.text().then((txt) => setBulkPayCsv(txt));
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const sample = [
                        'InvoiceNo,CreditDate,CashAmount,TdsDeducted,UtrRef',
                        `INV/26-27/001,${getTodayIso()},100000,2000,HDFCR520270102001`,
                      ].join('\r\n');
                      downloadFile(`Payment_Advice_Template_${getTodayIso()}.csv`, sample, 'text/csv');
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" /> Download Template
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={bulkPayCsv}
                  onChange={(e) => setBulkPayCsv(e.target.value)}
                  className={`w-full rounded-xl border p-3 font-mono text-[11px] outline-none ${inp}`}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-emerald-400">✓ {validRows.length} Valid Advice(s)</span>
                  {errRows.length > 0 && (
                    <span className="font-bold text-rose-400">✕ {errRows.length} Error(s): {errRows[0]?.error}</span>
                  )}
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
                  <button type="button" onClick={() => setBulkPayOpen(false)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={validRows.length === 0}
                    onClick={() => {
                      let matched = 0;
                      const byInvNo = new Map(validRows.map((r) => [r.invoiceNo, r]));
                      setInvoices((prev) =>
                        prev.map((inv) => {
                          if (inv.clientId !== activeClient.id) return inv;
                          const row = byInvNo.get(inv.invoiceNo.toUpperCase());
                          if (!row) return inv;
                          const dup = inv.payments.some((p) => p.utrRef.toUpperCase() === row.utrRef);
                          if (dup) return inv;
                          matched += 1;
                          const entry: PaymentEntry = {
                            id: mintId('pay'),
                            date: row.creditDate,
                            amount: row.cashAmount,
                            tdsDeducted: row.tdsDeducted,
                            utrRef: row.utrRef,
                            mode: 'NEFT/RTGS',
                          };
                          return { ...inv, payments: [...inv.payments, entry] };
                        })
                      );
                      logClientAction(`Bulk uploaded ${matched} payment advice UTR(s)`);
                      toast('Payment Advices Logged', `Matched & recorded ${matched} UTR receipt(s).`);
                      setBulkPayOpen(false);
                    }}
                    className="rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-4 py-2 font-bold text-white cursor-pointer"
                  >
                    Log {validRows.length} Payment Advice(s)
                  </button>
                </div>
              </div>
            );
          })()}
        </Modal>
      )}
    </div>
  );
};