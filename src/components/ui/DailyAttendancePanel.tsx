import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';
import type { Associate, PayrollCycle } from '../../types/hrms.types';
import { getTodayIso } from '../../config/statutory.config';
import {
  ATTENDANCE_STATUS_META,
  WEEKDAY_NAMES,
  buildDefaultDailyGrid,
  formatAttendanceCycleWindow,
  getCycleDates,
  getHolidayForState,
  normalizeAttendanceStartDay,
  summarizeDailyAttendance,
  type AttendanceStatusCode,
  type DailyAttendanceEntry,
  type ShiftType,
} from '../../engine/attendanceAndLeave.engine';
import {
  recalculateMergedAttendanceSummary,
  useApprovedLeaveDays,
  useAttendanceRegularizations,
  useDailyAttendance,
  useHolidayConfig,
} from '../../services/attendance.store';
import { useClientHolidays } from '../../services/holidayCalendar.store';
import { inr } from '../../engine/formatters';
import { evaluateAttendanceOshwcGuardrails } from '../../engine/nlcOshwc.engine';
import { useMasterRules } from '../../services/masterRules.store';
import { mintId } from '../../engine/idGenerator';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from './Modal';
import { NumberInput } from './NumberInput';

interface DailyAttendancePanelProps {
  dark: boolean;
  mode: 'ess' | 'client' | 'agency';
  associate: Associate;
  cycle: PayrollCycle;
  fnfLwd?: string;
  locked?: boolean;
  /** Optional override callback — defaults to WorkspaceContext.patchCycleOverride */
  onSyncToPayroll?: (patch: {
    payableDays: number;
    billableDays: number;
    overtimeHours: number;
    variableIncentive?: number;
    variableIncentiveLabel?: string;
  }) => void;
  /** Optional custom regularization handler (used by Core Team ESS to route to HR Head / Super Admin) */
  onSubmitRegularization?: (payload: {
    dateIso: string;
    requestedStatus: AttendanceStatusCode;
    requestedOtHours: number;
    reason: string;
  }) => void;
  /** Optional external regularization records (used by Core Team ESS) */
  externalRegs?: Array<{
    id: string;
    dateIso: string;
    requestedStatus: string;
    requestedOtHours?: number;
    workedOnHoliday?: boolean;
    reason: string;
    status: string;
    reviewNote?: string;
    reviewedBy?: string;
  }>;
}

const STATUS_CODES: AttendanceStatusCode[] = ['P', 'A', 'HD', 'WO', 'H', 'L', 'OT'];
const SHIFT_OPTIONS: ShiftType[] = ['Day', 'Evening', 'Night'];

