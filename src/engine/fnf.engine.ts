// ============================================================================
// Apxio HRMS — 2026 Labour Codes Full & Final (F&F) Settlement Engine
// Stage 5C Additions:
//   • Live Leave Tracker EL Auto-Fetch (`leavesMap`)
//   • Negative Net F&F Recovery Demand Notice Generator
//   • Dynamic Editable Agency Profile Branding
// ============================================================================
import type {
  AgencyProfile,
  Associate,
  AssociateLeaveRecord,
  ClientAccount,
  FnfRecord,
  MinWagesTable,
  ReimbursementClaim,
  SalaryAdvance,
} from '../types/hrms.types';
import {
  AGENCY_PROFILE,
  DEFAULT_MIN_WAGES_TABLE,
  STATUTORY_2026,
  addWorkingDaysIso,
  getEpfoCeiling,
  getTodayIso,
} from '../config/statutory.config';
import { inr, sumStructure } from './formatters';
import { calculateCodeWages } from './codeWages';
import { calcPT, calcTDS } from './payroll.engine';
import { computeNewRegimeAnnualTax } from './tax.engine';
import { readMasterRules } from '../services/masterRules.store';
import { calculateLwwEncashment } from './lwwEngine';
import { buildSalaryComponentsForCodeWages, getCodeWageFlagsForClient, normalizeLeavePolicy, resolveAssociateLeaveBalances } from './leavePolicyLink.engine';
export const STATUTORY_GRATUITY_CAP = 20_00_000;
export const LEAVE_ENCASHMENT_EXEMPT_CAP = 25_00_000;
export interface FnfAutoFetchResult {
  asc: Associate | undefined;
  effectiveJoinIso: string;
  years: number;
  serviceDays: number;
  accruedEL: number;
  leaveSource: 'Live Leave Tracker' | 'Estimated';
  bonusApp: boolean;
  bonusAmt: number;
  gratApp: boolean;
  isFixedTerm: boolean;
  linkedReimb: number;
  unpaidAdvances: number;
  worked: number;
  earnedWagesDueStr: string;
  dueStr: string;
}
export interface FnfCalculation {
  salary: number;
  leave: number;
  bonus: number;
  gratuity: number;
  /** True when statutory gratuity was capped at ₹20,00,000 under CoSS / Payment of Gratuity Act */
  gratuityCapped: boolean;
  /** Tax-exempt gratuity portion u/s 10(10) (max ₹20,00,000) */
  gratuityExempt: number;
  gratuityTaxable: number;
  /** True when statutory gratuity was auto-enforced by law (CoSS Sec. 53: >=1 yr FTE / >=4.8 yr Perm) */
  statutoryGratuityEnforced?: boolean;
  /** Tax-exempt leave encashment portion u/s 10(10AA) (max ₹25,00,000 lifetime) */
  leaveExempt: number;
  leaveTaxable: number;
  reimb: number;
  earnings: number;
  epf: number;
  vpf: number;
  pt: number;
  tds: number;
  notice: number;
  addl: number;
  advanceRecovery: number;
  recoveries: number;
  /** Track 1 (Due within 2 working days): Earned exit-month wages minus capped deductions (<= 50% u/s 18(3)) */
  track1NetWages: number;
  /** Track 2 (Settled post 6-dept NOC): Terminal dues minus notice/asset/advance recoveries */
  track2TerminalNet: number;
  /** Code on Wages Sec. 18(3): Max 50% deduction ceiling on Track 1 earned exit-month wages */
  sec18MaxWageDeduction: number;
  /** True when exit-month wage deductions exceeded 50% and excess was shifted out of Track 1 wages */
  sec18DeductionCapApplied: boolean;
  /** Excess deduction above 50% of earned wages routed to Track 2 / separate civil Recovery Demand Notice */
  sec18ExcessRecoverableOutsideWages: number;
  net: number;
}
const computeMonthlyStatutoryWage = (asc?: Associate, cli?: ClientAccount): number => {
  if (!asc) return 30_000;
  const comps = buildSalaryComponentsForCodeWages(asc, 1);
  const res = calculateCodeWages(comps, getCodeWageFlagsForClient(cli?.leavePolicy));
  return Math.round(res.codeWages);
};
export const autoFetchFnf = (
  ascId: string,
  lwd: string,
  associates: Associate[],
  clients: ClientAccount[],
  claims: ReimbursementClaim[],
  minWagesTable: MinWagesTable = DEFAULT_MIN_WAGES_TABLE,
  advances: SalaryAdvance[] = [],
  leavesMap?: Record<string, AssociateLeaveRecord>
): FnfAutoFetchResult => {
  const asc = associates.find((a) => a.id === ascId);
  const cli = clients.find((c) => c.id === asc?.clientId);
  const effectiveJoinIso = asc
    ? asc.engagementType === 'Transfer' && asc.continuityDoj
      ? asc.continuityDoj
      : asc.joiningDate
    : '2025-01-01';
  const join = new Date(`${effectiveJoinIso}T00:00:00`);
  const exit = new Date(`${lwd}T00:00:00`);
  const serviceDays = Math.max(0, Math.round((exit.getTime() - join.getTime()) / 86_400_000));
  const years = Number((serviceDays / 365.25).toFixed(2));
  // Pull exact live EL balance from Leave Tracker (`leavesMap`) when present; else OSH Code 180-day accrual estimate
  const annualEL = cli?.leavePolicy.earnedLeaves ?? 15;
  const liveLeave = leavesMap?.[ascId];
  let accruedEL: number;
  let leaveSource: 'Live Leave Tracker' | 'Estimated';
  if (liveLeave !== undefined && asc) {
    accruedEL = resolveAssociateLeaveBalances({ associate: asc, clientPolicy: cli?.leavePolicy, leaveRecord: liveLeave }).maxEncashableNow;
    leaveSource = 'Live Leave Tracker';
  } else if (liveLeave !== undefined) {
    accruedEL = Math.max(0, annualEL - Math.max(0, liveLeave.elUsed) - Math.max(0, liveLeave.elEncashedDays ?? 0));
    leaveSource = 'Live Leave Tracker';
  } else {
    accruedEL =
      serviceDays >= STATUTORY_2026.OSH_EL_ELIGIBILITY_DAYS
        ? Math.min(30, Math.max(4, Math.round((annualEL / 12) * Math.max(6, years * 12) * 0.65)))
        : Math.min(10, Math.max(0, Math.round((annualEL / 12) * Math.max(1, years * 12) * 0.5)));
    leaveSource = 'Estimated';
  }
  const statutoryWage = computeMonthlyStatutoryWage(asc, cli);
  const mRules = readMasterRules();
  const stateWages = asc ? minWagesTable[asc.state] ?? DEFAULT_MIN_WAGES_TABLE[asc.state] : null;
  const bonusFloorBase = Math.max(0, mRules.statutory.bonusFloorBase || STATUTORY_2026.BONUS_FLOOR_BASE);
  const bonusEligibilityWage = Math.max(0, mRules.statutory.bonusEligibilityWage || STATUTORY_2026.BONUS_ELIGIBILITY_WAGE);
  const bonusMinRate = Math.max(0, Number(mRules.statutory.bonusMinRatePct) || 8.33) / 100;
  const stateMinWage = asc && stateWages ? stateWages[asc.skillLevel] : bonusFloorBase;
  const bonusApp = statutoryWage <= bonusEligibilityWage;
  const bonusBase = Math.max(bonusFloorBase, stateMinWage);
  const bonusMonths = Math.min(12, Math.max(1, Math.round(years * 12)));
  const bonusAmt = bonusApp ? Math.round(bonusBase * bonusMinRate * bonusMonths) : 0;
  const isFixedTerm = asc?.isFixedTerm !== false;
  const minGratuityYears = isFixedTerm
    ? mRules.statutory.fteGratuityMinYears || STATUTORY_2026.FTE_GRATUITY_MIN_YEARS
    : mRules.statutory.permGratuityMinYears || STATUTORY_2026.PERM_GRATUITY_MIN_YEARS;
  const gratApp = years >= minGratuityYears;
  const linkedReimb = claims
    .filter((r) => r.associateId === ascId && r.status === 'Approved')
    .reduce((s, r) => s + r.amount + r.gstAmount, 0);
  const unpaidAdvances = advances
    .filter((adv) => adv.associateId === ascId && adv.status === 'Active')
    .reduce((s, adv) => s + Math.max(0, adv.principalAmount - adv.recoveredAmount), 0);
  const daysInExitMonth = Number.isNaN(exit.getTime())
    ? 31
    : new Date(exit.getFullYear(), exit.getMonth() + 1, 0).getDate();
  const worked = Number.isNaN(exit.getDate())
    ? daysInExitMonth
    : Math.min(daysInExitMonth, Math.max(1, exit.getDate()));
  const wageClockDays = Math.max(1, Math.round(mRules.oshwcFlags.fnfWageClockWorkingDays || 2));
  const earnedWagesDueStr = addWorkingDaysIso(lwd, wageClockDays);
  const due = new Date(exit.getTime() + 15 * 86_400_000);
  const dueStr = Number.isNaN(due.getTime())
    ? earnedWagesDueStr
    : `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(
        due.getDate()
      ).padStart(2, '0')}`;
  return {
    asc,
    effectiveJoinIso,
    years,
    serviceDays,
    accruedEL,
    leaveSource,
    bonusApp,
    bonusAmt,
    gratApp,
    isFixedTerm,
    linkedReimb,
    unpaidAdvances,
    worked,
    earnedWagesDueStr,
    dueStr,
  };
};
export const calcFnf = (rec: FnfRecord, associates: Associate[], clients?: ClientAccount[]): FnfCalculation => {
  const asc = associates.find((a) => a.id === rec.associateId);
  const cli = asc && clients ? clients.find((c) => c.id === asc.clientId) : undefined;
  const gross = asc ? sumStructure(asc.salaryStructure) || asc.monthlyGross : 60_000;
  const statutoryWage = computeMonthlyStatutoryWage(asc, cli);
  const basic = asc?.salaryStructure.basic ?? Math.round(gross * 0.5);
  const exitDate = new Date(`${rec.lastWorkingDay}T00:00:00`);
  const daysInExitMonth = Number.isNaN(exitDate.getTime())
    ? 31
    : new Date(exitDate.getFullYear(), exitDate.getMonth() + 1, 0).getDate();
  const salary = Math.round((gross / daysInExitMonth) * rec.workedDaysInExitMonth);
  const leave = (() => {
    if (asc && cli?.leavePolicy?.lwwPolicy && rec.unavailedLeaveDays > 0) {
      const pol = normalizeLeavePolicy(cli.leavePolicy, asc.state);
      return calculateLwwEncashment({
        clientId: asc.clientId, associateId: asc.id,
        periodKey: (rec.lastWorkingDay || getTodayIso()).slice(0, 7),
        daysToEncash: rec.unavailedLeaveDays, maxEncashmentDays: pol.maxEncashmentDays,
        components: buildSalaryComponentsForCodeWages(asc, 1),
        policy: pol.lwwPolicy!, codeWageFlags: getCodeWageFlagsForClient(pol),
        isExitSettlement: true, actualMonthDays: Number.isNaN(exitDate.getTime()) ? 30 : new Date(exitDate.getFullYear(), exitDate.getMonth() + 1, 0).getDate(),
      }).amount;
    }
    return Math.round((statutoryWage / 26) * rec.unavailedLeaveDays);
  })();
  const bonus = rec.bonusApplicable ? Math.max(0, rec.bonusAmount) : 0;
  const mRules = readMasterRules();
  const isFixedTerm = asc?.isFixedTerm !== false;
  const isExemptFromGratuity =
    asc?.category === 'NAPS Apprentice' || asc?.employmentClass === 'Consultant';
  const minStatutoryGratYears = isFixedTerm
    ? mRules.statutory.fteGratuityMinYears || STATUTORY_2026.FTE_GRATUITY_MIN_YEARS
    : mRules.statutory.permGratuityMinYears || STATUTORY_2026.PERM_GRATUITY_MIN_YEARS;
  // Code on Social Security, 2020 Sec. 53: Statutory gratuity is mandatory by law once tenure threshold is met
  const statutoryGratuityEnforced =
    !isExemptFromGratuity && rec.yearsOfService >= minStatutoryGratYears;
  const effectiveGratuityApplicable =
    !isExemptFromGratuity && (Boolean(rec.gratuityApplicable) || statutoryGratuityEnforced);
  const gratuityYears = isFixedTerm
    ? Math.max(0, rec.yearsOfService)
    : Math.max(5, Math.round(rec.yearsOfService));
  const rawGratuity = effectiveGratuityApplicable
    ? Math.round((15 * statutoryWage * gratuityYears) / 26)
    : 0;
  const gratCap = Math.max(0, mRules.statutory.statutoryGratuityCapInr ?? STATUTORY_GRATUITY_CAP);
  const leaveCap = Math.max(0, mRules.statutory.leaveEncashmentExemptCapInr ?? LEAVE_ENCASHMENT_EXEMPT_CAP);
  const gratuity = Math.min(gratCap, rawGratuity);
  const gratuityCapped = rawGratuity > gratCap;
  const gratuityExempt = Math.min(gratCap, gratuity);
  const gratuityTaxable = Math.max(0, gratuity - gratuityExempt);
  const leaveExempt = Math.min(leaveCap, leave);
  const leaveTaxable = Math.max(0, leave - leaveExempt);
  const reimb = Math.max(0, rec.pendingReimbursements);
  const earnings = salary + leave + bonus + gratuity + reimb;
  const isPostSep2026 = (rec.lastWorkingDay || '') >= '2026-09-01';
  const epfCeiling = isPostSep2026 ? (mRules.statutory.epfCeilingSep2026 || getEpfoCeiling(rec.lastWorkingDay)) : (mRules.statutory.epfCeilingPreSep2026 || getEpfoCeiling(rec.lastWorkingDay, true));
  const exitStatWage = Math.round((statutoryWage / daysInExitMonth) * rec.workedDaysInExitMonth);
  const pfUncapped = Boolean(asc?.pfOnActuals || asc?.isInternationalWorker);
  const pfWage = pfUncapped ? exitStatWage : Math.min(epfCeiling, exitStatWage);
  const epf = asc?.category === 'NAPS Apprentice' ? 0 : Math.round(pfWage * 0.12);
  const safeVpfPct = Math.min(100, Math.max(0, Number(asc?.vpfPercent) || 0));
  const vpf = asc?.category === 'NAPS Apprentice' || safeVpfPct <= 0 ? 0 : Math.round((pfWage * safeVpfPct) / 100);
  const exitMonth = Number.isNaN(exitDate.getTime()) ? 12 : exitDate.getMonth() + 1;
  const exitYear = Number.isNaN(exitDate.getTime()) ? 2026 : exitDate.getFullYear();
  const pt =
    asc?.category === 'NAPS Apprentice'
      ? 0
      : asc
      ? calcPT(asc.state, salary, asc.gender, exitMonth, exitYear, Boolean(asc.isPwd)).amount
      : 200;
  const regularExitTds = asc?.category === 'NAPS Apprentice' ? 0 : calcTDS(salary);
  const taxableTerminalLumpSum = bonus + gratuityTaxable + leaveTaxable;
  const lumpSumTds =
    asc?.category === 'NAPS Apprentice' || taxableTerminalLumpSum <= 0
      ? 0
      : Math.max(
          0,
          computeNewRegimeAnnualTax(salary * 12 + taxableTerminalLumpSum).tax -
            computeNewRegimeAnnualTax(salary * 12).tax
        );
  const tds = regularExitTds + lumpSumTds;
  const notice = rec.noticeRecoveryWaived ? 0 : Math.round((basic / 30) * rec.noticeShortfallDays);
  const addl = Math.max(0, rec.additionalRecovery);
  const advanceRecovery = Math.max(0, rec.unpaidAdvanceRecovery ?? 0);
  const recoveries = epf + vpf + pt + tds + notice + addl + advanceRecovery;
  // Code on Wages Sec. 18(3) & Rule 13: Deductions from earned exit-month wages cannot exceed 50%
  const sec18MaxWageDeduction = Math.floor((salary * STATUTORY_2026.MAX_DEDUCTION_PCT_OF_WAGES) / 100);
  const rawTrack1Deductions = epf + vpf + pt + tds;
  const appliedTrack1Deductions = Math.min(rawTrack1Deductions, sec18MaxWageDeduction);
  const sec18ExcessRecoverableOutsideWages = Math.max(0, rawTrack1Deductions - appliedTrack1Deductions);
  const sec18DeductionCapApplied = sec18ExcessRecoverableOutsideWages > 0;
  const track1NetWages = Math.max(0, salary - appliedTrack1Deductions);
  const track2TerminalNet =
    leave + bonus + gratuity + reimb - (notice + addl + advanceRecovery + sec18ExcessRecoverableOutsideWages);
  return {
    salary,
    leave,
    bonus,
    gratuity,
    gratuityCapped,
    gratuityExempt,
    gratuityTaxable,
    statutoryGratuityEnforced,
    leaveExempt,
    leaveTaxable,
    reimb,
    earnings,
    epf,
    vpf,
    pt,
    tds,
    notice,
    addl,
    advanceRecovery,
    recoveries,
    track1NetWages,
    track2TerminalNet,
    sec18MaxWageDeduction,
    sec18DeductionCapApplied,
    sec18ExcessRecoverableOutsideWages,
    net: earnings - recoveries,
  };
};
export const evaluateSourcingClawback = (
  rec: FnfRecord,
  associates: Associate[],
  clients: ClientAccount[]
): {
  associate?: Associate;
  client?: ClientAccount;
  isTransfer: boolean;
  tenureDays: number;
  withinGuarantee: boolean;
} => {
  const associate = associates.find((a) => a.id === rec.associateId);
  const client = clients.find((c) => c.id === associate?.clientId);
  const isTransfer = associate?.engagementType === 'Transfer';
  const tenureDays = associate
    ? Math.max(
        0,
        Math.round(
          (new Date(rec.lastWorkingDay).getTime() - new Date(associate.joiningDate).getTime()) /
            86_400_000
        )
      )
    : 999;
  const withinGuarantee = Boolean(
    client && !isTransfer && tenureDays <= client.replacementGuaranteeDays
  );
  return { associate, client, isTransfer, tenureDays, withinGuarantee };
};
export const isSixDeptNocComplete = (rec: FnfRecord): boolean =>
  Boolean(
    rec.assetCleared &&
      rec.clientNocCleared &&
      rec.idCardReturned &&
      (rec.opsCleared ?? true) &&
      (rec.financeCleared ?? true) &&
      (rec.hrCleared ?? true)
  );
