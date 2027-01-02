import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Download, Lock, Search, Unlock, XCircle } from 'lucide-react';
import type { ClientAccount } from '../../types/hrms.types';
import { getTodayIso } from '../../config/statutory.config';
import { csvEsc, downloadFile } from '../../engine/formatters';
import {
  getLeaveTypeMeta,
  useLeaveRequests,
  type LeaveApplication,
} from '../../services/approvals.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import {
  formatAttendanceCycleWindow,
  getCycleDates,
  normalizeAttendanceStartDay,
} from '../../engine/attendanceAndLeave.engine';
import { recalculateMergedAttendanceSummary } from '../../services/attendance.store';
import { isClientCycleLocked } from '../../services/auxiliaryStore';
import { formatPrettyDate } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { StatusPill } from '../../components/ui/StatusPill';
export const ClientLeaveApprovalPanel: React.FC<{
  dark: boolean;
  client: ClientAccount;
}> = ({ dark, client }) => {
  const {
    associates, activeCycle, isCycleLocked, resolvedMap, fnfLwdMap, patchCycleOverride, leavesMap, setLeavesMap, activeUser, logAudit, toast } = useWorkspace();
  const { requests, updateRequests } = useLeaveRequests();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const [rejectModal, setRejectModal] = useState<{ req: LeaveApplication; remark: string } | null>(null);
  const [showTeamBalances, setShowTeamBalances] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Pending' | 'Approved' | 'Rejected'>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const isSuperAdmin = activeUser.role === 'Super Admin';
  const clientLeaves = useMemo(
    () =>
      requests
        .filter(
          (r) =>
            r.clientId === client.id ||
            (r.clientName ?? '').trim().toLowerCase() === client.name.trim().toLowerCase()
        )
        .sort((a, b) =>
          a.status === 'Pending' && b.status !== 'Pending'
            ? -1
            : b.appliedOn.localeCompare(a.appliedOn)
        ),
    [requests, client.id, client.name]
  );
  const pendingCount = clientLeaves.filter((r) => r.status === 'Pending').length;
  const filteredLeaves = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clientLeaves.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (typeFilter !== 'ALL' && r.leaveType !== typeFilter) return false;
      if (!q) return true;
      return `${r.associateName} ${r.empCode} ${r.leaveType} ${r.reason}`.toLowerCase().includes(q);
    });
  }, [clientLeaves, search, statusFilter, typeFilter]);
  const pendingFiltered = filteredLeaves.filter((r) => r.status === 'Pending');
  const bulkApproveSelected = (): void => {
    const targets = pendingFiltered.filter((r) => selectedIds.includes(r.id));
    if (targets.length === 0) return;
    targets.forEach((req) => approveLeave(req));
    setSelectedIds([]);
  };
  const bulkRejectSelected = (): void => {
    const targets = pendingFiltered.filter((r) => selectedIds.includes(r.id));
    if (targets.length === 0) return;
    const idSet = new Set(targets.map((t) => t.id));
    updateRequests((prev) =>
      prev.map((r) =>
        idSet.has(r.id) && r.status === 'Pending'
          ? {
              ...r,
              status: 'Rejected',
              reviewedBy: client.contactName || `${client.name} SPOC`,
              reviewedOn: getTodayIso(),
              reviewRemark: 'Bulk rejected via Client Portal',
              lockedByClientApproval: false,
            }
          : r
      )
    );
    logAudit(`${client.contactName || client.name} (Client)`, `Bulk rejected ${targets.length} associate leave request(s)`);
    toast(`Bulk Rejected (${targets.length})`, `${targets.length} leave application(s) rejected.`, 'warning');
    setSelectedIds([]);
  };
  const exportLeavesCsv = (): void => {
    const header = 'EmpCode,AssociateName,LeaveType,FromDate,ToDate,Days,Status,Reason,ReviewedBy';
    const rows = filteredLeaves.map((r) =>
      [csvEsc(r.empCode), csvEsc(r.associateName), csvEsc(r.leaveType), csvEsc(r.fromDate), csvEsc(r.toDate), r.days, csvEsc(r.status), csvEsc(r.reason), csvEsc(r.reviewedBy || '')].join(',')
    );
    downloadFile(`Client_Leaves_${client.clientCode || client.id}_${getTodayIso()}.csv`, [header, ...rows].join('\r\n'), 'text/csv');
    toast('Leaves Exported', `Exported ${filteredLeaves.length} leave row(s) to CSV.`);
  };
  const isLeaveInLockedCycle = (req: LeaveApplication): boolean => {
    const startDay = normalizeAttendanceStartDay(client.attendanceCycleStartDay);
    const cycDates = getCycleDates(activeCycle, startDay);
    const cycStart = cycDates[0] ?? '';
    const cycEnd = cycDates[cycDates.length - 1] ?? '';
    const overlaps = Boolean(cycStart && cycEnd) && req.fromDate <= cycEnd && req.toDate >= cycStart;
    if (!overlaps) return false;
    return isCycleLocked || isClientCycleLocked(activeCycle, client.id);
  };
  const approveLeave = (req: LeaveApplication): void => {
    if (isLeaveInLockedCycle(req) && !isSuperAdmin) {
      toast(
        'Payroll Locked — Super Admin Only',
        `${activeCycle} payroll is locked. Only Super Admin can modify leaves impacting a locked payroll cycle.`,
        'warning'
      );
      return;
    }
    // 1. Mark Approved & Lock (triggers live Daily Attendance Grid auto-fill via AUX_UPDATED_EVENT)
    updateRequests((prev) =>
      prev.map((r) =>
        r.id === req.id
          ? {
              ...r,
              status: 'Approved',
              reviewedBy: client.contactName || `${client.name} SPOC`,
              reviewedOn: getTodayIso(),
              reviewRemark: 'Approved via Client Portal',
              lockedByClientApproval: true,
            }
          : r
      )
    );
    // 2. Deduct ONLY quota-backed leaves (CL / SL / EL) from Payroll Leave Tracker (`leavesMap`)
    //    Maternity (ML), Paternity (PTL), Comp-Off (CO), LOP & Other Paid never distort EL balance
    const curr = leavesMap[req.associateId] ?? {
      clUsed: 0,
      slUsed: 0,
      elUsed: 0,
      pendingRequests: 0,
      lastLeaveDate: req.toDate,
    };
    const quotaKey =
      req.leaveType === 'CL'
        ? 'clUsed'
        : req.leaveType === 'SL'
        ? 'slUsed'
        : req.leaveType === 'EL'
        ? 'elUsed'
        : null;
    setLeavesMap((prev) => ({
      ...prev,
      [req.associateId]: {
        ...curr,
        ...(quotaKey ? { [quotaKey]: Number((curr[quotaKey] + req.days).toFixed(1)) } : {}),
        pendingRequests: Math.max(0, curr.pendingRequests - 1),
        lastLeaveDate: req.toDate,
      },
    }));
    // 3. Auto-sync Daily Attendance & Payroll Payable/Billable days if dates fall in activeCycle window
    const startDay = normalizeAttendanceStartDay(client.attendanceCycleStartDay);
    const cycDates = getCycleDates(activeCycle, startDay);
    const cycStart = cycDates[0] ?? '';
    const cycEnd = cycDates[cycDates.length - 1] ?? '';
    const overlapsActiveCycle =
      Boolean(cycStart && cycEnd) && req.fromDate <= cycEnd && req.toDate >= cycStart;
    const targetAsc = resolvedMap.get(req.associateId);
    if (overlapsActiveCycle && targetAsc && (!isLeaveInLockedCycle(req) || isSuperAdmin)) {
      const nextSum = recalculateMergedAttendanceSummary({
        associate: targetAsc,
        cycle: activeCycle,
        attendanceCycleStartDay: client.attendanceCycleStartDay,
        fnfLwd: fnfLwdMap.get(req.associateId),
      });
      patchCycleOverride(req.associateId, {
        payableDays: nextSum.computedPayableDays,
        billableDays: nextSum.computedBillableDays,
        overtimeHours: nextSum.otHours,
      });
    }
    const meta = getLeaveTypeMeta(req.leaveType);
    const winLbl = formatAttendanceCycleWindow(activeCycle, startDay);
    logAudit(
      `${client.contactName || client.name} (Client)`,
      `Approved ${meta.shortTag} (${req.days}d: ${req.fromDate} → ${req.toDate}) for ${req.associateName} — Auto-Synced to Daily Attendance`
    );
    toast(
      'Leave Approved & Synced',
      overlapsActiveCycle
        ? `${req.associateName}: ${req.days}d ${meta.shortTag} auto-filled in ${activeCycle} (${winLbl}) & synced to Payroll.`
        : `${req.associateName}: ${req.days}d ${meta.shortTag} approved & locked (dates fall outside ${activeCycle} window ${winLbl}; will auto-fill in matching cycle).`
    );
  };
  const confirmRejectLeave = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!rejectModal) return;
    const { req, remark } = rejectModal;
    if (isLeaveInLockedCycle(req) && !isSuperAdmin) {
      toast(
        'Payroll Locked — Super Admin Only',
        `${activeCycle} payroll is locked. Only Super Admin can modify leaves impacting a locked payroll cycle.`,
        'warning'
      );
      setRejectModal(null);
      return;
    }
    const cleanRemark = remark.trim() || 'Declined by Client Reporting Manager';
    updateRequests((prev) =>
      prev.map((r) =>
        r.id === req.id
          ? {
              ...r,
              status: 'Rejected',
              reviewedBy: client.contactName || `${client.name} SPOC`,
              reviewedOn: getTodayIso(),
              reviewRemark: cleanRemark,
              lockedByClientApproval: false,
            }
          : r
      )
    );
    logAudit(
      `${client.contactName || client.name} (Client)`,
      `Rejected ${req.leaveType} (${req.days}d) for ${req.associateName}: ${cleanRemark}`
    );
    toast('Leave Declined', `Notified ${req.associateName} in Associate ESS.`, 'warning');
    setRejectModal(null);
  };
  const clientReviseOnce = (req: LeaveApplication): void => {
    if (isLeaveInLockedCycle(req) && !isSuperAdmin) {
      toast('Payroll Locked — Super Admin Only', `${activeCycle} payroll is locked.`, 'warning');
      return;
    }
    if ((req.revisionCount ?? 0) >= 1 && !isSuperAdmin) {
      toast(
        'One-Time Revision Used',
        'This leave decision was already revised once. Only Super Admin can unlock it again.',
        'warning'
      );
      return;
    }
    const wasApproved = req.status === 'Approved';
    updateRequests((prev) =>
      prev.map((r) =>
        r.id === req.id
          ? {
              ...r,
              status: 'Pending',
              lockedByClientApproval: false,
              revisionCount: (r.revisionCount ?? 0) + 1,
              reviewRemark: `Reopened for 1-time correction by ${client.contactName || client.name}`,
            }
          : r
      )
    );
    if (wasApproved) {
      setLeavesMap((prev) => {
        const cur = prev[req.associateId] ?? {
          clUsed: 0,
          slUsed: 0,
          elUsed: 0,
          pendingRequests: 0,
          lastLeaveDate: req.fromDate,
        };
        return {
          ...prev,
          [req.associateId]: {
            ...cur,
            clUsed: req.leaveType === 'CL' ? Math.max(0, cur.clUsed - req.days) : cur.clUsed,
            slUsed: req.leaveType === 'SL' ? Math.max(0, cur.slUsed - req.days) : cur.slUsed,
            elUsed: req.leaveType === 'EL' ? Math.max(0, cur.elUsed - req.days) : cur.elUsed,
          },
        };
      });
    }
    logAudit(
      `${client.contactName || client.name} (Client)`,
      `Used 1-time correction to reopen ${req.associateName}'s ${req.leaveType} leave (${req.fromDate})`
    );
    toast(
      'Reopened for 1-Time Correction',
      `Re-submit your decision for ${req.associateName}. After this, only Super Admin can edit.`,
      'warning'
    );
  };
  const superAdminReopen = (req: LeaveApplication): void => {
    if (!isSuperAdmin) return;
    if (req.status === 'Approved') {
      const curr = leavesMap[req.associateId];
      const quotaKey =
        req.leaveType === 'CL'
          ? 'clUsed'
          : req.leaveType === 'SL'
          ? 'slUsed'
          : req.leaveType === 'EL'
          ? 'elUsed'
          : null;
      if (curr && quotaKey) {
        setLeavesMap((prev) => ({
          ...prev,
          [req.associateId]: {
            ...curr,
            [quotaKey]: Math.max(0, Number((curr[quotaKey] - req.days).toFixed(1))),
          },
        }));
      }
    }
    updateRequests((prev) =>
      prev.map((r) =>
        r.id === req.id
          ? {
              ...r,
              status: 'Pending',
              lockedByClientApproval: false,
              reviewRemark: `Reopened by Super Admin (${activeUser.fullName})`,
            }
          : r
      )
    );
    logAudit(activeUser.fullName, `Super Admin unlocked approved leave for ${req.associateName} (${req.fromDate})`);
    toast('Super Admin Override', `Unlocked ${req.associateName}'s leave back to Pending.`, 'warning');
  };
  return (
    <div className={`rounded-2xl border overflow-hidden ${card}`}>
      <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
        <div className="text-xs font-extrabold text-cyan-400 flex items-center gap-1.5">
          <Calendar className="w-4 h-4" />
          Associate Leave Applications ({pendingCount} Pending Approval)
        </div>
        <span className={`text-[10px] ${muted}`}>
          Approved leaves auto-fill Daily Attendance Grid (L / HD / A) &amp; lock (Super Admin edit only)
        </span>
      </div>
      <div className={`px-4 py-2.5 border-b flex flex-wrap items-center gap-2 text-xs ${bdr}`}>
        <div className="relative flex-1 min-w-[180px]">
          <Search className={`w-3.5 h-3.5 absolute left-2.5 top-2 ${muted}`} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search associate, EmpCode, reason..."
            className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs outline-none ${inp}`}
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className={`rounded-xl border px-2.5 py-1.5 text-xs ${inp}`}
        >
          <option value="ALL">All Types</option>
          <option value="CL">CL</option>
          <option value="SL">SL</option>
          <option value="EL">EL</option>
          <option value="CO">CO</option>
          <option value="LOP">LOP</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'Pending' | 'Approved' | 'Rejected')}
          className={`rounded-xl border px-2.5 py-1.5 text-xs ${inp}`}
        >
          <option value="ALL">All Statuses</option>
          <option value="Pending">Pending</option>
          <option value="Approved">Approved</option>
          <option value="Rejected">Rejected</option>
        </select>
        {pendingFiltered.length > 0 && (
          <>
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={bulkApproveSelected}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Bulk Approve ({selectedIds.length})
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={bulkRejectSelected}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5" /> Bulk Reject
            </button>
          </>
        )}
        <button
          type="button"
          disabled={filteredLeaves.length === 0}
          onClick={exportLeavesCsv}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold cursor-pointer disabled:opacity-40 ${bdr}`}
        >
          <Download className="w-3.5 h-3.5 text-cyan-400" /> Export (.csv)
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className={`border-b ${bdr} ${muted}`}>
            <tr>
              <th className="pl-4 pr-2 py-2.5 w-8">
                <input
                  type="checkbox"
                  aria-label="Select all pending leaves"
                  checked={pendingFiltered.length > 0 && pendingFiltered.every((r) => selectedIds.includes(r.id))}
                  onChange={(e) => setSelectedIds(e.target.checked ? pendingFiltered.map((r) => r.id) : [])}
                />
              </th>
              <th className="px-4 py-2.5">Associate</th>
              <th className="px-3 py-2.5">Leave Type &amp; Dates</th>
              <th className="px-3 py-2.5">Days</th>
              <th className="px-3 py-2.5">Reason / Explanation</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-4 py-2.5 text-right">Client Decision</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/40">
            {filteredLeaves.length === 0 ? (
              <tr>
                <td colSpan={7} className={`px-4 py-8 text-center ${muted}`}>
                  No matching leave requests for {client.name}.
                </td>
              </tr>
            ) : (
              filteredLeaves.map((req) => {
                const meta = getLeaveTypeMeta(req.leaveType);
                const isOtherPaid = req.leaveType === 'OTHER_PAID';
                return (
                  <tr key={req.id} className="hover:bg-indigo-500/5">
                    <td className="pl-4 pr-2 py-3">
                      <input
                        type="checkbox"
                        disabled={req.status !== 'Pending'}
                        checked={selectedIds.includes(req.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, req.id] : prev.filter((id) => id !== req.id)
                          )
                        }
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold">{req.associateName}</div>
                      <div className={`font-mono text-[10px] ${muted}`}>{req.empCode}</div>
                    </td>
                    <td className="px-3 py-3 font-mono">
                      <div className="flex flex-wrap items-center gap-1 mb-0.5">
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${meta.badgeCls}`}>
                          {meta.shortTag}
                        </span>
                        {req.halfDay && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                            Half-Day (HD)
                          </span>
                        )}
                        {!meta.paid && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                            Unpaid (A)
                          </span>
                        )}
                        {isOtherPaid && (
                          <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-bold text-violet-300">
                            Strict Approval
                          </span>
                        )}
                      </div>
                      <div className="text-[11px]">
                        {formatPrettyDate(req.fromDate)}
                        {req.toDate !== req.fromDate ? ` → ${formatPrettyDate(req.toDate)}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-mono font-extrabold">{req.days}d</td>
                    <td className="px-3 py-3 max-w-xs">
                      <div>{req.reason}</div>
                      {req.customExplanation && (
                        <div className="text-[10px] text-violet-300 mt-0.5">
                          Explanation: {req.customExplanation}
                        </div>
                      )}
                      {req.status === 'Rejected' && req.reviewRemark && (
                        <div className="text-[10px] text-rose-300 mt-0.5">
                          Remark: {req.reviewRemark}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="inline-flex items-center gap-1">
                        <StatusPill status={req.status} />
                        {req.status === 'Approved' && (
                          <span title="Locked after approval">
                            <Lock className="w-3 h-3 text-emerald-400" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {req.status === 'Pending' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => approveLeave(req)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejectModal({ req, remark: '' })}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[10px] font-bold text-rose-400 cursor-pointer"
                          >
                            <XCircle className="w-3 h-3" /> Reject
                          </button>
                        </div>
                      ) : isSuperAdmin ? (
                        <button
                          type="button"
                          onClick={() => superAdminReopen(req)}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                          title="Super Admin Override: Unlock & revert deducted leave days"
                        >
                          <Unlock className="w-3 h-3" /> Admin Unlock
                        </button>
                      ) : (req.revisionCount ?? 0) < 1 && !isLeaveInLockedCycle(req) ? (
                        <button
                          type="button"
                          onClick={() => clientReviseOnce(req)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                          title="Genuine mistake? You may revise this decision once before Super Admin lock"
                        >
                          <Unlock className="w-3 h-3" /> Revise Once (1 Left)
                        </button>
                      ) : (
                        <span className={`text-[10px] ${muted}`}>
                          {(req.revisionCount ?? 0) >= 1 ? '🔒 Locked (1/1 Used • Super Admin)' : '🔒 Locked'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {/* Collapsible Team Leave Balances & Usage (All 8 Leave Types) */}
      <div className={`border-t px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${bdr}`}>
        <span className={`text-[11px] font-bold ${muted}`}>
          Team Leave Balances &amp; Statutory Usage (CL / SL / EL / CO / ML / PTL / OPL / LOP)
        </span>
        <button
          type="button"
          onClick={() => setShowTeamBalances((v) => !v)}
          className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
        >
          {showTeamBalances ? 'Hide Team Balances' : 'View Team Leave Balances'}
        </button>
      </div>
      {showTeamBalances && (() => {
        const team = associates.filter((a) => a.clientId === client.id && a.status !== 'Pre-Joining' && a.status !== 'Exited');
        const pol = client.leavePolicy;
        const mlQuota = (pol.maternityWeeks ?? 26) * 7;
        const ptlQuota = pol.paternityLeaves ?? 15;
        return (
          <div className={`border-t overflow-x-auto ${bdr}`}>
            <table className="w-full text-left text-[11px]">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="px-4 py-2">Associate</th>
                  <th className="px-2 py-2 text-center">CL Bal</th>
                  <th className="px-2 py-2 text-center">SL Bal</th>
                  <th className="px-2 py-2 text-center">EL Bal</th>
                  <th className="px-2 py-2 text-center">CO Used</th>
                  <th className="px-2 py-2 text-center">ML / PTL</th>
                  <th className="px-2 py-2 text-center">OPL</th>
                  <th className="px-3 py-2 text-center">LOP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40 font-mono">
                {team.map((a) => {
                  const lv = leavesMap[a.id] ?? { clUsed: 0, slUsed: 0, elUsed: 0 };
                  const ascReqs = requests.filter((r) => r.associateId === a.id && r.status === 'Approved');
                  const sumType = (t: string) => ascReqs.filter((r) => r.leaveType === t).reduce((s, r) => s + r.days, 0);
                  const mlU = sumType('ML');
                  const ptlU = sumType('PTL');
                  return (
                    <tr key={a.id} className="hover:bg-indigo-500/5">
                      <td className="px-4 py-2 font-sans font-bold">
                        {a.fullName} <span className={`font-mono text-[10px] ${muted}`}>({a.empCode})</span>
                      </td>
                      <td className="px-2 py-2 text-center text-emerald-400">{Math.max(0, pol.casualLeaves - lv.clUsed)}/{pol.casualLeaves}</td>
                      <td className="px-2 py-2 text-center text-emerald-400">{Math.max(0, pol.sickLeaves - lv.slUsed)}/{pol.sickLeaves}</td>
                      <td className="px-2 py-2 text-center text-emerald-400">{Math.max(0, pol.earnedLeaves - lv.elUsed)}/{pol.earnedLeaves}</td>
                      <td className="px-2 py-2 text-center text-cyan-400">{sumType('CO')}d</td>
                      <td className="px-2 py-2 text-center text-fuchsia-300">
                        {a.gender === 'Female' ? `ML ${mlU}/${mlQuota}d` : `PTL ${ptlU}/${ptlQuota}d`}
                      </td>
                      <td className="px-2 py-2 text-center text-violet-300">{sumType('OTHER_PAID')}d</td>
                      <td className="px-3 py-2 text-center text-amber-400">{sumType('LOP')}d</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })()}
      {rejectModal && (
        <Modal
          title={`Decline Leave — ${rejectModal.req.associateName}`}
          subtitle={`${getLeaveTypeMeta(rejectModal.req.leaveType).label} (${rejectModal.req.days}d)`}
          onClose={() => setRejectModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form onSubmit={confirmRejectLeave} className="space-y-3 text-xs">
            <textarea
              required
              rows={3}
              placeholder="Enter reason for declining this leave request (visible to associate)..."
              value={rejectModal.remark}
              onChange={(e) => setRejectModal({ ...rejectModal, remark: e.target.value })}
              className={`w-full rounded-xl border p-2.5 ${inp}`}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModal(null)}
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
    </div>
  );
};