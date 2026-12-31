import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitCommitHorizontal,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Flag,
  Layers,
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlock,
  Upload,
  Wallet,
  Edit3,
} from 'lucide-react';
import type {
  Associate,
  AssociateLeaveRecord,
  ComplianceFiling,
  CycleAssociateOverride,
  PayrollCycle,
  PayrollExceptionItem,
  SalaryAdvance,
} from '../../types/hrms.types';
import {
  getCycleHint,
  getCycleMeta,
  getFinancialYearLabel,
  getPreviousCycle,
  getSurroundingCycles,
  getTodayIso,
  parseCycle,
} from '../../config/statutory.config';
import { downloadFile, inr } from '../../engine/formatters';
import { computePayroll, resolveCycleAssociate } from '../../engine/payroll.engine';
import { scanPayrollAnomalies } from '../../engine/anomalyRadar.engine';
import { buildPayslipText } from '../../engine/documents.engine';
import { buildBrandedPayslipHtml, openBrandedPrintWindow } from '../../engine/brandedPrint.engine';
import {
  buildBankNeftCsv,
  buildEpfoEcrV2,
  buildEsicPortalCsv,
  buildStatePtCsv,
  buildTds24QCsv,
} from '../../engine/exporters.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { useBulkUndo } from '../../hooks/useBulkUndo';
import { LineageDrawerModal } from '../../components/shared/LineageDrawerModal';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { DatePicker } from '../../components/ui/DatePicker';
import { KpiCard } from '../../components/ui/KpiCard';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { StatusPill } from '../../components/ui/StatusPill';
import { usePayrollGovernance } from './usePayrollGovernance';
import { TaxYtdPanel } from './TaxYtdPanel';
import { SelectedInvoiceModal } from './SelectedInvoiceModal';
import { SplitCycleModal } from './SplitCycleModal';
import { ArrearsCalculatorModal } from './ArrearsCalculatorModal';
import { BulkArrearsModal } from '../../components/shared/BulkArrearsModal';
import { PayslipPublishControlModal } from '../../components/shared/PayslipPublishControlModal';
import { usePayslipPublishStore } from '../../services/payslipPublish.store';
import { AccountingJvAndPnlModal } from './AccountingJvAndPnlModal';
import { BulkDispatchModal } from './BulkDispatchModal';
import { LeaveWithWagesPanel } from './LeaveWithWagesPanel';
import { DailyAttendancePanel } from '../../components/ui/DailyAttendancePanel';
import { useAttendanceRegularizations, useDailyAttendance } from '../../services/attendance.store';
import { getLeaveTypeMeta, useLeaveRequests } from '../../services/approvals.store';
import { NumberInput } from '../../components/ui/NumberInput';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
import { SmartBulkUploadModal } from '../../components/ui/SmartBulkUploadModal';
import { isCoreTeamApprover, canApproveEntity } from '../../config/rbac.config';
import { CoreTeamPayrollPanel } from '../coreTeam/CoreTeamPayrollPanel';
import { useConsultants } from '../../services/consultants.store';
import { buildConsultantPayoutCsv, computeConsultantPayout } from '../../engine/internalAndConsultant.engine';
import {
  PAYROLL_BULK_SCHEMA,
  parseBoolCell,
  parseNumCell,
} from '../../engine/flexibleCsv.engine';


