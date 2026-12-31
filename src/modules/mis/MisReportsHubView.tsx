import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Flag,
  FolderArchive,
  HeartPulse,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { getTodayIso } from '../../config/statutory.config';
import type { NavSection } from '../../types/hrms.types';
import { downloadMultiSheetXlsx } from '../../engine/attendanceExport.engine';
import { downloadFile, inr } from '../../engine/formatters';
import {
  buildEpfoExitForm10Csv,
  buildStatutoryFormRegisterCsv,
  buildTpaInsuranceEndorsementCsv,
  parseBankReverseFeedCsv,
  type BankReverseFeedRow,
} from '../../engine/misReports.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { KpiCard } from '../../components/ui/KpiCard';
import { YearEndStatutoryPanel } from './YearEndStatutoryPanel';
import { notifyAuxStoreChanged } from '../../services/auxiliaryStore';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { useRequisitions } from '../../services/requisitions.store';
import { useConsultants } from '../../services/consultants.store';
import { useInternalStaff } from '../../services/internalStaff.store';
import { useDailyAttendance } from '../../services/attendance.store';
import { resolveCycleAssociate } from '../../engine/payroll.engine';
import { resolveCoreCycleMember } from '../coreTeam/coreTeamHelpers';
import {
  buildAdvancesRegisterCsv,
  buildAdvisorsPayoutMisCsv,
  buildAssociatesMasterCsv,
  buildAtsCandidatesCsv,
  buildAuditLogsCsv,
  buildClaimsRegisterCsv,
  buildClientPosRegisterCsv,
  buildClientsMasterCsv,
  buildComplianceRegisterCsv,
  buildDnrWatchlistCsv,
  buildExtensionsRegisterCsv,
  buildFlagsRegisterCsv,
  buildFnfRegisterCsv,
  buildInvoicesRegisterCsv,
  buildLeavesRegisterCsv,
  buildNotesRegisterCsv,
  buildPayrollRegisterCsv,
  buildRedeploymentsRegisterCsv,
  buildRequisitionsRegisterCsv,
  buildRevisionsRegisterCsv,
  buildUnifiedAttendanceRegisterCsv,
  downloadFullMisDataPackZip,
} from '../../engine/misDataExport.engine';
import { storageRepo } from '../../services/storageRepository';

const BANK_FEED_STORAGE_KEY = 'apxio_bank_reverse_feed_v1';
const TPA_DEL_DONE_KEY = 'apxio_tpa_deletions_done_v1';

