// ============================================================================
// Apxio HRMS — Daily Attendance, Regularizations & Holiday/Shift Config Store
// Persisted in `localStorage` (auto-bundled in JSON Backup via auxiliaryStore)
// ============================================================================

import { useEffect, useState } from 'react';
import type { Associate, PayrollCycle } from '../types/hrms.types';
import {
  DEFAULT_HOLIDAY_CONFIG,
  getCycleDates,
  normalizeAttendanceStartDay,
  summarizeDailyAttendance,
  type AttendanceStatusCode,
  type DailyAttendanceEntry,
  type DailyAttendanceRecordMap,
  type AttendanceSummary,
  type HolidayConfig,
  type HolidayEntry,
  type ShiftType,
} from '../engine/attendanceAndLeave.engine';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { loadAllClientHolidays } from './holidayCalendar.store';
import { loadMaternityCases } from './ops.store';
import { storageRepo } from './storageRepository';

export const DAILY_ATT_STORAGE_KEY = 'apxio_daily_attendance_v1';
export const ATT_REG_STORAGE_KEY = 'apxio_attendance_regs_v1';
export const HOLIDAY_CFG_STORAGE_KEY = 'apxio_holiday_config_v1';

export type RegularizationStatus = 'Pending' | 'Approved' | 'Rejected';

export interface AttendanceRegularizationRequest {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  clientId: string;
  clientName: string;
  cycle: PayrollCycle;
  dateIso: string;
  requestedStatus: AttendanceStatusCode;
  requestedOtHours: number;
  requestedShift: ShiftType;
  workedOnHoliday: boolean;
  compOffRequested: boolean;
  reason: string;
  status: RegularizationStatus;
  submittedOn: string;
  reviewedBy?: string;
  reviewedOn?: string;
  reviewNote?: string;
  /** Tracks 1-time genuine-mistake re-edit (0 = 1 edit allowed; >= 1 = Super Admin only) */
  revisionCount?: number;
}

const loadJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = storageRepo.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const saveJson = (key: string, value: unknown): void => {
  try {
    storageRepo.setItem(key, JSON.stringify(value));
    notifyAuxStoreChanged(key);
  } catch {
    // Ignore storage quota issues
  }
};

export const loadDailyAttendanceMap = (): DailyAttendanceRecordMap =>
  loadJson<DailyAttendanceRecordMap>(DAILY_ATT_STORAGE_KEY, {});

