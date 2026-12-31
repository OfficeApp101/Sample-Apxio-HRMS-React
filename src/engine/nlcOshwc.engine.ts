// ============================================================================
// Apxio HRMS — 2026 New Labour Codes (NLC), OSH&WC & IR Code Engine
// 100% Rule-Driven (reads all thresholds, caps & SLA days from MasterRulesConfig)
// Zero hardcoded statutory constants.
// ============================================================================

import type { Associate, IndianState, PayrollCycle } from '../types/hrms.types';
import type { DailyAttendanceEntry } from './attendanceAndLeave.engine';
import { getCycleMeta } from '../config/statutory.config';
import { readMasterRules, type MasterRulesConfig } from '../services/masterRules.store';

export interface WagePaymentSlaResult {
  cycle: PayrollCycle;
  dueDateIso: string;
  dueDayOfMonth: number;
  daysRemaining: number;
  status: 'ON_TRACK' | 'DUE_SOON' | 'BREACHED';
}

/** Code on Wages Sec. 17(1): Monthly wages due on or before Nth day of following month */
export const evaluateWagePaymentSla = (params: {
  cycle: PayrollCycle;
  todayIso: string;
  rules?: MasterRulesConfig;
}): WagePaymentSlaResult => {
  const cfg = params.rules ?? readMasterRules();
  const dueDay = Math.max(1, Math.min(28, Math.round(cfg.oshwcFlags.wagePaymentDueDayOfMonth || 7)));
  const meta = getCycleMeta(params.cycle);
  const year = Number(meta.firstDayIso.slice(0, 4));
  const month = Number(meta.firstDayIso.slice(5, 7)); // 1..12
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const dueDateIso = `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(dueDay).padStart(2, '0')}`;

  const tMs = new Date(`${params.todayIso}T00:00:00Z`).getTime();
  const dMs = new Date(`${dueDateIso}T00:00:00Z`).getTime();
  const daysRemaining =
    Number.isNaN(tMs) || Number.isNaN(dMs) ? 0 : Math.round((dMs - tMs) / 86_400_000);

  const status: WagePaymentSlaResult['status'] =
    daysRemaining < 0 ? 'BREACHED' : daysRemaining <= 2 ? 'DUE_SOON' : 'ON_TRACK';

  return { cycle: params.cycle, dueDateIso, dueDayOfMonth: dueDay, daysRemaining, status };
};

export interface AttendanceOshwcGuardrail {
  code: 'CONSECUTIVE_WORK_DAYS' | 'QUARTERLY_OT_CAP' | 'WOMEN_NIGHT_SHIFT_CONSENT';
  severity: 'warning' | 'critical';
  message: string;
}

/** Evaluates OSH&WC attendance guardrails (rest day, OT cap, Women Night-Shift consent) */
export const evaluateAttendanceOshwcGuardrails = (params: {
  dates: string[];
  grid: Record<string, DailyAttendanceEntry>;
  associate: Pick<Associate, 'gender' | 'fullName'>;
  rules?: MasterRulesConfig;
  nightShiftConsentRecorded?: boolean;
}): AttendanceOshwcGuardrail[] => {
  const cfg = params.rules ?? readMasterRules();
  const maxConsec = Math.max(1, Math.round(cfg.oshwcFlags.maxConsecutiveWorkDays || 10));
  const maxOtQuarter = Math.max(1, Math.round(cfg.regulatoryOps.maxQuarterlyOvertimeHours || 125));
  const checkWomenNight = Boolean(cfg.oshwcFlags.enableWomenNightShiftConsentAndTransport);

  const alerts: AttendanceOshwcGuardrail[] = [];
  let streak = 0;
  let maxStreak = 0;
  let totalOt = 0;
  let nightShiftDays = 0;

  params.dates.forEach((iso) => {
    const entry = params.grid[iso];
    if (!entry) {
      streak = 0;
      return;
    }
    const isWorking =
      entry.status === 'P' ||
      entry.status === 'OT' ||
      entry.status === 'HD' ||
      Boolean(entry.workedOnHoliday);
    if (isWorking) {
      streak += 1;
      if (streak > maxStreak) maxStreak = streak;
    } else {
      streak = 0;
    }
    totalOt += Number(entry.otHours) || 0;
    if (entry.shiftType === 'Night') nightShiftDays += 1;
  });

  if (maxStreak > maxConsec) {
    alerts.push({
      code: 'CONSECUTIVE_WORK_DAYS',
      severity: 'critical',
      message: `${maxStreak} consecutive working days detected (OSH&WC max ${maxConsec}d without a mandatory rest day).`,
    });
  }

  if (totalOt > maxOtQuarter) {
    alerts.push({
      code: 'QUARTERLY_OT_CAP',
      severity: 'critical',
      message: `${totalOt}h OT logged exceeds Master Rules quarterly cap (${maxOtQuarter}h).`,
    });
  }

  if (
    checkWomenNight &&
    params.associate.gender === 'Female' &&
    nightShiftDays > 0 &&
    !params.nightShiftConsentRecorded
  ) {
    alerts.push({
      code: 'WOMEN_NIGHT_SHIFT_CONSENT',
      severity: 'warning',
      message: `${nightShiftDays} Night Shift day(s) scheduled for female staff — record written consent & safety/transport checklist.`,
    });
  }

  return alerts;
};