const loadTpaDeletionsDone = (): Record<string, string> => {
  try {
    const raw = storageRepo.getItem(TPA_DEL_DONE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const loadSavedFeed = (): Record<string, BankReverseFeedRow[]> => {
  try {
    const raw = storageRepo.getItem(BANK_FEED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, BankReverseFeedRow[]>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const MisReportsHubView: React.FC<{ dark: boolean; onNavigate?: (section: NavSection) => void }> = ({ dark, onNavigate }) => {
  const {
    activeCycle,
    cycleOverrides,
    fnfLwdMap,
    patchCycleOverride,
    clients,
    associates,
    payrollRows,
    leavesMap,
    claims,
    fnfs,
    advances,
    extensions,
    salaryRevisions,
    redeployments,
    candidates,
    invoices,
    notes,
    compliance,
    flags,
    dnrList,
    auditLogs,
    activeUser,
    logAudit,
    effectivePermissions,
    raiseFlag,
    toast,
  } = useWorkspace();
  const { requisitions } = useRequisitions();
  const { advisors } = useConsultants();
  const { staff: coreStaff, cycleOverrides: coreCycleOverrides } = useInternalStaff();
  const { attendanceMap } = useDailyAttendance();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [misTab, setMisTab] = useState<'statutory' | 'exports' | 'reconciler' | 'yearend'>('exports');
  const [clientFilter, setClientFilter] = useState('ALL');
  const [workforceFilter, setWorkforceFilter] = useState<'ALL' | 'Associate' | 'Core Team' | 'Advisor'>('ALL');
  const [filterMode, setFilterMode] = useState<'cycle' | 'fy_range' | 'as_on_date'>('cycle');
  const [feedByCycle, setFeedByCycle] = useState<Record<string, BankReverseFeedRow[]>>(loadSavedFeed);
  const [tpaDeletedMap, setTpaDeletedMap] = useState<Record<string, string>>(loadTpaDeletionsDone);

  const sampleCode = associates.find((a) => a.empCode)?.empCode ?? '1000001';
  const sampleName = associates.find((a) => a.empCode)?.fullName ?? 'Sample Associate';
  const [reverseCsv, setReverseCsv] = useState(
    `${sampleCode},${sampleName},32500,HDFCR52026120100192,Credited,NEFT Settled\n1000002,Test Bounced,24800,,Bounced,Invalid IFSC / Dormant Account`
  );

  useEffect(() => {
    try {
      storageRepo.setItem(BANK_FEED_STORAGE_KEY, JSON.stringify(feedByCycle));
      notifyAuxStoreChanged(BANK_FEED_STORAGE_KEY);
    } catch {
      // Ignore storage quota issues
    }
  }, [feedByCycle]);

  const scopedAssociates = useMemo(
    () =>
      associates.filter(
        (a) => clientFilter === 'ALL' || a.clientId === clientFilter
      ),
    [associates, clientFilter]
  );

  const resolvedScopedAssociates = useMemo(
    () =>
      scopedAssociates.map((a) =>
        resolveCycleAssociate(a, activeCycle, cycleOverrides, fnfLwdMap.get(a.id))
      ),
    [scopedAssociates, activeCycle, cycleOverrides, fnfLwdMap]
  );

  const resolvedCoreStaff = useMemo(
    () =>
      coreStaff.map((s) =>
        resolveCoreCycleMember(s, activeCycle, coreCycleOverrides[activeCycle]?.[s.id])
      ),
    [coreStaff, activeCycle, coreCycleOverrides]
  );

  const totalEveryoneAttendanceCount = useMemo(
    () =>
      resolvedScopedAssociates.filter((a) => a.status !== 'Pre-Joining').length +
      (clientFilter === 'ALL' ? resolvedCoreStaff.filter((s) => s.status !== 'Pre-Joining').length : 0),
    [resolvedScopedAssociates, resolvedCoreStaff, clientFilter]
  );

  const scopedPayroll = useMemo(() => {
    const ids = new Set(scopedAssociates.map((a) => a.id));
    return payrollRows.filter((r) => ids.has(r.associateId));
  }, [payrollRows, scopedAssociates]);

  const scopedFnfs = useMemo(() => {
    if (clientFilter === 'ALL') return fnfs;
    const cliName = clients.find((c) => c.id === clientFilter)?.name;
    return fnfs.filter((f) => f.clientName === cliName);
  }, [fnfs, clientFilter, clients]);

  const scopedAdvances = useMemo(() => {
    if (clientFilter === 'ALL') return advances;
    const cliName = clients.find((c) => c.id === clientFilter)?.name;
    return advances.filter((adv) => adv.clientName === cliName);
  }, [advances, clientFilter, clients]);

  const selectedClientObj = useMemo(
    () => (clientFilter === 'ALL' ? null : clients.find((c) => c.id === clientFilter) ?? null),
    [clients, clientFilter]
  );
  const scopeLabel = selectedClientObj ? selectedClientObj.name : 'All_Clients';
  const scopedClients = useMemo(
    () => (selectedClientObj ? [selectedClientObj] : clients),
    [clients, selectedClientObj]
  );
  const scopedClaims = useMemo(
    () => (selectedClientObj ? claims.filter((c) => c.clientName === selectedClientObj.name) : claims),
    [claims, selectedClientObj]
  );
  const scopedExtensions = useMemo(
    () => (selectedClientObj ? extensions.filter((e) => e.clientName === selectedClientObj.name) : extensions),
    [extensions, selectedClientObj]
  );
  const scopedRevisions = useMemo(
    () => (selectedClientObj ? salaryRevisions.filter((r) => r.clientName === selectedClientObj.name) : salaryRevisions),
    [salaryRevisions, selectedClientObj]
  );
  const scopedRedeployments = useMemo(
    () =>
      selectedClientObj
        ? redeployments.filter(
            (r) => r.toClientId === selectedClientObj.id || r.fromClientId === selectedClientObj.id
          )
        : redeployments,
    [redeployments, selectedClientObj]
  );
  const scopedRequisitions = useMemo(
    () => (selectedClientObj ? requisitions.filter((r) => r.clientId === selectedClientObj.id) : requisitions),
    [requisitions, selectedClientObj]
  );
  const scopedAdvisors = useMemo(
    () => (selectedClientObj ? advisors.filter((a) => a.clientId === selectedClientObj.id) : advisors),
    [advisors, selectedClientObj]
  );
  const scopedCandidates = useMemo(
    () => (selectedClientObj ? candidates.filter((c) => c.clientId === selectedClientObj.id) : candidates),
    [candidates, selectedClientObj]
  );
  const scopedInvoices = useMemo(
    () => (selectedClientObj ? invoices.filter((i) => i.clientId === selectedClientObj.id) : invoices),
    [invoices, selectedClientObj]
  );
  const scopedNotes = useMemo(
    () => (selectedClientObj ? notes.filter((n) => n.clientId === selectedClientObj.id) : notes),
    [notes, selectedClientObj]
  );
  const scopedFlags = useMemo(
    () => (selectedClientObj ? flags.filter((f) => f.clientName === selectedClientObj.name) : flags),
    [flags, selectedClientObj]
  );

  const cycleFeedRows = feedByCycle[activeCycle] ?? [];
  const creditedRows = cycleFeedRows.filter((r) => r.status === 'Credited');
  const bouncedRows = cycleFeedRows.filter((r) => r.status === 'Bounced');

  const triggerDownload = (res: { filename: string; content: string; rowCount: number }, label: string): void => {
    if (res.rowCount === 0) {
      toast('No Rows Available', `No matching records found to export ${label}.`, 'warning');
      return;
    }
    downloadFile(res.filename, res.content, 'text/csv');
    toast(`${label} Exported`, `Downloaded ${res.rowCount} row(s) (${res.filename}).`);
  };

  const handleImportReverseFeed = (): void => {
    const parsed = parseBankReverseFeedCsv(reverseCsv, associates);
    if (parsed.length === 0) {
      toast('Empty Reverse Feed', 'Paste at least one valid bank MIS CSV row.', 'warning');
      return;
    }
    setFeedByCycle((prev) => ({ ...prev, [activeCycle]: parsed }));
    const bouncedCount = parsed.filter((r) => r.status === 'Bounced').length;
    toast(
      'Bank Reverse-Feed Reconciled',
      `${parsed.length} rows processed (${parsed.length - bouncedCount} Credited • ${bouncedCount} Bounced).`,
      bouncedCount > 0 ? 'warning' : 'success'
    );
  };

  const flagBouncedRow = (row: BankReverseFeedRow): void => {
    raiseFlag({
      channel: 'Internal Flag',
      category: 'Missing Bank A/C or UAN Before Payroll',
      priority: 'Urgent',
      title: `Salary Bounced in Bank NEFT: ${row.associateName} (${row.empCode}) — ${inr(row.amount)}`,
      description: `Cycle ${activeCycle} NEFT payout bounced. Bank Reason: "${row.reason}". Verify full 9–18 digit Bank A/C & 11-char IFSC in Associate 360° and re-queue in Supplementary Batch 2.`,
      assignedToRole: 'HR Ops',
      linkedModule: 'payroll',
      linkedEntityRef: row.empCode,
      linkedEntityName: row.associateName,
      clientName: row.clientName,
    });
  };

  const queueBouncedToBatch2 = (row: BankReverseFeedRow): void => {
    const asc = associates.find(
      (a) => a.empCode.toLowerCase() === row.empCode.trim().toLowerCase()
    );
    if (!asc) {
      toast('Associate Not Found', `No associate found with EmpCode ${row.empCode}.`, 'warning');
      return;
    }
    patchCycleOverride(asc.id, { supplementaryBatch: true, salaryHold: false });
    logAudit(
      activeUser.fullName,
      `Queued bounced NEFT salary ${asc.fullName} (${asc.empCode}) into Payroll Batch 2 (${activeCycle})`
    );
    toast(
      'Queued to Payroll Batch 2',
      `${asc.fullName} (${asc.empCode}) is now tagged for Supplementary Batch 2 NEFT retry.`
    );
  };

  const queueAllBouncedToBatch2 = (): void => {
    let queued = 0;
    bouncedRows.forEach((row) => {
      const asc = associates.find(
        (a) => a.empCode.toLowerCase() === row.empCode.trim().toLowerCase()
      );
      if (asc) {
        patchCycleOverride(asc.id, { supplementaryBatch: true, salaryHold: false });
        queued += 1;
      }
    });
    if (queued === 0) {
      toast('No Matching Associates', 'None of the bounced EmpCodes matched active associates.', 'warning');
      return;
    }
    logAudit(
      activeUser.fullName,
      `Auto-queued ${queued} bounced Bank NEFT salary row(s) into Payroll Batch 2 (${activeCycle})`
    );
    toast(
      `Queued ${queued} Row(s) to Batch 2`,
      `Export "Bank NEFT — Batch 2 Supplementary" from Payroll Engine once bank details are verified.`
    );
  };

  const activeInsuredCount = scopedAssociates.filter(
    (a) => a.status !== 'Pre-Joining' && a.status !== 'Exited' && a.insuranceMonthlyCost > 0
  ).length;
  // Auto-Queue: Exited or F&F-initiated insured associates awaiting TPA deletion
  const tpaDeletionQueue = useMemo(() => {
    const fnfByAsc = new Map(scopedFnfs.map((f) => [f.associateId, f]));
    return scopedAssociates
      .filter((a) => {
        if (a.status === 'Pre-Joining' || a.insuranceMonthlyCost <= 0) return false;
        return a.status === 'Exited' || fnfByAsc.has(a.id);
      })
      .map((a) => {
        const fnf = fnfByAsc.get(a.id);
        return {
          associateId: a.id,
          empCode: a.empCode || a.applicationRef || 'EMP',
          fullName: a.fullName,
          clientName: a.clientName,
          lwd: fnf?.lastWorkingDay ?? a.contractEndDate,
          monthlyPremium: a.insuranceMonthlyCost,
          submittedOn: tpaDeletedMap[a.id] ?? null,
        };
      });
  }, [scopedAssociates, scopedFnfs, tpaDeletedMap]);

  const pendingTpaDeletions = useMemo(
    () => tpaDeletionQueue.filter((q) => !q.submittedOn),
    [tpaDeletionQueue]
  );

  const markTpaDeletionSubmitted = (ids: string[]): void => {
    if (ids.length === 0) return;
    const today = getTodayIso();
    setTpaDeletedMap((prev) => {
      const next = { ...prev };
      ids.forEach((id) => {
        next[id] = today;
      });
      try {
        storageRepo.setItem(TPA_DEL_DONE_KEY, JSON.stringify(next));
        notifyAuxStoreChanged(TPA_DEL_DONE_KEY);
      } catch {
        // ignore
      }
      return next;
    });
    logAudit(activeUser.fullName, `Marked ${ids.length} exited associate(s) as TPA Insurance Deletion Submitted`);
    toast('TPA Deletion Logged', `Marked ${ids.length} exit(s) submitted to TPA to stop monthly premium billing.`);
  };

  const potentialSavingsOnExits = pendingTpaDeletions.reduce((s, q) => s + q.monthlyPremium, 0);

  return (
    <>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">MIS &amp; Statutory Reports Hub</h1>
          <PageInfoPopover
            dark={dark}
            summary={`Master MIS exports, statutory registers & bank reconciler (${activeCycle})`}
            items={[
              'Full Data Export Center: download CSVs or 1-click Full MIS ZIP across all 20 datasets',
              'TPA Insurance Additions/Deletions & EPFO Exit Form 10',
              'Statutory Labour Registers (Form A, B, C, D) & Year-End Form 16 / 24Q',
              'Bank NEFT Reverse-Feed UTR & Bounced Salary Reconciler',
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold outline-none ${inp}`}
          >
            <option value="ALL">All Clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <div className={`inline-flex rounded-xl border p-1 ${bdr}`}>
            <button
              type="button"
              onClick={() => setMisTab('statutory')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                misTab === 'statutory' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              Insurance, EPFO &amp; Form A–D
            </button>
            <button
              type="button"
              onClick={() => setMisTab('exports')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                misTab === 'exports' ? 'bg-violet-600 text-white shadow' : muted
              }`}
            >
              All Data Exports (CSV / ZIP)
            </button>
            <button
              type="button"
              onClick={() => setMisTab('reconciler')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                misTab === 'reconciler' ? 'bg-emerald-600 text-white shadow' : muted
              }`}
            >
              Bank UTR Reconciler ({cycleFeedRows.length})
            </button>
            <button
              type="button"
              onClick={() => setMisTab('yearend')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                misTab === 'yearend' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              Year-End: Form 16, 24Q &amp; Bonus
            </button>
          </div>
        </div>
      </div>

      {/* Smart Context Filter Bar & Active Workspace Shortcuts */}
      <div className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${card}`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-[11px] font-bold ${muted}`}>Report Window:</span>
          {(
            [
              ['cycle', `Payroll Cycle (${activeCycle})`],
              ['fy_range', 'FY 2026-27 Range'],
              ['as_on_date', 'As-On-Date Snapshot (Live)'],
            ] as const
          ).map(([modeKey, modeLabel]) => (
            <button
              key={modeKey}
              type="button"
              onClick={() => setFilterMode(modeKey)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                filterMode === modeKey ? 'bg-indigo-600 text-white shadow' : `border ${bdr} ${muted}`
              }`}
            >
              {modeLabel}
            </button>
          ))}
          <select
            value={workforceFilter}
            onChange={(e) => setWorkforceFilter(e.target.value as 'ALL' | 'Associate' | 'Core Team' | 'Advisor')}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${inp}`}
          >
            <option value="ALL">Workforce: All Types</option>
            <option value="Associate">Associates Only</option>
            <option value="Core Team">Core Team Only</option>
            <option value="Advisor">Advisors Only</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onNavigate && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('all_attendance')}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold text-cyan-400 hover:border-cyan-500 cursor-pointer ${bdr}`}
              >
                All-Staff Attendance →
              </button>
              <button
                type="button"
                onClick={() => onNavigate('compliance')}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold text-rose-400 hover:border-rose-500 cursor-pointer ${bdr}`}
              >
                Insurance Desk →
              </button>
              <button
                type="button"
                onClick={() => onNavigate('bank_recon')}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold text-emerald-400 hover:border-emerald-500 cursor-pointer ${bdr}`}
              >
                Bank Reconciliation →
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              const wfRows = [
                ...(workforceFilter === 'ALL' || workforceFilter === 'Associate'
                  ? scopedAssociates.map((a) => [
                      a.empCode || a.applicationRef || a.id,
                      a.fullName,
                      'Associate',
                      a.clientName,
                      a.role,
                      a.location,
                      a.state,
                      a.status,
                      a.monthlyGross,
                    ])
                  : []),
                ...(workforceFilter === 'ALL' || workforceFilter === 'Core Team'
                  ? resolvedCoreStaff.map((s) => [
                      s.empCode || s.applicationRef || s.id,
                      s.fullName,
                      'Core Team',
                      s.department || 'Core Team',
                      s.role,
                      s.location,
                      s.state,
                      s.status,
                      s.monthlyGross,
                    ])
                  : []),
                ...(workforceFilter === 'ALL' || workforceFilter === 'Advisor'
                  ? scopedAdvisors.map((adv) => [
                      adv.empCode || adv.id,
                      adv.fullName,
                      'Advisor',
                      adv.clientName || 'Internal Advisory',
                      adv.role,
                      adv.location,
                      adv.state,
                      adv.status,
                      adv.monthlyGross,
                    ])
                  : []),
              ];
              downloadMultiSheetXlsx(`Apxio_MIS_Master_${activeCycle.replace(/\s+/g, '_')}.xlsx`, [
                {
                  name: 'Workforce_Master',
                  headers: ['EmpCode', 'FullName', 'WorkforceType', 'ClientOrDept', 'Role', 'Location', 'State', 'Status', 'MonthlyGrossINR'],
                  rows: wfRows,
                },
                {
                  name: 'Payroll_Register',
                  headers: ['EmpCode', 'FullName', 'WorkforceType', 'Client', 'PayableDays', 'EarnedGrossINR', 'NetTakeHomeINR', 'EmployerCTCINR'],
                  rows: scopedPayroll.map((p) => [
                    p.empCode,
                    p.fullName,
                    'Associate',
                    p.clientName,
                    p.payableDays,
                    p.earnedGross,
                    p.netTakeHome,
                    p.totalEmployerCTC,
                  ]),
                },
                {
                  name: 'Client_Invoices',
                  headers: ['InvoiceNo', 'Client', 'BillingMonth', 'Category', 'TaxableINR', 'GstINR', 'TotalINR', 'Stage'],
                  rows: scopedInvoices.map((inv) => [
                    inv.invoiceNo,
                    inv.clientName,
                    inv.billingMonth,
                    inv.category,
                    inv.taxableValue,
                    inv.gstAmount,
                    inv.totalAmount,
                    inv.workflowStage || inv.irnStatus,
                  ]),
                },
              ]);
              logAudit(activeUser.fullName, `Exported Multi-Sheet MIS Excel Workbook (${filterMode}, ${workforceFilter})`);
              toast('MIS Excel Exported', `Downloaded 3-sheet Excel workbook (${wfRows.length} workforce rows).`);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Master Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Active Insured Members"
          value={`${activeInsuredCount}`}
          sub="Eligible for TPA Addition CSV"
          accent="text-fuchsia-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Exit Premium Leakage Guard"
          value={`${inr(potentialSavingsOnExits)}/mo`}
          sub={`${scopedFnfs.length} exit(s) for TPA Deletion CSV`}
          accent="text-emerald-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="EPFO Exit Form 10 Queue"
          value={`${scopedFnfs.length} Exits`}
          sub="Ready for Unified Portal DOE upload"
          accent="text-cyan-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Bank NEFT Reconciled"
          value={`${creditedRows.length} Credited`}
          sub={bouncedRows.length > 0 ? `⚠ ${bouncedRows.length} Bounced payout(s)` : 'Zero bounced salaries'}
          accent={bouncedRows.length > 0 ? 'text-rose-400' : 'text-emerald-400'}
          cardCls={card}
          mutedCls={muted}
        />
      </div>

      {/* TAB 1: TPA INSURANCE, EPFO FORM 10 & STATUTORY FORM A/B/C/D */}
      {misTab === 'statutory' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* Card 1: TPA Insurance Endorsements */}
          <div className={`rounded-2xl border p-5 space-y-4 ${card}`}>
            <div>
              <div className="text-sm font-extrabold text-fuchsia-400 flex items-center gap-2">
                <HeartPulse className="w-4 h-4" /> TPA Insurance Monthly Endorsement Exports
              </div>
              <p className={`text-xs mt-1 ${muted}`}>
                Send monthly Additions (with Family Floater DOBs) &amp; Deletions (with Exit LWDs) to your insurance broker/TPA to claim pro-rata premium credits and stop leakage.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    buildTpaInsuranceEndorsementCsv(
                      'additions',
                      activeCycle,
                      scopedAssociates,
                      clients,
                      scopedFnfs
                    ),
                    'TPA Additions'
                  )
                }
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
              >
                <Download className="w-4 h-4" /> TPA Additions (.csv)
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    buildTpaInsuranceEndorsementCsv(
                      'deletions',
                      activeCycle,
                      scopedAssociates,
                      clients,
                      scopedFnfs
                    ),
                    'TPA Deletions'
                  )
                }
                className={`inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold cursor-pointer ${bdr} text-emerald-400 hover:bg-emerald-500/10`}
              >
                <Download className="w-4 h-4" /> TPA Deletions (.csv)
              </button>
            </div>

            {/* Auto-Queued Pending TPA Deletions */}
            <div className={`rounded-xl border p-3 space-y-2 text-xs ${bdr}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-extrabold text-emerald-400">
                  Pending TPA Deletion Auto-Queue ({pendingTpaDeletions.length} • Save {inr(potentialSavingsOnExits)}/mo)
                </span>
                {pendingTpaDeletions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => markTpaDeletionSubmitted(pendingTpaDeletions.map((q) => q.associateId))}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                  >
                    Mark All Submitted ({pendingTpaDeletions.length})
                  </button>
                )}
              </div>
              {tpaDeletionQueue.length === 0 ? (
                <div className={`text-[11px] ${muted}`}>
                  No exited or F&amp;F-initiated insured associates pending TPA deletion.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {tpaDeletionQueue.map((q) => (
                    <div key={q.associateId} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <span className="font-bold">{q.fullName}</span>{' '}
                        <span className="font-mono text-indigo-400">({q.empCode})</span>
                        <span className={muted}> • LWD {q.lwd} • {inr(q.monthlyPremium)}/mo</span>
                      </div>
                      {q.submittedOn ? (
                        <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                          Sent {q.submittedOn}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => markTpaDeletionSubmitted([q.associateId])}
                          className={`rounded border px-2 py-0.5 text-[10px] font-bold cursor-pointer ${bdr} hover:border-emerald-500 text-emerald-400`}
                        >
                          Mark Sent
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Card 2: EPFO Exit Filing (Form 10 / Date of Exit) */}
          <div className={`rounded-2xl border p-5 space-y-4 ${card}`}>
            <div>
              <div className="text-sm font-extrabold text-cyan-400 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" /> EPFO Unified Portal Exit Filing (Form 10 / DOE)
              </div>
              <p className={`text-xs mt-1 ${muted}`}>
                Exports 12-Digit UAN, Last Working Day, and EPFO Leaving Reason Code for all exited associates (automatically excludes NAPS Apprentices).
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`text-xs font-mono ${muted}`}>
                {scopedFnfs.length} Exit Record(s) • Export Date {getTodayIso()}
              </span>
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    buildEpfoExitForm10Csv(scopedFnfs, scopedAssociates),
                    'EPFO Exit Form 10'
                  )
                }
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
              >
                <Download className="w-4 h-4" /> Export EPFO Form 10 (.csv)
              </button>
            </div>
          </div>

          {/* Card 3: Statutory Labour Registers (Form A, B, C, D) */}
          <div className={`lg:col-span-2 rounded-2xl border p-5 space-y-4 ${card}`}>
            <div>
              <div className="text-sm font-extrabold text-indigo-400 flex items-center gap-2">
                <FileText className="w-4 h-4" /> Statutory Labour Registers — Form A, Form B, Form C &amp; Form D ({activeCycle})
              </div>
              <p className={`text-xs mt-1 ${muted}`}>
                Standardized Ease of Compliance Registers required by Principal Employers and Labour Inspectors across India.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {(
                [
                  ['FormA', 'Form A — Employee Register', `${scopedAssociates.filter((a) => a.status !== 'Pre-Joining').length} confirmed staff`],
                  ['FormB', 'Form B — Wage Register', `${scopedPayroll.length} payroll rows`],
                  ['FormC', 'Form C — Loan & Recovery', `${scopedAdvances.length} advance/imprest rows`],
                  ['FormD', 'Form D — Attendance Muster', `${scopedPayroll.length} attendance rows`],
                ] as const
              ).map(([type, title, sub]) => (
                <div key={type} className={`rounded-xl border p-3.5 space-y-3 ${bdr}`}>
                  <div>
                    <div className="font-extrabold text-xs">{title}</div>
                    <div className={`text-[11px] mt-0.5 ${muted}`}>{sub}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      triggerDownload(
                        buildStatutoryFormRegisterCsv(
                          type,
                          activeCycle,
                          scopedAssociates,
                          scopedPayroll,
                          scopedAdvances
                        ),
                        title
                      )
                    }
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-3 py-2 text-xs font-bold text-indigo-300 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Export {type} (.csv)
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: COMPLETE MIS DATA EXPORT CENTER (ALL MODULES — CSV & 1-CLICK FULL ZIP) */}
      {misTab === 'exports' && (
        <div className="space-y-5">
          <div className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 ${card}`}>
            <div>
              <div className="text-sm font-extrabold text-violet-400 flex items-center gap-2">
                <FolderArchive className="w-4 h-4" /> Full MIS Master Data Pack (.zip) — {selectedClientObj ? selectedClientObj.name : 'All Clients'}
              </div>
              <p className={`text-xs mt-0.5 ${muted}`}>
                Bundles all non-empty CSV registers across Masters, Payroll ({activeCycle}), Lifecycle, Hiring, Billing &amp; Governance into one organized ZIP archive.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const res = downloadFullMisDataPackZip({
                  activeCycle,
                  scopeLabel,
                  clients: scopedClients,
                  associates: scopedAssociates,
                  payrollRows: scopedPayroll,
                  leavesMap,
                  claims: scopedClaims,
                  advances: scopedAdvances,
                  fnfs: scopedFnfs,
                  extensions: scopedExtensions,
                  salaryRevisions: scopedRevisions,
                  redeployments: scopedRedeployments,
                  requisitions: scopedRequisitions,
                  candidates: scopedCandidates,
                  invoices: scopedInvoices,
                  notes: scopedNotes,
                  compliance,
                  flags: scopedFlags,
                  dnrList,
                  auditLogs,
                  advisors: scopedAdvisors,
                  coreStaff: clientFilter === 'ALL' ? resolvedCoreStaff : [],
                  dailyAttendanceMap: attendanceMap,
                });
                logAudit(activeUser.fullName, `Exported Full MIS Data Pack ZIP (${res.filename}, ${res.fileCount} files)`);
                toast('Full MIS ZIP Downloaded', `Bundled ${res.fileCount} file(s) into ${res.filename}.`);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 px-4 py-2.5 text-xs font-bold text-white shadow cursor-pointer"
            >
              <Download className="w-4 h-4" /> Download Full MIS Pack (.zip)
            </button>
          </div>

          {(
            [
              {
                group: '1. Master Rosters (Clients & Associates)',
                color: 'text-indigo-400',
                items: [
                  {
                    title: 'Clients Master Register',
                    count: scopedClients.length,
                    sub: 'Codes, GSTIN, PAN, Rate Cards, Cut-Off & Status',
                    onExport: () => triggerDownload(buildClientsMasterCsv(scopedClients, scopedAssociates, scopeLabel), 'Clients Master'),
                  },
                  {
                    title: 'Client Sites & PO Burn-Rate',
                    count: scopedClients.reduce((s, c) => s + c.workLocations.reduce((x, l) => x + l.pos.length, 0), 0),
                    sub: 'Work locations, SEZ/LUT, PO budgets & burn %',
                    onExport: () => triggerDownload(buildClientPosRegisterCsv(scopedClients, scopeLabel), 'Client Sites & POs'),
                  },
                  {
                    title: 'Confirmed Associates Master',
                    count: scopedAssociates.filter((a) => a.status !== 'Pre-Joining').length,
                    sub: 'Full KYC, UAN, ESIC, Bank, Salary & Contract data',
                    onExport: () => triggerDownload(buildAssociatesMasterCsv(scopedAssociates, 'confirmed', scopeLabel), 'Associates Master'),
                  },
                  {
                    title: 'Pre-Joining Queue Roster',
                    count: scopedAssociates.filter((a) => a.status === 'Pre-Joining').length,
                    sub: 'Offered pre-joiners awaiting Day-1 ID allotment',
                    onExport: () => triggerDownload(buildAssociatesMasterCsv(scopedAssociates, 'prejoining', scopeLabel), 'Pre-Joiners Roster'),
                  },
                  {
                    title: 'Advisors & 194J Retainers',
                    count: scopedAdvisors.length,
                    sub: '60+ consultants, mapped clients, GST & 194J TDS',
                    onExport: () => triggerDownload(buildAdvisorsPayoutMisCsv(scopedAdvisors, scopeLabel), 'Advisors 194J Master'),
                  },
                ],
              },
              {
                group: `2. Payroll & Monthly Operations (${activeCycle})`,
                color: 'text-emerald-400',
                items: [
                  {
                    title: `Payroll Register (${activeCycle})`,
                    count: scopedPayroll.length,
                    sub: 'Gross, EPF, ESIC, PT, TDS, NTH, CTC & Margin',
                    onExport: () => triggerDownload(buildPayrollRegisterCsv(scopedPayroll, activeCycle, scopeLabel), `Payroll (${activeCycle})`),
                  },
                  {
                    title: `Unified Attendance Register (${activeCycle})`,
                    count: totalEveryoneAttendanceCount,
                    sub: 'Full 33-col bulk export (WorkforceType: Core Team / Associate, Payable/Billable/LOP, OT, shifts, punches & daily log)',
                    onExport: () =>
                      triggerDownload(
                        buildUnifiedAttendanceRegisterCsv({
                          activeCycle,
                          associates: resolvedScopedAssociates,
                          coreStaff: clientFilter === 'ALL' ? resolvedCoreStaff : [],
                          dailyAttendanceMap: attendanceMap,
                          scopeTag: scopeLabel,
                          workforceFilter: 'ALL',
                        }),
                        `Unified Attendance (${activeCycle})`
                      ),
                  },
                  {
                    title: 'Leave Balances Register',
                    count: scopedAssociates.filter((a) => a.status !== 'Pre-Joining').length,
                    sub: 'CL, SL, EL availed & pending leave requests',
                    onExport: () => triggerDownload(buildLeavesRegisterCsv(scopedAssociates, leavesMap, scopeLabel), 'Leave Balances'),
                  },
                  {
                    title: 'Reimbursements & Claims',
                    count: scopedClaims.length,
                    sub: 'Expense claims, GST, payout mode & approval status',
                    onExport: () => triggerDownload(buildClaimsRegisterCsv(scopedClaims, scopeLabel), 'Reimbursements'),
                  },
                  {
                    title: 'Salary Advances & Imprests',
                    count: scopedAdvances.length,
                    sub: 'Principal, EMI schedule, recovered & balance',
                    onExport: () => triggerDownload(buildAdvancesRegisterCsv(scopedAdvances, scopeLabel), 'Salary Advances'),
                  },
                ],
              },
              {
                group: '3. Lifecycle Events & Hiring Pipeline',
                color: 'text-cyan-400',
                items: [
                  {
                    title: 'Full & Final (F&F) Settlements',
                    count: scopedFnfs.length,
                    sub: 'Exits, LWD, EL encashment, notice & status',
                    onExport: () => triggerDownload(buildFnfRegisterCsv(scopedFnfs, scopeLabel), 'F&F Settlements'),
                  },
                  {
                    title: 'Contract Extensions Log',
                    count: scopedExtensions.length,
                    sub: 'Previous/new end dates & renewal PO refs',
                    onExport: () => triggerDownload(buildExtensionsRegisterCsv(scopedExtensions, scopeLabel), 'Contract Extensions'),
                  },
                  {
                    title: 'Salary Revisions History',
                    count: scopedRevisions.length,
                    sub: 'Old vs revised Gross, CTC, Bill Rate & Hike %',
                    onExport: () => triggerDownload(buildRevisionsRegisterCsv(scopedRevisions, scopeLabel), 'Salary Revisions'),
                  },
                  {
                    title: 'Client Redeployments Log',
                    count: scopedRedeployments.length,
                    sub: 'Zero-F&F client-to-client transfers',
                    onExport: () => triggerDownload(buildRedeploymentsRegisterCsv(scopedRedeployments, scopeLabel), 'Redeployments'),
                  },
                  {
                    title: 'Client Hiring Requests (REQ)',
                    count: scopedRequisitions.length,
                    sub: 'Open JDs, openings, Recruiter & HR Ops owners',
                    onExport: () => triggerDownload(buildRequisitionsRegisterCsv(scopedRequisitions, scopeLabel), 'Hiring Requests'),
                  },
                  {
                    title: 'ATS Candidates Pipeline',
                    count: scopedCandidates.length,
                    sub: 'Application refs, linked REQ, stages & offers',
                    onExport: () => triggerDownload(buildAtsCandidatesCsv(scopedCandidates, scopeLabel), 'ATS Candidates'),
                  },
                ],
              },
              {
                group: '4. Finance, Compliance & Governance',
                color: 'text-amber-400',
                items: [
                  {
                    title: 'Client Invoices & AR Ledger',
                    count: scopedInvoices.length,
                    sub: 'Taxable, GST, IRN stage, payments & outstanding',
                    onExport: () => triggerDownload(buildInvoicesRegisterCsv(scopedInvoices, scopeLabel), 'Client Invoices'),
                  },
                  {
                    title: 'Credit & Debit Notes',
                    count: scopedNotes.length,
                    sub: 'CN/DN adjustments against client invoices',
                    onExport: () => triggerDownload(buildNotesRegisterCsv(scopedNotes, scopeLabel), 'Credit/Debit Notes'),
                  },
                  {
                    title: 'Statutory Compliance Filings',
                    count: compliance.length,
                    sub: 'EPF, ESIC, PT, TDS 24Q, LWF & TRRN refs',
                    onExport: () => triggerDownload(buildComplianceRegisterCsv(compliance, scopeLabel), 'Compliance Filings'),
                  },
                  {
                    title: 'Support Flags & Tickets',
                    count: scopedFlags.length,
                    sub: 'Internal flags & associate helpdesk tickets',
                    onExport: () => triggerDownload(buildFlagsRegisterCsv(scopedFlags, scopeLabel), 'Support Flags'),
                  },
                  {
                    title: 'DNR / Do-Not-Rehire Watchlist',
                    count: dnrList.length,
                    sub: 'Flagged PAN/Mobile integrity records',
                    onExport: () => triggerDownload(buildDnrWatchlistCsv(dnrList, scopeLabel), 'DNR Watchlist'),
                  },
                  {
                    title: 'System Audit Logs',
                    count: auditLogs.length,
                    sub: 'Timestamped actor & action compliance trail',
                    onExport: () => triggerDownload(buildAuditLogsCsv(auditLogs, scopeLabel), 'Audit Logs'),
                  },
                ],
              },
            ] as const
          ).map((sec) => (
            <div key={sec.group} className={`rounded-2xl border p-5 space-y-3.5 ${card}`}>
              <div className={`text-sm font-extrabold ${sec.color}`}>{sec.group}</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {sec.items.map((item) => (
                  <div key={item.title} className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 ${bdr}`}>
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-xs">{item.title}</span>
                        <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
                          {item.count}
                        </span>
                      </div>
                      <div className={`text-[10px] mt-1 ${muted}`}>{item.sub}</div>
                    </div>
                    <button
                      type="button"
                      onClick={item.onExport}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-3 py-1.5 text-[11px] font-bold text-indigo-300 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" /> Export CSV
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: BANK NEFT REVERSE-FEED UTR & BOUNCED SALARY RECONCILER */}
      {misTab === 'reconciler' && (
        <div className="space-y-4">
          <div className={`rounded-2xl border p-5 space-y-3 ${card}`}>
            <div>
              <div className="text-sm font-extrabold text-emerald-400 flex items-center gap-2">
                <Upload className="w-4 h-4" /> Bank NEFT Reverse-Feed Upload ({activeCycle})
              </div>
              <p className={`text-xs mt-0.5 ${muted}`}>
                Format: <span className="font-mono">EmpCode, Name, Amount, UTR_Ref, Status(Credited/Bounced), Reason</span> — stamps UTRs &amp; flags bounced salaries for Batch 2 retry
              </p>
            </div>
            <textarea
              rows={4}
              value={reverseCsv}
              onChange={(e) => setReverseCsv(e.target.value)}
              className={`w-full rounded-xl border p-3 font-mono text-xs outline-none ${inp}`}
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              {bouncedRows.length > 0 && (
                <button
                  type="button"
                  onClick={queueAllBouncedToBatch2}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
                >
                  Queue All Bounced → Batch 2 ({bouncedRows.length})
                </button>
              )}
              <button
                type="button"
                onClick={handleImportReverseFeed}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 text-xs font-bold text-white shadow cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" /> Reconcile Bank Reverse-Feed
              </button>
            </div>
          </div>

          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="px-4 py-3">Associate &amp; EmpCode</th>
                    <th className="px-3 py-3 text-right">Amount</th>
                    <th className="px-3 py-3">Bank UTR Reference</th>
                    <th className="px-3 py-3">Status &amp; Bank Remark</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {cycleFeedRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className={`px-4 py-10 text-center ${muted}`}>
                        No bank reverse-feed reconciled for {activeCycle} yet. Paste your bank MIS CSV above and click Reconcile.
                      </td>
                    </tr>
                  ) : (
                    cycleFeedRows.map((row, idx) => (
                      <tr key={`${row.empCode}-${idx}`} className="hover:bg-indigo-500/5">
                        <td className="px-4 py-3">
                          <div className="font-bold">{row.associateName}</div>
                          <div className={`font-mono text-[10px] ${muted}`}>
                            {row.empCode} {row.clientName ? `• ${row.clientName}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold">
                          {inr(row.amount)}
                        </td>
                        <td className="px-3 py-3 font-mono text-cyan-400">
                          {row.utrRef || '—'}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              row.status === 'Credited'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : row.status === 'Bounced'
                                ? 'bg-rose-500/20 text-rose-400'
                                : 'bg-amber-500/15 text-amber-400'
                            }`}
                          >
                            {row.status === 'Bounced' && <AlertTriangle className="w-3 h-3" />}
                            {row.status}
                          </span>
                          <div className={`text-[10px] mt-0.5 ${muted}`}>{row.reason}</div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {row.status === 'Bounced' ? (
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => queueBouncedToBatch2(row)}
                                className="rounded-lg bg-cyan-600 hover:bg-cyan-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                              >
                                → Batch 2
                              </button>
                              {effectivePermissions.canRaiseFlags && (
                                <button
                                  type="button"
                                  onClick={() => flagBouncedRow(row)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                                >
                                  <Flag className="w-3 h-3" /> Flag
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-emerald-400 text-[11px] font-bold">Matched</span>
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
      {misTab === 'yearend' && (
        <YearEndStatutoryPanel dark={dark} clientFilter={clientFilter} />
      )}
    </>
  );
};