export const useDailyAttendance = () => {
  const [attendanceMap, setAttendanceMap] = useState<DailyAttendanceRecordMap>(loadDailyAttendanceMap);

  useEffect(() => {
    const sync = (): void => setAttendanceMap(loadDailyAttendanceMap());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const getMonthGrid = (
    cycle: PayrollCycle,
    associateId: string
  ): Record<string, DailyAttendanceEntry> => attendanceMap[cycle]?.[associateId] ?? {};

  const setDayEntry = (
    cycle: PayrollCycle,
    associateId: string,
    dateIso: string,
    entry: DailyAttendanceEntry
  ): void => {
    const cur = loadDailyAttendanceMap();
    const next: DailyAttendanceRecordMap = {
      ...cur,
      [cycle]: {
        ...(cur[cycle] ?? {}),
        [associateId]: {
          ...(cur[cycle]?.[associateId] ?? {}),
          [dateIso]: entry,
        },
      },
    };
    setAttendanceMap(next);
    saveJson(DAILY_ATT_STORAGE_KEY, next);
  };

  const setMonthGrid = (
    cycle: PayrollCycle,
    associateId: string,
    grid: Record<string, DailyAttendanceEntry>
  ): void => {
    const cur = loadDailyAttendanceMap();
    const next: DailyAttendanceRecordMap = {
      ...cur,
      [cycle]: {
        ...(cur[cycle] ?? {}),
        [associateId]: grid,
      },
    };
    setAttendanceMap(next);
    saveJson(DAILY_ATT_STORAGE_KEY, next);
  };

  return { attendanceMap, getMonthGrid, setDayEntry, setMonthGrid };
};

export const loadRegularizations = (): AttendanceRegularizationRequest[] =>
  loadJson<AttendanceRegularizationRequest[]>(ATT_REG_STORAGE_KEY, []);

export const useAttendanceRegularizations = () => {
  const [regularizations, setRegs] = useState<AttendanceRegularizationRequest[]>(loadRegularizations);

  useEffect(() => {
    const sync = (): void => setRegs(loadRegularizations());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const commit = (
    updater: (prev: AttendanceRegularizationRequest[]) => AttendanceRegularizationRequest[]
  ): void => {
    const next = updater(loadRegularizations());
    setRegs(next);
    saveJson(ATT_REG_STORAGE_KEY, next);
  };

  return { regularizations, updateRegularizations: commit };
};

export const loadHolidayConfig = (): HolidayConfig => {
  const raw = loadJson<Partial<HolidayConfig>>(HOLIDAY_CFG_STORAGE_KEY, {});
  return {
    ...DEFAULT_HOLIDAY_CONFIG,
    ...raw,
    holidays:
      Array.isArray(raw.holidays) && raw.holidays.length > 0
        ? raw.holidays
        : DEFAULT_HOLIDAY_CONFIG.holidays,
  };
};

export const useHolidayConfig = () => {
  const [holidayConfig, setCfg] = useState<HolidayConfig>(loadHolidayConfig);

  useEffect(() => {
    const sync = (): void => setCfg(loadHolidayConfig());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const updateHolidayConfig = (patch: Partial<HolidayConfig>): void => {
    const next: HolidayConfig = { ...loadHolidayConfig(), ...patch };
    setCfg(next);
    saveJson(HOLIDAY_CFG_STORAGE_KEY, next);
  };

  const addHoliday = (entry: HolidayEntry): void => {
    const cur = loadHolidayConfig();
    const next: HolidayConfig = {
      ...cur,
      holidays: [...cur.holidays.filter((h) => !(h.date === entry.date && h.name === entry.name)), entry].sort(
        (a, b) => a.date.localeCompare(b.date)
      ),
    };
    setCfg(next);
    saveJson(HOLIDAY_CFG_STORAGE_KEY, next);
  };

  const removeHoliday = (id: string): void => {
    const cur = loadHolidayConfig();
    const next: HolidayConfig = {
      ...cur,
      holidays: cur.holidays.filter((h) => h.id !== id),
    };
    setCfg(next);
    saveJson(HOLIDAY_CFG_STORAGE_KEY, next);
  };

  const resetDefaultHolidays = (): void => {
    setCfg(DEFAULT_HOLIDAY_CONFIG);
    saveJson(HOLIDAY_CFG_STORAGE_KEY, DEFAULT_HOLIDAY_CONFIG);
  };

  return { holidayConfig, updateHolidayConfig, addHoliday, removeHoliday, resetDefaultHolidays };
};

/**
 * Safely scans existing `apxio_leave_requests_v1` (without modifying leaveRequests.store.ts!)
 * to sum any advance leave applications marked Rejected / Refused for OSH Code Sec 32 unlimited carry-forward.
 */
export const countRefusedLeaveDaysForAssociate = (
  associateId: string,
  calendarYear?: number
): number => {
  try {
    const raw = storageRepo.getItem('apxio_leave_requests_v1');
    if (!raw) return 0;
    const list = JSON.parse(raw) as Array<{
      associateId?: string;
      status?: string;
      days?: number;
      startDate?: string;
      fromDate?: string;
    }>;
    if (!Array.isArray(list)) return 0;
    return list.reduce((sum, req) => {
      if (req.associateId !== associateId) return sum;
      const st = (req.status ?? '').toLowerCase();
      if (st !== 'rejected' && st !== 'refused') return sum;
      const dateStr = req.startDate ?? req.fromDate ?? '';
      if (calendarYear && dateStr && !dateStr.startsWith(String(calendarYear))) return sum;
      return sum + Math.max(0, Number(req.days) || 1);
    }, 0);
  } catch {
    return 0;
  }
};
export interface ApprovedLeaveDayEntry {
  dateIso: string;
  status: AttendanceStatusCode;
  leaveType: string;
  shortTag: string;
  isHalfDay: boolean;
  isUnpaid: boolean;
  note: string;
}

const expandIsoDateRange = (startIso: string, endIso: string, fallbackDays?: number): string[] => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startIso)) return [];
  const cur = new Date(`${startIso}T00:00:00`);
  if (Number.isNaN(cur.getTime())) return [startIso];

  let end: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(endIso) && endIso >= startIso) {
    end = new Date(`${endIso}T00:00:00`);
  } else if (fallbackDays && fallbackDays > 1) {
    end = new Date(cur.getTime());
    end.setDate(end.getDate() + Math.ceil(fallbackDays) - 1);
  } else {
    end = new Date(cur.getTime());
  }
  if (Number.isNaN(end.getTime())) return [startIso];

  const out: string[] = [];
  let guard = 0;
  // 400-day guard supports 26-week (182-day) Maternity Leave + extended medical leave cleanly
  while (cur <= end && guard < 400) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    out.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
    guard += 1;
  }
  return out;
};

const toLeaveShortTag = (leaveType: string, isHalfDay: boolean, isUnpaid: boolean): string => {
  if (isHalfDay && isUnpaid) return 'HD-LOP';
  if (isUnpaid) return 'LOP';
  if (isHalfDay) return 'HD-L';
  const low = leaveType.toLowerCase();
  if (low === 'other_paid' || low.includes('other paid')) return 'OPL';
  if (low.includes('casual') || low === 'cl') return 'CL';
  if (low.includes('sick') || low === 'sl') return 'SL';
  if (low.includes('earned') || low.includes('privilege') || low === 'el' || low === 'pl') return 'EL';
  if (low.includes('comp') || low === 'co') return 'CO';
  if (low.includes('matern') || low === 'ml') return 'ML';
  if (low.includes('patern') || low === 'ptl') return 'PTL';
  return leaveType.slice(0, 4).toUpperCase() || 'LV';
};

/**
 * Reads client-approved leave applications from `apxio_leave_requests_v1`
 * and expands them into date-keyed attendance entries (CL, SL, EL, Comp-Off,
 * Half-Day -> HD, Unpaid/LOP -> A). Works retroactively for all approved leaves.
 */
const APPROVED_LEAVE_STATUSES = new Set([
  'approved',
  'client approved',
  'approved by client',
  'sanctioned',
  'active',
  'hr approved',
]);

export const loadApprovedLeaveDaysForAssociate = (
  associateId: string
): Record<string, ApprovedLeaveDayEntry> => {
  const result: Record<string, ApprovedLeaveDayEntry> = {};
  const sourceKeys = ['apxio_leave_requests_v1'];

  for (const storageKey of sourceKeys) {
    try {
      const raw = storageRepo.getItem(storageKey);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const list: Array<Record<string, unknown>> = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object'
        ? Object.values(parsed as Record<string, unknown>).flatMap((v) =>
            Array.isArray(v) ? (v as Array<Record<string, unknown>>) : []
          )
        : [];

      for (const req of list) {
        if (String(req.associateId ?? '') !== associateId) continue;
        const st = String(req.status ?? '').trim().toLowerCase();
        if (!APPROVED_LEAVE_STATUSES.has(st)) continue;

        const startIso = String(
          req.startDate ?? req.fromDate ?? req.leaveStartDate ?? req.maternityStartDate ?? ''
        ).slice(0, 10);
        const endIso = String(
          req.endDate ?? req.toDate ?? req.leaveEndDate ?? req.returnDate ?? ''
        ).slice(0, 10);
        if (!startIso) continue;

        const defaultType = storageKey.includes('maternity') ? 'Maternity Leave' : 'Leave';
        const leaveType =
          String(req.leaveType ?? req.type ?? req.category ?? defaultType).trim() || defaultType;
        const lowType = leaveType.toLowerCase();
        const rawDays = Number(req.days ?? req.totalDays ?? (lowType.includes('matern') ? 182 : 0)) || 0;

        const isUnpaid =
          lowType.includes('lop') ||
          lowType.includes('unpaid') ||
          lowType.includes('lwp') ||
          lowType.includes('without pay') ||
          lowType.includes('absent');
        const isHalfDay =
          Boolean(req.isHalfDay || req.halfDay) ||
          rawDays === 0.5 ||
          lowType.includes('half');

        const status: AttendanceStatusCode = isHalfDay ? 'HD' : isUnpaid ? 'A' : 'L';
        const shortTag = toLeaveShortTag(leaveType, isHalfDay, isUnpaid);
        const dates = expandIsoDateRange(startIso, endIso, rawDays > 1 ? rawDays : undefined);
        const reasonStr = String(req.reason ?? req.explanation ?? req.note ?? '').trim();

        for (const dateIso of dates) {
          result[dateIso] = {
            dateIso,
            status,
            leaveType,
            shortTag,
            isHalfDay,
            isUnpaid,
            note: `Approved ${leaveType}${reasonStr ? `: ${reasonStr}` : ''}`,
          };
        }
      }
    } catch {
      // ignore malformed key
    }
  }

  // Direct linkage with Maternity Benefit Tracker (`src/services/maternity.store.ts`)
  try {
    const matCases = loadMaternityCases();
    for (const mc of matCases) {
      if (mc.associateId !== associateId) continue;
      const st = String(mc.status ?? '').trim().toLowerCase();
      if (st === 'cancelled' || st === 'rejected' || st === 'withdrawn') continue;
      const startIso = String(mc.startDate ?? '').slice(0, 10);
      const endIso = String(mc.expectedReturnDate ?? '').slice(0, 10);
      if (!startIso) continue;
      const dates = expandIsoDateRange(startIso, endIso, 182);
      for (const dateIso of dates) {
        result[dateIso] = {
          dateIso,
          status: 'L',
          leaveType: 'Maternity Leave',
          shortTag: 'ML',
          isHalfDay: false,
          isUnpaid: false,
          note: `Statutory Maternity Leave (26w • ${startIso} → ${endIso || '26w'})`,
        };
      }
    }
  } catch {
    // ignore
  }

  return result;
};

/** Returns a date-keyed map of all Client/HR Approved regularizations across cycles for an associate */
export const loadApprovedRegularizationsForAssociate = (
  associateId: string
): Record<string, AttendanceRegularizationRequest> => {
  const out: Record<string, AttendanceRegularizationRequest> = {};
  const list = loadRegularizations();
  for (const r of list) {
    if (r.associateId === associateId && r.status === 'Approved' && r.dateIso) {
      if (!out[r.dateIso]) {
        out[r.dateIso] = r;
      }
    }
  }
  return out;
};

export const useApprovedLeaveDays = (
  associateId: string
): Record<string, ApprovedLeaveDayEntry> => {
  const [leaveMap, setLeaveMap] = useState<Record<string, ApprovedLeaveDayEntry>>(() =>
    loadApprovedLeaveDaysForAssociate(associateId)
  );

  useEffect(() => {
    const sync = (): void => setLeaveMap(loadApprovedLeaveDaysForAssociate(associateId));
    sync();
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, [associateId]);

  return leaveMap;
};

/**
 * Single source of truth for merging Client Site Holidays, Client-Approved Leaves
 * (incl. 26-week Maternity), Approved Regularizations, and Manual Daily Edits,
 * then summarizing Payroll payable/billable days & OT for a cycle.
 */
export const recalculateMergedAttendanceSummary = (params: {
  associate: Associate;
  cycle: PayrollCycle;
  attendanceCycleStartDay?: number;
  fnfLwd?: string;
  extraEntryOverride?: { dateIso: string; entry: DailyAttendanceEntry };
}): AttendanceSummary => {
  const { associate, cycle, attendanceCycleStartDay, fnfLwd, extraEntryOverride } = params;
  const startDay = normalizeAttendanceStartDay(attendanceCycleStartDay);
  const cycDates = getCycleDates(cycle, startDay);
  const hCfg = loadHolidayConfig();

  const ascSite = (associate.location ?? '').trim().toLowerCase();
  const cliHols = (loadAllClientHolidays()[associate.clientId] ?? []).filter((h) => {
    const hs = (h.site ?? 'All Sites').trim().toLowerCase();
    return hs === 'all sites' || !hs || (ascSite.length > 0 && hs === ascSite);
  });
  const effCfg = cliHols.length > 0 ? { ...hCfg, holidays: [] } : hCfg;

  const merged: Record<string, DailyAttendanceEntry> = {};
  const lvMap = loadApprovedLeaveDaysForAssociate(associate.id);
  const regMap = loadApprovedRegularizationsForAssociate(associate.id);

  cycDates.forEach((iso) => {
    const cH = cliHols.find((h) => h.date === iso && h.type === 'Mandatory');
    if (cH) {
      merged[iso] = {
        status: 'H',
        shiftType: 'Day',
        note: `Client Holiday: ${cH.name}`,
      };
    }
    const lv = lvMap[iso];
    if (lv && (!merged[iso] || merged[iso].status !== 'H')) {
      merged[iso] = {
        status: lv.status,
        shiftType: 'Day',
        note: lv.note,
      };
    }
    const reg = regMap[iso];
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

  const manualGrid = loadDailyAttendanceMap()[cycle]?.[associate.id] ?? {};
  Object.entries(manualGrid).forEach(([iso, entry]) => {
    merged[iso] = entry;
  });

  if (extraEntryOverride) {
    merged[extraEntryOverride.dateIso] = extraEntryOverride.entry;
  }

  return summarizeDailyAttendance(associate, cycle, merged, effCfg, fnfLwd, startDay);
};
