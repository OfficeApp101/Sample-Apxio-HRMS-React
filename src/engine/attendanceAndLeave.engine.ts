// ============================================================================
// Apxio HRMS — Daily Attendance Calendar, Holidays/NFH 2x, Shifts &
// OSH Code 2020 Section 32 Leave with Wages + Form XX Register Engine
// 100% Pure TypeScript (Zero React imports — directly reusable in Node/Backend)
// ============================================================================

import type {
  AgencyProfile,
  Associate,
  IndianState,
  PayrollCycle,
} from '../types/hrms.types';
import { getCycleMeta } from '../config/statutory.config';
import { csvQuote as escCsv, escHtml as esc } from './formatters';

export type AttendanceStatusCode = 'P' | 'A' | 'HD' | 'WO' | 'H' | 'L' | 'OT';
export type ShiftType = 'Day' | 'Evening' | 'Night';
export type HolidayKind = 'National' | 'Festival' | 'State';

export interface HolidayEntry {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  kind: HolidayKind;
  states: IndianState[] | 'ALL';
}

export interface HolidayConfig {
  /** JS weekday index: 0 = Sunday (default), 6 = Saturday, etc. */
  weeklyOffDay: number;
  /** Optional second weekly off day (e.g., 6 for Sat+Sun 5-day week) */
  secondWeeklyOffDay?: number | null;
  nightShiftAllowancePerDay: number;
  eveningShiftAllowancePerDay: number;
  holidays: HolidayEntry[];
}

export interface DailyAttendanceEntry {
  status: AttendanceStatusCode;
  otHours?: number;
  /** If true on H (Holiday) or WO (Weekly Off), worker actually worked and gets 2× daily wage / Comp-Off */
  workedOnHoliday?: boolean;
  shiftType?: ShiftType;
  compOffEarned?: boolean;
  /** Live Punch-In time (HH:MM 24h) */
  punchInTime?: string;
  /** Live Punch-Out time (HH:MM 24h) */
  punchOutTime?: string;
  /** Computed shift duration in minutes between Punch In and Punch Out */
  workedMinutes?: number;
  /** Work mode tagged at Punch In */
  workMode?: 'Office' | 'Client Site' | 'Remote';
  note?: string;
}

/** cycle -> associateId -> isoDate -> DailyAttendanceEntry */
export type DailyAttendanceRecordMap = Record<
  PayrollCycle,
  Record<string, Record<string, DailyAttendanceEntry>>
>;

export interface AttendanceSummary {
  totalDays: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  weeklyOffDays: number;
  holidayDays: number;
  leaveDays: number;
  otHours: number;
  workedHolidays: number;
  workedWeeklyOffs: number;
  nfhExtraWageAmount: number;
  nightShiftDays: number;
  eveningShiftDays: number;
  shiftAllowanceAmount: number;
  compOffEarned: number;
  computedPayableDays: number;
  computedBillableDays: number;
}

export const ATTENDANCE_STATUS_META: Record<
  AttendanceStatusCode,
  { label: string; short: string; paidFactor: number; billFactor: number; badgeCls: string }
