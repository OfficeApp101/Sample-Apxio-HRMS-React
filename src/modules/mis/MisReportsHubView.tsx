import React, { useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  ShieldCheck,
} from 'lucide-react';
import { getCycleMeta, getFinancialYearLabel, getTodayIso } from '../../config/statutory.config';
import type { NavSection } from '../../types/hrms.types';
import { downloadMultiSheetXlsx } from '../../engine/attendanceExport.engine';
import { downloadFile } from '../../engine/formatters';
import {
  buildEpfoExitForm10Csv,
  buildStatutoryFormRegisterCsv,
} from '../../engine/misReports.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { KpiCard } from '../../components/ui/KpiCard';
import { BulkDocumentHubPanel } from './BulkDocumentHubPanel';
import { YearEndStatutoryPanel } from './YearEndStatutoryPanel';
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
  buildCoreTeamMasterCsv,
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
export const MisReportsHubView: React.FC<{ dark: boolean; onNavigate?: (section: NavSection, subTab?: string) => void }> = ({ dark, onNavigate }) => {
  const {
    activeCycle,
    cycleOverrides,
    fnfLwdMap,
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
    toast,
  } = useWorkspace();
  const { requisitions } = useRequisitions();
  const { advisors } = useConsultants();
  const { staff: coreStaff, cycleOverrides: coreCycleOverrides } = useInternalStaff();
  const { attendanceMap } = useDailyAttendance();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const [misTab, setMisTab] = useState<'statutory' | 'exports' | 'bulk_docs' | 'yearend'>('exports');
  const [clientFilter, setClientFilter] = useState('ALL');
  const [workforceFilter, setWorkforceFilter] = useState<'ALL' | 'Associate' | 'Core Team' | 'Advisor'>('ALL');
  const [filterMode, setFilterMode] = useState<'cycle' | 'fy_range' | 'custom_range' | 'as_on_date'>('cycle');
  const [rangeFrom, setRangeFrom] = useState<string>('');
  const [rangeTo, setRangeTo] = useState<string>('');
  const includeAsc = workforceFilter === 'ALL' || workforceFilter === 'Associate';
  const includeCore = workforceFilter === 'ALL' || workforceFilter === 'Core Team';
  const includeAdv = workforceFilter === 'ALL' || workforceFilter === 'Advisor';
  const scopedAssociates = useMemo(
    () =>
      includeAsc
        ? associates.filter((a) => clientFilter === 'ALL' || a.clientId === clientFilter)
        : [],
    [associates, clientFilter, includeAsc]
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
      includeCore && clientFilter === 'ALL'
        ? coreStaff.map((s) =>
            resolveCoreCycleMember(s, activeCycle, coreCycleOverrides[activeCycle]?.[s.id])
          )
        : [],
    [coreStaff, activeCycle, coreCycleOverrides, includeCore, clientFilter]
  );
  const totalEveryoneAttendanceCount = useMemo(
    () =>
      resolvedScopedAssociates.filter((a) => a.status !== 'Pre-Joining').length +
      resolvedCoreStaff.filter((s) => s.status !== 'Pre-Joining').length,
    [resolvedScopedAssociates, resolvedCoreStaff]
  );
  const scopedPayroll = useMemo(() => {
    const ids = new Set(scopedAssociates.map((a) => a.id));
    return payrollRows.filter((r) => ids.has(r.associateId));
  }, [payrollRows, scopedAssociates]);
  const activeFyLabel = useMemo(() => getFinancialYearLabel(activeCycle), [activeCycle]);
  const activeCycleMeta = useMemo(() => getCycleMeta(activeCycle), [activeCycle]);
  const activeCycleYm = useMemo(
    () => `${activeCycleMeta.year}-${String(activeCycleMeta.monthIndex).padStart(2, '0')}`,
    [activeCycleMeta]
  );
  const matchesWindow = (dateOrCycle?: string): boolean => {
    if (filterMode === 'as_on_date' || !dateOrCycle) return true;
    const val = dateOrCycle.trim();
    if (filterMode === 'custom_range') {
      let iso = '';
      if (/^\d{4}-\d{2}-\d{2}/.test(val)) {
        iso = val.slice(0, 10);
      } else {
        const meta = getCycleMeta(val as typeof activeCycle);
        iso = meta.firstDayIso;
      }
      if (rangeFrom && iso < rangeFrom) return false;
      if (rangeTo && iso > rangeTo) return false;
      return true;
    }
    if (filterMode === 'cycle') {
      if (val === activeCycle) return true;
      if (/^\d{4}-\d{2}/.test(val)) return val.startsWith(activeCycleYm);
      return true;
    }
    // fy_range
    if (/^\d{4}-\d{2}-\d{2}/.test(val)) {
      const y = Number(val.slice(0, 4));
      const m = Number(val.slice(5, 7));
      const fyStart = m >= 4 ? y : y - 1;
      const fyStr = `FY ${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
      return fyStr === activeFyLabel;
    }
    return getFinancialYearLabel(val as typeof activeCycle) === activeFyLabel;
  };
  const selectedClientObj = useMemo(
    () => (clientFilter === 'ALL' ? null : clients.find((c) => c.id === clientFilter) ?? null),
    [clients, clientFilter]
  );
  const scopeLabel = selectedClientObj ? selectedClientObj.name : 'All_Clients';
  const scopedClients = useMemo(
    () => (selectedClientObj ? [selectedClientObj] : clients),
    [clients, selectedClientObj]
  );
  const scopedFnfs = useMemo(() => {
    return fnfs.filter((f) => {
      if (selectedClientObj && (f.clientId ? f.clientId !== selectedClientObj.id : f.clientName !== selectedClientObj.name)) {
        return false;
      }
      return matchesWindow(f.lastWorkingDay);
    });
  }, [fnfs, selectedClientObj, filterMode, activeCycle, activeCycleYm, activeFyLabel]);
  const scopedAdvances = useMemo(() => {
    return advances.filter((adv) => {
      if (selectedClientObj && (adv.clientId ? adv.clientId !== selectedClientObj.id : adv.clientName !== selectedClientObj.name)) {
        return false;
      }
      return matchesWindow(adv.issueDate);
    });
  }, [advances, selectedClientObj, filterMode, activeCycle, activeCycleYm, activeFyLabel]);
  const scopedClaims = useMemo(
    () =>
      claims.filter((c) => {
        if (selectedClientObj && (c.clientId ? c.clientId !== selectedClientObj.id : c.clientName !== selectedClientObj.name)) {
          return false;
        }
        return matchesWindow(c.billDate);
      }),
    [claims, selectedClientObj, filterMode, activeCycle, activeCycleYm, activeFyLabel]
  );
  const scopedExtensions = useMemo(
    () =>
      selectedClientObj
        ? extensions.filter((e) => (e.clientId ? e.clientId === selectedClientObj.id : e.clientName === selectedClientObj.name))
        : extensions,
    [extensions, selectedClientObj]
  );
  const scopedRevisions = useMemo(
    () =>
      selectedClientObj
        ? salaryRevisions.filter((r) => (r.clientId ? r.clientId === selectedClientObj.id : r.clientName === selectedClientObj.name))
        : salaryRevisions,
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
    () =>
      includeAdv
        ? selectedClientObj
          ? advisors.filter((a) => a.clientId === selectedClientObj.id)
          : advisors
        : [],
    [advisors, selectedClientObj, includeAdv]
  );
  const scopedCandidates = useMemo(
    () => (selectedClientObj ? candidates.filter((c) => c.clientId === selectedClientObj.id) : candidates),
    [candidates, selectedClientObj]
  );
  const scopedInvoices = useMemo(
    () =>
      invoices.filter((i) => {
        if (selectedClientObj && i.clientId !== selectedClientObj.id) return false;
        return matchesWindow(i.billingMonth || i.issueDate);
      }),
    [invoices, selectedClientObj, filterMode, activeCycle, activeCycleYm, activeFyLabel]
  );
  const scopedNotes = useMemo(
    () =>
      notes.filter((n) => {
        if (selectedClientObj && n.clientId !== selectedClientObj.id) return false;
        return matchesWindow(n.issueDate);
      }),
    [notes, selectedClientObj, filterMode, activeCycle, activeCycleYm, activeFyLabel]
  );
  const scopedFlags = useMemo(
    () =>
      selectedClientObj
        ? flags.filter((f) => (f.clientId ? f.clientId === selectedClientObj.id : f.clientName === selectedClientObj.name))
        : flags,
    [flags, selectedClientObj]
  );
  const triggerDownload = (res: { filename: string; content: string; rowCount: number }, label: string): void => {
    if (res.rowCount === 0) {
      toast('No Rows Available', `No matching records found to export ${label}.`, 'warning');
      return;
    }
    downloadFile(res.filename, res.content, 'text/csv');
    toast(`${label} Exported`, `Downloaded ${res.rowCount} row(s) (${res.filename}).`);
  };
  return (
    <>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">MIS &amp; Statutory Reports Hub</h1>
          <PageInfoPopover
            dark={dark}
            summary={`Master MIS exports, bulk PDFs & statutory registers (${activeCycle})`}
            items={[
              'Full Data Export Center: download CSVs, Master Excel (.xlsx) or 1-click Full MIS ZIP across 20 datasets',
              'Bulk Docs & Letter Log: real PDF ZIPs for all letters/payslips/invoices/NetPay sheets + 3-sheet Dispatch Audit Excel',
              'EPFO Exit Form 10 & Statutory Labour Registers (Form A, B, C, D) + Year-End Form 16 / 24Q',
              'Active Insurance Desk lives in Compliance Hub; Two-Way Bank Reconciliation lives under Payroll & Finance',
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
              EPFO Form 10 &amp; Form A–D
            </button>
            <button
              type="button"
              onClick={() => setMisTab('exports')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                misTab === 'exports' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              All Data Exports (CSV / ZIP)
            </button>
            <button
              type="button"
              onClick={() => setMisTab('bulk_docs')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                misTab === 'bulk_docs' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              Bulk Docs &amp; Letter Log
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
              ['fy_range', `${activeFyLabel} Range`],
              ['custom_range', 'Custom Dates'],
              ['as_on_date', 'As-On-Date (Live)'],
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
          {filterMode === 'custom_range' && (
            <div className="inline-flex flex-wrap items-center gap-1.5">
              <input
                type="date"
                aria-label="Report From Date"
                value={rangeFrom}
                onChange={(e) => setRangeFrom(e.target.value)}
                className={`rounded-lg border px-2 py-1 text-[11px] font-mono ${inp}`}
              />
              <span className={muted}>→</span>
              <input
                type="date"
                aria-label="Report To Date"
                value={rangeTo}
                onChange={(e) => setRangeTo(e.target.value)}
                className={`rounded-lg border px-2 py-1 text-[11px] font-mono ${inp}`}
              />
            </div>
          )}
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
                onClick={() => onNavigate('compliance', 'insurance')}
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
          label="Unified Workforce Master"
          value={`${scopedAssociates.length + resolvedCoreStaff.length + scopedAdvisors.length}`}
          sub={`${scopedAssociates.length} Asc • ${resolvedCoreStaff.length} Core • ${scopedAdvisors.length} Adv`}
          accent="text-indigo-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Active Payroll Rows"
          value={`${scopedPayroll.length}`}
          sub={`Cycle ${activeCycle} • Form B & D ready`}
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
          label="Billed Client Invoices"
          value={`${scopedInvoices.length}`}
          sub={`${scopedNotes.length} Credit/Debit Note(s) • Bulk PDF ready`}
          accent="text-amber-400"
          cardCls={card}
          mutedCls={muted}
        />
      </div>
      {/* TAB 1: TPA INSURANCE, EPFO FORM 10 & STATUTORY FORM A/B/C/D */}
      {misTab === 'statutory' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* Card 1: EPFO Exit Filing (Form 10 / Date of Exit) */}
          <div className={`lg:col-span-2 rounded-2xl border p-5 space-y-4 ${card}`}>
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
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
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
                  coreStaff: resolvedCoreStaff,
                  dailyAttendanceMap: attendanceMap,
                  workforceFilter,
                });
                logAudit(activeUser.fullName, `Exported Full MIS Data Pack ZIP (${res.filename}, ${res.fileCount} files)`);
                toast('Full MIS ZIP Downloaded', `Bundled ${res.fileCount} file(s) into ${res.filename}.`);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 px-4 py-2.5 text-xs font-bold text-white shadow cursor-pointer"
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
                    title: 'Core Team Master Roster',
                    count: resolvedCoreStaff.length,
                    sub: 'Internal HQ staff, department, KYC, UAN & salary',
                    onExport: () => triggerDownload(buildCoreTeamMasterCsv(resolvedCoreStaff, scopeLabel), 'Core Team Master'),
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
                          coreStaff: resolvedCoreStaff,
                          dailyAttendanceMap: attendanceMap,
                          scopeTag: scopeLabel,
                          workforceFilter:
                            workforceFilter === 'Core Team'
                              ? 'Core Team'
                              : workforceFilter === 'Associate'
                              ? 'Associate'
                              : 'ALL',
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
      {misTab === 'bulk_docs' && <BulkDocumentHubPanel dark={dark} />}
      {misTab === 'yearend' && (
        <YearEndStatutoryPanel dark={dark} clientFilter={clientFilter} />
      )}
    </>
  );
};
