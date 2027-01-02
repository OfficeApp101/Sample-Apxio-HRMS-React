// ============================================================================
// Apxio HRMS — Deterministic Plain-Language Payslip Explainer Engine
// Explains "Why did my Net Pay change this month?" in simple English to
// deflect 50-70% of recurring ESS payday helpdesk tickets.
// ============================================================================
import type { PayrollRow } from '../types/hrms.types';
import { inr } from './formatters';

export interface PayslipExplanationReason {
  category: 'Attendance' | 'Statutory' | 'Arrears/OT' | 'Recovery/Cap' | 'Reimbursement';
  impactInr: number;
  summary: string;
}

export interface PayslipExplainerResult {
  netDeltaInr: number;
  headline: string;
  reasons: PayslipExplanationReason[];
}

export const explainPayslipDelta = (
  current: PayrollRow,
  previous?: PayrollRow | null
): PayslipExplainerResult => {
  const reasons: PayslipExplanationReason[] = [];

  if (current.sec18DeductionCapApplied && (current.sec18ExcessCarriedForward ?? 0) > 0) {
    reasons.push({
      category: 'Recovery/Cap',
      impactInr: current.sec18ExcessCarriedForward ?? 0,
      summary: `Code on Wages 50% max deduction protection applied — ${inr(current.sec18ExcessCarriedForward ?? 0)} recovery deferred to next month.`,
    });
  }
  if (current.overtimePay > 0) {
    reasons.push({
      category: 'Arrears/OT',
      impactInr: current.overtimePay,
      summary: `Includes ${inr(current.overtimePay)} overtime pay (2x statutory rate).`,
    });
  }
  if (current.arrearsAmount > 0) {
    reasons.push({
      category: 'Arrears/OT',
      impactInr: current.arrearsAmount,
      summary: `Includes ${inr(current.arrearsAmount)} retroactive arrears payout.`,
    });
  }
  if (current.reimbursementPayout > 0) {
    reasons.push({
      category: 'Reimbursement',
      impactInr: current.reimbursementPayout,
      summary: `Includes ${inr(current.reimbursementPayout)} tax-free approved reimbursement paid with salary.`,
    });
  }

  if (!previous) {
    return {
      netDeltaInr: 0,
      headline: `Net Take-Home is ${inr(current.netTakeHome)} for ${current.payableDays}/${current.totalDays} payable days.`,
      reasons,
    };
  }

  const netDeltaInr = Math.round(current.netTakeHome - previous.netTakeHome);

  if (current.payableDays !== previous.payableDays) {
    const grossDiff = Math.round(current.earnedGross - previous.earnedGross);
    reasons.push({
      category: 'Attendance',
      impactInr: grossDiff,
      summary: `Payable days changed from ${previous.payableDays} to ${current.payableDays} (${grossDiff >= 0 ? '+' : ''}${inr(grossDiff)} gross impact).`,
    });
  }

  const epfDiff = Math.round(current.epfEmployee - previous.epfEmployee);
  if (epfDiff !== 0) {
    reasons.push({
      category: 'Statutory',
      impactInr: -epfDiff,
      summary: `Employee EPF changed by ${epfDiff > 0 ? '+' : ''}${inr(epfDiff)} (ceiling applied: ${inr(current.pfCeilingApplied)}).`,
    });
  }

  const ptDiff = Math.round(current.professionalTax - previous.professionalTax);
  if (ptDiff !== 0) {
    reasons.push({
      category: 'Statutory',
      impactInr: -ptDiff,
      summary: `Professional Tax changed from ${inr(previous.professionalTax)} to ${inr(current.professionalTax)}${current.ptNote ? ` (${current.ptNote})` : ''}.`,
    });
  }

  const lwfDiff = Math.round(current.lwfEmployee - previous.lwfEmployee);
  if (lwfDiff !== 0) {
    reasons.push({
      category: 'Statutory',
      impactInr: -lwfDiff,
      summary: `State LWF deduction changed by ${lwfDiff > 0 ? '+' : ''}${inr(lwfDiff)} (${current.lwfNote || 'periodic slab'}).`,
    });
  }

  const tdsDiff = Math.round(current.tdsEstimated - previous.tdsEstimated);
  if (Math.abs(tdsDiff) >= 100) {
    reasons.push({
      category: 'Statutory',
      impactInr: -tdsDiff,
      summary: `Monthly Income Tax (TDS) changed by ${tdsDiff > 0 ? '+' : ''}${inr(tdsDiff)}.`,
    });
  }

  const headline =
    netDeltaInr === 0
      ? `Net Take-Home is unchanged at ${inr(current.netTakeHome)} vs. last month.`
      : `Net Take-Home is ${inr(Math.abs(netDeltaInr))} ${netDeltaInr > 0 ? 'higher' : 'lower'} than last month (${inr(previous.netTakeHome)} → ${inr(current.netTakeHome)}).`;

  return { netDeltaInr, headline, reasons };
};
