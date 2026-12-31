import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Lock,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { Associate } from '../../types/hrms.types';
import { getTodayIso } from '../../config/statutory.config';
import {
  calculateLeaveDays,
  getApplicableLeaveTypes,
  getLeaveTypeMeta,
  useLeaveRequests,
  type LeaveApplication,
  type LeaveCategory,
} from '../../services/approvals.store';
import { useDailyAttendance } from '../../services/attendance.store';
import { isClientCycleLocked } from '../../services/auxiliaryStore';
import { getCycleDates, normalizeAttendanceStartDay } from '../../engine/attendanceAndLeave.engine';
import { computeSandwichSpan, countClDaysByMonth } from '../../engine/leavePolicyLink.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker, formatPrettyDate } from '../../components/ui/DatePicker';
import { StatusPill } from '../../components/ui/StatusPill';

interface EssLeavesPanelProps {
  dark: boolean;
  associate: Associate;
  resolvedAsc: Associate;
  clBal: number;
  slBal: number;
  elBal: number;
  clUsed: number;
  slUsed: number;
  elUsed: number;
  clQuota: number;
  slQuota: number;
  elQuota: number;
  policyMode: string;
}

const addCalendarDaysIso = (startIso: string, deltaDays: number): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startIso)) return startIso;
  const d = new Date(`${startIso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return startIso;
  d.setDate(d.getDate() + deltaDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const EssLeavesPanel: React.FC<EssLeavesPanelProps> = ({
  dark,
  associate,
  resolvedAsc: _resolvedAsc,
  clBal,
  slBal,
  elBal,
  clUsed,
  slUsed,
  elUsed,
  clQuota,
  slQuota,
  elQuota,
  policyMode,
}) => {
  const { activeCycle, isCycleLocked, clients, activeUser, logAudit, toast } = useWorkspace();
  const { requests, updateRequests } = useLeaveRequests();
  const { attendanceMap } = useDailyAttendance();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const isSuperAdmin = activeUser.role === 'Super Admin';
  const activePayrollLocked = isCycleLocked || isClientCycleLocked(activeCycle, associate.clientId);
  const mappedClient = clients.find((c) => c.id === associate.clientId);
  const clientLeavePolicy = mappedClient?.leavePolicy;
  const clientStartDay = normalizeAttendanceStartDay(mappedClient?.attendanceCycleStartDay);
  const mlQuotaDays = (clientLeavePolicy?.maternityWeeks ?? 26) * 7;
  const ptlQuotaDays = clientLeavePolicy?.paternityLeaves ?? 15;
  const isRangeInLockedCycle = (fromIso: string, toIso: string): boolean => {
    if (!activePayrollLocked) return false;
    const cycDates = getCycleDates(activeCycle, clientStartDay);
    const cycStart = cycDates[0] ?? '';
    const cycEnd = cycDates[cycDates.length - 1] ?? '';
    return Boolean(cycStart && cycEnd) && fromIso <= cycEnd && toIso >= cycStart;
  };

  // Count earned Comp-Offs across daily attendance records minus approved CO leaves
  const compOffBalance = useMemo(() => {
    let earned = 0;
    Object.values(attendanceMap).forEach((byAsc) => {
      const grid = byAsc?.[associate.id];
      if (!grid) return;
      Object.values(grid).forEach((entry) => {
        if (entry?.compOffEarned) earned += 1;
      });
    });
    const used = requests
      .filter((r) => r.associateId === associate.id && r.leaveType === 'CO' && r.status === 'Approved')
      .reduce((s, r) => s + r.days, 0);
    return Math.max(0, Number((earned - used).toFixed(1)));
  }, [attendanceMap, associate.id, requests]);

  const applicableTypes = useMemo(
    () =>
      getApplicableLeaveTypes({
        gender: associate.gender,
        clQuota,
        slQuota,
        elQuota,
        compOffBalance,
      }),
    [associate.gender, clQuota, slQuota, elQuota, compOffBalance]
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<{
    leaveType: LeaveCategory;
    fromDate: string;
    toDate: string;
    halfDay: boolean;
    reason: string;
    customExplanation: string;
  }>({
    leaveType: 'CL',
    fromDate: getTodayIso(),
    toDate: getTodayIso(),
    halfDay: false,
    reason: '',
    customExplanation: '',
  });

  // Reset selected leaveType if associate changes and current type is no longer applicable
  useEffect(() => {
    if (applicableTypes.length > 0 && !applicableTypes.some((t) => t.code === form.leaveType)) {
      setForm((f) => ({ ...f, leaveType: applicableTypes[0].code }));
    }
  }, [applicableTypes, form.leaveType]);

  const myRequests = useMemo(
    () =>
      requests
        .filter((r) => r.associateId === associate.id)
        .sort((a, b) => b.appliedOn.localeCompare(a.appliedOn) || b.id.localeCompare(a.id)),
    [requests, associate.id]
  );

  const activeMeta = getLeaveTypeMeta(form.leaveType);
  const computedDays = calculateLeaveDays(form.fromDate, form.toDate, form.halfDay);

  const availableForType: number | null =
    form.leaveType === 'CL'
      ? clBal
      : form.leaveType === 'SL'
      ? slBal
      : form.leaveType === 'EL'
      ? elBal
      : form.leaveType === 'CO'
      ? compOffBalance
      : form.leaveType === 'ML'
      ? Math.max(0, mlQuotaDays - myRequests.filter((r) => r.leaveType === 'ML' && r.status === 'Approved').reduce((s, r) => s + r.days, 0))
      : form.leaveType === 'PTL'
      ? Math.max(0, ptlQuotaDays - myRequests.filter((r) => r.leaveType === 'PTL' && r.status === 'Approved').reduce((s, r) => s + r.days, 0))
      : null;

  const resetForm = (): void => {
    setEditingId(null);
    setForm({
      leaveType: applicableTypes[0]?.code ?? 'CL',
      fromDate: getTodayIso(),
      toDate: getTodayIso(),
      halfDay: false,
      reason: '',
      customExplanation: '',
    });
  };

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (isRangeInLockedCycle(form.fromDate, form.toDate) && !isSuperAdmin) {
      toast(
        'Payroll Locked — Super Admin Only',
        `${activeCycle} payroll is locked. Only Super Admin can add or edit leaves for locked payroll dates.`,
        'warning'
      );
      return;
    }
    if (!form.fromDate || !form.toDate || computedDays <= 0) {
      toast('Invalid Dates', 'Select valid From & To dates (To Date must be >= From Date).', 'warning');
      return;
    }
    if (!form.reason.trim()) {
      toast('Reason Required', 'Please enter a brief leave reason.', 'warning');
      return;
    }
    if (!isSuperAdmin && clientLeavePolicy) {
      if (form.leaveType === 'CL') {
        const maxConsec = clientLeavePolicy.maxConsecutiveCl ?? 0;
        if (maxConsec > 0 && computedDays > maxConsec) {
          toast(
            'Client Leave Policy Cap',
            `Max ${maxConsec} consecutive Casual Leave day(s) allowed per application.`,
            'warning'
          );
          return;
        }
        const maxPerMo = clientLeavePolicy.maxClPerMonth ?? 0;
        if (maxPerMo > 0) {
          const monthlyBuckets = countClDaysByMonth(myRequests, form.fromDate, form.toDate, computedDays, editingId);
          const breached = monthlyBuckets.find((b) => b.totalDays > maxPerMo);
          if (breached) {
            toast(
              'Monthly CL Limit Reached',
              `Client policy allows max ${maxPerMo} CL day(s)/month (${breached.existingDays}d used + ${breached.addedDays}d = ${breached.totalDays}d in ${breached.month}).`,
              'warning'
            );
            return;
          }
        }
      }
      if (form.leaveType === 'EL') {
        const minNotice = clientLeavePolicy.minNoticeDaysEl ?? 0;
        if (minNotice > 0) {
          const todayMs = new Date(`${getTodayIso()}T00:00:00`).getTime();
          const fromMs = new Date(`${form.fromDate}T00:00:00`).getTime();
          const diffDays = Math.floor((fromMs - todayMs) / 86_400_000);
          if (diffDays < minNotice) {
            toast(
              'EL Advance Notice Required',
              `Client policy requires at least ${minNotice} day(s) advance notice for Earned Leave.`,
              'warning'
            );
            return;
          }
        }
      }
      if (form.leaveType === 'SL') {
        const medDays = clientLeavePolicy.slMedicalCertAfterDays ?? 0;
        if (medDays > 0 && computedDays > medDays && form.reason.trim().length < 10) {
          toast(
            'Medical Note Required',
            `Sick Leave exceeding ${medDays} day(s) requires a medical certificate reference / detailed reason.`,
            'warning'
          );
          return;
        }
      }
    }
    if (clientLeavePolicy?.sandwichRuleEnabled && form.leaveType !== 'LOP' && !form.halfDay) {
      const span = computeSandwichSpan(form.fromDate, form.toDate);
      if (span.sandwichDays > 0 && computedDays < span.calendarDays) {
        toast(
          'Sandwich Rule Notice',
          `Client policy counts ${span.sandwichDays} intervening Week-Off/Holiday day(s) (${span.calendarDays} calendar days total).`,
          'warning'
        );
      }
    }
    if (form.leaveType === 'OTHER_PAID' && form.customExplanation.trim().length < 10) {
      toast(
        'Detailed Explanation Required',
        'Other Paid Leave requires a clear explanation (min 10 characters) for strict Client Approval.',
        'warning'
      );
      return;
    }

    const isHalf = form.halfDay && form.fromDate === form.toDate && form.leaveType !== 'ML';
    const cleanExplanation =
      form.leaveType === 'OTHER_PAID' ? form.customExplanation.trim() : undefined;

    if (editingId) {
      const existingReq = requests.find((r) => r.id === editingId);
      const nextRev = (existingReq?.revisionCount ?? 0) + (isSuperAdmin ? 0 : 1);
      updateRequests((prev) =>
        prev.map((r) =>
          r.id === editingId
            ? {
                ...r,
                leaveType: form.leaveType,
                fromDate: form.fromDate,
                toDate: form.toDate,
                halfDay: isHalf,
                days: computedDays,
                reason: form.reason.trim(),
                customExplanation: cleanExplanation,
                strictClientApproval: activeMeta.strictClientApproval,
                status: isSuperAdmin ? r.status : 'Pending',
                lockedByClientApproval: isSuperAdmin ? r.lockedByClientApproval : false,
                revisionCount: nextRev,
              }
            : r
        )
      );
      logAudit(
        isSuperAdmin ? activeUser.fullName : associate.fullName,
        `Re-edited leave request ${editingId} (Correction #${nextRev} • ${form.leaveType}: ${form.fromDate} → ${form.toDate}, ${computedDays}d)`
      );
      toast(
        'Leave Correction Submitted',
        isSuperAdmin
          ? `${activeMeta.label} (${computedDays}d) updated (Super Admin).`
          : `${activeMeta.label} (${computedDays}d) updated. One-time correction used — future edits require Super Admin.`
      );
      resetForm();
      return;
    }

    const created: LeaveApplication = {
      id: `lv-${Date.now()}`,
      associateId: associate.id,
      empCode: associate.empCode || associate.applicationRef || 'PRE',
      associateName: associate.fullName,
      clientId: associate.clientId,
      clientName: associate.clientName,
      leaveType: form.leaveType,
      fromDate: form.fromDate,
      toDate: form.toDate,
      halfDay: isHalf,
      days: computedDays,
      reason: form.reason.trim(),
      customExplanation: cleanExplanation,
      strictClientApproval: activeMeta.strictClientApproval,
      status: 'Pending',
      appliedOn: getTodayIso(),
      lockedByClientApproval: false,
    };

    updateRequests((prev) => [created, ...prev]);
    toast(
      'Leave Application Submitted',
      `${activeMeta.label} (${created.days} day${created.days === 1 ? '' : 's'}) sent to ${associate.clientName} Client Portal for approval.`
    );
    resetForm();
  };

  const handleWithdraw = (req: LeaveApplication): void => {
    if (isRangeInLockedCycle(req.fromDate, req.toDate) && !isSuperAdmin) {
      toast('Payroll Locked — Super Admin Only', `${activeCycle} payroll is locked.`, 'warning');
      return;
    }
    if (req.status === 'Approved' && !isSuperAdmin) {
      toast('Locked After Client Approval', 'Only Super Admin can modify approved leaves.', 'warning');
      return;
    }
    updateRequests((prev) => prev.filter((r) => r.id !== req.id));
    toast('Leave Withdrawn', `${req.leaveType} (${req.days}d) removed.`, 'warning');
  };

  const startEdit = (req: LeaveApplication): void => {
    if (isRangeInLockedCycle(req.fromDate, req.toDate) && !isSuperAdmin) {
      toast('Payroll Locked — Super Admin Only', `${activeCycle} payroll is locked.`, 'warning');
      return;
    }
    const revUsed = (req.revisionCount ?? 0) >= 1;
    if (revUsed && !isSuperAdmin) {
      toast(
        'One-Time Edit Already Used',
        'This leave was already corrected once. Further changes require Super Admin approval.',
        'warning'
      );
      return;
    }
    setEditingId(req.id);
    setForm({
      leaveType: req.leaveType,
      fromDate: req.fromDate,
      toDate: req.toDate,
      halfDay: req.halfDay,
      reason: req.reason,
      customExplanation: req.customExplanation ?? '',
    });
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <div className="space-y-5">
      {activePayrollLocked && !isSuperAdmin && (
        <div className="rounded-xl border border-rose-500/45 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-200">
          Payroll Locked ({activeCycle}) — Leave applications overlapping this locked cycle are Read-Only. Only Super Admin can edit locked cycle dates.
        </div>
      )}
      {/* Full-Width All-Leave Balances & Policy Rules Strip */}
      <div className={`rounded-2xl border p-5 space-y-3.5 ${card}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-extrabold text-cyan-400">
              My Leave Balances &amp; Policy ({policyMode})
            </div>
            <div className={`text-[11px] ${muted}`}>
              Carry-Forward Cap: {clientLeavePolicy?.maxCarryForwardEl ?? 30}d EL • Encashment Cap: {clientLeavePolicy?.maxEncashmentDays ?? 30}d
              {(clientLeavePolicy?.maxClPerMonth ?? 0) > 0 ? ` • Max ${clientLeavePolicy?.maxClPerMonth} CL/month` : ''}
              {(clientLeavePolicy?.maxConsecutiveCl ?? 0) > 0 ? ` • Max ${clientLeavePolicy?.maxConsecutiveCl} consecutive CL` : ''}
              {(clientLeavePolicy?.minNoticeDaysEl ?? 0) > 0 ? ` • EL Notice: ${clientLeavePolicy?.minNoticeDaysEl}d` : ''}
              {clientLeavePolicy?.sandwichRuleEnabled ? ' • Sandwich Rule Active' : ''}
            </div>
          </div>
          <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
            {myRequests.filter((r) => r.status === 'Pending').length} Pending Client Approval
          </span>
        </div>

        {(() => {
          const usedByType = (code: LeaveCategory) =>
            myRequests
              .filter((r) => r.leaveType === code && r.status === 'Approved')
              .reduce((s, r) => s + r.days, 0);
          const mlUsed = usedByType('ML');
          const ptlUsed = usedByType('PTL');
          const oplUsed = usedByType('OTHER_PAID');
          const lopUsed = usedByType('LOP');
          const isFemale = associate.gender === 'Female';
          const cards: Array<[string, string, string, string]> = [
            ['Casual Leave (CL)', `${clBal}d`, `${clUsed} of ${clQuota} used`, 'text-emerald-400'],
            ['Sick Leave (SL)', `${slBal}d`, `${slUsed} of ${slQuota} used`, 'text-emerald-400'],
            ['Earned Leave (EL)', `${elBal}d`, `${elUsed} of ${elQuota} used`, 'text-emerald-400'],
            ['Comp-Off (CO)', `${compOffBalance}d`, 'Earned from WO/Holiday', 'text-cyan-400'],
            isFemale
              ? ['Maternity (ML)', `${Math.max(0, mlQuotaDays - mlUsed)}d`, `${clientLeavePolicy?.maternityWeeks ?? 26}w statutory (${mlUsed}d used)`, 'text-fuchsia-400']
              : ['Paternity (PTL)', `${Math.max(0, ptlQuotaDays - ptlUsed)}d`, `${ptlUsed} of ${ptlQuotaDays}d used`, 'text-indigo-400'],
            ['Other Paid (OPL)', `${oplUsed}d`, 'YTD approved (with note)', 'text-violet-400'],
            ['Loss of Pay (LOP)', `${lopUsed}d`, 'YTD unpaid leave days', 'text-amber-400'],
          ];
          return (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
              {cards.map(([title, bal, sub, colorCls]) => (
                <div key={title} className={`rounded-xl border p-3 space-y-0.5 ${bdr}`}>
                  <div className="font-bold text-[11px] truncate">{title}</div>
                  <div className={`font-mono text-xl font-extrabold ${colorCls}`}>{bal}</div>
                  <div className={`text-[10px] truncate ${muted}`}>{sub}</div>
                </div>
              ))}
            </div>
          );
        })()}
      </div>

      {/* Bottom Row: Apply Multi-Day Leave Form + Applications History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleSubmit}
          className={`lg:col-span-5 rounded-2xl border p-5 space-y-3.5 text-xs ${card}`}
        >
          <div className="flex items-center justify-between">
            <div className="text-sm font-extrabold text-indigo-400">
              {editingId ? 'Edit Leave Application' : 'Apply Leave (Synced to Attendance)'}
            </div>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-[11px] font-bold text-amber-400 hover:underline cursor-pointer"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div>
            <label className={fieldLabelCls}>
              Applicable Leave Type ({associate.gender || 'Standard'} • {policyMode}) *
            </label>
            <div className="flex flex-wrap gap-1.5">
              {applicableTypes.map((meta) => {
                const active = form.leaveType === meta.code;
                const balTag =
                  meta.code === 'CL'
                    ? ` (${clBal}d)`
                    : meta.code === 'SL'
                    ? ` (${slBal}d)`
                    : meta.code === 'EL'
                    ? ` (${elBal}d)`
                    : meta.code === 'CO'
                    ? ` (${compOffBalance}d)`
                    : meta.code === 'ML'
                    ? ' (26w)'
                    : '';
                return (
                  <button
                    key={meta.code}
                    type="button"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        leaveType: meta.code,
                        halfDay: meta.code === 'ML' ? false : f.halfDay,
                      }))
                    }
                    className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white shadow'
                        : `border ${bdr} ${muted} hover:border-indigo-500/60 hover:text-indigo-300`
                    }`}
                  >
                    {meta.shortTag}
                    {balTag}
                  </button>
                );
              })}
            </div>
            <div className={`text-[10px] mt-1 ${muted}`}>
              Selected: <strong className="text-indigo-300">{activeMeta.label}</strong> → Marks{' '}
              <strong className="font-mono">{activeMeta.attendanceStatus}</strong> on Daily Attendance once Client approves.
            </div>
          </div>

          {form.leaveType === 'ML' && (
            <div className="rounded-xl border border-fuchsia-500/35 bg-fuchsia-500/10 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-fuchsia-200">
              <span>Statutory Maternity Benefit Act: 26 Weeks (182 Calendar Days)</span>
              <button
                type="button"
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    halfDay: false,
                    toDate: addCalendarDaysIso(f.fromDate || getTodayIso(), 181),
                  }))
                }
                className="rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
              >
                Auto-Fill 26 Weeks (182d)
              </button>
            </div>
          )}

          {form.leaveType === 'OTHER_PAID' && (
            <div className="rounded-xl border border-violet-500/40 bg-violet-500/10 p-2.5 flex items-start gap-2 text-[11px] text-violet-200">
              <ShieldAlert className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
              <span>
                <strong>Strict Client Approval Required:</strong> Provide a detailed explanation below. This leave stays Pending until explicitly approved by the Client SPOC.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={fieldLabelCls}>From Date *</label>
              <DatePicker
                value={form.fromDate}
                onChange={(iso) =>
                  setForm((f) => ({
                    ...f,
                    fromDate: iso,
                    toDate: !f.toDate || f.toDate < iso ? iso : f.toDate,
                  }))
                }
                dark={dark}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>To Date *</label>
              <DatePicker
                value={form.toDate}
                min={form.fromDate}
                onChange={(iso) => setForm((f) => ({ ...f, toDate: iso }))}
                dark={dark}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 border-indigo-500/30 bg-indigo-500/10">
            <button
              type="button"
              role="checkbox"
              disabled={form.fromDate !== form.toDate || form.leaveType === 'ML'}
              aria-checked={form.halfDay && form.fromDate === form.toDate}
              onClick={() => setForm((f) => ({ ...f, halfDay: !f.halfDay }))}
              className={`inline-flex items-center gap-2 text-xs font-semibold transition ${
                form.fromDate !== form.toDate || form.leaveType === 'ML'
                  ? 'opacity-45 cursor-not-allowed'
                  : 'cursor-pointer'
              }`}
            >
              <span
                className={`flex h-4 w-4 items-center justify-center rounded-md border transition ${
                  form.halfDay && form.fromDate === form.toDate
                    ? 'border-indigo-400 bg-indigo-500 text-white'
                    : 'border-slate-500/60 bg-transparent'
                }`}
              >
                {form.halfDay && form.fromDate === form.toDate && <CheckCircle2 className="w-3 h-3" />}
              </span>
              <span>Half Day (0.5d — Marks HD)</span>
            </button>
            <span
              className={`font-mono font-extrabold ${
                availableForType !== null && computedDays > availableForType
                  ? 'text-amber-400'
                  : 'text-emerald-400'
              }`}
            >
              Total: {computedDays} Day{computedDays === 1 ? '' : 's'}
            </span>
          </div>

          {availableForType !== null && computedDays > availableForType && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-300">
              Exceeds available {activeMeta.shortTag} limit ({availableForType}d) — excess days may be treated as LOP by Client.
            </div>
          )}

          <div>
            <label className={fieldLabelCls}>Reason / Handover Note *</label>
            <textarea
              required
              rows={2}
              placeholder="e.g. Family function / Medical rest — work handed over to teammate"
              value={form.reason}
              onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
              className={`w-full rounded-xl border p-2.5 outline-none ${inp}`}
            />
          </div>

          {form.leaveType === 'OTHER_PAID' && (
            <div>
              <label className={fieldLabelCls}>
                Mandatory Explanation for Other Paid Leave (Client Review) *
              </label>
              <textarea
                required
                rows={2}
                placeholder="Explain special paid leave category (e.g. Bereavement, Marriage, Client-approved Special Off) & justification..."
                value={form.customExplanation}
                onChange={(e) => setForm((f) => ({ ...f, customExplanation: e.target.value }))}
                className={`w-full rounded-xl border p-2.5 outline-none ${inp}`}
              />
            </div>
          )}

          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2.5 font-bold text-white shadow cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {editingId
              ? `Update Leave Request (${computedDays}d)`
              : `Submit ${activeMeta.shortTag} Request (${computedDays}d) to Client`}
          </button>
        </form>

        {/* My Leave Applications List */}
        <div className={`lg:col-span-7 rounded-2xl border overflow-hidden ${card}`}>
          <div className={`px-4 py-3 border-b flex items-center justify-between ${bdr}`}>
            <span className="text-xs font-extrabold">
              My Leave Applications ({myRequests.length})
            </span>
            <span className={`text-[10px] ${muted}`}>
              Approved leaves auto-fill Daily Attendance &amp; lock (Super Admin override only)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="px-4 py-2.5">Type &amp; Dates</th>
                  <th className="px-3 py-2.5">Days</th>
                  <th className="px-3 py-2.5">Reason / Client Remark</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40">
                {myRequests.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={`px-4 py-10 text-center ${muted}`}>
                      No leave applications submitted yet. Apply for CL, SL, EL, Maternity, Paternity, Comp-Off, LOP or Other Paid Leave on the left.
                    </td>
                  </tr>
                ) : (
                  myRequests.map((req) => {
                    const meta = getLeaveTypeMeta(req.leaveType);
                    const isLocked = req.status === 'Approved';
                    const revCount = req.revisionCount ?? 0;
                    const canEditOnce = isSuperAdmin || (revCount < 1 && req.status !== 'Rejected' && !isRangeInLockedCycle(req.fromDate, req.toDate));
                    const canModify = req.status === 'Pending' || (isLocked && isSuperAdmin);
                    return (
                      <tr key={req.id} className="hover:bg-indigo-500/5">
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${meta.badgeCls}`}>
                              {meta.shortTag}
                            </span>
                            {req.halfDay && (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                                HD
                              </span>
                            )}
                            <span className="font-mono font-bold">
                              {formatPrettyDate(req.fromDate)}
                              {req.toDate !== req.fromDate ? ` → ${formatPrettyDate(req.toDate)}` : ''}
                            </span>
                          </div>
                          <div className={`text-[10px] mt-0.5 ${muted}`}>
                            Applied {formatPrettyDate(req.appliedOn)}
                          </div>
                        </td>
                        <td className="px-3 py-3 font-mono font-extrabold">{req.days}d</td>
                        <td className="px-3 py-3">
                          <div>{req.reason}</div>
                          {req.customExplanation && (
                            <div className="text-[10px] text-violet-300 mt-0.5">
                              Explanation: {req.customExplanation}
                            </div>
                          )}
                          {req.reviewRemark && (
                            <div className="text-[10px] text-indigo-300 mt-0.5">
                              Client: {req.reviewRemark}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1">
                            <StatusPill status={req.status} />
                            {isLocked && (
                              <span title="Approved by Client — Locked (Super Admin Override Only)">
                                <Lock className="w-3 h-3 text-emerald-400" />
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {canEditOnce && (
                              <button
                                type="button"
                                onClick={() => startEdit(req)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer hover:bg-indigo-500/15 ${bdr}`}
                                title={
                                  isSuperAdmin
                                    ? 'Super Admin Override Edit'
                                    : 'Edit Once (1 correction allowed before Super Admin lock)'
                                }
                              >
                                <Edit3 className="w-3 h-3 text-indigo-400" />
                                {isSuperAdmin ? 'Edit' : 'Edit Once (1 Left)'}
                              </button>
                            )}
                            {canModify && (
                              <button
                                type="button"
                                onClick={() => handleWithdraw(req)}
                                className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 p-1 text-rose-400 cursor-pointer"
                                title={isLocked ? 'Super Admin Remove' : 'Withdraw Pending Leave'}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {!canEditOnce && !canModify && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400">
                                {revCount >= 1 ? (
                                  <>
                                    <Lock className="w-3 h-3 text-amber-400" /> Locked (1/1 Edited)
                                  </>
                                ) : isLocked ? (
                                  <>
                                    <CheckCircle2 className="w-3 h-3" /> Locked
                                  </>
                                ) : (
                                  <span className={muted}>Closed</span>
                                )}
                              </span>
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
      </div>
    </div>
  );
};