export const PayrollEngineView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    setCycleStatusMap,
    currentCycleStatus,
    isCycleLocked,
    cycleOverrides,
    setCycleOverrides,
    patchCycleOverride,
    auditLogs,
    logAudit,
    clients,
    associates,
    resolvedAssociates,
    resolvedMap,
    fnfLwdMap,
    leavesMap,
    setLeavesMap,
    invoices,
    setNotes,
    compliance,
    setCompliance,
    minWagesConfig,
    getClientBillingOffice,
    mintNoteNo,
    advances,
    setAdvances,
    activeAdvanceEmiMap,
    addAdvance,
    recordAdvanceEmi,
    settleAdvance,
    activeUser,
    effectivePermissions,
    raiseFlag,
    toast,
  } = useWorkspace();

  const {
    approvedWithPayrollReimbMap,
    enrichedPayrollRows,
    enrichedPayrollMap,
    getClientCycleStatus,
    isAssociateRowLocked,
    getExceptionsForScope,
    lockClientPayroll,
    setClientCycleStatus,
  } = usePayrollGovernance();

  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [payoutScope, setPayoutScope] = useState<'associates' | 'coreTeam' | 'advisors'>('associates');
  const { advisors, invoices: advisorInvoices, updateBundle: updateConsultants } = useConsultants();
  const [tab, setTab] = useState<
    'register' | 'timesheets' | 'daily' | 'leaves' | 'formxx' | 'advances' | 'tax' | 'variance'
  >('register');
  const { regularizations } = useAttendanceRegularizations();
  const { attendanceMap } = useDailyAttendance();
  const { requests: allLeaveRequests, updateRequests: updateLeaveRequests } = useLeaveRequests();
  const [dailyAscId, setDailyAscId] = useState<string>('');
  const pendingRegCount = useMemo(
    () => regularizations.filter((r) => r.cycle === activeCycle && r.status === 'Pending').length,
    [regularizations, activeCycle]
  );
  const [clientFilter, setClientFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [batchViewFilter, setBatchViewFilter] = useState<'all' | 'regular' | 'supplementary'>('all');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [selInvModalOpen, setSelInvModalOpen] = useState(false);
  const [splitCycleOpen, setSplitCycleOpen] = useState(false);
  const [arrearsModalOpen, setArrearsModalOpen] = useState(false);
  const [bulkArrearsOpen, setBulkArrearsOpen] = useState(false);
  const [publishCtrlOpen, setPublishCtrlOpen] = useState(false);
  const { publishState } = usePayslipPublishStore();
  const [jvModalOpen, setJvModalOpen] = useState(false);
  const [dispatchModalOpen, setDispatchModalOpen] = useState(false);
  const [showAuditLog, setShowAuditLog] = useState(false);
  const [varianceBaseCycle, setVarianceBaseCycle] = useState<PayrollCycle>(() =>
    getPreviousCycle(activeCycle, 1)
  );

  // Modals
  const [payslipId, setPayslipId] = useState<string | null>(null);
  const [holdModalAscId, setHoldModalAscId] = useState<string | null>(null);
  const [lineageAsc, setLineageAsc] = useState<Associate | null>(null);
  const {
    lastReceipt: holdUndoReceipt,
    recordReceipt: recordHoldUndo,
    executeUndo: executeHoldUndo,
    dismissReceipt: dismissHoldUndo,
  } = useBulkUndo<{ ascId: string; prevHold: boolean; prevReason: string }>();
  const [holdReasonInput, setHoldReasonInput] = useState('Pending Client Timesheet / BGV');
  const [adjModalAscId, setAdjModalAscId] = useState<string | null>(null);
  const [adjForm, setAdjForm] = useState({
    arrearsAmount: 0,
    arrearsReason: 'Retroactive Hike / Backdated Joining Arrears',
    raiseDebitNote: false,
    variableIncentive: 0,
    variableIncentiveLabel: 'Monthly Performance Incentive',
    adhocRecovery: 0,
    adhocRecoveryReason: '',
    supplementaryBatch: false,
  });
  const [bulkAttOpen, setBulkAttOpen] = useState(false);
  const [bulkAttCsv, setBulkAttCsv] = useState('');

  // Pre-Payroll Exception Gate Modal
  const [gateModal, setGateModal] = useState<{
    open: boolean;
    targetClientId: string; // 'ALL' or specific clientId
    allowOverride: boolean;
  }>({ open: false, targetClientId: 'ALL', allowOverride: false });

  // Enterprise-Scale Client Lock Manager Modal (supports 2,500+ clients cleanly)
  const [lockMgrOpen, setLockMgrOpen] = useState(false);
  const [lockMgrSearch, setLockMgrSearch] = useState('');
  const [lockMgrStatusFilter, setLockMgrStatusFilter] = useState<'ALL' | 'Draft' | 'Verified' | 'Locked'>('ALL');
  const [lockMgrPage, setLockMgrPage] = useState(1);
  const [lockMgrSelectedIds, setLockMgrSelectedIds] = useState<string[]>([]);

  // Salary Advance / Field Imprest Modal State
  const [advModalOpen, setAdvModalOpen] = useState(false);
  const [editingAdvId, setEditingAdvId] = useState<string | null>(null);
  const [advForm, setAdvForm] = useState<{
    associateId: string;
    type: SalaryAdvance['type'];
    issueDate: string;
    principalAmount: number;
    monthlyEmi: number;
    reason: string;
  }>({
    associateId: resolvedAssociates[0]?.id ?? '',
    type: 'Salary Advance',
    issueDate: getTodayIso(),
    principalAmount: 10_000,
    monthlyEmi: 2_500,
    reason: 'Mid-month Salary Advance',
  });

  useEffect(() => {
    setVarianceBaseCycle(getPreviousCycle(activeCycle, 1));
  }, [activeCycle]);

  const cycleMeta = getCycleMeta(activeCycle);
  const selectedClientObj = clients.find((c) => c.id === clientFilter) ?? null;
  const isSuperAdmin = activeUser.role === 'Super Admin';
  const activeScopeStatus =
    clientFilter === 'ALL' ? currentCycleStatus : getClientCycleStatus(clientFilter);
  const canEditRow = (ascId: string): boolean => !isAssociateRowLocked(ascId) || isSuperAdmin;
  const canEditGlobalCycle = !isCycleLocked || isSuperAdmin;

  const clientLockSummary = useMemo(() => {
    let locked = 0;
    let verified = 0;
    let draft = 0;
    clients.forEach((c) => {
      const st = getClientCycleStatus(c.id);
      if (st === 'Locked') locked += 1;
      else if (st === 'Verified') verified += 1;
      else draft += 1;
    });
    return { total: clients.length, locked, verified, draft };
  }, [clients, getClientCycleStatus]);

  const filteredLockClients = useMemo(() => {
    const q = lockMgrSearch.trim().toLowerCase();
    return clients.filter((c) => {
      const st = getClientCycleStatus(c.id);
      if (lockMgrStatusFilter !== 'ALL' && st !== lockMgrStatusFilter) return false;
      if (!q) return true;
      return `${c.name} ${c.clientCode ?? ''} ${c.state} ${c.gstin}`.toLowerCase().includes(q);
    });
  }, [clients, getClientCycleStatus, lockMgrSearch, lockMgrStatusFilter]);

  const LOCK_MGR_PAGE_SIZE = 20;
  const lockMgrTotalPages = Math.max(1, Math.ceil(filteredLockClients.length / LOCK_MGR_PAGE_SIZE));
  const safeLockMgrPage = Math.min(lockMgrPage, lockMgrTotalPages);
  const pagedLockClients = filteredLockClients.slice(
    (safeLockMgrPage - 1) * LOCK_MGR_PAGE_SIZE,
    safeLockMgrPage * LOCK_MGR_PAGE_SIZE
  );

  // Auto-generate 5 standard monthly statutory challan placeholders for activeCycle
  const syncCycleComplianceChallans = (silent = false): number => {
    if (enrichedPayrollRows.length === 0) return 0;
    const { year, monthIndex } = parseCycle(activeCycle);
    const dueMonth = monthIndex === 12 ? 1 : monthIndex + 1;
    const dueYear = monthIndex === 12 ? year + 1 : year;
    const dueYm = `${dueYear}-${String(dueMonth).padStart(2, '0')}`;
    const cycleLower = activeCycle.toLowerCase();

    const epfTotal = enrichedPayrollRows.reduce(
      (s, r) => s + r.epfEmployee + r.epfEmployer + r.edliAndAdmin,
      0
    );
    const esicTotal = enrichedPayrollRows.reduce((s, r) => s + r.esicEmployee + r.esicEmployer, 0);
    const ptTotal = enrichedPayrollRows.reduce((s, r) => s + r.professionalTax, 0);
    const tdsTotal = enrichedPayrollRows.reduce((s, r) => s + r.tdsEstimated, 0);
    const lwfTotal = Math.round(
      enrichedPayrollRows.reduce((s, r) => s + r.lwfEmployee + r.lwfEmployer, 0)
    );

    const activeStates = Array.from(new Set(enrichedPayrollRows.map((r) => r.state))).slice(0, 5);
    const stateLabel = activeStates.length > 0 ? activeStates.join(' / ') : 'Multi-State';

    const templates: { matchKey: string; item: ComplianceFiling }[] = [
      {
        matchKey: 'epf',
        item: {
          id: `cmp-auto-epf-${year}-${monthIndex}`,
          act: `EPF ECR v2.0 (24% + 1% Admin/EDLI) — ${activeCycle}`,
          jurisdiction: 'Pan-India EPFO',
          dueDate: `${dueYm}-15`,
          amount: Math.round(epfTotal),
          status: 'Pending',
          challanRef: 'PENDING',
        },
      },
      {
        matchKey: 'esic',
        item: {
          id: `cmp-auto-esic-${year}-${monthIndex}`,
          act: `ESIC Monthly Contribution (4%) — ${activeCycle}`,
          jurisdiction: 'Pan-India ESIC',
          dueDate: `${dueYm}-15`,
          amount: Math.round(esicTotal),
          status: 'Pending',
          challanRef: 'PENDING',
        },
      },
      {
        matchKey: 'professional tax',
        item: {
          id: `cmp-auto-pt-${year}-${monthIndex}`,
          act: `Professional Tax (Multi-State PT) — ${activeCycle}`,
          jurisdiction: stateLabel,
          dueDate: `${dueYm}-25`,
          amount: Math.round(ptTotal),
          status: 'Pending',
          challanRef: 'PENDING',
        },
      },
      {
        matchKey: 'tds',
        item: {
          id: `cmp-auto-tds-${year}-${monthIndex}`,
          act: `TDS 24Q Salary Challan (ITNS 281) — ${activeCycle}`,
          jurisdiction: 'CBDT Income Tax',
          dueDate: `${dueYm}-07`,
          amount: Math.round(tdsTotal),
          status: 'Pending',
          challanRef: 'PENDING',
        },
      },
      {
        matchKey: 'lwf',
        item: {
          id: `cmp-auto-lwf-${year}-${monthIndex}`,
          act: `Labour Welfare Fund (LWF) — ${activeCycle}`,
          jurisdiction: stateLabel,
          dueDate: `${dueYm}-28`,
          amount: lwfTotal,
          status: 'Pending',
          challanRef: 'PENDING',
        },
      },
    ];

    const missing: ComplianceFiling[] = [];
    templates.forEach(({ matchKey, item }) => {
      if (item.amount <= 0 && matchKey === 'lwf') return;
      const alreadyExists = compliance.some(
        (c) =>
          c.act.toLowerCase().includes(cycleLower) && c.act.toLowerCase().includes(matchKey)
      );
      if (!alreadyExists) missing.push(item);
    });

    if (missing.length > 0) {
      setCompliance((prev) => [...missing, ...prev]);
      logAudit(
        activeUser.fullName,
        `Auto-generated ${missing.length} statutory challan placeholder(s) for ${activeCycle}`
      );
      if (!silent) {
        toast(
          'Cycle Challans Synced',
          `Created ${missing.length} statutory filing row(s) for ${activeCycle} in Compliance Hub.`
        );
      }
    } else if (!silent) {
      toast('Challans Already Synced', `All statutory challan rows for ${activeCycle} already exist.`);
    }
    return missing.length;
  };

  // Filtered Payroll Rows (Client + Batch + Search)
  const scopedPayroll = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedPayrollRows.filter((r) => {
      const asc = resolvedMap.get(r.associateId);
      if (clientFilter !== 'ALL' && asc?.clientId !== clientFilter) return false;
      if (batchViewFilter === 'supplementary' && !r.supplementaryBatch) return false;
      if (batchViewFilter === 'regular' && r.supplementaryBatch) return false;
      if (!q) return true;
      return `${r.fullName} ${r.empCode} ${r.clientName} ${r.state}`.toLowerCase().includes(q);
    });
  }, [enrichedPayrollRows, resolvedMap, clientFilter, batchViewFilter, search]);

  const scopedResolvedAssociates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return resolvedAssociates.filter((a) => {
      if (clientFilter !== 'ALL' && a.clientId !== clientFilter) return false;
      if (batchViewFilter === 'supplementary' && !a.supplementaryBatch) return false;
      if (batchViewFilter === 'regular' && a.supplementaryBatch) return false;
      if (!q) return true;
      return `${a.fullName} ${a.empCode} ${a.clientName} ${a.state} ${a.clientManager}`
        .toLowerCase()
        .includes(q);
    });
  }, [resolvedAssociates, clientFilter, batchViewFilter, search]);

  // Pagination for Register & Attendance
  const totalPages = Math.max(1, Math.ceil(scopedPayroll.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedPayroll = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return scopedPayroll.slice(start, start + pageSize);
  }, [scopedPayroll, safePage, pageSize]);

  const pagedAssociates = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return scopedResolvedAssociates.slice(start, start + pageSize);
  }, [scopedResolvedAssociates, safePage, pageSize]);

  const scopeExceptions = useMemo(
    () => getExceptionsForScope(clientFilter),
    [getExceptionsForScope, clientFilter]
  );

  const heldCount = scopedPayroll.filter((r) => r.salaryHold).length;
  const suppCount = enrichedPayrollRows.filter((r) => r.supplementaryBatch).length;

  const totals = scopedPayroll.reduce(
    (acc, r) => ({
      gross: acc.gross + r.earnedGross,
      net: acc.net + (r.salaryHold ? 0 : r.netTakeHome),
      heldNet: acc.heldNet + (r.salaryHold ? r.netTakeHome : 0),
      reimbPayout: acc.reimbPayout + r.reimbursementPayout,
      varIncentive: acc.varIncentive + r.variableIncentive,
      insurance: acc.insurance + r.insuranceCost,
      lwfTotal: acc.lwfTotal + r.lwfEmployee + r.lwfEmployer,
      advancesEmi: acc.advancesEmi + r.advanceRecovery,
      provisions: acc.provisions + r.bonusProvision + r.gratuityProvision,
      ctc: acc.ctc + r.totalEmployerCTC,
      bill: acc.bill + r.billAmount,
      margin: acc.margin + r.grossMarginAmount,
    }),
    {
      gross: 0,
      net: 0,
      heldNet: 0,
      reimbPayout: 0,
      varIncentive: 0,
      insurance: 0,
      lwfTotal: 0,
      advancesEmi: 0,
      provisions: 0,
      ctc: 0,
      bill: 0,
      margin: 0,
    }
  );
  const avgMarginPct = totals.bill > 0 ? Number(((totals.margin / totals.bill) * 100).toFixed(1)) : 0;

  const activeAdvancesList = advances.filter((a) => a.status === 'Active');
  const scopedAdvances = advances.filter((adv) => {
    if (clientFilter === 'ALL') return true;
    const cliName = clients.find((c) => c.id === clientFilter)?.name;
    return adv.clientName === cliName;
  });

  const openAdjustmentsModal = (asc: Associate): void => {
    setAdjForm({
      arrearsAmount: asc.arrearsAmount || 0,
      arrearsReason: asc.arrearsReason || 'Retroactive Hike / Backdated Joining Arrears',
      raiseDebitNote: false,
      variableIncentive: asc.variableIncentive || 0,
      variableIncentiveLabel: asc.variableIncentiveLabel || 'Monthly Performance Incentive',
      adhocRecovery: asc.adhocRecovery || 0,
      adhocRecoveryReason: asc.adhocRecoveryReason || '',
      supplementaryBatch: Boolean(asc.supplementaryBatch),
    });
    setAdjModalAscId(asc.id);
  };

  const openIssueAdvanceModal = (): void => {
    if (resolvedAssociates.length === 0) {
      toast(
        'No Confirmed Associates',
        'Confirm at least one Associate in Associate 360° before issuing Salary Advances or Imprests.',
        'warning'
      );
      return;
    }
    const validId = resolvedAssociates.some((a) => a.id === advForm.associateId)
      ? advForm.associateId
      : resolvedAssociates[0].id;
    setEditingAdvId(null);
    setAdvForm({
      associateId: validId,
      type: 'Salary Advance',
      issueDate: getTodayIso(),
      principalAmount: 10_000,
      monthlyEmi: 2_500,
      reason: 'Mid-month Salary Advance',
    });
    setAdvModalOpen(true);
  };

  const postAllCycleEmis = (): void => {
    const activeInScope = scopedAdvances.filter((a) => a.status === 'Active');
    if (activeInScope.length === 0) {
      toast('No Active Advances', 'There are no active EMIs pending to post.', 'warning');
      return;
    }
    activeInScope.forEach((a) => recordAdvanceEmi(a.id));
    logAudit(
      activeUser.fullName,
      `Manually posted ${activeInScope.length} Salary Advance / Imprest EMI recoveries for ${activeCycle}`
    );
    toast(
      `Posted ${activeInScope.length} Cycle EMIs`,
      `Updated recovered balances for all active advances in ${activeCycle}.`
    );
  };

  const triggerExport = (res: ReturnType<typeof buildEpfoEcrV2>, label: string): void => {
    downloadFile(res.filename, res.content, res.mimeType);
    logAudit(activeUser.fullName, `Exported ${label} (${res.filename}, ${res.rowCount} rows)`);
    if (res.warnings.length > 0) {
      toast(`${label} Exported (${res.warnings.length} Warnings)`, res.warnings[0], 'warning');
    } else {
      toast(`${label} Exported`, `${res.rowCount} validated rows saved (${res.filename}).`);
    }
  };

  const exportNeftBatch = (batch: 'all' | 'regular' | 'supplementary'): void => {
    const res = buildBankNeftCsv(scopedPayroll, resolvedAssociates, activeCycle, batch);
    if (res.rowCount === 0) {
      toast(
        'No Payable Rows',
        `No released payable associates found for ${batch === 'supplementary' ? 'Batch 2 (Supplementary)' : 'this scope'}.`,
        'warning'
      );
      return;
    }
    downloadFile(res.filename, res.content, res.mimeType);
    logAudit(activeUser.fullName, `Exported Bank NEFT CSV (${batch} batch: ${res.rowCount} payouts, ${res.filename})`);
    if (res.warnings.length > 0) {
      toast(
        `Bank NEFT Exported (${res.warnings.length} Bank Warning(s))`,
        res.warnings[0],
        'warning'
      );
    } else {
      toast(
        'Bank NEFT Exported',
        `${res.rowCount} payout(s) exported (${res.skippedHoldCount} held excluded).`
      );
    }
  };

  const flagExceptionItem = (item: PayrollExceptionItem): void => {
    raiseFlag({
      channel: 'Internal Flag',
      category:
        item.code === 'MISSING_BANK' || item.code === 'MISSING_UAN'
          ? 'Missing Bank A/C or UAN Before Payroll'
          : 'Client Timesheet Discrepancy',
      priority: item.severity === 'blocker' ? 'Urgent' : 'High',
      title: `Payroll ${item.severity === 'blocker' ? 'Blocker' : 'Warning'}: ${item.fullName} (${item.empCode})`,
      description: `${item.message} [Cycle: ${activeCycle}]`,
      assignedToRole: item.code === 'PENDING_TIMESHEET' ? 'HR Ops' : 'Compliance Officer',
      linkedModule: 'payroll',
      linkedEntityRef: item.empCode,
      linkedEntityName: item.fullName,
      clientName: item.clientName,
    });
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  const renderPaginationBar = (totalCount: number) => (
    <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t text-xs ${bdr}`}>
      <div className={muted}>
        Showing{' '}
        <strong className="font-mono">
          {totalCount === 0 ? 0 : (safePage - 1) * pageSize + 1}–
          {Math.min(safePage * pageSize, totalCount)}
        </strong>{' '}
        of <strong className="font-mono">{totalCount}</strong> associate{totalCount === 1 ? '' : 's'}
      </div>
      <div className="flex items-center gap-2">
        <select
          value={pageSize}
          onChange={(e) => {
            setPageSize(Number(e.target.value));
            setPage(1);
          }}
          className={`rounded-lg border px-2 py-1 text-xs ${inp}`}
        >
          <option value={25}>25 / page</option>
          <option value={50}>50 / page</option>
          <option value={100}>100 / page</option>
        </select>
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          className={`rounded-lg border p-1.5 ${safePage <= 1 ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'} ${bdr}`}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <span className="font-mono font-bold">
          {safePage} / {totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          className={`rounded-lg border p-1.5 ${safePage >= totalPages ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'} ${bdr}`}
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  const advisorPayoutPreviews = useMemo(() => {
    const seen = new Set<string>();
    return advisors
      .filter((a) => {
        if (a.status === 'Exited') return false;
        const key = (a.empCode || a.id).trim().toUpperCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((a) => computeConsultantPayout(a, activeCycle));
  }, [advisors, activeCycle]);

  const renderUnifiedScopeBar = () => (
    <div
      className={`inline-flex flex-wrap items-center gap-1 rounded-2xl border p-1 mb-2 ${
        dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
      }`}
    >
      {(
        [
          ['associates', `External Associates (${enrichedPayrollRows.length})`],
          ['coreTeam', 'Core Team Payroll (Internal)'],
          ['advisors', `Advisor Retainers 194J (${advisorPayoutPreviews.length})`],
        ] as const
      ).map(([k, lbl]) => (
        <button
          key={k}
          type="button"
          onClick={() => setPayoutScope(k)}
          className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
            payoutScope === k
              ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow'
              : `${muted} hover:text-indigo-400`
          }`}
        >
          {lbl}
        </button>
      ))}
    </div>
  );

  if (payoutScope === 'coreTeam') {
    return (
      <CoreTeamPayrollPanel
        dark={dark}
        canApprove={isCoreTeamApprover(activeUser)}
        headerSlot={renderUnifiedScopeBar()}
      />
    );
  }

  if (payoutScope === 'advisors') {
    const canApproveAdv = canApproveEntity(activeUser, 'advisor');
    const isSa = activeUser.role === 'Super Admin';
    const totRet = advisorPayoutPreviews.reduce((s, p) => s + p.retainerFee, 0);
    const totTds = advisorPayoutPreviews.reduce((s, p) => s + p.tds194jAmount, 0);
    const totNet = advisorPayoutPreviews.reduce((s, p) => s + p.netPayable, 0);

    // Detect duplicate non-Rejected invoices for the same advisor in activeCycle
    const cycleNonRej = advisorInvoices.filter((i) => i.cycle === activeCycle && i.status !== 'Rejected');
    const seenAdv = new Set<string>();
    const dupInvIds = new Set<string>();
    const statusRank = { Paid: 3, Approved: 2, Submitted: 1, Rejected: 0 } as const;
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
          {renderUnifiedScopeBar()}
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
                    toast(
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
                  toast('Advisor Payout CSV Exported', `${advisorPayoutPreviews.length} advisor row(s) downloaded.`);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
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
                  <tr><td colSpan={6} className={`px-4 py-8 text-center font-sans ${muted}`}>No active advisors registered yet. Add consultants under Workforce &amp; Clients → Advisors.</td></tr>
                ) : (
                  advisorPayoutPreviews.map((p) => {
                    const invs = advisorInvoices.filter((i) => i.advisorId === p.associateId && i.cycle === activeCycle && !dupInvIds.has(i.id));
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
                                        toast('Advisor Invoice Approved', `${inv.invoiceNo} approved.`);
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
                                        toast('Advisor Invoice Paid', `${inv.invoiceNo} marked Paid.`);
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
                                        toast('Invoice Removed', `Removed ${inv.invoiceNo}.`, 'warning');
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
  }

  return (
    <>
      {/* Clean Page Header — Scope Toggle Right-Aligned */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Statutory Payroll Engine</h1>
          <PageInfoPopover
            dark={dark}
            summary={`${activeCycle} (${getFinancialYearLabel(activeCycle)} • ${getCycleHint(activeCycle)})`}
            items={[
              'Pre-Payroll Exception Gate catches missing Bank A/C, UAN, Minimum Wage & HRA issues before lock',
              'Enterprise Client Lock Manager scales to 2,500+ clients with searchable bulk Verify / Lock / Unlock',
              'Batch 2 (Supplementary) handles late timesheets, released holds & bounced Bank NEFT retries',
              'Locking a cycle automatically generates monthly EPF, ESIC, PT, TDS 24Q & LWF challan rows in Compliance Hub',
            ]}
          />
        </div>
        {renderUnifiedScopeBar()}
      </div>

      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setGateModal({ open: true, targetClientId: clientFilter, allowOverride: false })
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
              scopeExceptions.blockers.length > 0
                ? 'border-rose-500/50 bg-rose-500/10 text-rose-300'
                : scopeExceptions.warnings.length > 0
                ? 'border-amber-500/50 bg-amber-500/10 text-amber-300'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Exception Gate ({scopeExceptions.blockers.length}B / {scopeExceptions.warnings.length}W)
          </button>
          <ActionMenu
            label="Payroll Tools"
            icon={<SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400" />}
            dark={dark}
            items={[
              {
                label: 'Bulk Dispatch (Payslips)',
                subtitle: 'Email / WhatsApp payslip dispatch for current cycle',
                icon: <Printer className="w-3.5 h-3.5 text-indigo-400" />,
                onClick: () => setDispatchModalOpen(true),
              },
              {
                label: 'JV & Client P&L',
                subtitle: 'Accounting Journal Voucher & margin breakdown',
                icon: <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => setJvModalOpen(true),
              },
              {
                label: 'Retro Arrears & VDA',
                subtitle: 'Backdated wage revisions & VDA arrears calculator',
                icon: <Layers className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () => setArrearsModalOpen(true),
              },
              {
                label: 'Bulk Arrears Provision',
                subtitle: 'Flat / % or Excel paste arrears for multiple associates',
                icon: <Upload className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => {
                  if (isCycleLocked && activeUser.role !== 'Super Admin') {
                    toast('Cycle Locked', `${activeCycle} payroll is locked. Only Super Admin can apply bulk arrears.`, 'warning');
                    return;
                  }
                  setBulkArrearsOpen(true);
                },
              },
              {
                label: 'Split-Cycle Calculator',
                subtitle: 'Mid-month proration & split-cycle wage simulator',
                icon: <SlidersHorizontal className="w-3.5 h-3.5 text-violet-400" />,
                onClick: () => setSplitCycleOpen(true),
              },
            ]}
          />

          <ActionMenu
            label="Statutory & NEFT Exports"
            icon={<Download className="w-3.5 h-3.5 text-cyan-400" />}
            dark={dark}
            items={[
              {
                label: 'Bank NEFT — Batch 1 Regular (.csv)',
                subtitle: 'Full Bank A/C + With-Payroll Reimbursements',
                icon: <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => exportNeftBatch('regular'),
              },
              {
                label: `Bank NEFT — Batch 2 Supplementary (${suppCount})`,
                subtitle: 'Late-approved timesheets & released BGV holds',
                icon: <Layers className="w-3.5 h-3.5 text-indigo-400" />,
                onClick: () => exportNeftBatch('supplementary'),
              },
              {
                label: 'EPFO ECR v2.0 (.txt)',
                subtitle: 'Strict 11-column #~# Unified Portal upload',
                icon: <Download className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () =>
                  triggerExport(buildEpfoEcrV2(scopedPayroll, resolvedAssociates, activeCycle), 'EPFO ECR v2.0'),
              },
              {
                label: 'ESIC 6-Column Return (.csv)',
                subtitle: 'Monthly IP contribution & zero-day codes',
                icon: <Download className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () =>
                  triggerExport(
                    buildEsicPortalCsv(scopedPayroll, resolvedAssociates, activeCycle, fnfLwdMap),
                    'ESIC 6-Col'
                  ),
              },
              {
                label: 'State Professional Tax (.csv)',
                subtitle: 'Pan-India PT & MH PTRC Form IIIB register',
                icon: <Download className="w-3.5 h-3.5 text-amber-400" />,
                onClick: () =>
                  triggerExport(buildStatePtCsv(scopedPayroll, resolvedAssociates, activeCycle), 'State PT'),
              },
              {
                label: 'TRACES TDS Form 24Q (.csv)',
                subtitle: 'Section 192 / 115BAC monthly deduction sheet',
                icon: <Download className="w-3.5 h-3.5 text-fuchsia-400" />,
                onClick: () =>
                  triggerExport(buildTds24QCsv(scopedPayroll, resolvedAssociates, activeCycle), 'TDS 24Q'),
              },
            ]}
          />

          <button
            type="button"
            onClick={() => exportNeftBatch('all')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer ml-auto"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Bank NEFT (.csv)
          </button>
      </div>

      {/* CLIENT-WISE MAKER–CHECKER GOVERNANCE BAR */}
      <div className={`rounded-2xl border p-3.5 space-y-2.5 text-xs ${card}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0" />
            <span className="font-extrabold">
              {selectedClientObj
                ? `Client Lock — ${selectedClientObj.name} (${activeCycle}):`
                : `Global Cycle Control (${activeCycle}):`}
            </span>
            {(['Draft', 'Verified', 'Locked'] as const).map((st) => (
              <span
                key={st}
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  activeScopeStatus === st
                    ? st === 'Locked'
                      ? 'bg-emerald-600 text-white'
                      : st === 'Verified'
                      ? 'bg-cyan-600 text-white'
                      : 'bg-amber-600 text-white'
                    : `${muted} border ${bdr}`
                }`}
              >
                {st}
              </span>
            ))}
            <button
              type="button"
              onClick={() => setShowAuditLog((v) => !v)}
              className="text-indigo-400 hover:underline font-semibold cursor-pointer ml-1"
            >
              {showAuditLog ? 'Hide Audit Log' : `Audit Log (${auditLogs.length})`}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedClientObj ? (
              <>
                {activeScopeStatus === 'Draft' && (
                  <button
                    type="button"
                    onClick={() => setClientCycleStatus(selectedClientObj.id, 'Verified')}
                    className="rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                  >
                    Mark Client Verified
                  </button>
                )}
                {activeScopeStatus !== 'Locked' ? (
                  <button
                    type="button"
                    disabled={!effectivePermissions.canLockPayroll}
                    onClick={() =>
                      setGateModal({
                        open: true,
                        targetClientId: selectedClientObj.id,
                        allowOverride: false,
                      })
                    }
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-bold text-white ${
                      effectivePermissions.canLockPayroll
                        ? 'bg-emerald-600 hover:bg-emerald-500 cursor-pointer'
                        : 'bg-slate-700 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" /> Lock {selectedClientObj.name.split(' ')[0]}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!isSuperAdmin || isCycleLocked}
                    title={
                      !isSuperAdmin
                        ? 'Only Super Admin can unlock a locked payroll'
                        : isCycleLocked
                        ? 'Unlock Global Cycle first (Super Admin)'
                        : 'Super Admin: Reopen this client payroll in Draft mode'
                    }
                    onClick={() => {
                      if (!isSuperAdmin) return;
                      setClientCycleStatus(selectedClientObj.id, 'Draft');
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-bold text-white ${
                      !isSuperAdmin || isCycleLocked
                        ? 'bg-slate-700 opacity-50 cursor-not-allowed'
                        : 'bg-amber-600 hover:bg-amber-500 cursor-pointer'
                    }`}
                  >
                    <Unlock className="w-3.5 h-3.5" /> {isSuperAdmin ? 'Unlock Client' : 'Locked (Super Admin Only)'}
                  </button>
                )}
              </>
            ) : (
              <>
                {currentCycleStatus === 'Draft' && (
                  <button
                    type="button"
                    onClick={() => {
                      setCycleStatusMap((m) => ({ ...m, [activeCycle]: 'Verified' }));
                      logAudit(activeUser.fullName, `Verified global ${activeCycle} register`);
                      toast('Cycle Verified', `${activeCycle} moved to Verified.`);
                    }}
                    className="rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                  >
                    Verify All
                  </button>
                )}
                {currentCycleStatus !== 'Locked' ? (
                  <button
                    type="button"
                    disabled={!effectivePermissions.canLockPayroll}
                    onClick={() =>
                      setGateModal({ open: true, targetClientId: 'ALL', allowOverride: false })
                    }
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-bold text-white ${
                      effectivePermissions.canLockPayroll
                        ? 'bg-emerald-600 hover:bg-emerald-500 cursor-pointer'
                        : 'bg-slate-700 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" /> Lock Full Cycle
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!isSuperAdmin}
                    title={
                      isSuperAdmin
                        ? 'Super Admin: Reopen locked payroll cycle in Draft mode'
                        : 'Payroll Locked — Only Super Admin can unlock or edit locked payroll details'
                    }
                    onClick={() => {
                      if (!isSuperAdmin) {
                        toast('Super Admin Only', 'Only Super Admin can unlock a locked payroll cycle.', 'warning');
                        return;
                      }
                      setCycleStatusMap((m) => ({ ...m, [activeCycle]: 'Draft' }));
                      logAudit(activeUser.fullName, `Super Admin unlocked global ${activeCycle} cycle`);
                      toast('Cycle Unlocked (Last Resort)', `${activeCycle} reopened in Draft. Prefer Bulk Arrears in next cycle for post-lock corrections.`, 'warning');
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-bold text-white ${
                      isSuperAdmin
                        ? 'bg-amber-600 hover:bg-amber-500 cursor-pointer'
                        : 'bg-slate-700 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <Unlock className="w-3.5 h-3.5" /> {isSuperAdmin ? 'Unlock Cycle' : 'Locked (Super Admin Only)'}
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => setPublishCtrlOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/45 bg-rose-500/15 hover:bg-rose-500/25 px-3 py-1.5 text-[11px] font-bold text-rose-200 cursor-pointer"
              title="Strict Payslip Publishing Control (Auto on Lock vs Manual Publish with hard confirmation)"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
              Payslip Publish ({publishState.mode === 'auto_on_lock' ? 'Auto on Lock' : 'Manual'})
            </button>
          </div>
        </div>

        {/* Enterprise-Scale Client Lock Summary Bar (scales cleanly to 2,500+ clients) */}
        {clients.length > 0 && (
          <div className={`flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t ${bdr}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-[10px] font-bold uppercase ${muted}`}>Client Locks:</span>
              <span className="rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-400">
                Locked {clientLockSummary.locked}/{clientLockSummary.total}
              </span>
              {clientLockSummary.verified > 0 && (
                <span className="rounded-md bg-cyan-500/15 border border-cyan-500/30 px-2 py-0.5 font-mono text-[11px] font-bold text-cyan-300">
                  Verified {clientLockSummary.verified}
                </span>
              )}
              {clientLockSummary.draft > 0 && (
                <span className="rounded-md bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-300">
                  Draft {clientLockSummary.draft}
                </span>
              )}
              <select
                aria-label="Filter Payroll by Client"
                value={clientFilter}
                onChange={(e) => {
                  setClientFilter(e.target.value);
                  setPage(1);
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold outline-none max-w-[220px] ${inp}`}
              >
                <option value="ALL">Scope: All Clients ({clients.length})</option>
                {clients.map((cli) => (
                  <option key={cli.id} value={cli.id}>
                    {cli.name} ({getClientCycleStatus(cli.id)})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => syncCycleComplianceChallans(false)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr} hover:border-cyan-500 text-cyan-400`}
                title={`Auto-create or verify monthly EPF, ESIC, PT, TDS & LWF challan rows for ${activeCycle}`}
              >
                <ShieldCheck className="w-3.5 h-3.5" /> Sync Challans
              </button>
              <button
                type="button"
                onClick={() => {
                  setLockMgrPage(1);
                  setLockMgrSelectedIds([]);
                  setLockMgrOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" /> Manage Client Locks ({clients.length})
              </button>
            </div>
          </div>
        )}
      </div>

      {showAuditLog && (
        <div className={`rounded-2xl border p-4 space-y-1.5 text-xs ${card}`}>
          <div className="font-extrabold text-indigo-400">Payroll Governance Audit Trail</div>
          {auditLogs.slice(0, 12).map((l) => (
            <div key={l.id} className="flex flex-wrap justify-between gap-2 font-mono text-[11px]">
              <span>
                [{l.timestamp}] <strong>{l.actor}</strong> — <span className="font-sans">{l.action}</span>
              </span>
              <span className={muted}>{l.cycle}</span>
            </div>
          ))}
        </div>
      )}

      {/* 1-Click Undo Receipt Banner (Salary Hold / Release) */}
      {holdUndoReceipt && (
        <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-indigo-300">
            {holdUndoReceipt.actionLabel} ({holdUndoReceipt.updatedCount} updated)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                executeHoldUndo((snap) => {
                  patchCycleOverride(snap.ascId, {
                    salaryHold: snap.prevHold,
                    salaryHoldReason: snap.prevReason,
                  });
                  toast('Action Undone', 'Restored previous salary hold status.');
                });
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1 text-[11px] font-bold text-white cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> Undo
            </button>
            <button
              type="button"
              onClick={dismissHoldUndo}
              className={`rounded-lg border px-2 py-1 text-[11px] font-bold cursor-pointer ${bdr} ${muted}`}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <KpiCard
          label="Total Earned Gross"
          value={inr(totals.gross)}
          sub={
            totals.varIncentive > 0
              ? `Incl. +${inr(totals.varIncentive)} Variable Pay`
              : `${scopedPayroll.length} associates`
          }
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Net NEFT Payable"
          value={inr(totals.net)}
          sub={
            totals.reimbPayout > 0
              ? `Incl. +${inr(totals.reimbPayout)} Reimb`
              : heldCount > 0
              ? `${heldCount} Held (${inr(totals.heldNet)})`
              : 'All released'
          }
          accent="text-emerald-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label={`LWF & Provisions (${cycleMeta.monthShort})`}
          value={`₹${totals.lwfTotal.toFixed(totals.lwfTotal % 1 === 0 ? 0 : 2)}`}
          sub={`Ins ${inr(totals.insurance)} • Prv ${inr(totals.provisions)}`}
          accent="text-fuchsia-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Total Employer CTC"
          value={inr(totals.ctc)}
          sub={totals.advancesEmi > 0 ? `Adv EMI: -${inr(totals.advancesEmi)}` : 'Incl. ER EPF/ESIC/Ins'}
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Client Billing & Margin"
          value={`${inr(totals.bill)}`}
          sub={`${avgMarginPct}% margin (${inr(totals.margin)})`}
          accent="text-indigo-400"
          cardCls={card}
          mutedCls={muted}
        />
      </div>

      {/* Sub-Tabs + Search + Batch Filter (overflow-safe layout) */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            className={`flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar items-center gap-1 rounded-2xl border p-1 max-w-full ${
              dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            {(
              [
                ['register', 'Statutory Register'],
                ['timesheets', 'Attendance & Billable Days'],
                ['daily', pendingRegCount > 0 ? `Daily Grid (${pendingRegCount})` : 'Daily Grid'],
                ['leaves', 'Leave Tracker'],
                ['formxx', 'Earned Leave Register (Form XX)'],
                ['tax', 'Tax & YTD'],
                ['advances', `Advances (${activeAdvancesList.length})`],
                ['variance', 'MoM Variance'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setTab(k);
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  tab === k ? 'bg-indigo-600 text-white shadow-sm' : `${muted} hover:text-indigo-400`
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {tab !== 'daily' && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="relative w-48 sm:w-56">
                <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search Name / ID / State..."
                  className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs outline-none ${inp}`}
                />
              </div>
              <select
                value={batchViewFilter}
                onChange={(e) => {
                  setBatchViewFilter(e.target.value as 'all' | 'regular' | 'supplementary');
                  setPage(1);
                }}
                className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold outline-none shrink-0 ${inp}`}
              >
                <option value="all">All Batches</option>
                <option value="regular">Batch 1 (Regular)</option>
                <option value="supplementary">Batch 2 Supp ({suppCount})</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {/* ====================================================================
          TAB 1: STATUTORY REGISTER (PAGINATED + ENRICHED REIMB / VAR / BATCH 2)
         ==================================================================== */}
      {tab === 'register' && (
        <div className={`rounded-2xl border overflow-hidden ${card}`}>
               {selectedRowIds.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-500/40 bg-indigo-600/10 px-4 py-2.5 text-xs">
                    <span className="font-extrabold text-blue-400">
                      {selectedRowIds.length} associate row{selectedRowIds.length === 1 ? '' : 's'} selected for billing
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedRowIds([])}
                        className={`rounded-lg border px-2.5 py-1 font-bold cursor-pointer ${bdr}`}
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelInvModalOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-1.5 font-bold text-white shadow cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" /> Raise Draft Invoice + NetPay Sheet ({selectedRowIds.length})
                      </button>
                    </div>
                  </div>
                )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="pl-4 py-3.5 w-8">
                    <input
                      type="checkbox"
                      checked={
                        pagedPayroll.length > 0 &&
                        pagedPayroll.every((r) => selectedRowIds.includes(r.associateId))
                      }
                      onChange={(e) =>
                        setSelectedRowIds(
                          e.target.checked ? pagedPayroll.map((r) => r.associateId) : []
                        )
                      }
                    />
                  </th>
                  <th className="px-4 py-3.5">Associate &amp; Guardrails</th>
                  <th className="px-3 py-3.5">Pay / Bill Days</th>
                  <th className="px-3 py-3.5 text-right">Earned Gross</th>
                  <th className="px-3 py-3.5 text-right">EPF / ESIC</th>
                  <th className="px-3 py-3.5 text-right">PT + TDS + Rec</th>
                  <th className="px-3 py-3.5 text-right">Reimb / LWF</th>
                  <th className="px-3 py-3.5 text-right">Net NEFT Pay</th>
                  <th className="px-3 py-3.5 text-right">Bill / Margin</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'} font-mono`}>
                {pagedPayroll.length === 0 ? (
                  <tr>
                    <td colSpan={10} className={`px-4 py-10 text-center font-sans ${muted}`}>
                      No confirmed associates match the selected scope &amp; filters.
                    </td>
                  </tr>
                ) : (
                  pagedPayroll.map((r) => {
                    const asc = resolvedMap.get(r.associateId);
                    const rowLocked = !canEditRow(r.associateId);
                    const daysSplit = r.billableDays !== r.payableDays;
                    return (
                      <tr
                        key={r.associateId}
                        className={`hover:bg-indigo-500/5 ${r.salaryHold ? 'bg-rose-500/5' : ''}`}
                      >
                        <td className="pl-4 py-3.5">
                          <input
                            type="checkbox"
                            checked={selectedRowIds.includes(r.associateId)}
                            onChange={(e) =>
                              setSelectedRowIds((p) =>
                                e.target.checked
                                  ? [...p, r.associateId]
                                  : p.filter((x) => x !== r.associateId)
                              )
                            }
                          />
                        </td>
                        <td className="px-4 py-3.5 font-sans">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold leading-snug">{r.fullName}</span>
                            {r.supplementaryBatch && (
                              <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[9px] font-bold text-indigo-300">
                                BATCH 2
                              </span>
                            )}
                            {rowLocked && (
                              <span title="Client Payroll Locked">
                                <Lock className="w-3 h-3 text-emerald-400" />
                              </span>
                            )}
                          </div>
                          <div className={`text-[11px] mt-0.5 ${muted}`}>
                            <span className="font-mono">{r.empCode}</span> • {r.clientName} ({r.state})
                          </div>
                          {(r.salaryHold ||
                            r.esicLocked ||
                            r.belowMinWage ||
                            r.below50PctBasic ||
                            r.belowMandatoryHra ||
                            r.payableDays === 0) && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {r.payableDays === 0 && (
                                <span className="rounded px-1.5 py-0.5 text-[9px] font-bold bg-slate-500/20 text-slate-300">
                                  Inactive
                                </span>
                              )}
                              {r.salaryHold && (
                                <span
                                  className="rounded px-1.5 py-0.5 text-[9px] font-bold bg-rose-500/20 text-rose-400"
                                  title={asc?.salaryHoldReason}
                                >
                                  HELD
                                </span>
                              )}
                              {r.esicLocked && (
                                <span className="rounded px-1.5 py-0.5 text-[9px] font-bold bg-cyan-500/15 text-cyan-400">
                                  ESIC Lock
                                </span>
                              )}
                              {r.belowMinWage && (
                                <span className="rounded px-1.5 py-0.5 text-[9px] font-bold bg-rose-500/15 text-rose-400">
                                  Basic &lt; MW
                                </span>
                              )}
                              {r.belowMandatoryHra && (
                                <span className="rounded px-1.5 py-0.5 text-[9px] font-bold bg-amber-500/15 text-amber-300">
                                  HRA Low
                                </span>
                              )}
                              {r.below50PctBasic && (
                                <span className="rounded px-1.5 py-0.5 text-[9px] font-bold bg-amber-500/15 text-amber-400">
                                  &lt;51% CTC
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3.5">
                          <div className={r.payableDays < r.totalDays ? 'text-amber-400 font-bold' : 'text-emerald-400'}>
                            {r.payableDays}/{r.totalDays}d
                          </div>
                          {daysSplit && (
                            <div className="text-[10px] text-cyan-400 font-bold">
                              Bill: {r.billableDays}d
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <div className="font-bold">{inr(r.earnedGross)}</div>
                          {r.variableIncentive > 0 && (
                            <div className="text-[10px] text-emerald-400">+{inr(r.variableIncentive)} Var</div>
                          )}
                          {r.arrearsAmount > 0 && (
                            <div className="text-[10px] text-cyan-400">+{inr(r.arrearsAmount)} Arr</div>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <div>
                            {inr(r.epfEmployee)} / {r.esicEmployee > 0 ? inr(r.esicEmployee) : '—'}
                          </div>
                          <div className={`text-[10px] ${muted}`}>PF {inr(r.pfWage)}</div>
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <div>
                            {inr(r.professionalTax + r.tdsEstimated + r.advanceRecovery + r.adhocRecovery)}
                          </div>
                          <div className={`text-[10px] ${muted}`}>
                            PT {inr(r.professionalTax)} • TDS {inr(r.tdsEstimated)}
                          </div>
                          {(r.advanceRecovery > 0 || r.adhocRecovery > 0) && (
                            <div className="text-[10px] text-amber-400 font-bold">
                              {r.advanceRecovery > 0 ? `EMI -${inr(r.advanceRecovery)}` : ''}
                              {r.advanceRecovery > 0 && r.adhocRecovery > 0 ? ' • ' : ''}
                              {r.adhocRecovery > 0 ? `Rec -${inr(r.adhocRecovery)}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          {r.reimbursementPayout > 0 ? (
                            <div className="font-bold text-emerald-400">+{inr(r.reimbursementPayout)} Rmb</div>
                          ) : (
                            <div className={muted}>Rmb ₹0</div>
                          )}
                          <div className={`text-[10px] ${r.lwfEmployee > 0 ? 'text-cyan-400' : muted}`}>
                            LWF ₹{r.lwfEmployee}/₹{r.lwfEmployer}
                          </div>
                        </td>
                        <td
                          className={`px-3 py-3.5 text-right font-extrabold ${
                            r.salaryHold ? 'text-rose-400 line-through' : 'text-emerald-400'
                          }`}
                        >
                          {inr(r.netTakeHome)}
                        </td>
                        <td className="px-3 py-3.5 text-right text-indigo-400">
                          <div>{inr(r.billAmount)}</div>
                          <div className={`text-[10px] ${r.grossMarginAmount < 0 ? 'text-rose-400 font-bold' : muted}`}>
                            {r.grossMarginPercent}%
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right font-sans">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={rowLocked}
                              onClick={() => {
                                if (!asc) return;
                                if (asc.salaryHold) {
                                  recordHoldUndo({
                                    actionLabel: `Released salary hold for ${asc.fullName}`,
                                    updatedCount: 1,
                                    skippedCount: 0,
                                    undoSnapshot: {
                                      ascId: asc.id,
                                      prevHold: true,
                                      prevReason: asc.salaryHoldReason || 'Held',
                                    },
                                  });
                                  patchCycleOverride(asc.id, { salaryHold: false, salaryHoldReason: '' });
                                  logAudit(activeUser.fullName, `Released salary hold for ${asc.fullName}`);
                                  toast('Salary Released', `${asc.fullName} re-included in Bank NEFT.`);
                                } else {
                                  setHoldReasonInput('Pending Client Timesheet / BGV');
                                  setHoldModalAscId(asc.id);
                                }
                              }}
                              title={r.salaryHold ? 'Release Hold' : 'Hold Salary'}
                              className={`rounded-lg p-1.5 ${
                                rowLocked
                                  ? 'opacity-40 cursor-not-allowed border border-slate-700'
                                  : r.salaryHold
                                  ? 'bg-emerald-500/15 text-emerald-400 cursor-pointer'
                                  : 'bg-rose-500/15 text-rose-400 cursor-pointer'
                              }`}
                            >
                              {r.salaryHold ? (
                                <PlayCircle className="w-3.5 h-3.5" />
                              ) : (
                                <PauseCircle className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={rowLocked}
                              onClick={() => asc && openAdjustmentsModal(asc)}
                              title="Variable Pay, Arrears, Ad-Hoc Recovery & Batch 2"
                              className={`inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-bold ${
                                rowLocked
                                  ? 'opacity-40 cursor-not-allowed bg-slate-800 text-slate-500'
                                  : 'bg-cyan-500/15 text-cyan-400 hover:bg-cyan-500/25 cursor-pointer'
                              }`}
                            >
                              <SlidersHorizontal className="w-3 h-3" /> Adj
                            </button>
                            <button
                              type="button"
                              onClick={() => asc && setLineageAsc(asc)}
                              title="Trace End-to-End Lineage (Payroll → Statutory → Invoice → Bank UTR)"
                              className="inline-flex items-center gap-0.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 px-2 py-1 text-[10px] font-bold text-violet-400 cursor-pointer"
                            >
                              <GitCommitHorizontal className="w-3 h-3" /> Trace
                            </button>
                            <button
                              type="button"
                              onClick={() => setPayslipId(r.associateId)}
                              className="rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[11px] font-bold text-indigo-400 cursor-pointer"
                            >
                              Slip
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
          {renderPaginationBar(scopedPayroll.length)}
        </div>
      )}

      {/* ====================================================================
          TAB 2: ATTENDANCE & OT (PAYABLE DAYS ≠ BILLABLE DAYS + BATCH 2)
         ==================================================================== */}
      {tab === 'timesheets' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className={muted}>
              Separate <strong>Payable Days</strong> (Salary) &amp; <strong>Billable Days</strong> (Client T&amp;M Invoice) for{' '}
              <strong className="text-indigo-400">{activeCycle}</strong> ({cycleMeta.daysInMonth}d)
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!canEditGlobalCycle}
                onClick={() => {
                  const prefill = scopedResolvedAssociates
                    .map(
                      (a) =>
                        `${a.empCode},${a.payableDays},${a.billableDays ?? a.payableDays},${a.overtimeHours},${a.timesheetStatus}`
                    )
                    .join('\n');
                  setBulkAttCsv(prefill);
                  setBulkAttOpen(true);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold ${
                  !canEditGlobalCycle ? 'opacity-40 cursor-not-allowed border-slate-700' : `cursor-pointer ${bdr}`
                }`}
              >
                <Upload className="w-3.5 h-3.5 text-cyan-400" /> Bulk Attendance CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  const rows = scopedResolvedAssociates.map(
                    (a) =>
                      `${a.empCode},"${a.fullName}","${a.clientName}",${a.payableDays},${a.billableDays ?? a.payableDays},${a.totalDays},${a.totalDays - a.payableDays},${a.overtimeHours},${a.supplementaryBatch ? 'Batch2' : 'Batch1'},${a.timesheetStatus}`
                  );
                  downloadFile(
                    `Apxio_Attendance_${activeCycle.replace(' ', '_')}.csv`,
                    [
                      'EmpCode,AssociateName,Client,PayableDays,BillableDays,TotalDays,LOPDays,OvertimeHours,Batch,Status',
                      ...rows,
                    ].join('\n')
                  );
                  toast('Attendance Exported', `Downloaded ${activeCycle} attendance sheet.`);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" /> Export (.csv)
              </button>
            </div>
          </div>

          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="px-4 py-3.5">Associate</th>
                    <th className="px-3 py-3.5">Payable Days (Salary)</th>
                    <th className="px-3 py-3.5">Billable Days (Client)</th>
                    <th className="px-3 py-3.5">OT Hrs (2.0×)</th>
                    <th className="px-3 py-3.5">Batch 2</th>
                    <th className="px-3 py-3.5">Timesheet Status</th>
                    <th className="px-4 py-3.5 text-right">Net / Bill</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {pagedAssociates.map((a) => {
                    const rowLocked = !canEditRow(a.id);
                    const pr = enrichedPayrollMap.get(a.id);
                    const currentBillable = a.billableDays ?? a.payableDays;
                    return (
                      <tr key={a.id} className="hover:bg-indigo-500/5">
                        <td className="px-4 py-3.5">
                          <div className="font-bold flex items-center gap-1.5">
                            {a.fullName}
                            {rowLocked && <Lock className="w-3 h-3 text-emerald-400" />}
                          </div>
                          <div className={`text-[11px] ${muted}`}>
                            {a.empCode} • {a.clientName} • LOP {Math.max(0, a.totalDays - a.payableDays)}d
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          <NumberInput
                            min={0}
                            max={cycleMeta.daysInMonth}
                            disabled={rowLocked}
                            value={a.payableDays}
                            onValueChange={(__num) => {
                              const nextPay = Math.min(
                                cycleMeta.daysInMonth,
                                Math.max(0, __num || 0)
                              );
                              // Keep billable synced automatically unless already manually split
                              const wasSynced = currentBillable === a.payableDays;
                              patchCycleOverride(a.id, {
                                payableDays: nextPay,
                                ...(wasSynced ? { billableDays: nextPay } : {}),
                              });
                            }}
                            className={`w-16 rounded-lg border px-2 py-1 font-mono ${inp} ${rowLocked ? 'opacity-50' : ''}`}
                          />
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="flex items-center gap-1.5">
                            <NumberInput
                              min={0}
                              max={cycleMeta.daysInMonth}
                              disabled={rowLocked}
                              value={currentBillable}
                              onValueChange={(__num) =>
                                patchCycleOverride(a.id, {
                                  billableDays: Math.min(
                                    cycleMeta.daysInMonth,
                                    Math.max(0, __num || 0)
                                  ),
                                })
                              }
                              className={`w-16 rounded-lg border px-2 py-1 font-mono ${
                                currentBillable !== a.payableDays ? 'border-cyan-500 text-cyan-300 font-bold' : ''
                              } ${inp} ${rowLocked ? 'opacity-50' : ''}`}
                            />
                            {currentBillable !== a.payableDays && !rowLocked && (
                              <button
                                type="button"
                                onClick={() => patchCycleOverride(a.id, { billableDays: a.payableDays })}
                                className="text-[10px] text-cyan-400 underline cursor-pointer"
                                title="Reset Billable Days = Payable Days"
                              >
                                Sync
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          <NumberInput
                            min={0}
                            max={80}
                            disabled={rowLocked}
                            value={a.overtimeHours}
                            onValueChange={(__num) =>
                              patchCycleOverride(a.id, { overtimeHours: Math.max(0, __num || 0) })
                            }
                            className={`w-16 rounded-lg border px-2 py-1 font-mono ${inp} ${rowLocked ? 'opacity-50' : ''}`}
                          />
                        </td>
                        <td className="px-3 py-3.5">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={rowLocked}
                              checked={Boolean(a.supplementaryBatch)}
                              onChange={(e) =>
                                patchCycleOverride(a.id, { supplementaryBatch: e.target.checked })
                              }
                            />
                            <span className={a.supplementaryBatch ? 'text-indigo-400 font-bold' : muted}>
                              Supp
                            </span>
                          </label>
                        </td>
                        <td className="px-3 py-3.5">
                          <select
                            disabled={rowLocked}
                            value={a.timesheetStatus}
                            onChange={(e) =>
                              patchCycleOverride(a.id, {
                                timesheetStatus: e.target.value as Associate['timesheetStatus'],
                              })
                            }
                            className={`rounded-lg border px-2 py-1 ${inp} ${rowLocked ? 'opacity-50' : ''}`}
                          >
                            <option>Approved</option>
                            <option>Pending Client</option>
                            <option>Flagged</option>
                          </select>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono">
                          <div className="font-bold text-emerald-400">{inr(pr?.netTakeHome ?? 0)}</div>
                          <div className="text-[10px] text-indigo-400">Bill {inr(pr?.billAmount ?? 0)}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {renderPaginationBar(scopedResolvedAssociates.length)}
          </div>
        </div>
      )}

      {/* TAB 3: LEAVE TRACKER (SYNCED LIVE WITH ASSOCIATE ESS & CLIENT PORTAL) */}
      {tab === 'leaves' && (() => {
        const getLeave = (id: string): AssociateLeaveRecord =>
          leavesMap[id] ?? { clUsed: 0, slUsed: 0, elUsed: 0, pendingRequests: 0, lastLeaveDate: '—' };
        const patchLeave = (id: string, patch: Partial<AssociateLeaveRecord>): void => {
          if (!canEditRow(id)) {
            toast('Payroll Locked — Super Admin Only', 'Only Super Admin can edit leave usage in a locked cycle.', 'warning');
            return;
          }
          setLeavesMap((prev) => ({ ...prev, [id]: { ...getLeave(id), ...patch } }));
        };
        const q = search.trim().toLowerCase();
        const scopedLeaveApps = allLeaveRequests
          .filter((r) => {
            if (clientFilter !== 'ALL' && r.clientId !== clientFilter) return false;
            if (!q) return true;
            return `${r.associateName} ${r.empCode} ${r.clientName} ${r.leaveType} ${r.reason} ${r.customExplanation ?? ''}`
              .toLowerCase()
              .includes(q);
          })
          .sort((a, b) =>
            a.status === 'Pending' && b.status !== 'Pending'
              ? -1
              : b.appliedOn.localeCompare(a.appliedOn)
          );


        return (
          <div className="space-y-5">
            {/* LIVE SYNCED LEAVE APPLICATIONS ACROSS CLIENTS */}
            <div className={`rounded-2xl border overflow-hidden ${card}`}>
              <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                <div className="text-xs font-extrabold text-cyan-400">
                  Synced Leave Applications — Agency &amp; Client View ({scopedLeaveApps.filter((r) => r.status === 'Pending').length} Pending / {scopedLeaveApps.length} Total)
                </div>
                <span className={`text-[10px] ${muted}`}>
                  Synced live from Associate ESS &amp; Client Portal (CL, SL, EL, Comp-Off, Maternity, Paternity, LOP, Other Paid)
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-4 py-2.5">Associate &amp; Client</th>
                      <th className="px-3 py-2.5">Category &amp; Dates</th>
                      <th className="px-3 py-2.5">Days</th>
                      <th className="px-3 py-2.5">Reason / Explanation</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Governance</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                    {scopedLeaveApps.length === 0 ? (
                      <tr>
                        <td colSpan={6} className={`px-4 py-6 text-center ${muted}`}>
                          No leave applications recorded for the selected client/filter yet.
                        </td>
                      </tr>
                    ) : (
                      scopedLeaveApps.map((req) => {
                        const meta = getLeaveTypeMeta(req.leaveType);
                        return (
                          <tr key={req.id} className="hover:bg-indigo-500/5">
                            <td className="px-4 py-2.5">
                              <div className="font-bold">
                                {req.associateName}{' '}
                                <span className={`font-mono text-[10px] font-normal ${muted}`}>({req.empCode})</span>
                              </div>
                              <div className={`text-[10px] ${muted}`}>{req.clientName}</div>
                            </td>
                            <td className="px-3 py-2.5 font-mono">
                              <div className="flex flex-wrap items-center gap-1 mb-0.5">
                                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${meta.badgeCls}`}>
                                  {meta.shortTag}
                                </span>
                                {req.halfDay && (
                                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                                    HD
                                  </span>
                                )}
                                {req.leaveType === 'OTHER_PAID' && (
                                  <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-bold text-violet-300">
                                    Strict Client Approval
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px]">
                                {req.fromDate}
                                {req.toDate !== req.fromDate ? ` → ${req.toDate}` : ''}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 font-mono font-extrabold">{req.days}d</td>
                            <td className="px-3 py-2.5 max-w-xs">
                              <div>{req.reason}</div>
                              {req.customExplanation && (
                                <div className="text-[10px] text-violet-300 mt-0.5">
                                  Explanation: {req.customExplanation}
                                </div>
                              )}
                              {req.reviewRemark && (
                                <div className={`text-[10px] mt-0.5 ${muted}`}>
                                  Client ({req.reviewedBy || 'SPOC'}): {req.reviewRemark}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="inline-flex items-center gap-1">
                                <StatusPill status={req.status} />
                                {req.status === 'Approved' && <Lock className="w-3 h-3 text-emerald-400" />}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDailyAscId(req.associateId);
                                    setTab('daily');
                                  }}
                                  className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                                >
                                  Daily Grid
                                </button>
                                {req.status === 'Approved' && isSuperAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const quotaKey =
                                        req.leaveType === 'CL'
                                          ? 'clUsed'
                                          : req.leaveType === 'SL'
                                          ? 'slUsed'
                                          : req.leaveType === 'EL'
                                          ? 'elUsed'
                                          : null;
                                      if (quotaKey) {
                                        const cur = getLeave(req.associateId);
                                        patchLeave(req.associateId, {
                                          [quotaKey]: Math.max(0, Number((cur[quotaKey] - req.days).toFixed(1))),
                                        });
                                      }
                                      updateLeaveRequests((prev) =>
                                        prev.map((x) =>
                                          x.id === req.id
                                            ? {
                                                ...x,
                                                status: 'Pending',
                                                lockedByClientApproval: false,
                                                reviewRemark: `Reopened by Super Admin (${activeUser.fullName})`,
                                              }
                                            : x
                                        )
                                      );
                                      toast('Super Admin Override', `Reopened ${req.associateName}'s ${meta.shortTag} leave to Pending.`, 'warning');
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                                  >
                                    <Unlock className="w-3 h-3" /> Unlock
                                  </button>
                                )}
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

            {/* PER-ASSOCIATE QUOTA, COMP-OFF & STATUTORY LEAVE TRACKER */}
            <div className={`rounded-2xl border overflow-hidden ${card}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-4 py-3.5">Associate &amp; Client Policy</th>
                      <th className="px-3 py-3.5">CL (Used / Quota)</th>
                      <th className="px-3 py-3.5">SL (Used / Quota)</th>
                      <th className="px-3 py-3.5">EL (Used / Quota)</th>
                      <th className="px-3 py-3.5">CO / ML / PTL / OPL</th>
                      <th className="px-3 py-3.5 text-right">Balance</th>
                      <th className="px-3 py-3.5 text-right">LOP</th>
                      <th className="px-4 py-3.5 text-right">Pending Apps</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                    {scopedResolvedAssociates.map((a) => {
                      const pol = clients.find((c) => c.id === a.clientId)?.leavePolicy ?? {
                        mode: 'State S&E Act',
                        casualLeaves: 8,
                        sickLeaves: 7,
                        earnedLeaves: 15,
                      };
                      const lv = getLeave(a.id);
                      const clBal = Math.max(0, pol.casualLeaves - lv.clUsed);

                      const slBal = Math.max(0, pol.sickLeaves - lv.slUsed);
                      const elBal = Math.max(0, pol.earnedLeaves - lv.elUsed);
                      const ascReqs = allLeaveRequests.filter((r) => r.associateId === a.id);
                      const pendingAppCnt = ascReqs.filter((r) => r.status === 'Pending').length;
                      const specialTags: string[] = [];
                      (['CO', 'ML', 'PTL', 'OTHER_PAID', 'LOP'] as const).forEach((code) => {
                        const d = ascReqs
                          .filter((r) => r.leaveType === code && r.status === 'Approved')
                          .reduce((s, r) => s + r.days, 0);
                        if (d > 0) specialTags.push(`${getLeaveTypeMeta(code).shortTag} ${d}d`);
                      });
                      let coEarned = 0;
                      Object.values(attendanceMap).forEach((byAsc) => {
                        const g = byAsc?.[a.id];
                        if (!g) return;
                        Object.values(g).forEach((e) => {
                          if (e?.compOffEarned) coEarned += 1;
                        });
                      });
                      if (coEarned > 0) specialTags.unshift(`CO Bal ${coEarned}d`);
                      return (
                        <tr key={a.id} className="hover:bg-indigo-500/5">
                          <td className="px-4 py-3.5">
                            <div className="font-bold">
                              {a.fullName} <span className={`font-mono font-normal ${muted}`}>({a.empCode})</span>
                            </div>
                            <div className={`text-[11px] ${muted}`}>
                              {a.clientName} • <span className="text-cyan-400">{pol.mode}</span>
                            </div>
                          </td>
                          <td className="px-3 py-3.5 font-mono">
                            <NumberInput
                              min={0}
                              max={pol.casualLeaves}
                              value={lv.clUsed}
                              onValueChange={(__num) =>
                                patchLeave(a.id, { clUsed: Math.min(pol.casualLeaves, Math.max(0, __num || 0)) })
                              }
                              className={`w-14 rounded-lg border px-2 py-1 mr-1.5 ${inp}`}
                            />
                            <span className={muted}>/ {pol.casualLeaves} ({clBal})</span>
                          </td>
                          <td className="px-3 py-3.5 font-mono">
                            <NumberInput
                              min={0}
                              max={pol.sickLeaves}
                              value={lv.slUsed}
                              onValueChange={(__num) =>
                                patchLeave(a.id, { slUsed: Math.min(pol.sickLeaves, Math.max(0, __num || 0)) })
                              }
                              className={`w-14 rounded-lg border px-2 py-1 mr-1.5 ${inp}`}
                            />
                            <span className={muted}>/ {pol.sickLeaves} ({slBal})</span>
                          </td>
                          <td className="px-3 py-3.5 font-mono">
                            <NumberInput
                              min={0}
                              max={pol.earnedLeaves}
                              value={lv.elUsed}
                              onValueChange={(__num) =>
                                patchLeave(a.id, { elUsed: Math.min(pol.earnedLeaves, Math.max(0, __num || 0)) })
                              }
                              className={`w-14 rounded-lg border px-2 py-1 mr-1.5 ${inp}`}
                            />
                            <span className={muted}>/ {pol.earnedLeaves} ({elBal})</span>
                          </td>
                          <td className="px-3 py-3.5">
                            {specialTags.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {specialTags.map((tg) => (
                                  <span
                                    key={tg}
                                    className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-300"
                                  >
                                    {tg}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className={muted}>—</span>
                            )}
                          </td>
                          <td className="px-3 py-3.5 text-right font-mono font-extrabold text-emerald-400">
                            {clBal + slBal + elBal}d
                          </td>
                          <td className="px-3 py-3.5 text-right font-mono font-bold text-amber-400">
                            {Math.max(0, a.totalDays - a.payableDays)}d
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            {pendingAppCnt > 0 ? (
                              <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
                                {pendingAppCnt} Awaiting Client
                              </span>
                            ) : (
                              <span className={`text-[11px] ${muted}`}>Last: {lv.lastLeaveDate}</span>
                            )}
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

      {/* TAB 4: SALARY ADVANCES & FIELD IMPREST LEDGER */}
      {tab === 'advances' && (() => {
        const totalPrincipal = scopedAdvances.reduce((s, a) => s + a.principalAmount, 0);
        const totalRecovered = scopedAdvances.reduce((s, a) => s + a.recoveredAmount, 0);
        const totalOutstanding = Math.max(0, totalPrincipal - totalRecovered);
        const activeCount = scopedAdvances.filter((a) => a.status === 'Active').length;

        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold flex items-center gap-1.5 text-amber-400">
                  <Wallet className="w-4 h-4" /> Salary Advances, Field Imprest &amp; Staff Loans
                </h2>
                <p className={`text-xs ${muted}`}>
                  Auto-posted once per Client+Cycle on Lock (manual Post button kept as fallback)
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!canEditGlobalCycle || activeCount === 0}
                  onClick={postAllCycleEmis}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
                    !canEditGlobalCycle || activeCount === 0
                      ? 'opacity-40 cursor-not-allowed border-slate-700'
                      : `cursor-pointer ${bdr} text-emerald-400 hover:bg-emerald-500/10`
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Manual Post EMIs ({activeCount})
                </button>
                <button
                  type="button"
                  disabled={!canEditGlobalCycle}
                  title={canEditGlobalCycle ? 'Issue Salary Advance or Field Imprest' : 'Payroll Locked — Super Admin Only'}
                  onClick={openIssueAdvanceModal}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow ${
                    canEditGlobalCycle
                      ? 'bg-gradient-to-r from-indigo-600 to-violet-600 cursor-pointer'
                      : 'bg-slate-700 opacity-45 cursor-not-allowed'
                  }`}
                >
                  <Plus className="w-4 h-4" /> Issue Advance / Imprest
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <KpiCard label="Total Disbursed" value={inr(totalPrincipal)} sub={`${scopedAdvances.length} ledger entries`} cardCls={card} mutedCls={muted} />
              <KpiCard label="Total Recovered" value={inr(totalRecovered)} sub="Posted via Payroll / F&F" accent="text-emerald-400" cardCls={card} mutedCls={muted} />
              <KpiCard label="Active Outstanding" value={inr(totalOutstanding)} sub={`${activeCount} active balance(s)`} accent="text-amber-400" cardCls={card} mutedCls={muted} />
              <KpiCard label={`Auto-EMI (${activeCycle})`} value={inr(totals.advancesEmi)} sub="Deducted in live register" accent="text-indigo-400" cardCls={card} mutedCls={muted} />
            </div>


            <div className={`rounded-2xl border overflow-hidden ${card}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-4 py-3.5">Associate &amp; Client</th>

                      <th className="px-3 py-3.5">Type, Date &amp; Reason</th>
                      <th className="px-3 py-3.5 text-right">Principal</th>
                      <th className="px-3 py-3.5">Recovery Progress</th>
                      <th className="px-3 py-3.5 text-right">Monthly EMI</th>
                      <th className="px-3 py-3.5">Status</th>
                      <th className="px-4 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                    {scopedAdvances.length === 0 ? (
                      <tr>
                        <td colSpan={7} className={`px-4 py-10 text-center ${muted}`}>
                          No salary advances or field imprests issued yet.
                        </td>
                      </tr>
                    ) : (
                      scopedAdvances.map((adv) => {
                        const remaining = Math.max(0, adv.principalAmount - adv.recoveredAmount);
                        const pct =
                          adv.principalAmount > 0
                            ? Math.min(100, Math.round((adv.recoveredAmount / adv.principalAmount) * 100))
                            : 100;
                        return (
                          <tr key={adv.id} className="hover:bg-indigo-500/5">
                            <td className="px-4 py-3.5">
                              <div className="font-bold">{adv.associateName}</div>
                              <div className={`text-[11px] ${muted}`}>
                                <span className="font-mono">{adv.empCode}</span> • {adv.clientName}
                              </div>
                            </td>
                            <td className="px-3 py-3.5">
                              <div className="flex items-center gap-1.5">
                                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                                  {adv.type}
                                </span>
                                <span className={`font-mono text-[10px] ${muted}`}>{adv.issueDate}</span>
                              </div>
                              <div className={`text-[11px] mt-0.5 ${muted}`}>{adv.reason || '—'}</div>
                            </td>
                            <td className="px-3 py-3.5 text-right font-mono font-bold">
                              {inr(adv.principalAmount)}
                            </td>
                            <td className="px-3 py-3.5 min-w-[175px]">
                              <div className="flex justify-between font-mono text-[11px] mb-1">
                                <span className="text-emerald-400 font-bold">Rec {inr(adv.recoveredAmount)}</span>
                                <span className={remaining > 0 ? 'text-amber-400 font-bold' : 'text-emerald-400'}>
                                  Bal {inr(remaining)}
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${pct === 100 ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </td>
                            <td className="px-3 py-3.5 text-right font-mono font-bold text-indigo-400">
                              {inr(Math.min(remaining || adv.monthlyEmi, adv.monthlyEmi))}/mo
                            </td>
                            <td className="px-3 py-3.5">
                              <StatusPill status={adv.status} />
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              {(() => {
                                const advLocked = !canEditRow(adv.associateId);
                                return (
                                  <div className="inline-flex items-center gap-1.5">
                                    {(adv.status === 'Active' || isSuperAdmin) && (
                                      <button
                                        type="button"
                                        disabled={advLocked}
                                        onClick={() => {
                                          if (advLocked) return;
                                          setEditingAdvId(adv.id);
                                          setAdvForm({
                                            associateId: adv.associateId,
                                            type: adv.type,
                                            issueDate: adv.issueDate,
                                            principalAmount: adv.principalAmount,
                                            monthlyEmi: adv.monthlyEmi,
                                            reason: adv.reason,
                                          });
                                          setAdvModalOpen(true);
                                        }}
                                        className={`rounded-lg border p-1 ${
                                          advLocked
                                            ? 'opacity-40 cursor-not-allowed border-slate-700'
                                            : `cursor-pointer hover:bg-indigo-500/15 ${bdr}`
                                        }`}
                                        title={advLocked ? 'Payroll Locked — Super Admin Only' : 'Edit Advance / Imprest'}
                                      >
                                        <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                                      </button>
                                    )}
                                    {adv.status === 'Active' ? (
                                      advLocked ? (
                                        <span className="text-[10px] font-bold text-rose-300">
                                          🔒 Locked
                                        </span>
                                      ) : (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => recordAdvanceEmi(adv.id)}
                                            className="rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 px-2.5 py-1 text-[11px] font-bold text-cyan-400 cursor-pointer"
                                          >
                                            Record EMI
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => settleAdvance(adv.id)}
                                            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                                          >
                                            Settle
                                          </button>
                                        </>
                                      )
                                    ) : (
                                      <span className="text-emerald-400 font-bold text-[11px]">Cleared</span>
                                    )}
                                  </div>
                                );
                              })()}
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
      })()}

      {/* TAB 5: MoM VARIANCE REPORT */}
      {tab === 'variance' && (() => {
        const baseRows = associates
          .filter((a) => a.status !== 'Pre-Joining' && (clientFilter === 'ALL' || a.clientId === clientFilter))
          .map((a) => {
            const prevAsc = resolveCycleAssociate(a, varianceBaseCycle, cycleOverrides, fnfLwdMap.get(a.id));
            const currAsc = resolveCycleAssociate(a, activeCycle, cycleOverrides, fnfLwdMap.get(a.id));
            const prev = computePayroll(prevAsc, varianceBaseCycle, fnfLwdMap.get(a.id), minWagesConfig.table, 0, 0);
            const curr = computePayroll(
              currAsc,
              activeCycle,
              fnfLwdMap.get(a.id),
              minWagesConfig.table,
              activeAdvanceEmiMap.get(a.id) ?? 0,
              approvedWithPayrollReimbMap.get(a.id) ?? 0
            );
            const flags: string[] = [];
            if (prev.payableDays === 0 && curr.payableDays > 0) flags.push('New Joinee');
            if (prev.payableDays > 0 && curr.payableDays === 0) flags.push('Exit / Inactive');
            if (prev.payableDays > 0 && curr.payableDays > 0 && prev.totalDays - prev.payableDays !== curr.totalDays - curr.payableDays) {
              flags.push('LOP Change');
            }
            if (curr.variableIncentive > 0) flags.push(`Var +${inr(curr.variableIncentive)}`);
            if (curr.reimbursementPayout > 0) flags.push(`Reimb +${inr(curr.reimbursementPayout)}`);
            if (curr.overtimePay !== prev.overtimePay || curr.arrearsAmount !== prev.arrearsAmount) flags.push('OT / Arrears');
            if (curr.advanceRecovery > 0) flags.push(`Adv EMI -${inr(curr.advanceRecovery)}`);
            if (curr.lwfEmployee !== prev.lwfEmployee || curr.lwfEmployer !== prev.lwfEmployer) flags.push('LWF Trigger');
            if (curr.professionalTax !== prev.professionalTax) flags.push(curr.ptNote || 'PT Slab Shift');
            return {
              a,
              prev,
              curr,
              grossDelta: curr.earnedGross - prev.earnedGross,
              netDelta: curr.netTakeHome - prev.netTakeHome,
              ctcDelta: curr.totalEmployerCTC - prev.totalEmployerCTC,
              flags,
            };
          });

        const fmtDelta = (n: number): string => `${n >= 0 ? '+' : '-'}${inr(Math.abs(n))}`;
        const sumNetDelta = baseRows.reduce((s, r) => s + r.netDelta, 0);
        const sumGrossDelta = baseRows.reduce((s, r) => s + r.grossDelta, 0);
        const sumCtcDelta = baseRows.reduce((s, r) => s + r.ctcDelta, 0);

        return (
          <div className="space-y-4">
            <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5 text-xs ${card}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">Compare Base Cycle:</span>
                <select
                  value={varianceBaseCycle}
                  onChange={(e) => setVarianceBaseCycle(e.target.value as PayrollCycle)}
                  className={`rounded-lg border px-2.5 py-1 font-bold outline-none ${inp}`}
                >
                  {getSurroundingCycles(activeCycle, 12, 3).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <span className={muted}>vs. Active:</span>
                <strong className="text-indigo-400">{activeCycle}</strong>
              </div>
              <button
                type="button"
                onClick={() => {
                  const rows = baseRows.map((r) =>
                    [
                      r.a.empCode,
                      `"${r.a.fullName}"`,
                      r.prev.earnedGross,
                      r.curr.earnedGross,
                      r.grossDelta,
                      r.prev.netTakeHome,
                      r.curr.netTakeHome,
                      r.netDelta,
                      `"${r.flags.join(' | ') || 'Steady'}"`,
                    ].join(',')
                  );
                  downloadFile(
                    `Apxio_MoM_Variance_${varianceBaseCycle.replace(' ', '_')}_vs_${activeCycle.replace(' ', '_')}.csv`,
                    ['EmpCode,Associate,PrevGross,CurrGross,GrossDelta,PrevNet,CurrNet,NetDelta,Drivers', ...rows].join('\n')
                  );
                  toast('MoM Variance Exported', `Downloaded ${varianceBaseCycle} vs ${activeCycle} sheet.`);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" /> Export Variance (.csv)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <KpiCard label="Earned Gross Variance" value={fmtDelta(sumGrossDelta)} accent="text-cyan-400" cardCls={card} mutedCls={muted} />
              <KpiCard label="Net Payout Variance" value={fmtDelta(sumNetDelta)} accent={sumNetDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'} cardCls={card} mutedCls={muted} />
              <KpiCard label="Employer CTC Variance" value={fmtDelta(sumCtcDelta)} accent="text-indigo-400" cardCls={card} mutedCls={muted} />
            </div>

            <div className={`rounded-2xl border overflow-hidden ${card}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-4 py-3.5">Associate</th>
                      <th className="px-3 py-3.5">Days</th>
                      <th className="px-3 py-3.5 text-right">Gross Shift</th>
                      <th className="px-3 py-3.5 text-right">Net Shift</th>
                      <th className="px-3 py-3.5 text-right">Net Delta</th>
                      <th className="px-4 py-3.5">Variance Drivers</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'} font-mono`}>
                    {baseRows.map((r) => (
                      <tr key={r.a.id} className="hover:bg-indigo-500/5">
                        <td className="px-4 py-3.5 font-sans">
                          <div className="font-bold">{r.a.fullName}</div>
                          <div className={`text-[11px] ${muted}`}>{r.a.empCode} • {r.a.clientName}</div>
                        </td>
                        <td className="px-3 py-3.5">
                          {r.prev.payableDays}/{r.prev.totalDays} → <strong>{r.curr.payableDays}/{r.curr.totalDays}</strong>
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <span className={muted}>{inr(r.prev.earnedGross)}</span> → <strong>{inr(r.curr.earnedGross)}</strong>
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <span className={muted}>{inr(r.prev.netTakeHome)}</span> → <strong className="text-emerald-400">{inr(r.curr.netTakeHome)}</strong>
                        </td>
                        <td className={`px-3 py-3.5 text-right font-extrabold ${r.netDelta > 0 ? 'text-emerald-400' : r.netDelta < 0 ? 'text-rose-400' : muted}`}>
                          {r.netDelta === 0 ? '₹0' : fmtDelta(r.netDelta)}
                        </td>
                        <td className="px-4 py-3.5 font-sans">
                          {r.flags.length === 0 ? (
                            <span className={muted}>Steady</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {r.flags.map((fl) => (
                                <span key={fl} className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-400">
                                  {fl}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}
      {tab === 'daily' && (() => {
        const pool = resolvedAssociates.filter(
          (a) => clientFilter === 'ALL' || a.clientId === clientFilter
        );
        const activeDaily = pool.find((a) => a.id === dailyAscId) ?? pool[0];
        if (!activeDaily) {
          return (
            <div className={`rounded-2xl border border-dashed p-10 text-center text-xs ${card} ${muted}`}>
              No confirmed associates match the active client filter.
            </div>
          );
        }
        return (
          <div className="space-y-3">
            <div className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${card}`}>
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
                <span className="font-bold whitespace-nowrap">Associate Daily View:</span>
                <SearchableSelect
                  ariaLabel="Select Associate for Daily Attendance Grid"
                  value={activeDaily.id}
                  onChange={setDailyAscId}
                  dark={dark}
                  searchPlaceholder="Search associate name, ID, client or state..."
                  className="w-full sm:w-96"
                  options={pool.map((a) => ({
                    value: a.id,
                    label: `${a.fullName} (${a.empCode})`,
                    sublabel: `${a.clientName} • ${a.location}, ${a.state}`,
                    badge: a.timesheetStatus,
                  }))}
                />
              </div>
              <span className={muted}>
                Pending Regularizations ({activeCycle}):{' '}
                <strong className={pendingRegCount > 0 ? 'text-amber-300' : 'text-emerald-400'}>
                  {pendingRegCount}
                </strong>
              </span>
            </div>
            <DailyAttendancePanel
              dark={dark}
              mode="agency"
              associate={activeDaily}
              cycle={activeCycle}
              fnfLwd={fnfLwdMap.get(activeDaily.id)}
              locked={isAssociateRowLocked(activeDaily.id)}
            />
          </div>
        );
      })()}
      {tab === 'formxx' && <LeaveWithWagesPanel dark={dark} clientFilter={clientFilter} />}
      {tab === 'tax' && <TaxYtdPanel dark={dark} clientFilter={clientFilter} />}
      {/* ====================================================================
          PRE-PAYROLL EXCEPTION GATE MODAL ("ZERO-ERROR CHECKLIST")
         ==================================================================== */}
      {gateModal.open && (() => {
        const report = getExceptionsForScope(gateModal.targetClientId);
        const targetCli = clients.find((c) => c.id === gateModal.targetClientId);
        const label = targetCli ? targetCli.name : `All Clients (${activeCycle})`;
        const scopedRows = targetCli
          ? enrichedPayrollRows.filter((r) => r.clientName === targetCli.name)
          : enrichedPayrollRows;
        const scopedAssociates = targetCli
          ? associates.filter((a) => a.clientId === targetCli.id)
          : associates;
        const anomalyReport = scanPayrollAnomalies({
          cycle: activeCycle,
          currentRows: scopedRows,
          associates: scopedAssociates,
          regularizations,
        });
        const hasBlockers = report.blockers.length > 0 || anomalyReport.criticalCount > 0;

        return (
          <Modal
            title={`Pre-Payroll Exception Gate — ${label}`}
            subtitle="Automated zero-error scan before locking payroll, posting Advance EMIs & settling With-Payroll reimbursements"
            onClose={() => setGateModal({ open: false, targetClientId: 'ALL', allowOverride: false })}
            dark={dark}
            maxW="max-w-2xl"
          >
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3">
                  <div className="text-[10px] font-bold uppercase text-rose-300">Red Blockers</div>
                  <div className="font-mono text-xl font-extrabold text-rose-400 mt-0.5">
                    {report.blockers.length}
                  </div>
                  <div className="text-[10px] text-rose-200">Bank A/C, 12-Digit UAN, F&amp;F Double-Pay</div>
                </div>
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                  <div className="text-[10px] font-bold uppercase text-amber-300">Amber Warnings</div>
                  <div className="font-mono text-xl font-extrabold text-amber-400 mt-0.5">
                    {report.warnings.length}
                  </div>
                  <div className="text-[10px] text-amber-200">Timesheet, Min Wage, HRA, Margin &amp; Variance</div>
                </div>
              </div>

              {/* Pre-Lock Payroll Anomaly Radar Summary */}
              <div
                className={`rounded-xl border p-3 text-xs ${
                  anomalyReport.criticalCount > 0
                    ? 'border-rose-500/40 bg-rose-500/10'
                    : anomalyReport.warningCount > 0
                    ? 'border-amber-500/40 bg-amber-500/10'
                    : 'border-emerald-500/30 bg-emerald-500/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span>Pre-Lock Anomaly Radar ({anomalyReport.scannedCount} rows scanned)</span>
                  <span className="font-mono text-[11px]">
                    {anomalyReport.criticalCount} Critical • {anomalyReport.warningCount} Warning
                  </span>
                </div>
                {anomalyReport.findings.length > 0 ? (
                  <ul className="mt-2 space-y-1 text-[11px] opacity-90">
                    {anomalyReport.findings.slice(0, 4).map((f) => (
                      <li key={f.id}>
                        <span className="font-bold">{f.empCode}</span> ({f.fullName}): {f.message}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="mt-1 text-[11px] text-emerald-300">
                    No duplicate bank accounts, negative net pay, or unapproved regularizations detected.
                  </div>
                )}
              </div>

              {report.items.length === 0 ? (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs text-emerald-300 font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                  100% Clean! Zero blockers and zero warnings detected for {label}. Ready to lock payroll.
                </div>
              ) : (
                <div className="max-h-64 overflow-y-auto space-y-2">
                  {report.items.map((item) => (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-2.5 text-xs flex items-start justify-between gap-2 ${
                        item.severity === 'blocker'
                          ? 'border-rose-500/40 bg-rose-500/5'
                          : 'border-amber-500/30 bg-amber-500/5'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 font-bold">
                          <AlertTriangle
                            className={`w-3.5 h-3.5 shrink-0 ${
                              item.severity === 'blocker' ? 'text-rose-400' : 'text-amber-400'
                            }`}
                          />
                          <span>
                            {item.fullName} <span className="font-mono text-indigo-400">({item.empCode})</span>
                          </span>
                          <span className={`text-[10px] font-normal ${muted}`}>• {item.clientName}</span>
                        </div>
                        <div className={muted}>{item.message}</div>
                      </div>
                      {effectivePermissions.canRaiseFlags && (
                        <button
                          type="button"
                          onClick={() => flagExceptionItem(item)}
                          className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                        >
                          <Flag className="w-3 h-3" /> Flag
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {/* Manual Override Fallback (Audited + Auto 🚩 Flag) */}
              {hasBlockers && effectivePermissions.canLockPayroll && (
                <label className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={gateModal.allowOverride}
                    onChange={(e) => setGateModal((g) => ({ ...g, allowOverride: e.target.checked }))}
                  />
                  <span>
                    <strong>Manual Override Fallback:</strong> Proceed with Lock despite {report.blockers.length} Red Blocker(s). Automatically raises an Urgent 🚩 Audit Flag in Support &amp; Escalations.
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
                <button
                  type="button"
                  onClick={() => setGateModal({ open: false, targetClientId: 'ALL', allowOverride: false })}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Close
                </button>
                {effectivePermissions.canLockPayroll && (
                  <button
                    type="button"
                    disabled={hasBlockers && !gateModal.allowOverride}
                    onClick={() => {
                      if (targetCli) {
                        const ok = lockClientPayroll(targetCli.id, gateModal.allowOverride);
                        if (ok) {
                          setGateModal({ open: false, targetClientId: 'ALL', allowOverride: false });
                        }
                      } else {
                        // Lock every client cleanly + global cycle lock + auto-generate cycle challans
                        clients.forEach((c) => lockClientPayroll(c.id, gateModal.allowOverride));
                        setCycleStatusMap((m) => ({ ...m, [activeCycle]: 'Locked' }));
                        syncCycleComplianceChallans(true);
                        logAudit(activeUser.fullName, `Locked global ${activeCycle} payroll cycle`);
                        setGateModal({ open: false, targetClientId: 'ALL', allowOverride: false });
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-5 py-2 font-bold text-white ${
                      hasBlockers && !gateModal.allowOverride
                        ? 'bg-slate-700 opacity-45 cursor-not-allowed'
                        : 'bg-emerald-600 hover:bg-emerald-500 cursor-pointer'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    {targetCli ? `Confirm & Lock ${targetCli.name.split(' ')[0]}` : `Confirm & Lock ${activeCycle}`}
                  </button>
                )}
              </div>
            </div>
          </Modal>
        );
      })()}

      {/* ====================================================================
          MONTHLY ADJUSTMENTS MODAL (VARIABLE PAY, ARREARS, RECOVERY & BATCH 2)
         ==================================================================== */}
      {adjModalAscId && (() => {
        const asc = resolvedMap.get(adjModalAscId);
        if (!asc) return null;
        const cli = clients.find((c) => c.id === asc.clientId);
        return (
          <Modal
            title={`Monthly Adjustments — ${asc.fullName} (${activeCycle})`}
            subtitle="Variable Pay / Incentives, Retroactive Arrears, Ad-Hoc Recoveries & Supplementary Batch 2"
            onClose={() => setAdjModalAscId(null)}
            dark={dark}
            maxW="max-w-lg"
          >
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={fieldLabelCls}>Variable Pay / Incentive (₹)</label>
                  <NumberInput
                    min={0}
                    value={adjForm.variableIncentive}
                    onValueChange={(__num) =>
                      setAdjForm({ ...adjForm, variableIncentive: Math.max(0, __num || 0) })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Variable Pay Label</label>
                  <input
                    value={adjForm.variableIncentiveLabel}
                    onChange={(e) => setAdjForm({ ...adjForm, variableIncentiveLabel: e.target.value })}
                    placeholder="e.g. Sales Incentive / Shift Bonus"
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>

                <div>
                  <label className={fieldLabelCls}>Ad-Hoc Recovery (₹ — Deducted from NTH)</label>
                  <NumberInput
                    min={0}
                    value={adjForm.adhocRecovery}
                    onValueChange={(__num) =>
                      setAdjForm({ ...adjForm, adhocRecovery: Math.max(0, __num || 0) })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Recovery Reason</label>
                  <input
                    value={adjForm.adhocRecoveryReason}
                    onChange={(e) => setAdjForm({ ...adjForm, adhocRecoveryReason: e.target.value })}
                    placeholder="e.g. Uniform / Asset Damage"
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>

                <div>
                  <label className={fieldLabelCls}>Retroactive Arrears (₹)</label>
                  <NumberInput
                    min={0}
                    value={adjForm.arrearsAmount}
                    onValueChange={(__num) =>
                      setAdjForm({ ...adjForm, arrearsAmount: Math.max(0, __num || 0) })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Arrears Narration</label>
                  <input
                    value={adjForm.arrearsReason}
                    onChange={(e) => setAdjForm({ ...adjForm, arrearsReason: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>
              </div>

              <label className={`flex items-center gap-2 rounded-xl border p-3 cursor-pointer ${bdr}`}>
                <input
                  type="checkbox"
                  checked={adjForm.supplementaryBatch}
                  onChange={(e) => setAdjForm({ ...adjForm, supplementaryBatch: e.target.checked })}
                />
                <span>Tag for <strong>Supplementary / Off-Cycle Batch 2</strong> NEFT Disbursement</span>
              </label>

              {adjForm.arrearsAmount > 0 && (
                <label className={`flex items-center gap-2 rounded-xl border p-3 cursor-pointer ${bdr}`}>
                  <input
                    type="checkbox"
                    checked={adjForm.raiseDebitNote}
                    onChange={(e) => setAdjForm({ ...adjForm, raiseDebitNote: e.target.checked })}
                  />
                  <span>Auto-raise Linked Client Debit Note for Arrears (+12% margin + 18% GST)</span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAdjModalAscId(null)}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    patchCycleOverride(asc.id, {
                      arrearsAmount: adjForm.arrearsAmount,
                      arrearsReason: adjForm.arrearsReason,
                      variableIncentive: adjForm.variableIncentive,
                      variableIncentiveLabel: adjForm.variableIncentiveLabel,
                      adhocRecovery: adjForm.adhocRecovery,
                      adhocRecoveryReason: adjForm.adhocRecoveryReason,
                      supplementaryBatch: adjForm.supplementaryBatch,
                    });
                    if (adjForm.raiseDebitNote && adjForm.arrearsAmount > 0 && cli) {
                      const targetInv = invoices.find((i) => i.clientId === cli.id);
                      if (!targetInv) {
                        toast(
                          'Debit Note Skipped — No Client Invoice',
                          `Adjustments saved, but no existing invoice was found for ${cli.name} to link a Debit Note.`,
                          'warning'
                        );
                      } else {
                        const taxable = Math.round(adjForm.arrearsAmount * 1.12);
                        const isSez = targetInv.gstType === 'SEZ-LUT (0%)';
                        const gstRate = isSez ? 0 : 18;
                        const gst = Math.round((taxable * gstRate) / 100);
                        const noteNo = mintNoteNo('DN', activeCycle, cli.state || cli.gstin);
                        setNotes((p) => [
                          {
                            id: `dn-arr-${Date.now()}`,
                            noteNo,
                            type: 'DN',
                            invoiceId: targetInv.id,
                            invoiceNo: targetInv.invoiceNo,
                            clientId: cli.id,
                            clientName: cli.name,
                            category: 'Payroll',
                            issueDate: getTodayIso(),
                            reason: `Arrears Billing — ${asc.fullName} (${adjForm.arrearsReason})`,
                            taxableAmount: taxable,
                            gstType: targetInv.gstType,
                            gstRate,
                            gstAmount: gst,
                            totalAmount: taxable + gst,
                            irnStatus: 'IRN Generated',
                            poNumber: targetInv.poNumber,
                          },
                          ...p,
                        ]);
                      }
                    }
                    logAudit(
                      activeUser.fullName,
                      `Updated adjustments for ${asc.fullName} (Var ${inr(adjForm.variableIncentive)}, Arr ${inr(adjForm.arrearsAmount)}, Rec ${inr(adjForm.adhocRecovery)})`
                    );
                    setAdjModalAscId(null);
                    toast('Adjustments Saved', `Updated ${asc.fullName} for ${activeCycle}.`);
                  }}
                  className="rounded-xl bg-cyan-600 hover:bg-cyan-500 px-5 py-2 font-bold text-white cursor-pointer"
                >
                  Save Adjustments
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {/* ISSUE / EDIT SALARY ADVANCE / FIELD IMPREST MODAL */}
      {advModalOpen && (
        <Modal
          title={editingAdvId ? 'Edit Salary Advance / Field Imprest' : 'Issue Salary Advance / Field Imprest'}
          subtitle="Auto-deducts monthly EMI in Payroll Engine & sweeps any unpaid balance into F&F on exit"
          onClose={() => {
            setAdvModalOpen(false);
            setEditingAdvId(null);
          }}
          dark={dark}
          maxW="max-w-lg"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const asc =
                resolvedAssociates.find((a) => a.id === advForm.associateId) ?? resolvedAssociates[0];
              if (!asc) return;
              if (advForm.principalAmount <= 0 || advForm.monthlyEmi <= 0) {
                toast('Invalid Amount', 'Principal and Monthly EMI must be greater than ₹0.', 'warning');
                return;
              }
              if (editingAdvId) {
                const nextPrincipal = Math.max(1, Math.round(advForm.principalAmount));
                const nextEmi = Math.min(nextPrincipal, Math.max(1, Math.round(advForm.monthlyEmi)));
                setAdvances((prev) =>
                  prev.map((x) =>
                    x.id === editingAdvId
                      ? {
                          ...x,
                          type: advForm.type,
                          issueDate: advForm.issueDate || x.issueDate,
                          principalAmount: nextPrincipal,
                          monthlyEmi: nextEmi,
                          recoveredAmount: Math.min(x.recoveredAmount, nextPrincipal),
                          status: x.recoveredAmount >= nextPrincipal ? 'Settled' : 'Active',
                          reason: advForm.reason.trim() || advForm.type,
                        }
                      : x
                  )
                );
                logAudit(activeUser.fullName, `Edited ${advForm.type} for ${asc.fullName} (Principal ${inr(nextPrincipal)}, EMI ${inr(nextEmi)})`);
                toast('Advance Updated', `Saved changes for ${asc.fullName}.`);
                setEditingAdvId(null);
                setAdvModalOpen(false);
                return;
              }
              addAdvance({
                associateId: asc.id,
                empCode: asc.empCode,
                associateName: asc.fullName,
                clientName: asc.clientName,
                type: advForm.type,
                issueDate: advForm.issueDate || getTodayIso(),
                principalAmount: advForm.principalAmount,
                monthlyEmi: advForm.monthlyEmi,
                reason: advForm.reason.trim() || advForm.type,
              });
              setAdvModalOpen(false);
            }}
            className="space-y-3.5"
          >
            <div>
              <label className={fieldLabelCls}>Associate *</label>
              <select
                value={advForm.associateId}
                onChange={(e) => setAdvForm({ ...advForm, associateId: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {resolvedAssociates.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName} ({a.empCode}) — {a.clientName}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Advance Type *</label>
                <select
                  value={advForm.type}
                  onChange={(e) => setAdvForm({ ...advForm, type: e.target.value as SalaryAdvance['type'] })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  <option>Salary Advance</option>
                  <option>Field Imprest</option>
                  <option>Staff Loan</option>
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>Issue / Disbursement Date *</label>
                <DatePicker
                  value={advForm.issueDate}
                  onChange={(iso) => setAdvForm({ ...advForm, issueDate: iso })}
                  dark={dark}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Principal Amount (₹) *</label>
                <NumberInput
                  min={1}
                  step={500}
                  value={advForm.principalAmount}
                  onValueChange={(__num) => {
                    const p = Math.max(0, __num || 0);
                    setAdvForm((f) => ({
                      ...f,
                      principalAmount: p,
                      monthlyEmi: Math.min(p, f.monthlyEmi || Math.ceil(p / 3)),
                    }));
                  }}
                  className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Monthly Payroll EMI (₹) *</label>
                <NumberInput
                  min={1}
                  value={advForm.monthlyEmi}
                  onValueChange={(__num) =>
                    setAdvForm({ ...advForm, monthlyEmi: Math.max(1, __num || 1) })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`text-[11px] font-semibold ${muted}`}>Quick Tenure:</span>
              {[1, 2, 3, 6].map((months) => (
                <button
                  type="button"
                  key={months}
                  onClick={() =>
                    setAdvForm((f) => ({
                      ...f,
                      monthlyEmi: Math.max(1, Math.ceil(f.principalAmount / months)),
                    }))
                  }
                  className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-bold cursor-pointer ${bdr} hover:border-indigo-500`}
                >
                  {months}m ({inr(Math.ceil(advForm.principalAmount / months))})
                </button>
              ))}
            </div>

            <div>
              <label className={fieldLabelCls}>Reason / Narration</label>
              <input
                placeholder="e.g. Medical Emergency / Field Travel Imprest"
                value={advForm.reason}
                onChange={(e) => setAdvForm({ ...advForm, reason: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setAdvModalOpen(false);
                  setEditingAdvId(null);
                }}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button type="submit" className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer">
                {editingAdvId ? `Save Changes (${inr(advForm.principalAmount)})` : `Issue ${inr(advForm.principalAmount)}`}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* PAYSLIP MODAL (INCLUDES VARIABLE PAY, WITH-PAYROLL REIMBURSEMENTS & AD-HOC RECOVERY) */}
      {payslipId && (() => {
        const asc = resolvedMap.get(payslipId);
        const pr = enrichedPayrollMap.get(payslipId);
        if (!asc || !pr) return null;
        const txt = buildPayslipText(asc, pr, activeCycle, leavesMap, clients, getClientBillingOffice(asc.clientId));
        return (
          <Modal
            title={`Payslip — ${asc.fullName} (${asc.empCode})`}
            subtitle={`${activeCycle} • ${asc.clientName} • ${asc.location} (${asc.state})${
              pr.supplementaryBatch ? ' • BATCH 2 (SUPP)' : ''
            }`}
            onClose={() => setPayslipId(null)}
            dark={dark}
            maxW="max-w-2xl"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className={`rounded-xl border p-3.5 space-y-1.5 font-mono ${bdr}`}>
                <div className="font-sans font-extrabold text-emerald-400 mb-1">Earnings</div>
                <div className="flex justify-between"><span>Basic + DA</span><span>{inr(pr.basic)}</span></div>
                <div className="flex justify-between"><span>HRA</span><span>{inr(pr.hra)}</span></div>
                <div className="flex justify-between"><span>Special Allow.</span><span>{inr(pr.specialAllowance)}</span></div>
                {pr.customComponents.map((cc) => (
                  <div key={cc.id} className="flex justify-between"><span>{cc.name}</span><span>{inr(cc.amount)}</span></div>
                ))}
                {pr.overtimePay > 0 && <div className="flex justify-between text-cyan-400"><span>Overtime (2.0×)</span><span>{inr(pr.overtimePay)}</span></div>}
                {pr.variableIncentive > 0 && (
                  <div className="flex justify-between text-emerald-400">
                    <span>{asc.variableIncentiveLabel || 'Variable Incentive'}</span>
                    <span>{inr(pr.variableIncentive)}</span>
                  </div>
                )}
                {pr.arrearsAmount > 0 && <div className="flex justify-between text-cyan-400"><span>Arrears</span><span>{inr(pr.arrearsAmount)}</span></div>}
                <div className="flex justify-between pt-2 border-t border-inherit font-extrabold">
                  <span>Earned Gross</span><span className="text-emerald-400">{inr(pr.earnedGross)}</span>
                </div>
                {pr.reimbursementPayout > 0 && (
                  <div className="flex justify-between text-emerald-300 font-bold pt-1">
                    <span>+ Reimbursements (Non-Tax)</span>
                    <span>+{inr(pr.reimbursementPayout)}</span>
                  </div>
                )}
              </div>
              <div className={`rounded-xl border p-3.5 space-y-1.5 font-mono ${bdr}`}>
                <div className="font-sans font-extrabold text-rose-400 mb-1">Deductions</div>
                <div className="flex justify-between"><span>EPF (12% on {inr(pr.pfWage)})</span><span>{inr(pr.epfEmployee)}</span></div>
                {(pr.vpfEmployee ?? 0) > 0 && (
                  <div className="flex justify-between text-indigo-300"><span>Voluntary PF (VPF)</span><span>{inr(pr.vpfEmployee ?? 0)}</span></div>
                )}
                <div className="flex justify-between"><span>ESIC (0.75% on {inr(pr.esicWage)})</span><span>{inr(pr.esicEmployee)}</span></div>
                <div className="flex justify-between"><span>Professional Tax</span><span>{inr(pr.professionalTax)}</span></div>
                <div className="flex justify-between"><span>LWF (EE)</span><span>₹{pr.lwfEmployee}</span></div>
                <div className="flex justify-between"><span>Income Tax (TDS — 115BAC)</span><span>{inr(pr.tdsEstimated)}</span></div>
                {pr.advanceRecovery > 0 && (
                  <div className="flex justify-between text-amber-400 font-bold">
                    <span>Advance / Imprest EMI</span><span>{inr(pr.advanceRecovery)}</span>
                  </div>
                )}
                {pr.adhocRecovery > 0 && (
                  <div className="flex justify-between text-rose-300 font-bold">
                    <span>{asc.adhocRecoveryReason || 'Ad-Hoc Recovery'}</span><span>{inr(pr.adhocRecovery)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-inherit font-extrabold">
                  <span>Total Deductions</span><span className="text-rose-400">{inr(pr.totalDeductions)}</span>
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 flex flex-wrap items-center justify-between gap-2 font-mono">
              <div>
                <div className="font-sans text-xs font-bold">Net NEFT Payout {pr.salaryHold ? '(ON HOLD)' : ''}</div>
                <div className={`font-sans text-[10px] ${muted}`}>
                  Employer CTC: {inr(pr.totalEmployerCTC)} (ER EPF {inr(pr.epfEmployer)} • Ins {inr(pr.insuranceCost)}
                  {pr.bonusProvision > 0 ? ` • Bonus ${inr(pr.bonusProvision)}` : ''}
                  {pr.gratuityProvision > 0 ? ` • Gratuity ${inr(pr.gratuityProvision)}` : ''})
                </div>
              </div>
              <span className="text-lg font-extrabold text-emerald-400">{inr(pr.netTakeHome)}</span>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  openBrandedPrintWindow(
                    buildBrandedPayslipHtml({
                      associate: asc,
                      payroll: pr,
                      cycle: activeCycle,
                      leavesMap,
                      clients,
                      agency: getClientBillingOffice(asc.clientId),
                    })
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 font-bold text-white shadow cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Official PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadFile(`Apxio_Payslip_${asc.empCode}_${activeCycle.replace(' ', '_')}.txt`, txt, 'text/plain');
                  toast('Payslip Downloaded', `Saved ${asc.empCode} payslip.`);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download (.txt)
              </button>
            </div>
          </Modal>
        );
      })()}

      {/* SALARY HOLD MODAL */}
      {holdModalAscId && (() => {
        const asc = resolvedMap.get(holdModalAscId);
        if (!asc) return null;
        return (
          <Modal
            title={`Hold Salary — ${asc.fullName} (${activeCycle})`}
            subtitle="Excludes associate from this cycle's Bank NEFT while keeping EPF/ESIC compliance intact"
            onClose={() => setHoldModalAscId(null)}
            dark={dark}
            maxW="max-w-md"
          >
            <div className="space-y-3">
              <div>
                <label className={fieldLabelCls}>Salary Hold Reason *</label>
                <input
                  value={holdReasonInput}
                  onChange={(e) => setHoldReasonInput(e.target.value)}
                  placeholder="e.g. Pending BGV / Missing Client Timesheet"
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setHoldModalAscId(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    patchCycleOverride(asc.id, { salaryHold: true, salaryHoldReason: holdReasonInput.trim() || 'On Hold' });
                    logAudit(activeUser.fullName, `Placed salary hold on ${asc.fullName} (${holdReasonInput})`);
                    setHoldModalAscId(null);
                    toast('Salary Put on Hold', `${asc.fullName} excluded from ${activeCycle} Bank NEFT.`, 'warning');
                  }}
                  className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 font-bold text-white cursor-pointer"
                >
                  Confirm Hold
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {/* SMART BULK ATTENDANCE & ADJUSTMENTS MODAL */}
      {bulkAttOpen && (
        <SmartBulkUploadModal
          dark={dark}
          title={`Smart Bulk Attendance & Adjustments — ${activeCycle}`}
          subtitle="Required: EmpCode • Optional: PayableDays, BillableDays, OvertimeHours, VariableIncentive, AdhocRecovery, ArrearsAmount, SalaryHold, SupplementaryBatch"
          filePrefix={`Apxio_Payroll_${activeCycle.replace(/\s+/g, '_')}`}
          schema={PAYROLL_BULK_SCHEMA}
          initialCsv={bulkAttCsv}
          allowUpsertModes={false}
          exportCurrentRows={scopedResolvedAssociates.map((a) => ({
            EmpCode: a.empCode,
            PayableDays: a.payableDays,
            BillableDays: a.billableDays ?? a.payableDays,
            OvertimeHours: a.overtimeHours,
            TimesheetStatus: a.timesheetStatus,
            VariableIncentive: a.variableIncentive ?? 0,
            VariableIncentiveLabel: a.variableIncentiveLabel ?? '',
            AdhocRecovery: a.adhocRecovery ?? 0,
            AdhocRecoveryReason: a.adhocRecoveryReason ?? '',
            ArrearsAmount: a.arrearsAmount ?? 0,
            ArrearsReason: a.arrearsReason ?? '',
            SalaryHold: a.salaryHold ? 'true' : 'false',
            SalaryHoldReason: a.salaryHoldReason ?? '',
            SupplementaryBatch: a.supplementaryBatch ? 'true' : 'false',
          }))}
          onEvaluateRow={(row) => {
            const v = row.values;
            const code = (v.EmpCode ?? '').toLowerCase();
            const asc = associates.find((a) => a.empCode.toLowerCase() === code);
            const notes: string[] = [];
            let blocked = false;

            if (!asc) {
              blocked = true;
              notes.push(`EmpCode "${v.EmpCode || ''}" not found`);
            } else if (!canEditRow(asc.id)) {
              blocked = true;
              notes.push('Client/Cycle Payroll Locked');
            }

            const payD = parseNumCell(v.PayableDays);
            const billD = parseNumCell(v.BillableDays);
            if (payD !== undefined && (payD < 0 || payD > cycleMeta.daysInMonth)) {
              notes.push(`PayableDays clamped to 0–${cycleMeta.daysInMonth}`);
            }
            if (billD !== undefined && (billD < 0 || billD > cycleMeta.daysInMonth)) {
              notes.push(`BillableDays clamped to 0–${cycleMeta.daysInMonth}`);
            }

            return {
              rowNumber: row.rowNumber,
              action: blocked ? 'skip' : 'update',
              status: blocked ? 'blocked' : notes.length > 0 ? 'warning' : 'valid',
              primaryLabel: asc?.fullName || v.EmpCode || `Row ${row.rowNumber}`,
              secondaryLabel: `${asc?.empCode || v.EmpCode || '—'} • ${asc?.clientName || '—'}`,
              changedFields: Object.keys(v).filter((k) => k !== 'EmpCode'),
              notes,
            };
          }}
          onCommit={(rows) => {
            const maxD = cycleMeta.daysInMonth;
            let matched = 0;
            const nextPatch: Record<string, CycleAssociateOverride> = { ...(cycleOverrides[activeCycle] ?? {}) };

            rows.forEach((row) => {
              const v = row.values;
              const asc = associates.find(
                (a) => a.empCode.toLowerCase() === (v.EmpCode ?? '').toLowerCase()
              );
              if (!asc || !canEditRow(asc.id)) return;
              matched += 1;
              const cur = nextPatch[asc.id] ?? {};
              const payD = parseNumCell(v.PayableDays);
              const billD = parseNumCell(v.BillableDays);
              const otHrs = parseNumCell(v.OvertimeHours);
              const varInc = parseNumCell(v.VariableIncentive);
              const recAmt = parseNumCell(v.AdhocRecovery);
              const arrAmt = parseNumCell(v.ArrearsAmount);
              const hold = parseBoolCell(v.SalaryHold);
              const supp = parseBoolCell(v.SupplementaryBatch);

              nextPatch[asc.id] = {
                ...cur,
                ...(payD !== undefined ? { payableDays: Math.min(maxD, Math.max(0, payD)) } : {}),
                ...(billD !== undefined ? { billableDays: Math.min(maxD, Math.max(0, billD)) } : {}),
                ...(otHrs !== undefined ? { overtimeHours: Math.max(0, otHrs) } : {}),
                ...(v.TimesheetStatus === 'Approved' || v.TimesheetStatus === 'Pending Client' || v.TimesheetStatus === 'Flagged'
                  ? { timesheetStatus: v.TimesheetStatus }
                  : {}),
                ...(varInc !== undefined ? { variableIncentive: Math.max(0, varInc) } : {}),
                ...(v.VariableIncentiveLabel !== undefined ? { variableIncentiveLabel: v.VariableIncentiveLabel } : {}),
                ...(recAmt !== undefined ? { adhocRecovery: Math.max(0, recAmt) } : {}),
                ...(v.AdhocRecoveryReason !== undefined ? { adhocRecoveryReason: v.AdhocRecoveryReason } : {}),
                ...(arrAmt !== undefined ? { arrearsAmount: Math.max(0, arrAmt) } : {}),
                ...(v.ArrearsReason !== undefined ? { arrearsReason: v.ArrearsReason } : {}),
                ...(hold !== undefined ? { salaryHold: hold } : {}),
                ...(v.SalaryHoldReason !== undefined ? { salaryHoldReason: v.SalaryHoldReason } : {}),
                ...(supp !== undefined ? { supplementaryBatch: supp } : {}),
              };
            });

            setCycleOverrides((prev) => ({ ...prev, [activeCycle]: nextPatch }));
            logAudit(activeUser.fullName, `Smart bulk updated attendance/adjustments for ${matched} associate(s) (${activeCycle})`);
            setBulkAttOpen(false);
            toast('Bulk Attendance Applied', `Updated ${matched} unlocked associate(s) for ${activeCycle}.`);
          }}
          onClose={() => setBulkAttOpen(false)}
        />
      )}
      {selInvModalOpen && (
        <SelectedInvoiceModal
          dark={dark}
          selectedRows={scopedPayroll.filter((r) => selectedRowIds.includes(r.associateId))}
          onClose={() => setSelInvModalOpen(false)}
          onSuccess={() => {
            setSelInvModalOpen(false);
            setSelectedRowIds([]);
          }}
        />
      )}
      {splitCycleOpen && (
        <SplitCycleModal dark={dark} onClose={() => setSplitCycleOpen(false)} />
      )}
      {arrearsModalOpen && (
        <ArrearsCalculatorModal dark={dark} onClose={() => setArrearsModalOpen(false)} />
      )}
      {bulkArrearsOpen && (
        <BulkArrearsModal
          dark={dark}
          cycle={activeCycle}
          scopeLabel="External Associates"
          members={scopedResolvedAssociates}
          onClose={() => setBulkArrearsOpen(false)}
          onApply={(entries, mode) => {
            const byId = new Map(scopedResolvedAssociates.map((a) => [a.id, a]));
            entries.forEach((e) => {
              const cur = byId.get(e.associateId)?.arrearsAmount || 0;
              patchCycleOverride(e.associateId, {
                arrearsAmount: mode === 'add' ? cur + e.arrearsAmount : e.arrearsAmount,
                arrearsReason: e.arrearsReason,
              });
            });
            const tot = entries.reduce((s, e) => s + e.arrearsAmount, 0);
            logAudit(activeUser.fullName, `Applied Bulk Arrears (${inr(tot)}) to ${entries.length} associate(s) for ${activeCycle}`);
            toast('Bulk Arrears Applied', `Updated ${entries.length} associate(s) (+${inr(tot)}) in ${activeCycle}.`);
          }}
        />
      )}
      {publishCtrlOpen && (
        <PayslipPublishControlModal
          dark={dark}
          cycle={activeCycle}
          scope="associates"
          clientRows={clients.map((c) => ({
            id: c.id,
            name: c.name,
            isLocked: isCycleLocked || getClientCycleStatus(c.id) === 'Locked',
            headcount: associates.filter((a) => a.clientId === c.id && a.status !== 'Pre-Joining').length,
          }))}
          onClose={() => setPublishCtrlOpen(false)}
        />
      )}
      {jvModalOpen && (
        <AccountingJvAndPnlModal dark={dark} onClose={() => setJvModalOpen(false)} />
      )}
      {dispatchModalOpen && (
        <BulkDispatchModal
          dark={dark}
          scopedAssociates={scopedResolvedAssociates}
          selectedIds={selectedRowIds}
          onClose={() => setDispatchModalOpen(false)}
        />
      )}

      {/* ENTERPRISE CLIENT LOCK MANAGER MODAL (SCALES TO 2,500+ CLIENTS) */}
      {lockMgrOpen && (
        <Modal
          title={`Client Payroll Lock Manager — ${activeCycle}`}
          subtitle={`Locked: ${clientLockSummary.locked} • Verified: ${clientLockSummary.verified} • Draft: ${clientLockSummary.draft} (${clientLockSummary.total} total clients)`}
          onClose={() => setLockMgrOpen(false)}
          dark={dark}
          maxW="max-w-4xl"
        >
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className={`w-3.5 h-3.5 absolute left-2.5 top-2 ${muted}`} />
                  <input
                    value={lockMgrSearch}
                    onChange={(e) => {
                      setLockMgrSearch(e.target.value);
                      setLockMgrPage(1);
                    }}
                    placeholder="Search client name, code, state..."
                    className={`w-56 rounded-lg border pl-8 pr-2.5 py-1.5 text-xs outline-none ${inp}`}
                  />
                </div>
                <select
                  aria-label="Filter Clients by Lock Status"
                  value={lockMgrStatusFilter}
                  onChange={(e) => {
                    setLockMgrStatusFilter(e.target.value as 'ALL' | 'Draft' | 'Verified' | 'Locked');
                    setLockMgrPage(1);
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inp}`}
                >
                  <option value="ALL">All Statuses ({clientLockSummary.total})</option>
                  <option value="Draft">Draft ({clientLockSummary.draft})</option>
                  <option value="Verified">Verified ({clientLockSummary.verified})</option>
                  <option value="Locked">Locked ({clientLockSummary.locked})</option>
                </select>
              </div>

              {lockMgrSelectedIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-indigo-300">{lockMgrSelectedIds.length} selected:</span>
                  <button
                    type="button"
                    onClick={() => {
                      lockMgrSelectedIds.forEach((cid) => setClientCycleStatus(cid, 'Verified'));
                      setLockMgrSelectedIds([]);
                      toast('Clients Verified', `Marked ${lockMgrSelectedIds.length} client(s) Verified.`);
                    }}
                    className="rounded-lg bg-cyan-600 hover:bg-cyan-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Verify
                  </button>
                  {effectivePermissions.canLockPayroll && (
                    <button
                      type="button"
                      onClick={() => {
                        let okCnt = 0;
                        lockMgrSelectedIds.forEach((cid) => {
                          if (lockClientPayroll(cid, false)) okCnt += 1;
                        });
                        setLockMgrSelectedIds([]);
                        toast('Bulk Lock Complete', `Locked ${okCnt} of ${lockMgrSelectedIds.length} client(s).`);
                      }}
                      className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                    >
                      Lock
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!isSuperAdmin || isCycleLocked}
                    title={isSuperAdmin ? 'Super Admin: Unlock selected clients' : 'Super Admin Only'}
                    onClick={() => {
                      if (!isSuperAdmin) return;
                      lockMgrSelectedIds.forEach((cid) => setClientCycleStatus(cid, 'Draft'));
                      setLockMgrSelectedIds([]);
                      toast('Clients Unlocked', `Reopened ${lockMgrSelectedIds.length} client(s) in Draft.`, 'warning');
                    }}
                    className="rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Unlock
                  </button>
                </div>
              )}
            </div>

            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="pl-3 py-2.5 w-8">
                        <input
                          type="checkbox"
                          checked={
                            pagedLockClients.length > 0 &&
                            pagedLockClients.every((c) => lockMgrSelectedIds.includes(c.id))
                          }
                          onChange={(e) =>
                            setLockMgrSelectedIds(
                              e.target.checked ? pagedLockClients.map((c) => c.id) : []
                            )
                          }
                        />
                      </th>
                      <th className="px-3 py-2.5">Client &amp; State</th>
                      <th className="px-3 py-2.5 text-right">Headcount</th>
                      <th className="px-3 py-2.5">Lock Status</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                    {pagedLockClients.length === 0 ? (
                      <tr>
                        <td colSpan={5} className={`px-4 py-8 text-center ${muted}`}>
                          No clients match your search or status filter.
                        </td>
                      </tr>
                    ) : (
                      pagedLockClients.map((cli) => {
                        const st = getClientCycleStatus(cli.id);
                        const hc = resolvedAssociates.filter((a) => a.clientId === cli.id).length;
                        return (
                          <tr key={cli.id} className="hover:bg-indigo-500/5">
                            <td className="pl-3 py-2.5">
                              <input
                                type="checkbox"
                                checked={lockMgrSelectedIds.includes(cli.id)}
                                onChange={(e) =>
                                  setLockMgrSelectedIds((prev) =>
                                    e.target.checked
                                      ? [...prev, cli.id]
                                      : prev.filter((id) => id !== cli.id)
                                  )
                                }
                              />
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-bold">
                                {cli.name}{' '}
                                {cli.clientCode && (
                                  <span className={`font-mono text-[10px] ${muted}`}>({cli.clientCode})</span>
                                )}
                              </div>
                              <div className={`text-[10px] ${muted}`}>{cli.state} • Cut-Off Day {cli.attendanceCycleStartDay ?? 1}</div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold">{hc}</td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  st === 'Locked'
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : st === 'Verified'
                                    ? 'bg-cyan-500/15 text-cyan-300'
                                    : 'bg-amber-500/15 text-amber-300'
                                }`}
                              >
                                {st === 'Locked' && <Lock className="w-2.5 h-2.5" />}
                                {st}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setClientFilter(cli.id);
                                    setPage(1);
                                    setLockMgrOpen(false);
                                  }}
                                  className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr} hover:border-indigo-500 text-indigo-300`}
                                >
                                  View Payroll
                                </button>
                                {st !== 'Locked' ? (
                                  <button
                                    type="button"
                                    disabled={!effectivePermissions.canLockPayroll}
                                    onClick={() => {
                                      setLockMgrOpen(false);
                                      setGateModal({ open: true, targetClientId: cli.id, allowOverride: false });
                                    }}
                                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                                  >
                                    Lock
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={!isSuperAdmin || isCycleLocked}
                                    title={isSuperAdmin ? 'Super Admin: Unlock client payroll' : 'Super Admin Only'}
                                    onClick={() => {
                                      if (!isSuperAdmin) return;
                                      setClientCycleStatus(cli.id, 'Draft');
                                    }}
                                    className="rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                                  >
                                    {isSuperAdmin ? 'Unlock' : 'Locked'}
                                  </button>
                                )}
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

            {lockMgrTotalPages > 1 && (
              <div className="flex items-center justify-between text-[11px]">
                <span className={muted}>
                  Page {safeLockMgrPage} of {lockMgrTotalPages} ({filteredLockClients.length} clients)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeLockMgrPage <= 1}
                    onClick={() => setLockMgrPage((p) => Math.max(1, p - 1))}
                    className={`rounded-lg border px-2.5 py-1 font-bold disabled:opacity-40 cursor-pointer ${bdr}`}
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={safeLockMgrPage >= lockMgrTotalPages}
                    onClick={() => setLockMgrPage((p) => Math.min(lockMgrTotalPages, p + 1))}
                    className={`rounded-lg border px-2.5 py-1 font-bold disabled:opacity-40 cursor-pointer ${bdr}`}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {lineageAsc && (
        <LineageDrawerModal
          dark={dark}
          associate={lineageAsc}
          onClose={() => setLineageAsc(null)}
        />
      )}
    </>
  );
};