/** True when F&F payout can be released: either 6/6 NOCs cleared OR Ex-Parte NOC closed on Termination/Absconding */
export const isFnfEligibleForSettlement = (rec: FnfRecord): boolean =>
  isSixDeptNocComplete(rec) ||
  Boolean(rec.exParteNocClosed && (rec.exitMode === 'Termination' || rec.exitMode === 'Absconding'));
/** Clean Relieving Letter (T16) strictly requires Clean Exit + genuine 6/6 NOCs (never Ex-Parte) */
export const isCleanRelievingEligible = (rec: FnfRecord): boolean =>
  (!rec.exitMode || rec.exitMode === 'Clean Exit') && isSixDeptNocComplete(rec);
export const fnfStatementText = (
  rec: FnfRecord,
  associates: Associate[],
  agency: AgencyProfile = AGENCY_PROFILE
): string => {
  const c = calcFnf(rec, associates);
  const asc = associates.find((a) => a.id === rec.associateId);
  const earnedDue = rec.earnedWagesDueDate ?? addWorkingDaysIso(rec.lastWorkingDay, 2);
  const engagementInfo = asc
    ? `${asc.engagementType}${
        asc.engagementType === 'Transfer' && asc.continuityDoj
          ? ` (Continuity DOJ: ${asc.continuityDoj})`
          : ''
      }`
    : 'Sourcing';
  return [
    `====================================================================`,
    `${agency.legalName.toUpperCase()} — FULL & FINAL STATEMENT`,
    `Two-Track Settlement (Code on Wages 2019 & Social Security Code 2020)`,
    `====================================================================`,
    `Ref: ${rec.id} | Status: ${rec.status} | Exit Mode: ${rec.exitMode ?? 'Clean Exit'}`,
    `Track 1 Earned Wages Due (2 Working Days): ${earnedDue} [${rec.earnedWagesSettled ? 'PAID' : 'DUE'}]`,
    `Track 2 Terminal Dues SLA Due            : ${rec.fnfDueDate}`,
    `Associate: ${rec.fullName} (${rec.empCode}) | Type: ${engagementInfo}`,
    `Client: ${rec.clientName} | Exit: ${rec.exitReason} | LWD: ${rec.lastWorkingDay} | Tenure: ${rec.yearsOfService} yrs`,
    `--------------------------------------------------------------------`,
    `EARNINGS: Salary(${rec.workedDaysInExitMonth}d) ${inr(c.salary)} | Leave(${rec.unavailedLeaveDays}d) ${inr(c.leave)} | Bonus ${inr(c.bonus)} | Gratuity(${asc?.isFixedTerm !== false ? 'FTE 1-Yr' : 'Perm 5-Yr'}) ${inr(c.gratuity)} | Reimb ${inr(c.reimb)} => TOTAL: ${inr(c.earnings)}`,
    `TAX EXEMPTIONS: Gratuity u/s 10(10) ${inr(c.gratuityExempt)} (Cap ₹20L${c.gratuityCapped ? ' APPLIED' : ''}) | Leave Encash u/s 10(10AA) ${inr(c.leaveExempt)} (Cap ₹25L lifetime)`,
    `RECOVERIES: EPF -${inr(c.epf)}${c.vpf > 0 ? ` | VPF -${inr(c.vpf)}` : ''} | PT -${inr(c.pt)}${c.tds > 0 ? ` | Exit TDS -${inr(c.tds)}` : ''} | Notice(${rec.noticeShortfallDays}d) -${inr(c.notice)} | Unpaid Advances -${inr(c.advanceRecovery)} | Addl(${rec.additionalRecoveryReason || 'None'}) -${inr(c.addl)} => TOTAL: -${inr(c.recoveries)}`,
    `--------------------------------------------------------------------`,
    `TRACK 1 — NET EARNED WAGES (2 WORKING DAYS)  : ${inr(c.track1NetWages)}${c.sec18DeductionCapApplied ? ` [Sec. 18(3) 50% Cap Applied; Excess ${inr(c.sec18ExcessRecoverableOutsideWages)} shifted to Track 2]` : ''}`,
    `TRACK 2 — TERMINAL DUES / (RECOVERIES)       : ${inr(c.track2TerminalNet)}`,
    `TOTAL NET F&F ${c.net >= 0 ? 'PAYABLE' : 'RECOVERABLE FROM ASSOCIATE'}  : ${inr(Math.abs(c.net))}`,
    `6-DEPT NOC: Client[${rec.clientNocCleared ? 'OK' : 'PEND'}] IT[${rec.assetCleared ? 'OK' : 'PEND'}] Admin/ID[${rec.idCardReturned ? 'OK' : 'PEND'}] Ops[${rec.opsCleared !== false ? 'OK' : 'PEND'}] Finance[${rec.financeCleared !== false ? 'OK' : 'PEND'}] HR[${rec.hrCleared !== false ? 'OK' : 'PEND'}]`,
    `====================================================================`,
    `Authorized Signatory: ${agency.signatoryName} (${agency.signatoryTitle}) | ${agency.hrEmail}`,
  ].join('\n');
};
/** Generates a Formal Recovery Demand Notice for Negative Net F&F Cases (Absconding / Notice Buyout / Unpaid Advances) */
export const buildRecoveryDemandNoticeText = (
  rec: FnfRecord,
  associates: Associate[],
  agency: AgencyProfile = AGENCY_PROFILE
): string => {
  const c = calcFnf(rec, associates);
  const recoverable = Math.abs(Math.min(0, c.net));
  return [
    `====================================================================`,
    `${agency.legalName.toUpperCase()}`,
    `FORMAL FULL & FINAL RECOVERY DEMAND NOTICE`,
    `====================================================================`,
    `Date: ${getTodayIso()} | Ref: APX/REC/${rec.empCode}`,
    `To: ${rec.fullName} (Associate ID: ${rec.empCode})`,
    `Deputed Client: ${rec.clientName} | Last Working Day: ${rec.lastWorkingDay}`,
    `Exit Mode: ${rec.exitMode ?? 'Clean Exit'} (${rec.exitReason})`,
    `--------------------------------------------------------------------`,
    `Following reconciliation of your Full & Final Settlement account, a net`,
    `recoverable balance of ${inr(recoverable)} remains payable to ${agency.legalName}:`,
    ``,
    `  • Total Terminal Earnings & Unpaid Wages : ${inr(c.earnings)}`,
    `  • Statutory Deductions (EPF + PT)        : -${inr(c.epf + c.pt)}`,
    `  • Unserved Notice Shortfall (${rec.noticeShortfallDays} days)   : -${inr(c.notice)}`,
    `  • Unpaid Salary Advance / Field Imprest  : -${inr(c.advanceRecovery)}`,
    `  • Asset / Additional Recovery (${rec.additionalRecoveryReason || 'N/A'}) : -${inr(c.addl)}`,
    `--------------------------------------------------------------------`,
    `NET AMOUNT PAYABLE BY ASSOCIATE            : ${inr(recoverable)}`,
    `--------------------------------------------------------------------`,
    `Please remit ${inr(recoverable)} within 7 working days and share payment UTR`,
    `to ${agency.hrEmail} to complete your clearance & Service Certificate release.`,
    ``,
    `For ${agency.legalName}`,
    `${agency.signatoryName} — ${agency.signatoryTitle}`,
    `====================================================================`,
  ].join('\n');
};