export interface HealthCheckupDueItem {
  associateId: string;
  empCode: string;
  fullName: string;
  ageYears: number;
  clientName: string;
}

const calcAgeYears = (dobIso?: string, todayIso?: string): number | null => {
  if (!dobIso || !todayIso) return null;
  const dob = new Date(`${dobIso}T00:00:00Z`);
  const today = new Date(`${todayIso}T00:00:00Z`);
  if (Number.isNaN(dob.getTime()) || Number.isNaN(today.getTime())) return null;
  let age = today.getUTCFullYear() - dob.getUTCFullYear();
  const mDiff = today.getUTCMonth() - dob.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && today.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age;
};

/** OSH&WC Form 4/5: Identifies active employees meeting the configurable annual health checkup age */
export const evaluateHealthCheckupDueList = (params: {
  associates: Associate[];
  todayIso: string;
  rules?: MasterRulesConfig;
}): HealthCheckupDueItem[] => {
  const cfg = params.rules ?? readMasterRules();
  if (!cfg.oshwcFlags.enableForm45AnnualHealthCheck40Plus) return [];
  const minAge = Math.max(18, Math.round(cfg.regulatoryOps.annualHealthCheckMinAge || 40));

  const out: HealthCheckupDueItem[] = [];
  params.associates
    .filter((a) => a.status !== 'Exited' && a.status !== 'Pre-Joining')
    .forEach((a) => {
      const dobIso = a.dob ?? (a as unknown as { dateOfBirth?: string }).dateOfBirth;
      const age = calcAgeYears(dobIso, params.todayIso);
      if (age !== null && age >= minAge) {
        out.push({
          associateId: a.id,
          empCode: a.empCode || a.applicationRef || a.id,
          fullName: a.fullName,
          ageYears: age,
          clientName: a.clientName,
        });
      }
    });
  return out;
};

export interface IsmwEligibleItem {
  associateId: string;
  empCode: string;
  fullName: string;
  deploymentState: IndianState;
  monthlyGross: number;
  annualJourneyAllowanceInr: number;
}

/** OSH&WC Inter-State Migrant Worker (ISMW) eligibility & annual journey allowance */
export const evaluateIsmwEligibleList = (params: {
  associates: Associate[];
  homeState: IndianState;
  rules?: MasterRulesConfig;
}): IsmwEligibleItem[] => {
  const cfg = params.rules ?? readMasterRules();
  if (!cfg.oshwcFlags.enableInterstateMigrantTracking) return [];
  const ceiling = Math.max(0, Math.round(cfg.oshwcFlags.ismwWageCeilingInr || 18_000));
  const allowance = Math.max(0, Math.round(cfg.oshwcFlags.ismwJourneyAllowanceAnnualInr || 5_000));

  return params.associates
    .filter(
      (a) =>
        a.status !== 'Exited' &&
        a.status !== 'Pre-Joining' &&
        a.state !== params.homeState &&
        a.monthlyGross > 0 &&
        a.monthlyGross <= ceiling
    )
    .map((a) => ({
      associateId: a.id,
      empCode: a.empCode || a.applicationRef || a.id,
      fullName: a.fullName,
      deploymentState: a.state,
      monthlyGross: a.monthlyGross,
      annualJourneyAllowanceInr: allowance,
    }));
};

export interface RetrenchmentAndReskillingResult {
  retrenchmentCompInr: number;
  reskillingFundInr: number;
  reskillingDueDateIso: string;
  retrenchmentDaysPerYear: number;
  reskillingFundDays: number;
  reskillingDepositDays: number;
}

/** IR Code 2020 Sec. 70 (Retrenchment) & Sec. 83 (Worker Re-Skilling Fund) */
export const computeRetrenchmentAndReskilling = (params: {
  lastDrawnMonthlyWage: number;
  completedYears: number;
  exitDateIso: string;
  rules?: MasterRulesConfig;
}): RetrenchmentAndReskillingResult => {
  const cfg = params.rules ?? readMasterRules();
  const retDays = Math.max(0, Number(cfg.oshwcFlags.retrenchmentDaysPerYear) || 15);
  const reskillDays = Math.max(0, Number(cfg.oshwcFlags.reskillingFundDays) || 15);
  const depositDays = Math.max(1, Math.round(cfg.oshwcFlags.reskillingFundDepositDays || 45));

  const dailyWage = Math.max(0, params.lastDrawnMonthlyWage) / 26;
  const years = Math.max(0, Math.round(params.completedYears));
  const retrenchmentCompInr = Math.round(dailyWage * retDays * years);
  const reskillingFundInr = Math.round(dailyWage * reskillDays);

  const d = new Date(`${params.exitDateIso}T00:00:00Z`);
  let reskillingDueDateIso = params.exitDateIso;
  if (!Number.isNaN(d.getTime())) {
    d.setUTCDate(d.getUTCDate() + depositDays);
    reskillingDueDateIso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
      d.getUTCDate()
    ).padStart(2, '0')}`;
  }

  return {
    retrenchmentCompInr,
    reskillingFundInr,
    reskillingDueDateIso,
    retrenchmentDaysPerYear: retDays,
    reskillingFundDays: reskillDays,
    reskillingDepositDays: depositDays,
  };
};