> = {
  P: { label: 'Present', short: 'P', paidFactor: 1, billFactor: 1, badgeCls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
  A: { label: 'Absent / LOP', short: 'A', paidFactor: 0, billFactor: 0, badgeCls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
  HD: { label: 'Half Day', short: 'HD', paidFactor: 0.5, billFactor: 0.5, badgeCls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  WO: { label: 'Weekly Off', short: 'WO', paidFactor: 1, billFactor: 1, badgeCls: 'bg-slate-500/20 text-slate-300 border-slate-500/40' },
  H: { label: 'Holiday (NFH)', short: 'H', paidFactor: 1, billFactor: 1, badgeCls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' },
  L: { label: 'Approved Leave', short: 'L', paidFactor: 1, billFactor: 1, badgeCls: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40' },
  OT: { label: 'Present + OT', short: 'OT', paidFactor: 1, billFactor: 1, badgeCls: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/40' },
};

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const DEFAULT_HOLIDAYS: HolidayEntry[] = [
  // National Holidays (ALL States)
  { id: 'hol-2026-01-26', date: '2026-01-26', name: 'Republic Day', kind: 'National', states: 'ALL' },
  { id: 'hol-2026-05-01', date: '2026-05-01', name: 'May Day / Labour Day', kind: 'National', states: 'ALL' },
  { id: 'hol-2026-08-15', date: '2026-08-15', name: 'Independence Day', kind: 'National', states: 'ALL' },
  { id: 'hol-2026-10-02', date: '2026-10-02', name: 'Gandhi Jayanti', kind: 'National', states: 'ALL' },
  { id: 'hol-2027-01-26', date: '2027-01-26', name: 'Republic Day', kind: 'National', states: 'ALL' },
  { id: 'hol-2027-05-01', date: '2027-05-01', name: 'May Day / Labour Day', kind: 'National', states: 'ALL' },
  { id: 'hol-2027-08-15', date: '2027-08-15', name: 'Independence Day', kind: 'National', states: 'ALL' },
  { id: 'hol-2027-10-02', date: '2027-10-02', name: 'Gandhi Jayanti', kind: 'National', states: 'ALL' },
  // Editable Major Festival / State Holidays (Indicative — edit per State Gazette)
  { id: 'hol-2026-03-04', date: '2026-03-04', name: 'Holi (Indicative)', kind: 'Festival', states: 'ALL' },
  { id: 'hol-2026-10-20', date: '2026-10-20', name: 'Dussehra / Vijayadashami', kind: 'Festival', states: 'ALL' },
  { id: 'hol-2026-11-08', date: '2026-11-08', name: 'Diwali (Deepavali)', kind: 'Festival', states: 'ALL' },
  { id: 'hol-2026-12-25', date: '2026-12-25', name: 'Christmas', kind: 'Festival', states: 'ALL' },
  { id: 'hol-2026-11-01-ka', date: '2026-11-01', name: 'Karnataka Rajyotsava', kind: 'State', states: ['Karnataka'] },
  { id: 'hol-2026-01-14-tn', date: '2026-01-14', name: 'Pongal / Makar Sankranti', kind: 'State', states: ['Tamil Nadu', 'Andhra Pradesh', 'Telangana'] },
  { id: 'hol-2027-12-25', date: '2027-12-25', name: 'Christmas', kind: 'Festival', states: 'ALL' },
];

export const DEFAULT_HOLIDAY_CONFIG: HolidayConfig = {
  weeklyOffDay: 0, // Sunday default
  secondWeeklyOffDay: null,
  nightShiftAllowancePerDay: 250,
  eveningShiftAllowancePerDay: 100,
  holidays: DEFAULT_HOLIDAYS,
};

export const getHolidayForState = (
  dateIso: string,
  state: IndianState,
  holidays: HolidayEntry[]
): HolidayEntry | undefined =>
  holidays.find(
    (h) => h.date === dateIso && (h.states === 'ALL' || h.states.includes(state))
  );

const SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

export const ATTENDANCE_CYCLE_PRESETS = [
  { startDay: 1, label: '1st – End of Month (Calendar)' },
  { startDay: 16, label: '16th – 15th (Mid-Month Cut-Off)' },
  { startDay: 21, label: '21st – 20th (Standard Staffing)' },
  { startDay: 26, label: '26th – 25th (Late-Month Cut-Off)' },
] as const;

const ordinalDay = (n: number): string => {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  if (n % 10 === 1) return `${n}st`;
  if (n % 10 === 2) return `${n}nd`;
  if (n % 10 === 3) return `${n}rd`;
  return `${n}th`;
};

export const normalizeAttendanceStartDay = (startDay?: number): number => {
  const n = Math.floor(Number(startDay) || 1);
  return Math.max(1, Math.min(28, n));
};

export const formatAttendanceCycleLabel = (startDay?: number): string => {
  const s = normalizeAttendanceStartDay(startDay);
  if (s === 1) return '1st – End of Month';
  return `${ordinalDay(s)} – ${ordinalDay(s - 1)}`;
};

/** Returns ISO dates for the payroll cycle, honoring client attendance cut-off (e.g. 21st prev month -> 20th current month). */
export const getCycleDates = (
  cycle: PayrollCycle,
  attendanceCycleStartDay: number = 1
): string[] => {
  const meta = getCycleMeta(cycle);
  const startDay = normalizeAttendanceStartDay(attendanceCycleStartDay);
  const year = Number(meta.firstDayIso.slice(0, 4));
  const month = Number(meta.firstDayIso.slice(5, 7)); // 1-12
  const pad = (n: number) => String(n).padStart(2, '0');
  const dates: string[] = [];

  if (startDay === 1) {
    for (let d = 1; d <= meta.daysInMonth; d += 1) {
      dates.push(`${year}-${pad(month)}-${pad(d)}`);
    }
    return dates;
  }

  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevMonthDays = new Date(prevYear, prevMonth, 0).getDate();

  for (let d = startDay; d <= prevMonthDays; d += 1) {
    dates.push(`${prevYear}-${pad(prevMonth)}-${pad(d)}`);
  }
  const endDay = Math.min(startDay - 1, meta.daysInMonth);
  for (let d = 1; d <= endDay; d += 1) {
    dates.push(`${year}-${pad(month)}-${pad(d)}`);
  }
  return dates;
};

export const formatAttendanceCycleWindow = (
  cycle: PayrollCycle,
  attendanceCycleStartDay: number = 1
): string => {
  const dates = getCycleDates(cycle, attendanceCycleStartDay);
  if (dates.length === 0) return cycle;
  const first = dates[0];
  const last = dates[dates.length - 1];
  const fmt = (iso: string, includeYear: boolean) => {
    const y = iso.slice(0, 4);
    const m = SHORT_MONTH_NAMES[Math.max(0, Math.min(11, Number(iso.slice(5, 7)) - 1))];
    const d = Number(iso.slice(8, 10));
    return includeYear ? `${d} ${m} ${y}` : `${d} ${m}`;
  };
  const sameYear = first.slice(0, 4) === last.slice(0, 4);
  return `${fmt(first, !sameYear)} – ${fmt(last, true)} (${dates.length}d)`;
};

/** Generates a full month of default daily attendance entries respecting DOJ, exit LWD, Weekly Offs & State Holidays */
export const buildDefaultDailyGrid = (
  associate: Pick<Associate, 'joiningDate' | 'state'>,
  cycle: PayrollCycle,
  config: HolidayConfig,
  existing: Record<string, DailyAttendanceEntry> = {},
  fnfLwd?: string,
  attendanceCycleStartDay: number = 1
): Record<string, DailyAttendanceEntry> => {
  const dates = getCycleDates(cycle, attendanceCycleStartDay);
  const out: Record<string, DailyAttendanceEntry> = {};

  dates.forEach((iso) => {
    if (existing[iso]) {
      out[iso] = existing[iso];
      return;
    }
    const beforeJoin = associate.joiningDate && iso < associate.joiningDate;
    const afterExit = fnfLwd && iso > fnfLwd;
    if (beforeJoin || afterExit) {
      out[iso] = { status: 'A', note: beforeJoin ? 'Pre-DOJ' : 'Post-LWD' };
      return;
    }
    const hol = getHolidayForState(iso, associate.state, config.holidays);
    if (hol) {
      out[iso] = { status: 'H', note: hol.name };
      return;
    }
    const dow = new Date(`${iso}T00:00:00`).getDay();
    if (dow === config.weeklyOffDay || (config.secondWeeklyOffDay !== null && config.secondWeeklyOffDay !== undefined && dow === config.secondWeeklyOffDay)) {
      out[iso] = { status: 'WO' };
      return;
    }
    out[iso] = { status: 'P', shiftType: 'Day' };
  });
  return out;
};

/** Aggregates daily attendance entries into Payroll-ready Payable/Billable days, OT, NFH 2x extra & Shift Allowances */
export const summarizeDailyAttendance = (
  associate: Pick<Associate, 'joiningDate' | 'state' | 'monthlyGross' | 'salaryStructure'>,
  cycle: PayrollCycle,
  grid: Record<string, DailyAttendanceEntry>,
  config: HolidayConfig,
  fnfLwd?: string,
  attendanceCycleStartDay: number = 1
): AttendanceSummary => {
  const meta = getCycleMeta(cycle);
  const dates = getCycleDates(cycle, attendanceCycleStartDay);
  const cycleTotalDays = dates.length > 0 ? dates.length : meta.daysInMonth;
  const fullGrid = buildDefaultDailyGrid(associate, cycle, config, grid, fnfLwd, attendanceCycleStartDay);

  let presentDays = 0;
  let absentDays = 0;
  let halfDays = 0;
  let weeklyOffDays = 0;
  let holidayDays = 0;
  let leaveDays = 0;
  let otHours = 0;
  let workedHolidays = 0;
  let workedWeeklyOffs = 0;
  let nightShiftDays = 0;
  let eveningShiftDays = 0;
  let compOffEarned = 0;
  let computedPayableDays = 0;
  let computedBillableDays = 0;

  dates.forEach((iso) => {
    const entry = fullGrid[iso];
    const st = entry.status;
    const m = ATTENDANCE_STATUS_META[st];
    computedPayableDays += m.paidFactor;
    computedBillableDays += m.billFactor;

    if (st === 'P') presentDays += 1;
    else if (st === 'A') absentDays += 1;
    else if (st === 'HD') halfDays += 1;
    else if (st === 'WO') {
      weeklyOffDays += 1;
      if (entry.workedOnHoliday) workedWeeklyOffs += 1;
    } else if (st === 'H') {
      holidayDays += 1;
      if (entry.workedOnHoliday) workedHolidays += 1;
    } else if (st === 'L') leaveDays += 1;
    else if (st === 'OT') presentDays += 1;

    if (entry.otHours && entry.otHours > 0) {
      otHours += entry.otHours;
    }
    if (entry.compOffEarned) {
      compOffEarned += 1;
    }
    if (st === 'P' || st === 'OT' || entry.workedOnHoliday) {
      if (entry.shiftType === 'Night') nightShiftDays += 1;
      else if (entry.shiftType === 'Evening') eveningShiftDays += 1;
    }
  });

  // NFH 2× daily wages: standard paid holiday covers 1× inside payableDays; working on it adds +1× extra daily gross
  // (if compOffEarned is false — if worker opts for Comp-Off instead of cash 2×, extra cash is 0)
  const dailyGross = cycleTotalDays > 0 ? associate.monthlyGross / cycleTotalDays : 0;
  const cashWorkedHolDays = dates.reduce((cnt, iso) => {
    const e = fullGrid[iso];
    return e.status === 'H' && e.workedOnHoliday && !e.compOffEarned ? cnt + 1 : cnt;
  }, 0);
  const nfhExtraWageAmount = Math.round(cashWorkedHolDays * dailyGross);
  const shiftAllowanceAmount = Math.round(
    nightShiftDays * Math.max(0, config.nightShiftAllowancePerDay) +
      eveningShiftDays * Math.max(0, config.eveningShiftAllowancePerDay)
  );

  return {
    totalDays: cycleTotalDays,
    presentDays,
    absentDays,
    halfDays,
    weeklyOffDays,
    holidayDays,
    leaveDays,
    otHours: Math.round(otHours * 100) / 100,
    workedHolidays,
    workedWeeklyOffs,
    nfhExtraWageAmount,
    nightShiftDays,
    eveningShiftDays,
    shiftAllowanceAmount,
    compOffEarned,
    computedPayableDays: Math.min(cycleTotalDays, Math.round(computedPayableDays * 10) / 10),
    computedBillableDays: Math.min(cycleTotalDays, Math.round(computedBillableDays * 10) / 10),
  };
};

// ============================================================================
// OSH Code 2020 — Section 32 Leave with Wages Engine & Form XX Register
// Rules Encoded:
//   • Threshold: 180 days worked in full calendar year (vs old 240 days).
//   • Mid-year joiner: ≥ 1/4th of remaining calendar days from DOJ to Dec 31.
//   • Maternity leave, lay-offs & prior annual leave availed count toward
//     eligibility threshold (though NO fresh leave accrues on those days).
//   • Accrual rate: 1 day per 20 days worked (adult); 1 per 15 (adolescent).
//   • Carry-forward cap: 30 days normal cap; advance leave APPLIED & REFUSED
//     carries forward WITHOUT LIMIT.
//   • Encashment daily wage: (Basic + DA) ÷ 26.
// ============================================================================

export const OSH_ELIGIBILITY_DAYS_FULL_YEAR = 180;
export const OSH_MAX_NORMAL_CARRY_FORWARD = 30;
export const OSH_LEAVE_ENCASH_DIVISOR = 26;

export interface LeaveWithWagesInput {
  associateId: string;
  empCode: string;
  fullName: string;
  clientName: string;
  role: string;
  joiningDate: string; // YYYY-MM-DD
  calendarYear: number;
  basicPlusDaMonthly: number;
  daysActuallyWorked: number;
  /** Days of Maternity Leave / Lay-off / Annual Leave availed (count for 180d eligibility, NOT accrual) */
  eligibilityOnlyDays?: number;
  previousYearNormalBalance: number;
  /** Cumulative refused advance leave carried over from prior + current year (unlimited CF!) */
  refusedLeaveDays: number;
  availedInYear: number;
  isAdolescent?: boolean;
}

export interface LeaveWithWagesResult {
  associateId: string;
  empCode: string;
  fullName: string;
  clientName: string;
  role: string;
  calendarYear: number;
  eligibilityThreshold: number;
  qualifyingDays: number;
  isEligible: boolean;
  daysShortForEligibility: number;
  accrualRateLabel: string;
  earnedCurrentYear: number;
  openingNormal: number;
  refusedCarryForward: number;
  availedInYear: number;
  closingNormalBeforeCap: number;
  normalCarryForwardCapped: number;
  totalCarryForwardNextYear: number;
  excessEncashableDays: number;
  dailyWageRate: number;
  yearEndEncashmentInr: number;
  exitTotalEncashableDays: number;
  exitEncashmentInr: number;
}

const isLeapYear = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export const computeOshLeaveWithWages = (
  input: LeaveWithWagesInput
): LeaveWithWagesResult => {
  const yr = input.calendarYear;
  const yearStart = `${yr}-01-01`;
  const yearEnd = `${yr}-12-31`;
  const totalYearDays = isLeapYear(yr) ? 366 : 365;

  let eligibilityThreshold = OSH_ELIGIBILITY_DAYS_FULL_YEAR;
  if (input.joiningDate && input.joiningDate > yearStart && input.joiningDate <= yearEnd) {
    const startMs = new Date(`${input.joiningDate}T00:00:00`).getTime();
    const endMs = new Date(`${yearEnd}T00:00:00`).getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
      const remainingDays = Math.min(totalYearDays, Math.round((endMs - startMs) / 86_400_000) + 1);
      eligibilityThreshold = Math.max(1, Math.ceil(remainingDays / 4));
    }
  }

  const daysWorked = Math.max(0, Math.round(input.daysActuallyWorked));
  const eligOnly = Math.max(0, Math.round(input.eligibilityOnlyDays ?? 0));
  const qualifyingDays = daysWorked + eligOnly;
  const isEligible = qualifyingDays >= eligibilityThreshold;
  const daysShortForEligibility = Math.max(0, eligibilityThreshold - qualifyingDays);

  const divisor = input.isAdolescent ? 15 : 20;
  const earnedCurrentYear = isEligible ? Math.floor(daysWorked / divisor) : 0;

  const openingNormal = Math.max(0, Math.round(input.previousYearNormalBalance));
  const refusedCarryForward = Math.max(0, Math.round(input.refusedLeaveDays));
  const availedInYear = Math.max(0, Math.round(input.availedInYear));

  // Normal balance after current year's earned & availed leaves
  const closingNormalBeforeCap = Math.max(0, openingNormal + earnedCurrentYear - availedInYear);
  const normalCarryForwardCapped = Math.min(OSH_MAX_NORMAL_CARRY_FORWARD, closingNormalBeforeCap);
  const excessEncashableDays = Math.max(0, closingNormalBeforeCap - OSH_MAX_NORMAL_CARRY_FORWARD);

  // Refused advance leave carries forward WITHOUT LIMIT on top of the 30-day normal cap
  const totalCarryForwardNextYear = normalCarryForwardCapped + refusedCarryForward;
  const exitTotalEncashableDays = closingNormalBeforeCap + refusedCarryForward;

  const dailyWageRate = Math.round(Math.max(0, input.basicPlusDaMonthly) / OSH_LEAVE_ENCASH_DIVISOR);
  const yearEndEncashmentInr = Math.round(
    (excessEncashableDays * Math.max(0, input.basicPlusDaMonthly)) / OSH_LEAVE_ENCASH_DIVISOR
  );
  const exitEncashmentInr = Math.round(
    (exitTotalEncashableDays * Math.max(0, input.basicPlusDaMonthly)) / OSH_LEAVE_ENCASH_DIVISOR
  );

  return {
    associateId: input.associateId,
    empCode: input.empCode,
    fullName: input.fullName,
    clientName: input.clientName,
    role: input.role,
    calendarYear: yr,
    eligibilityThreshold,
    qualifyingDays,
    isEligible,
    daysShortForEligibility,
    accrualRateLabel: input.isAdolescent ? '1 / 15d (Adolescent)' : '1 / 20d (Adult)',
    earnedCurrentYear,
    openingNormal,
    refusedCarryForward,
    availedInYear,
    closingNormalBeforeCap,
    normalCarryForwardCapped,
    totalCarryForwardNextYear,
    excessEncashableDays,
    dailyWageRate,
    yearEndEncashmentInr,
    exitTotalEncashableDays,
    exitEncashmentInr,
  };
};

/** Exports Statutory Form XX — Leave with Wages Register (OSH Code 2020 Sec 32; retain 5 years) */
export const buildFormXxCsv = (
  rows: LeaveWithWagesResult[],
  agency: AgencyProfile,
  calendarYear: number
): { filename: string; content: string } => {
  const header = [
    'Establishment',
    'CalendarYear',
    'EmpCode',
    'WorkerName',
    'ClientSite',
    'Designation',
    'EligibilityThresholdDays',
    'QualifyingDays',
    'EligibleStatus',
    'AccrualRate',
    'OpeningNormalBalance',
    'EarnedCurrentYear',
    'AvailedInYear',
    'NormalClosingBeforeCap',
    'CarryForwardNormalCapped30',
    'RefusedLeaveUnlimitedCF',
    'TotalCarryForwardNextYear',
    'YearEndExcessEncashDays',
    'DailyWageRateBasicPlusDaDiv26',
    'YearEndEncashmentINR',
    'ExitTotalEncashableDays',
    'ExitEncashmentINR',
  ].join(',');

  const lines = rows.map((r) =>
    [
      escCsv(agency.legalName),
      calendarYear,
      r.empCode,
      escCsv(r.fullName),
      escCsv(r.clientName),
      escCsv(r.role),
      r.eligibilityThreshold,
      r.qualifyingDays,
      r.isEligible ? 'Eligible' : `Pending (${r.daysShortForEligibility}d short)`,
      escCsv(r.accrualRateLabel),
      r.openingNormal,
      r.earnedCurrentYear,
      r.availedInYear,
      r.closingNormalBeforeCap,
      r.normalCarryForwardCapped,
      r.refusedCarryForward,
      r.totalCarryForwardNextYear,
      r.excessEncashableDays,
      r.dailyWageRate,
      r.yearEndEncashmentInr,
      r.exitTotalEncashableDays,
      r.exitEncashmentInr,
    ].join(',')
  );

  return {
    filename: `Apxio_Form_XX_Leave_With_Wages_${calendarYear}.csv`,
    content: [header, ...lines].join('\n'),
  };
};

/** Printable A4 Landscape Official PDF HTML for Statutory Form XX Register */
export const buildFormXxPrintHtml = (
  rows: LeaveWithWagesResult[],
  agency: AgencyProfile,
  calendarYear: number
): string => {
  const fmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const bodyRows = rows
    .map(
      (r) => `<tr>
        <td class="mono">${esc(r.empCode)}</td>
        <td><strong>${esc(r.fullName)}</strong><br/><span style="font-size:8.5px;color:#64748b">${esc(r.clientName)} • ${esc(r.role)}</span></td>
        <td class="num">${r.qualifyingDays} / ${r.eligibilityThreshold}d</td>
        <td style="text-align:center;color:${r.isEligible ? '#059669' : '#d97706'};font-weight:700">${r.isEligible ? 'Yes' : 'Pending'}</td>
        <td class="num">${r.openingNormal}</td>
        <td class="num">${r.earnedCurrentYear}</td>
        <td class="num">${r.availedInYear}</td>
        <td class="num">${r.normalCarryForwardCapped}</td>
        <td class="num" style="color:#4f46e5;font-weight:700">${r.refusedCarryForward}</td>
        <td class="num"><strong>${r.totalCarryForwardNextYear}</strong></td>
        <td class="num">${r.excessEncashableDays} (${fmt(r.yearEndEncashmentInr)})</td>
        <td class="num">${fmt(r.dailyWageRate)}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html><html><head><title>Form XX — Leave with Wages (${calendarYear})</title>
    <style>
      @page{size:A4 landscape;margin:10mm}
      body{font-family:Inter,system-ui,sans-serif;color:#0f172a;margin:0;padding:12px;font-size:10px}
      .ribbon{height:5px;background:linear-gradient(90deg,#4f46e5,#10b981);margin-bottom:10px}
      .hdr{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #4f46e5;padding-bottom:8px;margin-bottom:10px}
      table{width:100%;border-collapse:collapse}
      th,td{border:1px solid #cbd5e1;padding:4.5px 6px;text-align:left}
      th{background:#f1f5f9;font-size:8.5px;text-transform:uppercase;color:#334155}
      .num{text-align:right;font-family:ui-monospace,monospace}
      .mono{font-family:ui-monospace,monospace}
      .ftr{margin-top:14px;display:flex;justify-content:space-between;font-size:9px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:6px}
      .pbar{display:flex;justify-content:flex-end;gap:8px;margin-bottom:10px} .pbtn{background:#4f46e5;color:#fff;border:0;border-radius:6px;padding:6px 14px;font-weight:700;font-size:11px;cursor:pointer} @media print{.pbar{display:none!important}}
    </style></head><body><div class="pbar"><button type="button" class="pbtn" onclick="window.print()">Print / Save PDF</button><button type="button" class="pbtn" style="background:#334155" onclick="window.close()">Close</button></div>
    <div class="ribbon"></div>
    <div class="hdr">
      <div style="display:flex;align-items:center;gap:12px">
        <img src="${origin}/brand/apxio-logo-primary.svg" alt="Apxio" style="height:32px"/>
        <div>
          <div style="font-size:14px;font-weight:900;color:#1e1b4b">FORM XX — REGISTER OF LEAVE WITH WAGES (${calendarYear})</div>
          <div style="font-size:9.5px;color:#475569">OSH Code 2020 (Section 32) • 180-Day Eligibility • 1-per-20d Accrual • 30d Cap + Unlimited Refused Carry-Forward • Retain 5 Years</div>
        </div>
      </div>
      <div style="text-align:right;font-size:9.5px">
        <strong>${esc(agency.legalName)}</strong><br/>
        GSTIN: ${esc(agency.gstin)} • ${esc(agency.city)}, ${esc(agency.state)}
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th>ID</th><th>Worker &amp; Client Site</th><th class="num">Qual / Req</th><th>Elig</th>
          <th class="num">Open</th><th class="num">Earned</th><th class="num">Availed</th>
          <th class="num">CF (≤30)</th><th class="num">Refused CF</th><th class="num">Total CF</th>
          <th class="num">Encash (&gt;30d)</th><th class="num">Rate / Day</th>
        </tr>
      </thead>
      <tbody>${bodyRows}</tbody>
    </table>
    <div class="ftr">
      <span>Formula: Daily Wage = (Basic + DA) ÷ 26 • In-service excess encashment taxable; exit encashment exempt u/s 10(10AA) up to ₹25L lifetime</span>
      <span>Authorized Signatory: ${esc(agency.signatoryName)} (${esc(agency.hrEmail)})</span>
    </div>
    </body></html>`;
};
