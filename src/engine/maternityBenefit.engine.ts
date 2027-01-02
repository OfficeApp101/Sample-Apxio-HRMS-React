// ============================================================================
// Apxio HRMS — Phase 7 Maternity Benefit & Rule 53 / Form XXIII Engine
// Aligned to Code on Social Security, 2020 (Chapter VI) & Central Rules, 2026:
//   • 80-day working eligibility in preceding 12 months
//   • ESIC vs. Employer benefit split (prevents double-paying ESIC-covered staff)
//   • Pre-delivery max 8 weeks (26w) / 6 weeks (12w) validation
//   • ₹3,500 statutory Medical Bonus (Sec. 64) + 2-installment payout schedule
//   • Rule 53 Register of Women Employees & Form XXIII CSV export
// ============================================================================
import type { Associate } from '../types/hrms.types';
import type { MaternityBenefitType, MaternityCase } from '../services/ops.store';
import { csvEsc } from './formatters';

export const STATUTORY_MATERNITY_MEDICAL_BONUS_INR = 3_500;
export const STATUTORY_MATERNITY_MIN_DAYS = 80;

export interface MaternityComplianceEvaluation {
  eligible80Days: boolean;
  payerType: 'ESIC' | 'Employer';
  maxPreDeliveryWeeks: number;
  preDeliveryCompliant: boolean;
  medicalBonusInr: number;
  advanceInstallmentInr: number;
  postDeliveryBalanceInr: number;
  dailyWageRateInr: number;
  warnings: string[];
}

export const evaluateMaternityCaseCompliance = (params: {
  associate: Associate;
  benefitType: MaternityBenefitType;
  tenureDays: number;
  preDeliveryWeeks: number;
  includeMedicalBonus: boolean;
}): MaternityComplianceEvaluation => {
  const { associate, benefitType, tenureDays, preDeliveryWeeks, includeMedicalBonus } = params;
  const warnings: string[] = [];

  const eligible80Days = tenureDays >= STATUTORY_MATERNITY_MIN_DAYS;
  if (!eligible80Days) {
    warnings.push(`Tenure (${tenureDays}d) is below the 80-day statutory threshold in the preceding 12 months.`);
  }

  const isEsicCovered = Boolean(
    associate.esicNumber || (associate.monthlyGross > 0 && associate.monthlyGross <= 21_000)
  );
  const payerType: 'ESIC' | 'Employer' = isEsicCovered ? 'ESIC' : 'Employer';

  const maxPreDeliveryWeeks =
    benefitType === '26 Weeks (1st / 2nd Child)'
      ? 8
      : benefitType === '12 Weeks (3rd+ Child / Adoption)'
      ? 6
      : 0;
  const preDeliveryCompliant = preDeliveryWeeks <= maxPreDeliveryWeeks;
  if (!preDeliveryCompliant) {
    warnings.push(
      `Pre-delivery leave (${preDeliveryWeeks} wks) exceeds statutory cap of ${maxPreDeliveryWeeks} weeks.`
    );
  }

  const totalWeeks =
    benefitType === '26 Weeks (1st / 2nd Child)'
      ? 26
      : benefitType === '12 Weeks (3rd+ Child / Adoption)'
      ? 12
      : 6;

  const dailyWageRateInr = Math.round((associate.monthlyGross || 0) / 26);
  const medicalBonusInr =
    payerType === 'Employer' && includeMedicalBonus ? STATUTORY_MATERNITY_MEDICAL_BONUS_INR : 0;

  const preDays = Math.min(preDeliveryWeeks, totalWeeks) * 6;
  const postDays = Math.max(0, totalWeeks * 6 - preDays);
  const advanceInstallmentInr = payerType === 'Employer' ? dailyWageRateInr * preDays : 0;
  const postDeliveryBalanceInr =
    payerType === 'Employer' ? dailyWageRateInr * postDays + medicalBonusInr : 0;

  return {
    eligible80Days,
    payerType,
    maxPreDeliveryWeeks,
    preDeliveryCompliant,
    medicalBonusInr,
    advanceInstallmentInr,
    postDeliveryBalanceInr,
    dailyWageRateInr,
    warnings,
  };
};

/** Generates Social Security (Central) Rules, 2026 — Rule 53 Register of Women Employees / Form XXIII CSV */
export const buildRule53WomenRegisterCsv = (cases: MaternityCase[]): string => {
  const header = [
    'EmpCode',
    'WomanEmployeeName',
    'ClientOrEstablishment',
    'BenefitType',
    'DurationWeeks',
    'StartDate',
    'ExpectedReturnDate',
    'Worked80DaysVerified',
    'BenefitPayer',
    'MedicalBonusINR',
    'ClientPassThrough',
    'BackfillReqCode',
    'NursingBreaksRTW',
    'WfhExtension',
    'Status',
    'Notes',
  ].join(',');

  const rows = cases.map((c) =>
    [
      csvEsc(c.empCode),
      csvEsc(c.associateName),
      csvEsc(c.clientName),
      csvEsc(c.benefitType),
      c.durationWeeks,
      csvEsc(c.startDate),
      csvEsc(c.expectedReturnDate),
      c.worked80DaysVerified ? 'Yes' : 'No',
      csvEsc(c.payerType ?? 'Employer'),
      c.medicalBonusInr ?? 0,
      c.clientPassThroughBilling ? 'Client Pass-Through' : 'Agency Absorbed',
      csvEsc(c.backfillReqCode || ''),
      c.nursingBreaksEnabled !== false ? 'Yes (2/day)' : 'No',
      c.wfhExtensionApproved ? 'Approved' : 'No',
      csvEsc(c.status),
      csvEsc(c.notes || ''),
    ].join(',')
  );

  return [header, ...rows].join('\r\n');
};
