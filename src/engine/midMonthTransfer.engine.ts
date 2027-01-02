// ============================================================================
// Apxio HRMS — Mid-Month Client / Site Transfer Pro-Ration Engine
// Handles Indian staffing transfers mid-cycle (e.g., Client A in Karnataka
// Days 1-15 -> Client B in Maharashtra Days 16-31):
//   • Enforces ONE cumulative monthly EPF ceiling (₹25,000) & ESIC threshold
//   • Evaluates state-specific PT on each state's earned gross / cumulative
//   • Produces clean split Client A vs. Client B billable amounts
// ============================================================================
import type { Associate, ClientAccount, MinWagesTable, PayrollCycle } from '../types/hrms.types';
import { DEFAULT_MIN_WAGES_TABLE, getCycleMeta, getEpfoCeiling } from '../config/statutory.config';
import { computePayroll } from './payroll.engine';

export interface TransferSegmentInput {
  client: ClientAccount;
  location: string;
  state: Associate['state'];
  payableDays: number;
  billableDays: number;
  monthlyBillRate: number;
}

export interface MidMonthTransferResult {
  cycle: PayrollCycle;
  totalCalendarDays: number;
  segmentA: {
    clientId: string;
    clientName: string;
    state: Associate['state'];
    payableDays: number;
    earnedGross: number;
    billAmount: number;
    ptDeducted: number;
  };
  segmentB: {
    clientId: string;
    clientName: string;
    state: Associate['state'];
    payableDays: number;
    earnedGross: number;
    billAmount: number;
    ptDeducted: number;
  };
  combinedEarnedGross: number;
  combinedPfWageCapped: number;
  combinedEpfEmployee: number;
  combinedEpfEmployer: number;
  combinedEsicEmployee: number;
  combinedEsicEmployer: number;
  combinedProfessionalTax: number;
  totalBillAmount: number;
  epfCapPreserved: boolean;
}

export const computeMidMonthTransferProRation = (params: {
  associate: Associate;
  cycle: PayrollCycle;
  segmentA: TransferSegmentInput;
  segmentB: TransferSegmentInput;
  minWagesTable?: MinWagesTable;
}): MidMonthTransferResult => {
  const {
    associate,
    cycle,
    segmentA,
    segmentB,
    minWagesTable = DEFAULT_MIN_WAGES_TABLE,
  } = params;

  const meta = getCycleMeta(cycle);
  const totalDays = meta.daysInMonth;
  const epfCeiling = getEpfoCeiling(cycle);

  const ascA: Associate = {
    ...associate,
    clientId: segmentA.client.id,
    clientName: segmentA.client.name,
    location: segmentA.location,
    state: segmentA.state,
    payableDays: segmentA.payableDays,
    billableDays: segmentA.billableDays,
    totalDays,
    monthlyBillRate: segmentA.monthlyBillRate,
  };

  const ascB: Associate = {
    ...associate,
    clientId: segmentB.client.id,
    clientName: segmentB.client.name,
    location: segmentB.location,
    state: segmentB.state,
    payableDays: segmentB.payableDays,
    billableDays: segmentB.billableDays,
    totalDays,
    monthlyBillRate: segmentB.monthlyBillRate,
  };

  const rowA = computePayroll(ascA, cycle, undefined, minWagesTable, 0, 0, undefined, segmentA.client);
  const rowB = computePayroll(ascB, cycle, undefined, minWagesTable, 0, 0, undefined, segmentB.client);

  const combinedEarnedGross = rowA.earnedGross + rowB.earnedGross;
  const rawCombinedStatutoryWage = rowA.statutoryWage + rowB.statutoryWage;
  const pfUncapped = Boolean(associate.pfOnActuals || associate.isInternationalWorker);
  const combinedPfWageCapped =
    associate.category === 'NAPS Apprentice'
      ? 0
      : pfUncapped
      ? rawCombinedStatutoryWage
      : Math.min(rawCombinedStatutoryWage, epfCeiling);

  const combinedEpfEmployee = Math.round(combinedPfWageCapped * 0.12);
  const combinedEpfEmployer = Math.round(combinedPfWageCapped * 0.12);

  const esicCeiling = associate.isPwd ? 25_000 : 21_000;
  const esicEligible =
    associate.category !== 'NAPS Apprentice' &&
    (rawCombinedStatutoryWage <= esicCeiling || Boolean(rowA.esicLocked || rowB.esicLocked));
  const combinedEsicEmployee = esicEligible ? Math.ceil(rawCombinedStatutoryWage * 0.0075) : 0;
  const combinedEsicEmployer = esicEligible ? Math.ceil(rawCombinedStatutoryWage * 0.0325) : 0;

  const sameState = segmentA.state === segmentB.state;
  const combinedProfessionalTax = sameState
    ? Math.max(rowA.professionalTax, rowB.professionalTax)
    : rowA.professionalTax + rowB.professionalTax;

  return {
    cycle,
    totalCalendarDays: totalDays,
    segmentA: {
      clientId: segmentA.client.id,
      clientName: segmentA.client.name,
      state: segmentA.state,
      payableDays: segmentA.payableDays,
      earnedGross: rowA.earnedGross,
      billAmount: rowA.billAmount,
      ptDeducted: rowA.professionalTax,
    },
    segmentB: {
      clientId: segmentB.client.id,
      clientName: segmentB.client.name,
      state: segmentB.state,
      payableDays: segmentB.payableDays,
      earnedGross: rowB.earnedGross,
      billAmount: rowB.billAmount,
      ptDeducted: sameState ? 0 : rowB.professionalTax,
    },
    combinedEarnedGross,
    combinedPfWageCapped,
    combinedEpfEmployee,
    combinedEpfEmployer,
    combinedEsicEmployee,
    combinedEsicEmployer,
    combinedProfessionalTax,
    totalBillAmount: rowA.billAmount + rowB.billAmount,
    epfCapPreserved: pfUncapped || combinedPfWageCapped <= epfCeiling,
  };
};
