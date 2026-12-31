// ============================================================================
// Apxio HRMS — F&F Two-Clock Statutory SLA Engine (Code on Wages Sec 17(2))
// Clock 1: Unpaid wages (incl. 50%-Wage-Rule add-back) due within 2 working days
//          of exit across resignation, dismissal, removal, retrenchment & closure.
// Clock 2: Gratuity payable on a separate 30-day calendar clock (FTE 1-yr toggle).
// ============================================================================

import type { FnfTwoClockSlaResult, OshwcNlcFlags } from '../types/contracts.types';
import { readMasterRules } from '../services/masterRules.store';

const parseIsoUtc = (iso: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
};

const toIsoUtc = (d: Date): string =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;

/** Adds N working days (skips Sundays by default under Indian Shops & Establishments baseline) */
export const addWorkingDaysIso = (startIso: string, workingDays: number): string => {
  const d = parseIsoUtc(startIso);
  if (!d) return startIso;
  let added = 0;
  const target = Math.max(0, Math.round(workingDays));
  while (added < target) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0) {
      added += 1;
    }
  }
  return toIsoUtc(d);
};

export const addCalendarDaysIso = (startIso: string, calendarDays: number): string => {
  const d = parseIsoUtc(startIso);
  if (!d) return startIso;
  d.setUTCDate(d.getUTCDate() + Math.max(0, Math.round(calendarDays)));
  return toIsoUtc(d);
};

const diffDaysIso = (fromIso: string, toIso: string): number => {
  const a = parseIsoUtc(fromIso);
  const b = parseIsoUtc(toIso);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
};

/** Computes 50% Wage Rule add-back under Code on Wages Sec 2(y) */
export const computeFiftyPercentWageAddBack = (params: {
  basicPlusDa: number;
  totalRemuneration: number;
  enforceRule?: boolean;
}): { statutoryWages: number; addBackAmountInr: number; applied: boolean } => {
  const enforce = params.enforceRule ?? readMasterRules().oshwcFlags.enforceFiftyPercentWageAddBack;
  const total = Math.max(0, Math.round(params.totalRemuneration));
  const basic = Math.max(0, Math.round(params.basicPlusDa));
  if (!enforce || total <= 0) {
    return { statutoryWages: basic, addBackAmountInr: 0, applied: false };
  }
  const excluded = Math.max(0, total - basic);
  const fiftyPctCap = Math.floor(total * 0.5);
  const excess = Math.max(0, excluded - fiftyPctCap);
  return {
    statutoryWages: basic + excess,
    addBackAmountInr: excess,
    applied: excess > 0,
  };
};

/** Evaluates both F&F statutory clocks (2-working-day Wage Clock & 30-day Gratuity Clock) */
export const computeFnfTwoClockSla = (params: {
  exitDateIso: string;
  todayIso: string;
  wagesSettled: boolean;
  gratuityApplicable: boolean;
  gratuitySettled: boolean;
  basicPlusDa?: number;
  totalRemuneration?: number;
  flagsOverride?: Partial<OshwcNlcFlags>;
}): FnfTwoClockSlaResult => {
  const baseFlags = readMasterRules().oshwcFlags;
  const flags: OshwcNlcFlags = { ...baseFlags, ...(params.flagsOverride ?? {}) };

  const wageDueDateIso = addWorkingDaysIso(params.exitDateIso, flags.fnfWageClockWorkingDays);
  const gratuityDueDateIso = addCalendarDaysIso(params.exitDateIso, flags.fnfGratuityClockCalendarDays);

  const wageDaysRemaining = diffDaysIso(params.todayIso, wageDueDateIso);
  const gratuityDaysRemaining = diffDaysIso(params.todayIso, gratuityDueDateIso);

  const wageClockStatus: FnfTwoClockSlaResult['wageClockStatus'] = params.wagesSettled
    ? 'SETTLED'
    : wageDaysRemaining < 0
    ? 'BREACHED'
    : wageDaysRemaining <= 1
    ? 'DUE_SOON'
    : 'ON_TRACK';

  const gratuityClockStatus: FnfTwoClockSlaResult['gratuityClockStatus'] = !params.gratuityApplicable
    ? 'NOT_APPLICABLE'
    : params.gratuitySettled
    ? 'SETTLED'
    : gratuityDaysRemaining < 0
    ? 'BREACHED'
    : gratuityDaysRemaining <= 5
    ? 'DUE_SOON'
    : 'ON_TRACK';

  const addBack = computeFiftyPercentWageAddBack({
    basicPlusDa: params.basicPlusDa ?? 0,
    totalRemuneration: params.totalRemuneration ?? 0,
    enforceRule: flags.enforceFiftyPercentWageAddBack,
  });

  return {
    exitDateIso: params.exitDateIso,
    wageDueDateIso,
    gratuityDueDateIso,
    wageDaysRemaining,
    gratuityDaysRemaining,
    wageClockStatus,
    gratuityClockStatus,
    fiftyPercentAddBackApplied: addBack.applied,
    addBackAmountInr: addBack.addBackAmountInr,
  };
};