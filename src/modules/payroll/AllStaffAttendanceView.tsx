import React, { useMemo, useState } from 'react';
import {
  CalendarCheck,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  Search,
  Users,
} from 'lucide-react';
import {
  buildAllStaffAttendanceRecords,
  buildAllStaffDailyLogSheet,
  buildAllStaffWideSheet,
  downloadMultiSheetXlsx,
  sheetToCsvString,
  type AllStaffWorkforceType,
  type PayrollProcessingStatus,
} from '../../engine/attendanceExport.engine';
import { downloadFile } from '../../engine/formatters';
import type { BankReverseFeedRow } from '../../engine/misReports.engine';
import { useAttendanceRegularizations, useDailyAttendance } from '../../services/attendance.store';
import { getLockedClientIdsForCycle } from '../../services/auxiliaryStore';
import { useInternalStaff } from '../../services/internalStaff.store';
import { storageRepo } from '../../services/storageRepository';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { PageShell } from '../../components/shared/PageShell';
import { useCoreTeamCycleContext } from '../coreTeam/useCoreTeamCycleContext';

const BANK_FEED_STORAGE_KEY = 'apxio_bank_reverse_feed_v1';

const loadBankFeedForCycle = (cycle: string): BankReverseFeedRow[] => {
  try {
    const raw = storageRepo.getItem(BANK_FEED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, BankReverseFeedRow[]>;
    return Array.isArray(parsed[cycle]) ? parsed[cycle] : [];
  } catch {
    return [];
  }
};

const PAYROLL_STATUS_CLS: Record<PayrollProcessingStatus, string> = {
  'Not Started': 'bg-slate-500/15 text-slate-400 border-slate-500/30',
  Draft: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  'In Review': 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  'Pending Approval': 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  'On Hold — Anomaly': 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  Locked: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
  Paid: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  'F&F Hold': 'bg-orange-500/15 text-orange-400 border-orange-500/30',
  Excluded: 'bg-slate-600/15 text-slate-400 border-slate-600/30',
};

export const AllStaffAttendanceView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    activeUser,
    resolvedAssociates,
    clients,
    payrollRows,
    fnfs,
    isCycleLocked,
    logAudit,
    toast,
  } = useWorkspace();
  const { attendanceMap } = useDailyAttendance();
  const { regularizations: ascRegs } = useAttendanceRegularizations();
  const {
    attendanceMap: coreAttendanceMap,
    regularizations: coreRegs,
    cycleStatusMap: coreCycleStatusMap,
  } = useInternalStaff();
  const { resolvedMembers: coreResolvedMembers, payrollRows: corePayrollRows } = useCoreTeamCycleContext();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [wfFilter, setWfFilter] = useState<'ALL' | AllStaffWorkforceType>('ALL');
  const [clientDeptFilter, setClientDeptFilter] = useState<string>('ALL');
  const [payrollStatusFilter, setPayrollStatusFilter] = useState<'ALL' | PayrollProcessingStatus>('ALL');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const records = useMemo(() => {
    const pendingRegCountByPersonId = new Map<string, number>();
    ascRegs
      .filter((r) => r.cycle === activeCycle && r.status === 'Pending')
      .forEach((r) => pendingRegCountByPersonId.set(r.associateId, (pendingRegCountByPersonId.get(r.associateId) ?? 0) + 1));
    coreRegs
      .filter((r) => r.cycle === activeCycle && r.status === 'Pending')
      .forEach((r) => pendingRegCountByPersonId.set(r.staffId, (pendingRegCountByPersonId.get(r.staffId) ?? 0) + 1));

    return buildAllStaffAttendanceRecords({
      cycle: activeCycle,
      associates: resolvedAssociates,
      coreStaff: coreResolvedMembers,
      clients,
      payrollRows,
      corePayrollRows,
      dailyAttendanceMap: attendanceMap,
      coreDailyAttendanceMap: coreAttendanceMap,
      isCycleLocked,
      lockedClientIds: new Set(getLockedClientIdsForCycle(activeCycle)),
      coreCycleLocked: coreCycleStatusMap[activeCycle] === 'Locked',
      fnfs,
      bankFeedRows: loadBankFeedForCycle(activeCycle),
      pendingRegCountByPersonId,
    });
  }, [
    activeCycle,
    resolvedAssociates,
    coreResolvedMembers,
    clients,
    payrollRows,
    corePayrollRows,
    attendanceMap,
    coreAttendanceMap,
    isCycleLocked,
    coreCycleStatusMap,
    fnfs,
    ascRegs,
    coreRegs,
  ]);

  const clientDeptOptions = useMemo(() => {
    const set = new Set<string>();
    records.forEach((r) => set.add(r.clientOrDept));
    return Array.from(set).sort();
  }, [records]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (wfFilter !== 'ALL' && r.workforceType !== wfFilter) return false;
      if (clientDeptFilter !== 'ALL' && r.clientOrDept !== clientDeptFilter) return false;
      if (payrollStatusFilter !== 'ALL' && r.payrollStatus !== payrollStatusFilter) return false;
      if (!q) return true;
      return `${r.empCode} ${r.fullName} ${r.clientOrDept} ${r.location} ${r.state} ${r.payrollStatus}`
        .toLowerCase()
        .includes(q);
    });
  }, [records, wfFilter, clientDeptFilter, payrollStatusFilter, search]);

  const totals = useMemo(() => {
    let ascCount = 0;
    let coreCount = 0;
    let workedHrs = 0;
    let otHrs = 0;
    let pendingRegs = 0;
    let lockedOrPaid = 0;
    filtered.forEach((r) => {
      if (r.workforceType === 'Associate') ascCount += 1;
      else coreCount += 1;
      workedHrs += r.totalWorkedHours;
      otHrs += r.totalOtHours;
      pendingRegs += r.pendingRegCount;
      if (r.payrollStatus === 'Locked' || r.payrollStatus === 'Paid') lockedOrPaid += 1;
    });
    return {
      total: filtered.length,
      ascCount,
      coreCount,
      workedHrs: Number(workedHrs.toFixed(1)),
      otHrs: Number(otHrs.toFixed(1)),
      pendingRegs,
      lockedOrPaid,
    };
  }, [filtered]);

  const slug = activeCycle.replace(/\s+/g, '_');

  const handleExportWideCsv = (): void => {
    const sheet = buildAllStaffWideSheet(filtered, activeCycle);
    const filename = `Apxio_AllStaff_Attendance_Grid_${slug}.csv`;
    downloadFile(filename, sheetToCsvString(sheet), 'text/csv;charset=utf-8');
    logAudit(activeUser.fullName, `Exported All-Staff Attendance Grid CSV (${filtered.length} rows, ${activeCycle})`);
    toast('Monthly Grid Exported', `Downloaded ${filtered.length} staff rows (${filename}).`);
  };

  const handleExportDailyLogCsv = (): void => {
    const sheet = buildAllStaffDailyLogSheet(filtered);
    const filename = `Apxio_AllStaff_Attendance_DailyLog_${slug}.csv`;
    downloadFile(filename, sheetToCsvString(sheet), 'text/csv;charset=utf-8');
    logAudit(activeUser.fullName, `Exported All-Staff Daily Punch Log CSV (${sheet.rows.length} day-rows, ${activeCycle})`);
    toast('Daily Log Exported', `Downloaded ${sheet.rows.length} daily punch rows (${filename}).`);
  };

  const handleExportExcel = (): void => {
    const wide = buildAllStaffWideSheet(filtered, activeCycle);
    const daily = buildAllStaffDailyLogSheet(filtered);
    const filename = `Apxio_AllStaff_Attendance_${slug}.xlsx`;
    downloadMultiSheetXlsx(filename, [wide, daily]);
    logAudit(activeUser.fullName, `Exported All-Staff Attendance Excel Workbook (${filtered.length} staff, ${activeCycle})`);
    toast('Excel Workbook Exported', `Downloaded 2-sheet Excel workbook (${filename}).`);
  };

  return (
    <PageShell
      dark={dark}
      title="All-Staff Attendance Register"
      subtitle={`Unified daily punches, worked hours, OT & live payroll status for Associates + Core Team (${activeCycle})`}
      highlights={[
        'Single consolidated view combining External Associates and Internal Core Team',
        'Expand any row to inspect daily IN/OUT punches, worked hours, and regularization tags',
        'Export Monthly Grid (D1–D31), Daily Punch Log (1 row/person/day), or Multi-Sheet Excel (.xlsx)',
      ]}
      metaBadge={activeCycle}
      kpis={[
        {
          label: 'Total Staff Shown',
          value: String(totals.total),
          sub: `${totals.ascCount} Associates • ${totals.coreCount} Core Team`,
          accent: 'text-indigo-400',
        },
        {
          label: 'Total Worked Hours',
          value: `${totals.workedHrs.toLocaleString('en-IN')} h`,
          sub: `OT: ${totals.otHrs.toLocaleString('en-IN')} h`,
          accent: 'text-cyan-400',
        },
        {
          label: 'Pending Regularizations',
          value: String(totals.pendingRegs),
          sub: 'Open day-correction requests',
          accent: totals.pendingRegs > 0 ? 'text-amber-400' : 'text-emerald-400',
        },
        {
          label: 'Payroll Locked / Paid',
          value: `${totals.lockedOrPaid} / ${totals.total}`,
          sub: `Cycle ${activeCycle}`,
          accent: 'text-emerald-400',
        },
      ]}
      secondaryActions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportWideCsv}
            disabled={filtered.length === 0}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-40 cursor-pointer ${bdr}`}
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" /> Monthly Grid (.csv)
          </button>
          <button
            type="button"
            onClick={handleExportDailyLogCsv}
            disabled={filtered.length === 0}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-40 cursor-pointer ${bdr}`}
          >
            <Clock className="w-3.5 h-3.5 text-amber-400" /> Daily Log (.csv)
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-3.5 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel (.xlsx)
          </button>
        </div>
      }
    >
      {/* Filter Toolbar */}
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center gap-3 ${card}`}>
        <div className="relative flex-1 min-w-[220px]">
          <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by EmpCode, Name, Client/Dept, Location, or Payroll Status..."
            className={`w-full rounded-xl border pl-8 pr-3 py-2 text-xs ${inp}`}
          />
        </div>
        <select
          value={wfFilter}
          onChange={(e) => setWfFilter(e.target.value as 'ALL' | AllStaffWorkforceType)}
          className={`rounded-xl border px-3 py-2 text-xs font-bold ${inp}`}
        >
          <option value="ALL">Workforce: All ({records.length})</option>
          <option value="Associate">Associates Only</option>
          <option value="Core Team">Core Team Only</option>
        </select>
        <select
          value={clientDeptFilter}
          onChange={(e) => setClientDeptFilter(e.target.value)}
          className={`rounded-xl border px-3 py-2 text-xs font-bold ${inp}`}
        >
          <option value="ALL">All Clients / Departments</option>
          {clientDeptOptions.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
        <select
          value={payrollStatusFilter}
          onChange={(e) => setPayrollStatusFilter(e.target.value as 'ALL' | PayrollProcessingStatus)}
          className={`rounded-xl border px-3 py-2 text-xs font-bold ${inp}`}
        >
          <option value="ALL">All Payroll Statuses</option>
          {(Object.keys(PAYROLL_STATUS_CLS) as PayrollProcessingStatus[]).map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      {/* Unified Attendance Table */}
      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className={`border-b text-[11px] uppercase tracking-wider ${bdr} ${muted}`}>
              <tr>
                <th className="px-3 py-3 w-8" />
                <th className="px-3 py-3">Employee &amp; ID</th>
                <th className="px-3 py-3">Workforce</th>
                <th className="px-3 py-3">Client / Dept</th>
                <th className="px-3 py-3 text-right">Paid / Total</th>
                <th className="px-3 py-3 text-right">LOP</th>
                <th className="px-3 py-3 text-right">Worked Hrs</th>
                <th className="px-3 py-3 text-right">OT Hrs</th>
                <th className="px-3 py-3 text-right">Pending Regs</th>
                <th className="px-3 py-3">Payroll Status</th>
                <th className="px-3 py-3">Bank UTR</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/60' : 'divide-slate-200'}`}>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} className={`px-4 py-10 text-center ${muted}`}>
                    <Users className="w-6 h-6 mx-auto mb-2 opacity-40" />
                    No matching staff attendance records for {activeCycle}.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const isOpen = expandedId === r.id;
                  return (
                    <React.Fragment key={r.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : r.id)}
                        className={`cursor-pointer transition ${
                          dark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-3 py-2.5 text-center">
                          {isOpen ? (
                            <ChevronDown className="w-4 h-4 text-indigo-400" />
                          ) : (
                            <ChevronRight className={`w-4 h-4 ${muted}`} />
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-bold">{r.fullName}</div>
                          <div className={`font-mono text-[10px] ${muted}`}>
                            {r.empCode} • {r.location}, {r.state}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              r.workforceType === 'Core Team'
                                ? 'bg-violet-500/15 text-violet-400'
                                : 'bg-cyan-500/15 text-cyan-400'
                            }`}
                          >
                            {r.workforceType}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-medium">{r.clientOrDept}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold">
                          {r.paidDays} / {r.totalDays}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums font-bold ${
                            r.lopDays > 0 ? 'text-rose-400' : muted
                          }`}
                        >
                          {r.lopDays}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {r.totalWorkedHours}h
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-400">
                          {r.totalOtHours > 0 ? `${r.totalOtHours}h` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {r.pendingRegCount > 0 ? (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                              {r.pendingRegCount}
                            </span>
                          ) : (
                            <span className={muted}>0</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${PAYROLL_STATUS_CLS[r.payrollStatus]}`}
                          >
                            {r.payrollStatus}
                          </span>
                        </td>
                        <td className={`px-3 py-2.5 font-mono text-[10px] ${muted}`}>
                          {r.bankUtrStatus}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className={dark ? 'bg-slate-950/60' : 'bg-slate-50/90'}>
                          <td colSpan={11} className="px-4 py-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                              <span className="text-[11px] font-extrabold text-indigo-400 flex items-center gap-1.5">
                                <CalendarCheck className="w-3.5 h-3.5" /> Daily Punch Strip ({activeCycle}) — P: {r.presentDays} • HD: {r.halfDays} • WO: {r.weeklyOffDays} • H: {r.holidayDays} • L: {r.leaveDays}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 lg:grid-cols-10 gap-1.5">
                              {r.daily.map((d) => (
                                <div
                                  key={d.dateIso}
                                  className={`rounded-lg border px-2 py-1.5 text-[10px] ${
                                    d.status === 'A'
                                      ? 'border-rose-500/40 bg-rose-500/10'
                                      : d.status === 'WO' || d.status === 'H'
                                      ? 'border-slate-500/30 bg-slate-500/10'
                                      : d.isRegularized
                                      ? 'border-amber-500/40 bg-amber-500/10'
                                      : bdr
                                  }`}
                                >
                                  <div className="flex items-center justify-between font-bold">
                                    <span>D{d.dayNum}</span>
                                    <span className="font-mono">{d.status}</span>
                                  </div>
                                  <div className={`font-mono text-[9px] truncate ${muted}`}>
                                    {d.punchIn !== '—' ? `${d.punchIn}-${d.punchOut}` : '—'}
                                  </div>
                                  <div className="font-mono text-[9px] text-cyan-400">
                                    {d.workedHours > 0 ? `${d.workedHours}h` : '0h'}
                                    {d.otHours > 0 ? ` +${d.otHours}OT` : ''}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </PageShell>
  );
};