export const DailyAttendancePanel: React.FC<DailyAttendancePanelProps> = ({
  dark,
  mode,
  associate,
  cycle,
  fnfLwd,
  locked = false,
  onSyncToPayroll,
  onSubmitRegularization,
  externalRegs,
}) => {
  const { activeUser, clients, patchCycleOverride, raiseFlag, logAudit, toast } = useWorkspace();
  const { getMonthGrid, setDayEntry, setMonthGrid } = useDailyAttendance();
  const { regularizations, updateRegularizations } = useAttendanceRegularizations();
  const { holidayConfig } = useHolidayConfig();
  const { rules: masterRules } = useMasterRules();
  const [nightConsentOk, setNightConsentOk] = useState<boolean>(false);
  const { holidays: allClientHolidays } = useClientHolidays(associate.clientId);
  const approvedLeaveMap = useApprovedLeaveDays(associate.id);
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [selectedIso, setSelectedIso] = useState<string | null>(null);
  const [includeExtrasOnSync, setIncludeExtrasOnSync] = useState<boolean>(true);
  const [confirmResetModal, setConfirmResetModal] = useState<boolean>(false);
  const [dayDraft, setDayDraft] = useState<{
    status: AttendanceStatusCode;
    otHours: number;
    workedOnHoliday: boolean;
    shiftType: ShiftType;
    compOffEarned: boolean;
    note: string;
  }>({
    status: 'P',
    otHours: 0,
    workedOnHoliday: false,
    shiftType: 'Day',
    compOffEarned: false,
    note: '',
  });

  const attendanceStartDay = useMemo(() => {
    const cli = clients.find((c) => c.id === associate.clientId);
    return normalizeAttendanceStartDay(cli?.attendanceCycleStartDay);
  }, [clients, associate.clientId]);

  const cycleWindowLabel = useMemo(
    () => formatAttendanceCycleWindow(cycle, attendanceStartDay),
    [cycle, attendanceStartDay]
  );

  const savedEntries = getMonthGrid(cycle, associate.id);
  const dates = useMemo(
    () => getCycleDates(cycle, attendanceStartDay),
    [cycle, attendanceStartDay]
  );

  // Filter client-specific holidays applicable to this associate's site ("All Sites" or exact site match)
  const applicableClientHolidays = useMemo(() => {
    const ascSite = (associate.location ?? '').trim().toLowerCase();
    return allClientHolidays.filter((h) => {
      const hSite = (h.site ?? 'All Sites').trim().toLowerCase();
      return hSite === 'all sites' || !hSite || (ascSite.length > 0 && hSite === ascSite);
    });
  }, [allClientHolidays, associate.location]);

  const clientHolidayByDate = useMemo(() => {
    const map = new Map<string, (typeof applicableClientHolidays)[number]>();
    applicableClientHolidays.forEach((h) => {
      const existing = map.get(h.date);
      if (!existing || h.type === 'Mandatory') {
        map.set(h.date, h);
      }
    });
    return map;
  }, [applicableClientHolidays]);

  // If the client has uploaded a custom Holiday Calendar, use it instead of generic state defaults
  const hasClientHolidayList = applicableClientHolidays.length > 0;
  const effectiveHolidayConfig = useMemo(
    () => (hasClientHolidayList ? { ...holidayConfig, holidays: [] } : holidayConfig),
    [hasClientHolidayList, holidayConfig]
  );

  const approvedRegByDate = useMemo(() => {
    const map: Record<string, (typeof regularizations)[number]> = {};
    regularizations.forEach((r) => {
      if (r.associateId === associate.id && r.status === 'Approved' && r.dateIso && !map[r.dateIso]) {
        map[r.dateIso] = r;
      }
    });
    return map;
  }, [regularizations, associate.id]);

  // Merge auto-synced layers in priority order:
  //   1. Client/Site Mandatory Holidays -> 'H'
  //   2. Client-Approved Leaves (CL, SL, EL, CO, ML, PTL, OPL -> 'L', Half-Day -> 'HD', LOP -> 'A')
  //   3. Client/HR-Approved Regularizations (across cycles by dateIso)
  //   4. Explicit manual edits from `savedEntries` (highest priority)
  const effectiveSavedEntries = useMemo(() => {
    const merged: Record<string, DailyAttendanceEntry> = {};

    dates.forEach((iso) => {
      const cHol = clientHolidayByDate.get(iso);
      if (cHol && cHol.type === 'Mandatory') {
        merged[iso] = {
          status: 'H',
          shiftType: 'Day',
          note: `Client Holiday: ${cHol.name}`,
        };
      }
      const lv = approvedLeaveMap[iso];
      if (lv) {
        if (!merged[iso] || merged[iso].status !== 'H') {
          merged[iso] = {
            status: lv.status,
            shiftType: 'Day',
            note: lv.note,
          };
        }
      }
      const reg = approvedRegByDate[iso];
      if (reg) {
        merged[iso] = {
          status: reg.requestedStatus,
          otHours: reg.requestedOtHours,
          shiftType: reg.requestedShift,
          workedOnHoliday: reg.workedOnHoliday,
          compOffEarned: reg.compOffRequested,
          note: `Regularized: ${reg.reason}`,
        };
      }
    });

    Object.entries(savedEntries).forEach(([iso, entry]) => {
      merged[iso] = entry;
    });

    return merged;
  }, [dates, clientHolidayByDate, approvedLeaveMap, approvedRegByDate, savedEntries]);

  // Detect approved leaves belonging to this associate that fall outside the current cycle's cut-off window
  const outOfWindowApprovedLeaves = useMemo(() => {
    const inCycle = new Set(dates);
    return Object.values(approvedLeaveMap)
      .filter((lv) => !inCycle.has(lv.dateIso))
      .sort((a, b) => a.dateIso.localeCompare(b.dateIso));
  }, [approvedLeaveMap, dates]);

  const cycleSyncedStats = useMemo(() => {
    let clientHolCount = 0;
    let approvedLeaveCount = 0;
    dates.forEach((iso) => {
      const cHol = clientHolidayByDate.get(iso);
      if (cHol && cHol.type === 'Mandatory') clientHolCount += 1;
      if (approvedLeaveMap[iso]) approvedLeaveCount += 1;
    });
    return { clientHolCount, approvedLeaveCount };
  }, [dates, clientHolidayByDate, approvedLeaveMap]);

  const fullGrid = useMemo(
    () =>
      buildDefaultDailyGrid(
        associate,
        cycle,
        effectiveHolidayConfig,
        effectiveSavedEntries,
        fnfLwd,
        attendanceStartDay
      ),
    [associate, cycle, effectiveHolidayConfig, effectiveSavedEntries, fnfLwd, attendanceStartDay]
  );

  const baseSummary = useMemo(
    () =>
      summarizeDailyAttendance(
        associate,
        cycle,
        effectiveSavedEntries,
        effectiveHolidayConfig,
        fnfLwd,
        attendanceStartDay
      ),
    [associate, cycle, effectiveSavedEntries, effectiveHolidayConfig, fnfLwd, attendanceStartDay]
  );

  // In Associate & Core Team ESS, compute real-time counts (only actual punched/recorded days, WO, H, Leaves — no default 'P')
  const summary = useMemo(() => {
    if (mode !== 'ess') return baseSummary;
    let presentDays = 0;
    let halfDays = 0;
    let absentDays = 0;
    let weeklyOffDays = 0;
    let holidayDays = 0;
    let leaveDays = 0;
    let otHours = 0;
    dates.forEach((iso) => {
      const saved = effectiveSavedEntries[iso];
      if (saved) {
        if (saved.status === 'P' || saved.status === 'OT') presentDays += 1;
        else if (saved.status === 'HD') halfDays += 1;
        else if (saved.status === 'A') absentDays += 1;
        else if (saved.status === 'WO') weeklyOffDays += 1;
        else if (saved.status === 'H') holidayDays += 1;
        else if (saved.status === 'L') leaveDays += 1;
        otHours += Number(saved.otHours) || 0;
        return;
      }
      const def = fullGrid[iso];
      if (def?.status === 'WO') weeklyOffDays += 1;
      else if (def?.status === 'H') holidayDays += 1;
    });
    const computedPayableDays = presentDays + halfDays * 0.5 + weeklyOffDays + holidayDays + leaveDays;
    return {
      ...baseSummary,
      presentDays,
      halfDays,
      absentDays,
      weeklyOffDays,
      holidayDays,
      leaveDays,
      otHours,
      computedPayableDays,
      computedBillableDays: computedPayableDays,
    };
  }, [mode, baseSummary, dates, effectiveSavedEntries, fullGrid]);

  const oshwcAlerts = useMemo(
    () =>
      evaluateAttendanceOshwcGuardrails({
        dates,
        grid: mode === 'ess' ? effectiveSavedEntries : fullGrid,
        associate,
        rules: masterRules,
        nightShiftConsentRecorded: nightConsentOk,
      }),
    [dates, mode, effectiveSavedEntries, fullGrid, associate, masterRules, nightConsentOk]
  );

  const firstDow = dates.length > 0 ? new Date(`${dates[0]}T00:00:00`).getDay() : 0;
  // Convert Sun=0..Sat=6 -> Mon=0..Sun=6 offset so calendar renders cleanly Mon–Sun
  const leadingBlanks = (firstDow + 6) % 7;
  const orderedWeekdays = [...WEEKDAY_NAMES.slice(1), WEEKDAY_NAMES[0]];

  const ascRegs = useMemo(
    () =>
      regularizations.filter(
        (r) => r.associateId === associate.id && r.cycle === cycle
      ),
    [regularizations, associate.id, cycle]
  );

  const isSuperAdmin = activeUser.role === 'Super Admin';
  const superAdminLockOverride = locked && mode === 'agency' && isSuperAdmin;
  const canEditDirectly =
    mode === 'agency' ? !locked || isSuperAdmin : mode === 'client' && !locked;

  const openDayModal = (iso: string): void => {
    if (locked && !superAdminLockOverride) {
      toast(
        'Payroll Locked — Super Admin Only',
        `${cycle} payroll is locked. Only Super Admin can modify locked attendance records.`,
        'warning'
      );
      return;
    }
    const cur = fullGrid[iso] ?? { status: 'P', shiftType: 'Day' };
    setSelectedIso(iso);
    setDayDraft({
      status: cur.status,
      otHours: cur.otHours ?? 0,
      workedOnHoliday: Boolean(cur.workedOnHoliday),
      shiftType: cur.shiftType ?? 'Day',
      compOffEarned: Boolean(cur.compOffEarned),
      note: cur.note ?? '',
    });
  };

  const applySync = (): void => {
    const extraPay = includeExtrasOnSync
      ? summary.nfhExtraWageAmount + summary.shiftAllowanceAmount
      : 0;
    const labelParts: string[] = [];
    if (summary.nfhExtraWageAmount > 0) labelParts.push(`NFH 2× (${inr(summary.nfhExtraWageAmount)})`);
    if (summary.shiftAllowanceAmount > 0) labelParts.push(`Shift (${inr(summary.shiftAllowanceAmount)})`);

    const patch = {
      payableDays: summary.computedPayableDays,
      billableDays: summary.computedBillableDays,
      overtimeHours: summary.otHours,
      ...(includeExtrasOnSync && extraPay > 0
        ? {
            variableIncentive: extraPay,
            variableIncentiveLabel: labelParts.join(' + '),
          }
        : {}),
    };

    if (onSyncToPayroll) {
      onSyncToPayroll(patch);
    } else {
      patchCycleOverride(associate.id, patch);
    }
    toast(
      'Synced to Payroll',
      `${associate.fullName}: ${patch.payableDays}d Pay / ${patch.billableDays}d Bill • ${patch.overtimeHours}h OT${
        extraPay > 0 ? ` • +${inr(extraPay)} NFH/Shift` : ''
      }.`
    );
  };

  const handleSaveDay = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!selectedIso) return;
    if (canEditDirectly) {
      const entry: DailyAttendanceEntry = {
        status: dayDraft.status,
        otHours: Math.max(0, dayDraft.otHours),
        workedOnHoliday:
          dayDraft.status === 'H' || dayDraft.status === 'WO'
            ? dayDraft.workedOnHoliday
            : false,
        shiftType: dayDraft.shiftType,
        compOffEarned:
          dayDraft.status === 'H' || dayDraft.status === 'WO'
            ? dayDraft.compOffEarned
            : false,
        note: dayDraft.note.trim() || undefined,
      };
      setDayEntry(cycle, associate.id, selectedIso, entry);
      logAudit(activeUser.fullName, `Updated daily attendance for ${associate.fullName} (${selectedIso}) -> ${entry.status}${entry.otHours ? ` +${entry.otHours}h OT` : ''}`);
      setSelectedIso(null);
      toast('Day Updated', `${selectedIso} set to ${ATTENDANCE_STATUS_META[entry.status].label}.`);
      return;
    }

    // ESS submits an Attendance Regularization request
    if (!dayDraft.note.trim()) {
      toast('Reason Required', 'Explain why this day needs regularization.', 'warning');
      return;
    }
    const alreadyPendingForDate = regularizations.some(
      (r) =>
        r.associateId === associate.id &&
        r.dateIso === selectedIso &&
        r.status === 'Pending'
    );
    if (alreadyPendingForDate) {
      toast('Already Requested', `A pending regularization already exists for ${selectedIso}.`, 'warning');
      return;
    }
    if (onSubmitRegularization) {
      onSubmitRegularization({
        dateIso: selectedIso,
        requestedStatus: dayDraft.status,
        requestedOtHours: Math.max(0, dayDraft.otHours),
        reason: dayDraft.note.trim(),
      });
      setSelectedIso(null);
      return;
    }
    updateRegularizations((prev) => [
      {
        id: mintId('reg'),
        associateId: associate.id,
        empCode: associate.empCode,
        associateName: associate.fullName,
        clientId: associate.clientId,
        clientName: associate.clientName,
        cycle,
        dateIso: selectedIso,
        requestedStatus: dayDraft.status,
        requestedOtHours: Math.max(0, dayDraft.otHours),
        requestedShift: dayDraft.shiftType,
        workedOnHoliday: dayDraft.workedOnHoliday,
        compOffRequested: dayDraft.compOffEarned,
        reason: dayDraft.note.trim(),
        status: 'Pending',
        submittedOn: getTodayIso(),
      },
      ...prev,
    ]);
    raiseFlag({
      channel: 'Associate Ticket',
      category: 'Client Timesheet Discrepancy',
      priority: 'Normal',
      title: `Attendance Regularization: ${associate.fullName} (${selectedIso})`,
      description: `Requested ${dayDraft.status} (${dayDraft.shiftType}${dayDraft.otHours > 0 ? `, ${dayDraft.otHours}h OT` : ''}) — ${dayDraft.note.trim()}`,
      assignedToRole: 'Payroll Maker',
      linkedModule: 'payroll',
      linkedEntityRef: associate.empCode,
      linkedEntityName: associate.fullName,
      clientName: associate.clientName,
    });
    setSelectedIso(null);
    toast('Regularization Requested', `Submitted ${selectedIso} correction for Client / HR approval.`);
  };

  const reviewRegularization = (regId: string, approve: boolean): void => {
    const req = regularizations.find((r) => r.id === regId);
    if (!req) return;
    updateRegularizations((prev) =>
      prev.map((r) =>
        r.id === regId
          ? {
              ...r,
              status: approve ? 'Approved' : 'Rejected',
              reviewedBy: activeUser.fullName,
              reviewedOn: getTodayIso(),
            }
          : r
      )
    );
    if (approve) {
      const nextEntry: DailyAttendanceEntry = {
        status: req.requestedStatus,
        otHours: req.requestedOtHours,
        shiftType: req.requestedShift,
        workedOnHoliday: req.workedOnHoliday,
        compOffEarned: req.compOffRequested,
        note: `Regularized: ${req.reason}`,
      };
      setDayEntry(req.cycle, req.associateId, req.dateIso, nextEntry);
      if ((!locked || superAdminLockOverride) && req.cycle === cycle) {
        const nextSum = recalculateMergedAttendanceSummary({
          associate,
          cycle,
          attendanceCycleStartDay: attendanceStartDay,
          fnfLwd,
          extraEntryOverride: { dateIso: req.dateIso, entry: nextEntry },
        });
        const autoPatch = {
          payableDays: nextSum.computedPayableDays,
          billableDays: nextSum.computedBillableDays,
          overtimeHours: nextSum.otHours,
        };
        if (onSyncToPayroll) onSyncToPayroll(autoPatch);
        else patchCycleOverride(associate.id, autoPatch);
      }
    }
    logAudit(activeUser.fullName, `${approve ? 'Approved' : 'Rejected'} attendance regularization for ${req.associateName} (${req.dateIso} -> ${req.requestedStatus})`);
    toast(
      approve ? 'Regularization Approved' : 'Regularization Rejected',
      `${req.associateName} (${req.dateIso})${approve ? ' — day updated on calendar.' : '.'}`,
      approve ? 'success' : 'warning'
    );
  };

  const fillDefaultPresent = (): void => {
    setMonthGrid(cycle, associate.id, {});
    logAudit(activeUser.fullName, `Reset daily attendance grid to default for ${associate.fullName} (${cycle})`);
    toast(
      'Calendar Re-Synced',
      `Cleared manual overrides and auto-filled Weekly Offs, ${
        hasClientHolidayList ? 'Client Holiday Calendar' : `${associate.state} Holidays`
      } & Approved Leaves for ${cycleWindowLabel}.`
    );
  };


  // Live Punch-In / Punch-Out clock & handlers (shared across Associate ESS & Core Team ESS)
  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const [punchWorkMode, setPunchWorkMode] = useState<'Office' | 'Client Site' | 'Remote'>(
    associate.clientId === 'INTERNAL' ? 'Office' : 'Client Site'
  );

  useEffect(() => {
    if (mode !== 'ess') return;
    const id = window.setInterval(() => setNowTick(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [mode]);

  const todayIso = getTodayIso();
  const todayEntry = savedEntries[todayIso];
  const isPunchedIn = Boolean(todayEntry?.punchInTime && !todayEntry?.punchOutTime);
  const isPunchedOut = Boolean(todayEntry?.punchInTime && todayEntry?.punchOutTime);

  const fmtNowHm = (d: Date): string =>
    `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

  const fmtNowHms = (d: Date): string =>
    `${fmtNowHm(d)}:${String(d.getSeconds()).padStart(2, '0')}`;

  const parseHmToMins = (hm?: string): number | null => {
    if (!hm) return null;
    const parts = hm.split(':').map(Number);
    if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
    return parts[0] * 60 + parts[1];
  };

  const elapsedMinutes = useMemo(() => {
    if (todayEntry?.workedMinutes !== undefined && isPunchedOut) return todayEntry.workedMinutes;
    const inM = parseHmToMins(todayEntry?.punchInTime);
    if (inM === null) return 0;
    const curM = nowTick.getHours() * 60 + nowTick.getMinutes();
    return Math.max(0, curM - inM);
  }, [todayEntry?.punchInTime, todayEntry?.workedMinutes, isPunchedOut, nowTick]);

  const formatDuration = (mins: number): string => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}h ${String(m).padStart(2, '0')}m`;
  };

  const handlePunchIn = (): void => {
    if (locked && !superAdminLockOverride) {
      toast('Cycle Locked', `Cannot punch in while ${cycle} payroll is locked.`, 'warning');
      return;
    }
    const inHm = fmtNowHm(new Date());
    const nextEntry: DailyAttendanceEntry = {
      ...(todayEntry ?? { status: 'P' as AttendanceStatusCode }),
      status: 'P',
      punchInTime: inHm,
      punchOutTime: undefined,
      workedMinutes: undefined,
      workMode: punchWorkMode,
      note: `Punched In at ${inHm} (${punchWorkMode})`,
    };
    setDayEntry(cycle, associate.id, todayIso, nextEntry);
    logAudit(
      `[ESS] ${associate.fullName}`,
      `Punched In at ${inHm} (${punchWorkMode}) on ${todayIso}`
    );
    toast('Punched In', `Shift started at ${inHm} (${punchWorkMode}) — marked Present on ${todayIso}.`);
  };

  const handlePunchOut = (): void => {
    if (!todayEntry?.punchInTime) return;
    if (locked && !superAdminLockOverride) {
      toast('Cycle Locked', `Cannot punch out while ${cycle} payroll is locked.`, 'warning');
      return;
    }
    const outHm = fmtNowHm(new Date());
    const inM = parseHmToMins(todayEntry.punchInTime) ?? 0;
    const outM = parseHmToMins(outHm) ?? inM;
    const mins = Math.max(1, outM - inM);
    const otHrs = mins > 510 ? Math.round(((mins - 480) / 60) * 2) / 2 : 0; // >8.5h triggers OT above 8h
    const finalStatus: AttendanceStatusCode = mins < 240 ? 'HD' : otHrs > 0 ? 'OT' : 'P';
    const nextEntry: DailyAttendanceEntry = {
      ...todayEntry,
      status: finalStatus,
      otHours: otHrs > 0 ? otHrs : todayEntry.otHours,
      punchOutTime: outHm,
      workedMinutes: mins,
      note: `Punch ${todayEntry.punchInTime} – ${outHm} (${formatDuration(mins)}, ${todayEntry.workMode ?? punchWorkMode})`,
    };
    setDayEntry(cycle, associate.id, todayIso, nextEntry);
    if (!locked || superAdminLockOverride) {
      const nextSum = recalculateMergedAttendanceSummary({
        associate,
        cycle,
        attendanceCycleStartDay: attendanceStartDay,
        fnfLwd,
        extraEntryOverride: { dateIso: todayIso, entry: nextEntry },
      });
      const patch = {
        payableDays: nextSum.computedPayableDays,
        billableDays: nextSum.computedBillableDays,
        overtimeHours: nextSum.otHours,
      };
      if (onSyncToPayroll) onSyncToPayroll(patch);
      else patchCycleOverride(associate.id, patch);
    }
    logAudit(
      `[ESS] ${associate.fullName}`,
      `Punched Out at ${outHm} on ${todayIso} (${formatDuration(mins)} -> ${finalStatus})`
    );
    toast(
      'Punched Out',
      `Shift logged: ${todayEntry.punchInTime} – ${outHm} (${formatDuration(mins)} • ${finalStatus}).`
    );
  };

  return (
    <div className={`rounded-2xl border p-4 space-y-4 text-xs ${card}`}>
      {locked && (
        <div
          className={`rounded-xl border px-3.5 py-2 text-[11px] font-semibold flex flex-wrap items-center justify-between gap-2 ${
            superAdminLockOverride
              ? 'border-amber-500/45 bg-amber-500/10 text-amber-200'
              : 'border-rose-500/45 bg-rose-500/10 text-rose-200'
          }`}
        >
          <span>
            {superAdminLockOverride
              ? `Payroll Locked (${cycle}) — Super Admin Override Enabled. Any edits are audit-logged.`
              : `Payroll Locked (${cycle}) — Read-Only. Only Super Admin can edit details once payroll is locked.`}
          </span>
        </div>
      )}
      {/* Live Punch In / Punch Out Bar (Associate ESS & Core Team ESS) */}
      {mode === 'ess' && (
        <div
          className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
            isPunchedIn
              ? 'border-emerald-500/45 bg-emerald-500/10'
              : isPunchedOut
              ? 'border-indigo-500/40 bg-indigo-500/10'
              : bdr
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
                isPunchedIn
                  ? 'bg-emerald-500/20 text-emerald-400'
                  : 'bg-indigo-500/20 text-indigo-400'
              }`}
            >
              <Clock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 font-extrabold text-xs">
                <span>Daily Punch In / Out</span>
                <span className="font-mono text-indigo-400 apx-tabular">{fmtNowHms(nowTick)}</span>
                <span className={`font-mono text-[10px] font-normal ${muted}`}>({todayIso})</span>
              </div>
              <div className={`text-[11px] mt-0.5 ${muted}`}>
                {isPunchedIn ? (
                  <span className="text-emerald-400 font-semibold">
                    Punched In at {todayEntry?.punchInTime} ({todayEntry?.workMode ?? punchWorkMode}) • Elapsed:{' '}
                    <span className="font-mono apx-tabular">{formatDuration(elapsedMinutes)}</span>
                  </span>
                ) : isPunchedOut ? (
                  <span className="text-indigo-300 font-semibold">
                    Shift Completed: {todayEntry?.punchInTime} – {todayEntry?.punchOutTime} ({formatDuration(elapsedMinutes)} • Marked {todayEntry?.status})
                  </span>
                ) : (
                  'Tap Punch In to start today’s shift and auto-record attendance on your calendar.'
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isPunchedIn && !isPunchedOut && (
              <select
                value={punchWorkMode}
                onChange={(e) =>
                  setPunchWorkMode(e.target.value as 'Office' | 'Client Site' | 'Remote')
                }
                aria-label="Work Mode"
                className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-bold ${inp}`}
              >
                <option value="Client Site">Client Site</option>
                <option value="Office">Office</option>
                <option value="Remote">Remote</option>
              </select>
            )}
            {!isPunchedIn && !isPunchedOut && (
              <button
                type="button"
                onClick={handlePunchIn}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-extrabold text-white shadow cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" /> Punch In
              </button>
            )}
            {isPunchedIn && (
              <button
                type="button"
                onClick={handlePunchOut}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-3.5 py-1.5 text-xs font-extrabold text-white shadow cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> Punch Out
              </button>
            )}
            {isPunchedOut && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-3 py-1.5 text-[11px] font-bold text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" /> Punched Out
              </span>
            )}
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <div className="text-sm font-extrabold text-indigo-400 flex items-center gap-1.5">
            <Calendar className="w-4 h-4" /> Daily Attendance Calendar — {associate.fullName}{' '}
            <span className={`font-mono font-normal text-xs ${muted}`}>({cycle})</span>
            <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-300">
              {cycleWindowLabel}
            </span>
          </div>
          <div className={`text-[11px] mt-0.5 flex flex-wrap items-center gap-2 ${muted}`}>
            <span>
              {mode === 'ess'
                ? 'Click any date to submit a missed-punch, shift, OT, or worked-holiday regularization request.'
                : 'Click any date to mark P / A / HD / WO / H / L / OT, Night Shift, or 2× NFH holiday duty.'}
            </span>
            <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 text-[10px] font-bold text-cyan-300">
              {hasClientHolidayList
                ? `Client Holidays Synced (${cycleSyncedStats.clientHolCount} in cycle)`
                : `State Holidays (${associate.state})`}
            </span>
            {cycleSyncedStats.approvedLeaveCount > 0 && (
              <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-300">
                Approved Leaves Auto-Filled ({cycleSyncedStats.approvedLeaveCount}d)
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEditDirectly && (
            <>
              <button
                type="button"
                onClick={() => setConfirmResetModal(true)}
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
              >
                <RefreshCw className="w-3.5 h-3.5 text-cyan-400" /> Fill Default Month
              </button>
              <button
                type="button"
                role="checkbox"
                aria-checked={includeExtrasOnSync}
                onClick={() => setIncludeExtrasOnSync((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                  includeExtrasOnSync
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                    : `${bdr} ${muted}`
                }`}
              >
                <span
                  className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                    includeExtrasOnSync
                      ? 'border-amber-400 bg-amber-500 text-slate-950'
                      : 'border-slate-500/60'
                  }`}
                >
                  {includeExtrasOnSync && <CheckCircle2 className="w-2.5 h-2.5" />}
                </span>
                Include NFH/Shift ₹
              </button>
              <button
                type="button"
                onClick={applySync}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-3.5 py-1.5 font-bold text-white shadow cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Sync to Payroll
              </button>
            </>
          )}
        </div>
      </div>

      {oshwcAlerts.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 space-y-1.5 text-[11px]">
          <div className="font-extrabold text-amber-400">
            OSH&amp;WC 2026 Attendance Guardrails ({oshwcAlerts.length})
          </div>
          {oshwcAlerts.map((al) => (
            <div key={al.code} className="flex flex-wrap items-center justify-between gap-2">
              <span className={al.severity === 'critical' ? 'text-rose-400 font-semibold' : 'text-amber-200'}>
                • {al.message}
              </span>
              {al.code === 'WOMEN_NIGHT_SHIFT_CONSENT' && (
                <button
                  type="button"
                  onClick={() => {
                    setNightConsentOk(true);
                    logAudit(activeUser.fullName, `Recorded Women Night-Shift written consent & transport safety check for ${associate.fullName}`);
                    toast('Night-Shift Consent Recorded', 'Written consent & transport safety checklist logged.');
                  }}
                  className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                >
                  Confirm Consent &amp; Transport
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Live Monthly Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 font-mono">
        <div className={`rounded-xl border p-2.5 ${bdr}`}>
          <span className={`block font-sans text-[10px] ${muted}`}>
            {mode === 'ess' ? 'Payable Days' : 'Pay / Bill Days'}
          </span>
          <strong className="text-emerald-400 text-sm">
            {mode === 'ess'
              ? summary.computedPayableDays
              : `${summary.computedPayableDays} / ${summary.computedBillableDays}`}
          </strong>
        </div>
        <div className={`rounded-xl border p-2.5 ${bdr}`}>
          <span className={`block font-sans text-[10px] ${muted}`}>Present / OT</span>
          <strong className="text-sm">{summary.presentDays}d • {summary.otHours}h</strong>
        </div>
        <div className={`rounded-xl border p-2.5 ${bdr}`}>
          <span className={`block font-sans text-[10px] ${muted}`}>Absent / Half</span>
          <strong className="text-rose-400 text-sm">{summary.absentDays}A / {summary.halfDays}HD</strong>
        </div>
        <div className={`rounded-xl border p-2.5 ${bdr}`}>
          <span className={`block font-sans text-[10px] ${muted}`}>WO / Holiday</span>
          <strong className="text-cyan-400 text-sm">{summary.weeklyOffDays} / {summary.holidayDays}</strong>
        </div>
        <div className={`rounded-xl border p-2.5 ${bdr}`}>
          <span className={`block font-sans text-[10px] ${muted}`}>Leave (L)</span>
          <strong className="text-indigo-400 text-sm">{summary.leaveDays}d</strong>
        </div>
        <div className={`rounded-xl border p-2.5 ${bdr}`}>
          <span className={`block font-sans text-[10px] ${muted}`}>NFH 2× Extra</span>
          <strong className="text-amber-300 text-sm">{inr(summary.nfhExtraWageAmount)}</strong>
        </div>
        <div className={`rounded-xl border p-2.5 ${bdr}`}>
          <span className={`block font-sans text-[10px] ${muted}`}>Shift / Comp-Off</span>
          <strong className="text-fuchsia-300 text-sm">
            {inr(summary.shiftAllowanceAmount)} • {summary.compOffEarned} CO
          </strong>
        </div>
      </div>

      {outOfWindowApprovedLeaves.length > 0 && (
        <div className="rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3.5 py-2 text-[11px] text-cyan-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Cycle Cut-Off Notice ({cycleWindowLabel}):</strong>{' '}
            {outOfWindowApprovedLeaves.length} approved leave date
            {outOfWindowApprovedLeaves.length === 1 ? '' : 's'} (
            {outOfWindowApprovedLeaves
              .slice(0, 3)
              .map((l) => `${l.dateIso} ${l.shortTag}`)
              .join(', ')}
            {outOfWindowApprovedLeaves.length > 3 ? ` +${outOfWindowApprovedLeaves.length - 3} more` : ''}
            ) fall outside this cycle&apos;s cut-off window and auto-fill in their matching payroll cycle.
          </span>
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap gap-1.5 text-[10px]">
        {STATUS_CODES.map((code) => (
          <span
            key={code}
            className={`rounded-md border px-2 py-0.5 font-bold ${ATTENDANCE_STATUS_META[code].badgeCls}`}
          >
            {code} — {ATTENDANCE_STATUS_META[code].label}
          </span>
        ))}
      </div>

      {/* Main Body: 65% Calendar Grid (Left) + 35% Regularization Panel (Right) in ESS */}
      <div className={mode === 'ess' ? 'grid grid-cols-1 xl:grid-cols-12 gap-4 items-start' : 'space-y-4'}>
        <div className={mode === 'ess' ? 'xl:col-span-8 min-w-0' : ''}>
      {/* Mon–Sun Monthly Calendar Grid */}
      <div className="grid grid-cols-7 gap-1.5">
        {orderedWeekdays.map((wd) => (
          <div key={wd} className={`text-center text-[10px] font-extrabold uppercase py-1 ${muted}`}>
            {wd}
          </div>
        ))}
        {Array.from({ length: leadingBlanks }).map((_, i) => (
          <div key={`blank-${i}`} className="rounded-xl border border-dashed border-transparent min-h-[62px]" />
        ))}
        {dates.map((iso, idx) => {
          const explicitEntry = effectiveSavedEntries[iso];
          const fallbackEntry = fullGrid[iso] ?? { status: 'P' as AttendanceStatusCode };
          const isUnmarkedEss =
            mode === 'ess' &&
            !explicitEntry &&
            fallbackEntry.status === 'P';
          const entry = explicitEntry ?? fallbackEntry;
          const meta = ATTENDANCE_STATUS_META[entry.status];
          const isFutureDay = iso > todayIso;
          const clientHol = clientHolidayByDate.get(iso);
          const hol = clientHol
            ? { name: clientHol.type === 'Optional' ? `${clientHol.name} (Opt)` : clientHol.name }
            : hasClientHolidayList
            ? undefined
            : getHolidayForState(iso, associate.state, holidayConfig.holidays);
          const approvedLv = approvedLeaveMap[iso];
          const pendingReg = ascRegs.find((r) => r.dateIso === iso && r.status === 'Pending');
          const approvedReg = approvedRegByDate[iso];
          const dayNum = Number(iso.slice(8, 10));
          const monthShort = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Math.max(0, Math.min(11, Number(iso.slice(5, 7)) - 1))];
          const showMonthTag = attendanceStartDay > 1 && (idx === 0 || dayNum === 1);
          const cellToneCls = isUnmarkedEss
            ? dark
              ? 'border-slate-800 bg-slate-900/40 text-slate-400'
              : 'border-slate-200 bg-slate-50 text-slate-500'
            : meta.badgeCls;

          return (
            <button
              key={iso}
              type="button"
              onClick={() => openDayModal(iso)}
              className={`rounded-xl border p-1.5 min-h-[64px] text-left flex flex-col justify-between transition hover:ring-1 hover:ring-indigo-400 cursor-pointer ${cellToneCls} ${
                pendingReg ? 'ring-2 ring-amber-400/80' : ''
              } ${iso === todayIso ? 'ring-1 ring-indigo-500' : ''}`}
              title={
                isUnmarkedEss
                  ? isFutureDay
                    ? 'Upcoming shift (not yet punched)'
                    : 'No punch recorded — click to regularize'
                  : entry.note || hol?.name || meta.label
              }
            >
              <div className="flex items-center justify-between gap-1 w-full">
                <span className="font-mono font-extrabold text-[11px]">
                  {dayNum}{showMonthTag ? ` ${monthShort}` : ''}
                </span>
                <span className="rounded px-1 text-[9px] font-black bg-black/15">
                  {isUnmarkedEss ? '—' : entry.status}
                </span>
              </div>
              <div className="space-y-0.5 text-[9px] leading-tight">
                {entry.punchInTime ? (
                  <div className="font-mono font-semibold opacity-90 truncate">
                    {entry.punchInTime}{entry.punchOutTime ? `–${entry.punchOutTime}` : ' In'}
                  </div>
                ) : null}
                {isUnmarkedEss && !pendingReg ? (
                  <div className="opacity-65">{isFutureDay ? 'Upcoming' : 'No Punch'}</div>
                ) : null}
                {entry.otHours && entry.otHours > 0 ? (
                  <div className="font-mono font-bold text-fuchsia-200">+{entry.otHours}h OT</div>
                ) : null}
                {entry.workedOnHoliday ? (
                  <div className="font-bold text-amber-200">
                    {entry.compOffEarned ? 'Worked (CO)' : '2× NFH'}
                  </div>
                ) : null}
                {entry.shiftType && entry.shiftType !== 'Day' ? (
                  <div className="opacity-90">{entry.shiftType}</div>
                ) : null}
                {approvedLv ? (
                  <div className="truncate font-bold text-indigo-200">{approvedLv.shortTag} • {approvedLv.leaveType}</div>
                ) : null}
                {hol && !entry.workedOnHoliday && !approvedLv ? (
                  <div className="truncate opacity-80">{hol.name}</div>
                ) : null}
                {approvedReg ? (
                  <div className="font-bold text-emerald-300">✓ Regularized</div>
                ) : null}
                {pendingReg ? (
                  <div className="font-bold text-amber-300">⏳ Reg Req</div>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>

        </div>

      {/* Pending / Recent Regularizations (Right 35% column in ESS, stacked below in Admin/Client) */}
      {(() => {
        const displayRegs = externalRegs ?? ascRegs;
        if (mode !== 'ess' && displayRegs.length === 0) return null;
        return (
          <div className={mode === 'ess' ? 'xl:col-span-4 min-w-0' : ''}>
            <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-extrabold text-amber-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" /> Regularization ({displayRegs.length})
                </div>
                {mode === 'ess' && !locked && (
                  <button
                    type="button"
                    onClick={() => {
                      const todayIso = getTodayIso();
                      const defaultDate = dates.includes(todayIso) ? todayIso : dates[0] ?? todayIso;
                      openDayModal(defaultDate);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                  >
                    <Send className="w-3 h-3" /> + New
                  </button>
                )}
              </div>
              {displayRegs.length === 0 ? (
                <div className={`rounded-lg border border-dashed p-5 text-center text-[11px] ${bdr} ${muted}`}>
                  No regularization requests for {cycle} yet. Click any date on the calendar or <strong>+ New</strong> to request a punch / shift / OT correction.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-[420px] overflow-y-auto pr-0.5">
                  {displayRegs.map((r) => (
                    <div
                      key={r.id}
                      className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${bdr}`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-indigo-400">{r.dateIso}</span>
                          <span>→ {r.requestedStatus}</span>
                          {(r.requestedOtHours ?? 0) > 0 && (
                            <span className="text-fuchsia-300">+{r.requestedOtHours}h OT</span>
                          )}
                          {r.workedOnHoliday && <span className="text-amber-300">(Holiday Duty)</span>}
                          <span
                            className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                              r.status === 'Approved'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : r.status === 'Rejected'
                                ? 'bg-rose-500/15 text-rose-400'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {r.status}
                          </span>
                        </div>
                        <div className={`text-[10px] mt-0.5 ${muted}`}>{r.reason}</div>
                        {r.reviewNote && (
                          <div className="text-[10px] text-rose-300 mt-0.5">
                            Remark ({r.reviewedBy || 'Approver'}): {r.reviewNote}
                          </div>
                        )}
                      </div>
                      {canEditDirectly && !externalRegs && r.status === 'Pending' && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => reviewRegularization(r.id, true)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => reviewRegularization(r.id, false)}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[10px] font-bold text-rose-400 cursor-pointer"
                          >
                            <XCircle className="w-3 h-3" /> Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}
      </div>

      {/* Day Edit / Regularization Request Modal */}
      {selectedIso && (
        <Modal
          title={`${canEditDirectly ? 'Edit Attendance' : 'Request Regularization'} — ${selectedIso}`}
          subtitle={`${associate.fullName} (${associate.empCode}) • ${associate.state}`}
          onClose={() => setSelectedIso(null)}
          dark={dark}
          maxW="max-w-lg"
        >
          <form onSubmit={handleSaveDay} className="space-y-3 text-xs">
            {mode === 'ess' && (
              <div>
                <label className="block text-[11px] font-bold mb-1">Attendance Date *</label>
                <select
                  value={selectedIso}
                  onChange={(e) => openDayModal(e.target.value)}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                >
                  {dates.map((d) => (
                    <option key={d} value={d}>
                      {d} (Current: {fullGrid[d]?.status ?? 'P'})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold">Attendance Status *</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {STATUS_CODES.map((c) => {
                  const active = dayDraft.status === c;
                  const meta = ATTENDANCE_STATUS_META[c];
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setDayDraft({ ...dayDraft, status: c })}
                      className={`rounded-xl border px-2.5 py-2 text-left transition cursor-pointer flex items-center gap-2 ${
                        active
                          ? 'border-indigo-400 bg-indigo-600/25 text-white ring-1 ring-indigo-400/60 shadow-sm'
                          : `${bdr} ${muted} hover:border-indigo-500/50 hover:text-indigo-200`
                      }`}
                    >
                      <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-black ${meta.badgeCls}`}>
                        {c}
                      </span>
                      <span className="text-[11px] font-semibold truncate">{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold">Shift Type</label>
              <div className="grid grid-cols-3 gap-1.5">
                {SHIFT_OPTIONS.map((s) => {
                  const active = dayDraft.shiftType === s;
                  const sub =
                    s === 'Night'
                      ? `+${inr(holidayConfig.nightShiftAllowancePerDay)}/d`
                      : s === 'Evening'
                      ? `+${inr(holidayConfig.eveningShiftAllowancePerDay)}/d`
                      : 'Standard';
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setDayDraft({ ...dayDraft, shiftType: s })}
                      className={`rounded-xl border px-2.5 py-2 text-center transition cursor-pointer ${
                        active
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/50'
                          : `${bdr} ${muted} hover:border-cyan-500/40`
                      }`}
                    >
                      <div className="text-[11px] font-bold">{s}</div>
                      <div className="text-[9px] font-mono opacity-80">{sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold mb-1">Overtime Hours (OT)</label>
              <NumberInput
                min={0}
                max={16}
                value={dayDraft.otHours}
                onValueChange={(v) => setDayDraft({ ...dayDraft, otHours: Math.max(0, v) })}
                className={`w-full rounded-xl border px-3 py-2 font-mono outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 ${inp}`}
              />
            </div>

            {(dayDraft.status === 'H' || dayDraft.status === 'WO') && (
              <div className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={dayDraft.workedOnHoliday}
                  onClick={() =>
                    setDayDraft({ ...dayDraft, workedOnHoliday: !dayDraft.workedOnHoliday })
                  }
                  className={`w-full flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition cursor-pointer ${
                    dayDraft.workedOnHoliday
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                      : `${bdr} ${muted}`
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-md border ${
                      dayDraft.workedOnHoliday
                        ? 'border-amber-400 bg-amber-500 text-slate-950'
                        : 'border-slate-500/60'
                    }`}
                  >
                    {dayDraft.workedOnHoliday && <CheckCircle2 className="w-3 h-3" />}
                  </span>
                  <span>
                    Worked on {dayDraft.status === 'H' ? 'Holiday (2× NFH Wage)' : 'Weekly Off'}
                  </span>
                </button>
                {dayDraft.workedOnHoliday && (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={dayDraft.compOffEarned}
                    onClick={() =>
                      setDayDraft({ ...dayDraft, compOffEarned: !dayDraft.compOffEarned })
                    }
                    className={`w-full flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition cursor-pointer ${
                      dayDraft.compOffEarned
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                        : `${bdr} ${muted}`
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-md border ${
                        dayDraft.compOffEarned
                          ? 'border-cyan-400 bg-cyan-500 text-slate-950'
                          : 'border-slate-500/60'
                      }`}
                    >
                      {dayDraft.compOffEarned && <CheckCircle2 className="w-3 h-3" />}
                    </span>
                    <span>Grant Comp-Off Day instead of extra cash 2× NFH</span>
                  </button>
                )}
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold mb-1">
                {canEditDirectly ? 'Note / Remark (Optional)' : 'Reason for Regularization *'}
              </label>
              <textarea
                rows={2}
                required={!canEditDirectly}
                placeholder={
                  canEditDirectly
                    ? 'e.g. Gate biometric confirmed / shift swap'
                    : 'e.g. Worked full day on client site; punch missed due to ID replacement'
                }
                value={dayDraft.note}
                onChange={(e) => setDayDraft({ ...dayDraft, note: e.target.value })}
                className={`w-full rounded-xl border p-2.5 ${inp}`}
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedIso(null)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                {canEditDirectly ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Save Day
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" /> Submit Request
                  </>
                )}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmResetModal && (
        <Modal
          title="Reset Daily Attendance to Default?"
          subtitle={`${associate.fullName} • ${cycleWindowLabel}`}
          onClose={() => setConfirmResetModal(false)}
          dark={dark}
          maxW="max-w-md"
        >
          <div className="space-y-4 text-xs">
            <p className={muted}>
              This will clear all manual day edits and punch overrides for{' '}
              <strong className={dark ? 'text-slate-100' : 'text-slate-900'}>{cycleWindowLabel}</strong>{' '}
              and re-fill Weekly Offs, Holidays, and Approved Leaves. This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetModal(false)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  fillDefaultPresent();
                  setConfirmResetModal(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Confirm Reset
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
