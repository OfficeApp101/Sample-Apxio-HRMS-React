// ============================================================================
// Apxio HRMS — Enterprise NetPay & Billing Review Sheet Engine
// Supports ALL 3 Billing Streams:
//   • Salary NetPay Sheet (includes VPF, Variable Pay, Arrears, Reimb, Setup Fee, Margin)
//   • Reimbursement NetPay Sheet (claim-by-claim + category GST summary)
//   • F&F NetPay Sheet (Track-1 Wages, Track-2 Terminal, ₹20L Grat Cap, VPF, TDS, NOC)
// 100% Pure TypeScript (Zero React imports — directly reusable in Cloud Phase 3)
// ============================================================================

import type {
  AgencyProfile,
  Associate,
  ClientAccount,
  FnfRecord,
  PayrollCycle,
  PayrollRow,
  ReimbursementClaim,
} from '../types/hrms.types';
import { AGENCY_PROFILE, getCycleMeta, getTodayIso } from '../config/statutory.config';
import { getCycleDates, normalizeAttendanceStartDay } from './attendanceAndLeave.engine';
import { calcFnf, isSixDeptNocComplete } from './fnf.engine';
import { computeFnfServiceFeeForClient } from './billing.engine';
import {
  buildMultiSheetXlsxBytes,
  downloadMultiSheetXlsx,
  type MultiSheetInput,
} from './attendanceExport.engine';
import { buildNetPayFilename } from './fileNaming';
import { csvQuote as escCsv, escHtml as esc } from './formatters';

export type NetPaySheetType = 'Salary' | 'Reimbursement' | 'F&F';

export interface NetPayBillingSummaryRow {
  label: string;
  amount: number;
  note?: string;
  isInternalMargin?: boolean;
  isTotal?: boolean;
}

export interface NetPaySheetLine {
  associateId: string;
  empCode: string;
  fullName: string;
  role: string;
  department?: string;
  clientCode?: string;
  uanNumber?: string;
  pfMemberId?: string;
  esicNumber?: string;
  joiningDate?: string;
  contractEndDate?: string;
  location: string;
  state: string;
  poNumber: string;
  engagementType: 'Sourcing' | 'Transfer';
  payableDays: number;
  billableDays: number;
  lopDays?: number;
  overtimeHours?: number;
  totalDays: number;
  stdBasic?: number;
  stdHra?: number;
  stdSpecial?: number;
  stdCustom?: number;
  stdGross?: number;
  actBasic?: number;
  actHra?: number;
  actSpecial?: number;
  actCustom?: number;
  otPay?: number;
  variableIncentive?: number;
  arrearsAmount?: number;
  leaveEncashmentDays?: number;
  leaveEncashmentAmount?: number;
  earnedGross: number;
  epfEmployee: number;
  vpfEmployee: number;
  esicEmployee: number;
  professionalTax: number;
  lwfEmployee: number;
  tdsEstimated: number;
  employeeStatutoryTotal: number;
  otherRecoveries: number;
  reimbursementPayout: number;
  netPay: number;
  salaryHold: boolean;
  lwwProvision?: number;
  employerStatutoryTotal: number;
  insuranceCost: number;
  employerCtc: number;
  billAmount: number;
  setupFee: number;
  sourcingFee?: number;
  agencyFee: number;
  totalTaxable: number;
  grossMarginPct: number;
}

export interface ReimbursementSheetLine {
  claimId: string;
  associateId: string;
  empCode: string;
  associateName: string;
  category: string;
  billDate: string;
  receiptRef: string;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
  payoutMode: string;
  status: string;
  lockedByClient: boolean;
  notes: string;
}

export interface FnfSheetLine {
  fnfId: string;
  associateId: string;
  empCode: string;
  fullName: string;
  exitReason: string;
  exitMode: string;
  lastWorkingDay: string;
  workedDays: number;
  unavailedLeaveDays: number;
  track1NetWages: number;
  leaveEncashment: number;
  bonus: number;
  gratuity: number;
  reimbursements: number;
  epfAndVpf: number;
  ptAndTds: number;
  noticeRecovery: number;
  advanceAndAssetRecovery: number;
  track2TerminalNet: number;
  netPayable: number;
  billableEarnings: number;
  nocCleared: boolean;
  status: string;
}

export interface NetPayReviewSheet {
  id: string;
  sheetType: NetPaySheetType;
  invoiceId: string;
  invoiceNo: string;
  agencyName?: string;
  officeLabel?: string;
  officeGstin?: string;
  officeAddress?: string;
  clientId: string;
  clientName: string;
  cycle: PayrollCycle;
  generatedAt: string;
  generatedBy: string;
  poNumber?: string;
  locationLabel?: string;
  gstType: 'CGST+SGST' | 'IGST' | 'SEZ-LUT (0%)';
  gstRate: number;
  lines: NetPaySheetLine[];
  reimbursementLines?: ReimbursementSheetLine[];
  fnfLines?: FnfSheetLine[];
  billingSummary: NetPayBillingSummaryRow[];
  totals: {
    headcount: number;
    earnedGross: number;
    employeeDeductions: number;
    reimbursementPayout: number;
    netPay: number;
    employerStatutory: number;
    insuranceCost: number;
    employerCtc: number;
    setupFees: number;
    agencyFees: number;
    taxableValue: number;
    gstAmount: number;
    invoiceTotal: number;
  };
  status: 'Draft' | 'Client Approved';
  lockedByClientApproval: boolean;
  approvedBy?: string;
  approvedOn?: string;
  clientRemark?: string;
}

/** 1. Builds a detailed Salary NetPay & Billing Review Sheet (includes VPF, Setup Fees & Full Billing Breakdown) */
export const buildNetPayReviewSheet = (params: {
  invoiceId: string;
  invoiceNo: string;
  client: ClientAccount;
  cycle: PayrollCycle;
  payrollRows: PayrollRow[];
  associates: Associate[];
  includeSetupFees: boolean;
  gstType: 'CGST+SGST' | 'IGST' | 'SEZ-LUT (0%)';
  gstRate: number;
  generatedBy: string;
  poNumber?: string;
  locationLabel?: string;
  agency?: AgencyProfile;
}): NetPayReviewSheet => {
  const {
    invoiceId,
    invoiceNo,
    client,
    cycle,
    payrollRows,
    associates,
    includeSetupFees,
    gstType,
    gstRate,
    generatedBy,
    poNumber,
    locationLabel,
    agency = AGENCY_PROFILE,
  } = params;

  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const meta = getCycleMeta(cycle);
  const cycDates = getCycleDates(cycle, normalizeAttendanceStartDay(client.attendanceCycleStartDay));
  const winStart = cycDates[0] ?? meta.firstDayIso;
  const winEnd = cycDates[cycDates.length - 1] ?? meta.lastDayIso;

  const lines: NetPaySheetLine[] = payrollRows.map((r) => {
    const asc = ascMap.get(r.associateId);
    const vpfEmployee = Math.round(r.vpfEmployee ?? 0);
    const employeeStatutoryTotal =
      r.epfEmployee +
      vpfEmployee +
      r.esicEmployee +
      r.professionalTax +
      r.lwfEmployee +
      r.tdsEstimated;
    const otherRecoveries = r.advanceRecovery + r.adhocRecovery;
    const lwwProv = Math.round(r.lwwProvision ?? 0);
    const employerStatutoryTotal =
      r.epfEmployer +
      r.edliAndAdmin +
      r.esicEmployer +
      r.lwfEmployer +
      r.bonusProvision +
      r.gratuityProvision +
      lwwProv;
    const stdStruct = asc?.salaryStructure;
    const stdCustom = (stdStruct?.customComponents ?? []).reduce((s, c) => s + (Number(c.amount) || 0), 0);
    const stdGross = (stdStruct?.basic ?? 0) + (stdStruct?.hra ?? 0) + (stdStruct?.specialAllowance ?? 0) + stdCustom;
    const actCustom = r.customComponents.reduce((s, c) => s + (Number(c.amount) || 0), 0);

    let setupFee = 0;
    if (
      includeSetupFees &&
      asc &&
      asc.joiningDate >= winStart &&
      asc.joiningDate <= winEnd
    ) {
      setupFee =
        asc.engagementType === 'Transfer'
          ? Math.max(0, client.transferSetupFee ?? 0)
          : Math.max(0, client.onboardingFee ?? 0);
    }

    const agencyFee = Math.max(0, r.billAmount - r.totalEmployerCTC);
    const totalTaxable = r.billAmount + setupFee;

    return {
      associateId: r.associateId,
      empCode: r.empCode,
      fullName: r.fullName,
      role: asc?.role ?? 'Associate',
      department: asc?.department ?? asc?.category ?? '',
      clientCode: client.clientCode ?? '',
      uanNumber: asc?.uanNumber ?? '',
      pfMemberId: asc?.pfMemberId ?? '',
      esicNumber: asc?.esicNumber ?? '',
      joiningDate: asc?.joiningDate ?? '',
      contractEndDate: asc?.contractEndDate ?? '',
      location: asc?.location ?? '',
      state: r.state,
      poNumber: asc?.poNumber ?? poNumber ?? '',
      engagementType: asc?.engagementType ?? 'Sourcing',
      payableDays: r.payableDays,
      billableDays: r.billableDays,
      lopDays: Math.max(0, r.totalDays - r.payableDays),
      overtimeHours: asc?.overtimeHours ?? 0,
      totalDays: r.totalDays,
      stdBasic: stdStruct?.basic ?? 0,
      stdHra: stdStruct?.hra ?? 0,
      stdSpecial: stdStruct?.specialAllowance ?? 0,
      stdCustom,
      stdGross,
      actBasic: r.basic,
      actHra: r.hra,
      actSpecial: r.specialAllowance,
      actCustom,
      otPay: r.overtimePay,
      variableIncentive: r.variableIncentive,
      arrearsAmount: r.arrearsAmount,
      leaveEncashmentDays: r.leaveEncashmentDays ?? 0,
      leaveEncashmentAmount: r.leaveEncashmentAmount ?? 0,
      earnedGross: Math.round(r.earnedGross),
      epfEmployee: Math.round(r.epfEmployee),
      vpfEmployee,
      esicEmployee: Math.round(r.esicEmployee),
      professionalTax: Math.round(r.professionalTax),
      lwfEmployee: Math.round(r.lwfEmployee),
      tdsEstimated: Math.round(r.tdsEstimated),
      employeeStatutoryTotal: Math.round(employeeStatutoryTotal),
      otherRecoveries: Math.round(otherRecoveries),
      reimbursementPayout: Math.round(r.reimbursementPayout),
      netPay: Math.round(r.netTakeHome),
      salaryHold: Boolean(r.salaryHold),
      lwwProvision: lwwProv,
      employerStatutoryTotal: Math.round(employerStatutoryTotal),
      insuranceCost: Math.round(r.insuranceCost),
      employerCtc: Math.round(r.totalEmployerCTC),
      billAmount: Math.round(r.billAmount),
      setupFee: Math.round(setupFee),
      sourcingFee: asc?.engagementType === 'Sourcing' ? Math.round(setupFee) : 0,
      agencyFee: Math.round(agencyFee),
      totalTaxable: Math.round(totalTaxable),
      grossMarginPct: r.grossMarginPercent,
    };
  });

  const earnedGross = lines.reduce((s, l) => s + l.earnedGross, 0);
  const employeeDeductions = lines.reduce(
    (s, l) => s + l.employeeStatutoryTotal + l.otherRecoveries,
    0
  );
  const reimbursementPayout = lines.reduce((s, l) => s + l.reimbursementPayout, 0);
  const netPay = lines.reduce((s, l) => s + l.netPay, 0);
  const employerStatutory = lines.reduce((s, l) => s + l.employerStatutoryTotal, 0);
  const insuranceCost = lines.reduce((s, l) => s + l.insuranceCost, 0);
  const employerCtc = lines.reduce((s, l) => s + l.employerCtc, 0);
  const setupFees = lines.reduce((s, l) => s + l.setupFee, 0);
  const agencyFees = lines.reduce((s, l) => s + l.agencyFee, 0);
  const taxableValue = lines.reduce((s, l) => s + l.totalTaxable, 0);
  const effGstRate = gstType === 'SEZ-LUT (0%)' ? 0 : (gstRate || 18);
  const gstAmount = Math.round((taxableValue * effGstRate) / 100);

  const billingSummary: NetPayBillingSummaryRow[] = [
    { label: `Associate Earned Gross (${lines.length} staff)`, amount: earnedGross, note: 'Basic, HRA, Special, OT, Var & Arrears' },
    { label: 'Employer Statutory Contributions', amount: employerStatutory, note: 'ER EPF, EDLI/Admin, ESIC, LWF, Bonus, Gratuity & LWW Provision (opted-in)' },
    { label: 'Group Insurance Benefits (GMC / GPA / EC / GTL)', amount: insuranceCost, note: '100% Employer-Funded' },
    { label: 'Agency Staffing Service Fee / Margin', amount: agencyFees, note: `${client.serviceFeeType}`, isInternalMargin: true },
    ...(setupFees > 0
      ? [{ label: 'One-Time Onboarding / Transfer Setup Fees', amount: setupFees, note: 'New cycle joinees' }]
      : []),
    { label: 'Total Taxable Invoice Value (SAC 998513)', amount: taxableValue, isTotal: true },
    { label: `GST @ ${effGstRate}% (${gstType})`, amount: gstAmount },
    { label: 'Grand Invoice Total (Incl. GST)', amount: taxableValue + gstAmount, isTotal: true },
  ];

  return {
    id: `nps-sal-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    sheetType: 'Salary',
    invoiceId,
    invoiceNo,
    agencyName: agency.legalName,
    officeLabel: `${agency.city} (${agency.state})`,
    officeGstin: agency.gstin,
    officeAddress: (agency.registeredOfficeAddress?.trim() || [agency.address1, agency.city, agency.pincode].filter((x) => x && !x.trim().startsWith('[')).join(', ')),
    clientId: client.id,
    clientName: client.name,
    cycle,
    generatedAt: getTodayIso(),
    generatedBy,
    poNumber,
    locationLabel,
    gstType,
    gstRate: effGstRate,
    lines,
    billingSummary,
    totals: {
      headcount: lines.length,
      earnedGross,
      employeeDeductions,
      reimbursementPayout,
      netPay,
      employerStatutory,
      insuranceCost,
      employerCtc,
      setupFees,
      agencyFees,
      taxableValue,
      gstAmount,
      invoiceTotal: taxableValue + gstAmount,
    },
    status: 'Draft',
    lockedByClientApproval: false,
  };
};

/** 2. Builds a dedicated Reimbursement NetPay & Pass-Through Billing Review Sheet */
export const buildReimbursementNetPaySheet = (params: {
  invoiceId: string;
  invoiceNo: string;
  client: ClientAccount;
  cycle: PayrollCycle;
  claims: ReimbursementClaim[];
  associates: Associate[];
  gstType: 'CGST+SGST' | 'IGST' | 'SEZ-LUT (0%)';
  gstRate: number;
  generatedBy: string;
  poNumber?: string;
  serviceFeeAmount?: number;
  agency?: AgencyProfile;
}): NetPayReviewSheet => {
  const {
    invoiceId,
    invoiceNo,
    client,
    cycle,
    claims,
    associates,
    gstType,
    gstRate,
    generatedBy,
    poNumber,
    serviceFeeAmount: explicitServiceFee,
    agency = AGENCY_PROFILE,
  } = params;

  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const reimbursementLines: ReimbursementSheetLine[] = claims.map((c) => ({
    claimId: c.id,
    associateId: c.associateId,
    empCode: ascMap.get(c.associateId)?.empCode ?? '—',
    associateName: c.associateName,
    category: c.category === 'Other' && c.customCategory ? `Other — ${c.customCategory}` : c.category,
    billDate: c.billDate,
    receiptRef: c.receiptRef,
    baseAmount: Math.round(c.amount),
    gstAmount: Math.round(c.gstAmount),
    totalAmount: Math.round(c.amount + c.gstAmount),
    payoutMode: c.payoutMode,
    status: c.status,
    lockedByClient: Boolean(c.lockedByClientApproval),
    notes: c.notes ?? '',
  }));

  const uniqueAsc = new Set(reimbursementLines.map((l) => l.associateId)).size;
  const totalBase = reimbursementLines.reduce((s, l) => s + l.baseAmount, 0);
  const totalBillGst = reimbursementLines.reduce((s, l) => s + l.gstAmount, 0);
  const totalPayout = totalBase + totalBillGst;
  const reimbFeePct = Math.max(0, Number(client.reimbursementServiceFeePercent) || 0);
  const agencyFees =
    explicitServiceFee !== undefined
      ? Math.max(0, Math.round(explicitServiceFee))
      : reimbFeePct > 0
      ? Math.round((totalBase * reimbFeePct) / 100)
      : 0;
  const taxableValue = totalBase + agencyFees;
  const effGstRate = gstType === 'SEZ-LUT (0%)' ? 0 : (gstRate || 18);
  const invoiceGst = Math.round((taxableValue * effGstRate) / 100);

  const billingSummary: NetPayBillingSummaryRow[] = [
    { label: `Claim Base Expenses (${reimbursementLines.length} Claims)`, amount: totalBase, note: 'Pass-through expense value' },
    ...(totalBillGst > 0
      ? [{ label: 'Vendor Bill GST (Finance Verified ITC)', amount: totalBillGst, note: 'Eligible GSTR-2B Input Credit' }]
      : []),
    { label: 'Total Associate Reimbursement Payout', amount: totalPayout, isTotal: true },
    ...(agencyFees > 0
      ? [{ label: 'Agency Service / Management Fee', amount: agencyFees, note: reimbFeePct > 0 ? `${reimbFeePct}% on Claims` : 'Configured Fee' }]
      : []),
    { label: 'Total Taxable Value Before GST (SAC 998513)', amount: taxableValue, isTotal: true },
    { label: `Billing GST @ ${effGstRate}% (${gstType})`, amount: invoiceGst },
    { label: 'Grand Invoice Total (Incl. GST)', amount: taxableValue + invoiceGst, isTotal: true },
  ];

  return {
    id: `nps-rmb-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    sheetType: 'Reimbursement',
    invoiceId,
    invoiceNo,
    agencyName: agency.legalName,
    officeLabel: `${agency.city} (${agency.state})`,
    officeGstin: agency.gstin,
    officeAddress: (agency.registeredOfficeAddress?.trim() || [agency.address1, agency.city, agency.pincode].filter((x) => x && !x.trim().startsWith('[')).join(', ')),
    clientId: client.id,
    clientName: client.name,
    cycle,
    generatedAt: getTodayIso(),
    generatedBy,
    poNumber,
    gstType,
    gstRate: effGstRate,
    lines: [],
    reimbursementLines,
    billingSummary,
    totals: {
      headcount: uniqueAsc,
      earnedGross: totalBase,
      employeeDeductions: 0,
      reimbursementPayout: totalPayout,
      netPay: totalPayout,
      employerStatutory: 0,
      insuranceCost: 0,
      employerCtc: totalPayout,
      setupFees: 0,
      agencyFees,
      taxableValue,
      gstAmount: invoiceGst,
      invoiceTotal: taxableValue + invoiceGst,
    },
    status: 'Draft',
    lockedByClientApproval: false,
  };
};

/** 3. Builds a dedicated Full & Final (F&F) NetPay & Terminal Billing Review Sheet */
export const buildFnfNetPaySheet = (params: {
  invoiceId: string;
  invoiceNo: string;
  client: ClientAccount;
  cycle: PayrollCycle;
  fnfs: FnfRecord[];
  associates: Associate[];
  gstType: 'CGST+SGST' | 'IGST' | 'SEZ-LUT (0%)';
  gstRate: number;
  generatedBy: string;
  poNumber?: string;
  serviceFeeAmount?: number;
  agency?: AgencyProfile;
}): NetPayReviewSheet => {
  const {
    invoiceId,
    invoiceNo,
    client,
    cycle,
    fnfs,
    associates,
    gstType,
    gstRate,
    generatedBy,
    poNumber,
    serviceFeeAmount: explicitServiceFee,
    agency = AGENCY_PROFILE,
  } = params;

  const fnfLines: FnfSheetLine[] = fnfs.map((f) => {
    const c = calcFnf(f, associates);
    return {
      fnfId: f.id,
      associateId: f.associateId,
      empCode: f.empCode,
      fullName: f.fullName,
      exitReason: f.exitReason,
      exitMode: f.exitMode ?? 'Clean Exit',
      lastWorkingDay: f.lastWorkingDay,
      workedDays: f.workedDaysInExitMonth,
      unavailedLeaveDays: f.unavailedLeaveDays,
      track1NetWages: c.track1NetWages,
      leaveEncashment: c.leave,
      bonus: c.bonus,
      gratuity: c.gratuity,
      reimbursements: c.reimb,
      epfAndVpf: c.epf + c.vpf,
      ptAndTds: c.pt + c.tds,
      noticeRecovery: c.notice,
      advanceAndAssetRecovery: c.advanceRecovery + c.addl,
      track2TerminalNet: c.track2TerminalNet,
      netPayable: c.net,
      billableEarnings: c.earnings,
      nocCleared: isSixDeptNocComplete(f),
      status: f.status,
    };
  });

  const earnedGross = fnfLines.reduce((s, l) => s + l.billableEarnings, 0);
  const totalDed = fnfLines.reduce(
    (s, l) => s + l.epfAndVpf + l.ptAndTds + l.noticeRecovery + l.advanceAndAssetRecovery,
    0
  );
  const netPay = fnfLines.reduce((s, l) => s + l.netPayable, 0);
  const totalReimb = fnfLines.reduce((s, l) => s + l.reimbursements, 0);
  const totalGratuity = fnfLines.reduce((s, l) => s + l.gratuity, 0);
  const totalLeave = fnfLines.reduce((s, l) => s + l.leaveEncashment, 0);
  const totalBonus = fnfLines.reduce((s, l) => s + l.bonus, 0);
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const computedFnfFees = fnfLines.reduce((s, l) => {
    const asc = ascMap.get(l.associateId);
    return s + computeFnfServiceFeeForClient(client, Math.max(0, l.billableEarnings), asc?.engagementType ?? 'Sourcing');
  }, 0);
  const agencyFees =
    explicitServiceFee !== undefined
      ? Math.max(0, Math.round(explicitServiceFee))
      : computedFnfFees;
  const taxableValue = earnedGross + agencyFees;
  const effGstRate = gstType === 'SEZ-LUT (0%)' ? 0 : (gstRate || 18);
  const gstAmount = Math.round((taxableValue * effGstRate) / 100);

  const billingSummary: NetPayBillingSummaryRow[] = [
    { label: `Exit-Month Wages & Reimbursements (${fnfLines.length} Exits)`, amount: earnedGross - totalLeave - totalBonus - totalGratuity },
    { label: 'Leave Encashment (EL)', amount: totalLeave, note: 'Statutory Wage ÷ 26' },
    { label: 'Statutory Bonus & Gratuity (Cap ₹20L)', amount: totalBonus + totalGratuity },
    ...(agencyFees > 0
      ? [{ label: `Agency Service / Management Fee (${client.serviceFeeType})`, amount: agencyFees, note: 'Same service fee rate as Payroll' }]
      : []),
    { label: 'Total F&F Taxable Value Before GST (SAC 998513)', amount: taxableValue, isTotal: true },
    { label: `GST @ ${effGstRate}% (${gstType})`, amount: gstAmount },
    { label: 'Grand F&F Invoice Total (Incl. GST)', amount: taxableValue + gstAmount, isTotal: true },
  ];

  return {
    id: `nps-fnf-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    sheetType: 'F&F',
    invoiceId,
    invoiceNo,
    agencyName: agency.legalName,
    officeLabel: `${agency.city} (${agency.state})`,
    officeGstin: agency.gstin,
    officeAddress: (agency.registeredOfficeAddress?.trim() || [agency.address1, agency.city, agency.pincode].filter((x) => x && !x.trim().startsWith('[')).join(', ')),
    clientId: client.id,
    clientName: client.name,
    cycle,
    generatedAt: getTodayIso(),
    generatedBy,
    poNumber,
    gstType,
    gstRate: effGstRate,
    lines: [],
    fnfLines,
    billingSummary,
    totals: {
      headcount: fnfLines.length,
      earnedGross,
      employeeDeductions: totalDed,
      reimbursementPayout: totalReimb,
      netPay,
      employerStatutory: 0,
      insuranceCost: 0,
      employerCtc: earnedGross,
      setupFees: 0,
      agencyFees,
      taxableValue,
      gstAmount,
      invoiceTotal: taxableValue + gstAmount,
    },
    status: 'Draft',
    lockedByClientApproval: false,
  };
};

/** Exports any NetPay Sheet (Salary / Reimbursement / F&F) to CSV */
export const buildNetPaySheetCsv = (
  sheet: NetPayReviewSheet,
  includeInternalMargin = false
): { filename: string; content: string } => {
  const sType = sheet.sheetType ?? 'Salary';
  const safeInv = sheet.invoiceNo.replace(/\//g, '_');

  if (sType === 'Reimbursement' && sheet.reimbursementLines) {
    const header =
      'SheetType,Agency,Office,Cycle,InvoiceNo,ClaimId,EmpCode,AssociateName,Category,BillDate,ReceiptRef,BaseAmountINR,BillGST_INR,TotalPayoutINR,PayoutMode,Status,Notes';
    const rows = sheet.reimbursementLines.map((l) =>
      [
        'Reimbursement',
        escCsv(sheet.agencyName),
        escCsv(sheet.officeLabel),
        escCsv(sheet.cycle),
        escCsv(sheet.invoiceNo),
        l.claimId,
        l.empCode,
        escCsv(l.associateName),
        escCsv(l.category),
        l.billDate,
        escCsv(l.receiptRef),
        l.baseAmount,
        l.gstAmount,
        l.totalAmount,
        escCsv(l.payoutMode),
        l.status,
        escCsv(l.notes),
      ].join(',')
    );
    return { filename: `Apxio_Reimbursement_NetPay_${safeInv}.csv`, content: [header, ...rows].join('\n') };
  }

  if (sType === 'F&F' && sheet.fnfLines) {
    const header =
      'SheetType,Agency,Office,Cycle,InvoiceNo,FnfId,EmpCode,AssociateName,ExitReason,ExitMode,LWD,WorkedDays,EL_Days,Track1WagesINR,LeaveEncashINR,BonusINR,GratuityINR,ReimbINR,EPF_VPF_INR,PT_TDS_INR,NoticeRecINR,AdvAssetRecINR,NetFnfINR,NOC_Cleared,Status';
    const rows = sheet.fnfLines.map((l) =>
      [
        'F&F',
        escCsv(sheet.agencyName),
        escCsv(sheet.officeLabel),
        escCsv(sheet.cycle),
        escCsv(sheet.invoiceNo),
        l.fnfId,
        l.empCode,
        escCsv(l.fullName),
        escCsv(l.exitReason),
        escCsv(l.exitMode),
        l.lastWorkingDay,
        l.workedDays,
        l.unavailedLeaveDays,
        l.track1NetWages,
        l.leaveEncashment,
        l.bonus,
        l.gratuity,
        l.reimbursements,
        l.epfAndVpf,
        l.ptAndTds,
        l.noticeRecovery,
        l.advanceAndAssetRecovery,
        l.netPayable,
        l.nocCleared ? 'Yes' : 'No',
        l.status,
      ].join(',')
    );
    return { filename: `Apxio_FnF_NetPay_${safeInv}.csv`, content: [header, ...rows].join('\n') };
  }

  const headerCols = [
    'SheetType',
    'Agency',
    'Office',
    'InvoiceNo',
    'Cycle',
    'EmpCode',
    'AssociateName',
    'Role',
    'Department',
    'ClientCode',
    'UAN',
    'PFMemberID',
    'ESICNumber',
    'DOJ',
    'ContractEndDate',
    'Location',
    'State',
    'PONumber',
    'PayableDays',
    'BillableDays',
    'TotalDays',
    'EarnedGrossINR',
    'EPF_EE',
    'VPF_EE',
    'ESIC_EE',
    'PT',
    'LWF_EE',
    'TDS',
    'AdvanceOrOtherRec',
    'ReimbPayoutINR',
    'NetPayINR',
    'SalaryHold',
    'LWWProvisionINR',
    'LeaveEncashmentDays',
    'LeaveEncashmentINR',
    'EmployerStatutoryINR',
    'InsuranceINR',
    'SetupFeeINR',
    'TaxableBillINR',
  ];
  if (includeInternalMargin) {
    headerCols.push('AgencyFeeINR', 'GrossMarginPct');
  }

  const rows = sheet.lines.map((l) => {
    const cols: (string | number)[] = [
      'Salary',
      escCsv(sheet.agencyName),
      escCsv(sheet.officeLabel),
      escCsv(sheet.invoiceNo),
      escCsv(sheet.cycle),
      l.empCode,
      escCsv(l.fullName),
      escCsv(l.role),
      escCsv(l.department ?? ''),
      escCsv(l.clientCode ?? ''),
      escCsv(l.uanNumber ?? ''),
      escCsv(l.pfMemberId ?? ''),
      escCsv(l.esicNumber ?? ''),
      escCsv(l.joiningDate ?? ''),
      escCsv(l.contractEndDate ?? ''),
      escCsv(l.location),
      escCsv(l.state),
      escCsv(l.poNumber),
      l.payableDays,
      l.billableDays,
      l.totalDays,
      l.earnedGross,
      l.epfEmployee,
      l.vpfEmployee ?? 0,
      l.esicEmployee,
      l.professionalTax,
      l.lwfEmployee,
      l.tdsEstimated,
      l.otherRecoveries,
      l.reimbursementPayout,
      l.netPay,
      l.salaryHold ? 'HELD' : 'RELEASE',
      l.lwwProvision ?? 0,
      l.leaveEncashmentDays ?? 0,
      l.leaveEncashmentAmount ?? 0,
      l.employerStatutoryTotal,
      l.insuranceCost,
      l.setupFee,
      l.totalTaxable,
    ];
    if (includeInternalMargin) {
      cols.push(l.agencyFee, l.grossMarginPct);
    }
    return cols.join(',');
  });

  return {
    filename: `Apxio_Salary_NetPay_${safeInv}.csv`,
    content: [headerCols.join(','), ...rows].join('\n'),
  };
};

/** Builds a 2-sheet Excel (.xlsx) workbook structure for any Salary / Reimbursement / F&F NetPay Sheet */
export const buildNetPaySheetExcelSheets = (
  sheet: NetPayReviewSheet,
  includeInternalMargin = false
): MultiSheetInput[] => {
  const sType = sheet.sheetType ?? 'Salary';
  let lineSheet: MultiSheetInput;

  if (sType === 'Reimbursement' && sheet.reimbursementLines) {
    lineSheet = {
      name: 'NetPay_Line_Items',
      headers: [
        'SheetType',
        'InvoiceNo',
        'Cycle',
        'ClaimId',
        'EmpCode',
        'AssociateName',
        'Category',
        'BillDate',
        'ReceiptRef',
        'BaseAmountINR',
        'BillGST_INR',
        'TotalPayoutINR',
        'PayoutMode',
        'Status',
        'Notes',
      ],
      rows: sheet.reimbursementLines.map((l) => [
        'Reimbursement',
        sheet.invoiceNo,
        sheet.cycle,
        l.claimId,
        l.empCode,
        l.associateName,
        l.category,
        l.billDate,
        l.receiptRef,
        l.baseAmount,
        l.gstAmount,
        l.totalAmount,
        l.payoutMode,
        l.status,
        l.notes,
      ]),
    };
  } else if (sType === 'F&F' && sheet.fnfLines) {
    lineSheet = {
      name: 'NetPay_Line_Items',
      headers: [
        'SheetType',
        'InvoiceNo',
        'Cycle',
        'FnfId',
        'EmpCode',
        'AssociateName',
        'ExitReason',
        'ExitMode',
        'LWD',
        'WorkedDays',
        'EL_Days',
        'Track1WagesINR',
        'LeaveEncashINR',
        'BonusINR',
        'GratuityINR',
        'ReimbINR',
        'EPF_VPF_INR',
        'PT_TDS_INR',
        'NoticeRecINR',
        'AdvAssetRecINR',
        'NetFnfINR',
        'NOC_Cleared',
        'Status',
      ],
      rows: sheet.fnfLines.map((l) => [
        'F&F',
        sheet.invoiceNo,
        sheet.cycle,
        l.fnfId,
        l.empCode,
        l.fullName,
        l.exitReason,
        l.exitMode,
        l.lastWorkingDay,
        l.workedDays,
        l.unavailedLeaveDays,
        l.track1NetWages,
        l.leaveEncashment,
        l.bonus,
        l.gratuity,
        l.reimbursements,
        l.epfAndVpf,
        l.ptAndTds,
        l.noticeRecovery,
        l.advanceAndAssetRecovery,
        l.netPayable,
        l.nocCleared ? 'Yes' : 'No',
        l.status,
      ]),
    };
  } else {
    const headers = [
      'SheetType',
      'InvoiceNo',
      'Cycle',
      'EmpCode',
      'AssociateName',
      'Role',
      'Department',
      'UAN',
      'ESICNumber',
      'DOJ',
      'Location',
      'State',
      'PONumber',
      'PayableDays',
      'BillableDays',
      'TotalDays',
      'EarnedGrossINR',
      'EPF_EE',
      'VPF_EE',
      'ESIC_EE',
      'PT',
      'LWF_EE',
      'TDS',
      'AdvanceOrOtherRec',
      'ReimbPayoutINR',
      'NetPayINR',
      'SalaryHold',
      'EmployerStatutoryINR',
      'InsuranceINR',
      'SetupFeeINR',
      'TaxableBillINR',
      ...(includeInternalMargin ? ['AgencyFeeINR', 'GrossMarginPct'] : []),
    ];
    lineSheet = {
      name: 'NetPay_Line_Items',
      headers,
      rows: sheet.lines.map((l) => [
        'Salary',
        sheet.invoiceNo,
        sheet.cycle,
        l.empCode,
        l.fullName,
        l.role,
        l.department ?? '',
        l.uanNumber ?? '',
        l.esicNumber ?? '',
        l.joiningDate ?? '',
        l.location,
        l.state,
        l.poNumber,
        l.payableDays,
        l.billableDays,
        l.totalDays,
        l.earnedGross,
        l.epfEmployee,
        l.vpfEmployee,
        l.esicEmployee,
        l.professionalTax,
        l.lwfEmployee,
        l.tdsEstimated,
        l.otherRecoveries,
        l.reimbursementPayout,
        l.netPay,
        l.salaryHold ? 'Yes' : 'No',
        l.employerStatutoryTotal,
        l.insuranceCost,
        l.setupFee,
        l.totalTaxable,
        ...(includeInternalMargin ? [l.agencyFee, l.grossMarginPct] : []),
      ]),
    };
  }

  const visibleSummary = (sheet.billingSummary ?? []).filter(
    (r) => includeInternalMargin || !r.isInternalMargin
  );

  const summarySheet: MultiSheetInput = {
    name: 'Billing_Summary',
    headers: ['Section', 'Particulars', 'Detail / Formula', 'AmountINR'],
    rows: [
      ['Metadata', 'Agency', sheet.agencyName || AGENCY_PROFILE.legalName, ''],
      ['Metadata', 'Client', sheet.clientName, ''],
      ['Metadata', 'Invoice No', sheet.invoiceNo, ''],
      ['Metadata', 'Sheet Type', sType, ''],
      ['Metadata', 'Billing Cycle', sheet.cycle, ''],
      ['Metadata', 'GST Treatment', `${sheet.gstType} (${sheet.gstRate}%)`, ''],
      ['Metadata', 'Headcount / Rows', String(sheet.totals.headcount), ''],
      ...visibleSummary.map((b) => ['Billing Breakup', b.label, b.note || '', b.amount]),
      ['Totals', 'Total Earned Gross / Base', '', sheet.totals.earnedGross],
      ['Totals', 'Total Net Payout', '', sheet.totals.netPay],
      ['Totals', 'Taxable Invoice Value', '', sheet.totals.taxableValue],
      ['Totals', `GST (${sheet.gstType} @ ${sheet.gstRate}%)`, '', sheet.totals.gstAmount],
      ['Totals', 'Grand Invoice Total', '', sheet.totals.invoiceTotal],
    ],
  };

  return [lineSheet, summarySheet];
};

/** Returns raw binary `.xlsx` bytes for bundling NetPay Sheets inside Bulk ZIPs */
export const buildNetPaySheetXlsxBytes = (
  sheet: NetPayReviewSheet,
  includeInternalMargin = false
): Uint8Array => buildMultiSheetXlsxBytes(buildNetPaySheetExcelSheets(sheet, includeInternalMargin));

/** Triggers direct browser download of a NetPay Sheet Excel (`.xlsx`) workbook */
export const downloadNetPaySheetXlsx = (
  sheet: NetPayReviewSheet,
  includeInternalMargin = false
): string => {
  const filename = buildNetPayFilename({
    invoiceNo: sheet.invoiceNo,
    category: sheet.sheetType,
    billingMonth: sheet.cycle,
    ext: 'xlsx',
  });
  downloadMultiSheetXlsx(filename, buildNetPaySheetExcelSheets(sheet, includeInternalMargin));
  return filename;
};

/** Generates crisp A4 landscape Official PDF HTML for Salary / Reimbursement / F&F NetPay Sheets */
export const buildNetPaySheetPrintHtml = (
  sheet: NetPayReviewSheet,
  agency: AgencyProfile,
  includeInternalMargin = false
): string => {
  const sType = sheet.sheetType ?? 'Salary';
  const fmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';

  let tableHtml = '';
  if (sType === 'Reimbursement' && sheet.reimbursementLines) {
    const totalBaseAmt = sheet.totals.earnedGross;
    const totalBillGstAmt = Math.max(0, sheet.totals.reimbursementPayout - totalBaseAmt);
    tableHtml = `<table>
      <thead><tr><th>Claim ID</th><th>Associate</th><th>Category</th><th>Bill Date / Ref</th><th class="num">Base</th><th class="num">Bill GST</th><th class="num">Total Payout</th><th>Mode / Status</th></tr></thead>
      <tbody>
        ${sheet.reimbursementLines
          .map(
            (l) => `<tr>
              <td class="num" style="text-align:left">${esc(l.claimId)}</td>
              <td><strong>${esc(l.associateName)}</strong><br/><span style="color:#64748b;font-size:9px">${esc(l.empCode)}</span></td>
              <td>${esc(l.category)}</td>
              <td>${esc(l.billDate)} • ${esc(l.receiptRef)}</td>
              <td class="num">${fmt(l.baseAmount)}</td>
              <td class="num">${fmt(l.gstAmount)}</td>
              <td class="num"><strong>${fmt(l.totalAmount)}</strong></td>
              <td>${esc(l.payoutMode)} (${esc(l.status)})</td>
            </tr>`
          )
          .join('')}
        <tr class="tot"><td colspan="4">TOTAL (${sheet.reimbursementLines.length} Claims)</td><td class="num">${fmt(totalBaseAmt)}</td><td class="num">${fmt(totalBillGstAmt)}</td><td class="num">${fmt(sheet.totals.reimbursementPayout)}</td><td></td></tr>
      </tbody>
    </table>`;
  } else if (sType === 'F&F' && sheet.fnfLines) {
    tableHtml = `<table>
      <thead><tr><th>Associate &amp; Exit</th><th>LWD / Days</th><th class="num">Track-1 Wages</th><th class="num">EL / Bonus / Grat</th><th class="num">Reimb</th><th class="num">Stat. &amp; Rec.</th><th class="num">Net F&amp;F</th><th>NOC / Status</th></tr></thead>
      <tbody>
        ${sheet.fnfLines
          .map(
            (l) => `<tr>
              <td><strong>${esc(l.fullName)}</strong> (${esc(l.empCode)})<br/><span style="color:#64748b;font-size:9px">${esc(l.exitReason)} • ${esc(l.exitMode)}</span></td>
              <td>${esc(l.lastWorkingDay)}<br/><span style="color:#64748b;font-size:9px">${l.workedDays}d / ${l.unavailedLeaveDays}d EL</span></td>
              <td class="num">${fmt(l.track1NetWages)}</td>
              <td class="num">${fmt(l.leaveEncashment + l.bonus + l.gratuity)}</td>
              <td class="num">${fmt(l.reimbursements)}</td>
              <td class="num">-${fmt(l.epfAndVpf + l.ptAndTds + l.noticeRecovery + l.advanceAndAssetRecovery)}</td>
              <td class="num"><strong>${fmt(l.netPayable)}</strong></td>
              <td>${l.nocCleared ? '6/6 OK' : 'Pending'} • ${esc(l.status)}</td>
            </tr>`
          )
          .join('')}
        <tr class="tot"><td colspan="6">TOTAL (${sheet.fnfLines.length} Exits)</td><td class="num">${fmt(sheet.totals.netPay)}</td><td></td></tr>
      </tbody>
    </table>`;
  } else {
    const bodyRows = sheet.lines
      .map(
        (l) => `<tr>
          <td>${esc(l.empCode)}</td>
          <td><strong>${esc(l.fullName)}</strong><br/><span style="color:#64748b;font-size:9px">${esc(l.location)} (${esc(l.poNumber || '—')})</span></td>
          <td style="text-align:center">${l.payableDays}/${l.billableDays}</td>
          <td class="num">${fmt(l.earnedGross)}</td>
          <td class="num">${fmt(l.employeeStatutoryTotal + l.otherRecoveries)}${(l.vpfEmployee ?? 0) > 0 ? `<br/><span style="font-size:8px;color:#4f46e5">Incl VPF ${fmt(l.vpfEmployee ?? 0)}</span>` : ''}</td>
          <td class="num">${fmt(l.reimbursementPayout)}</td>
          <td class="num"><strong>${fmt(l.netPay)}</strong>${l.salaryHold ? ' <span style="color:#e11d48;font-size:9px">(HELD)</span>' : ''}</td>
          <td class="num">${fmt(l.employerStatutoryTotal + l.insuranceCost)}</td>
          <td class="num">${fmt(l.setupFee)}</td>
          <td class="num"><strong>${fmt(l.totalTaxable)}</strong></td>
          ${includeInternalMargin ? `<td class="num">${fmt(l.agencyFee)} (${l.grossMarginPct}%)</td>` : ''}
        </tr>`
      )
      .join('');
    tableHtml = `<table>
      <thead>
        <tr>
          <th>ID</th><th>Associate &amp; Site / PO</th><th style="text-align:center">Pay/Bill</th>
          <th class="num">Earned Gross</th><th class="num">EE Ded.</th><th class="num">Reimb.</th>
          <th class="num">Net Pay</th><th class="num">ER Stat + Ins</th><th class="num">Setup Fee</th>
          <th class="num">Total Taxable</th>
          ${includeInternalMargin ? '<th class="num">Fee / Margin</th>' : ''}
        </tr>
      </thead>
      <tbody>${bodyRows}
        <tr class="tot">
          <td colspan="3">TOTAL (${sheet.totals.headcount} Associates)</td>
          <td class="num">${fmt(sheet.totals.earnedGross)}</td>
          <td class="num">${fmt(sheet.totals.employeeDeductions)}</td>
          <td class="num">${fmt(sheet.totals.reimbursementPayout)}</td>
          <td class="num">${fmt(sheet.totals.netPay)}</td>
          <td class="num">${fmt(sheet.totals.employerStatutory + sheet.totals.insuranceCost)}</td>
          <td class="num">${fmt(sheet.totals.setupFees)}</td>
          <td class="num">${fmt(sheet.totals.taxableValue)}</td>
          ${includeInternalMargin ? `<td class="num">${fmt(sheet.totals.agencyFees)}</td>` : ''}
        </tr>
      </tbody>
    </table>`;
  }

  const summaryRows = (sheet.billingSummary ?? [])
    .filter((r) => includeInternalMargin || !r.isInternalMargin)
    .map(
      (r) => `<tr class="${r.isTotal ? 'tot' : ''}">
        <td>${esc(r.label)}${r.note ? ` <span style="color:#64748b;font-size:9px">— ${esc(r.note)}</span>` : ''}</td>
        <td class="num">${fmt(r.amount)}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html><html><head><title>${esc(sType)} NetPay Sheet — ${esc(sheet.invoiceNo)}</title>
    <style>
      @page{size:A4 landscape;margin:11mm}
      body{font-family:Inter,system-ui,sans-serif;color:#0f172a;margin:0;padding:12px;font-size:10.5px}
      .ribbon{height:5px;background:linear-gradient(90deg,#4f46e5,#10b981);margin-bottom:10px}
      .hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #4f46e5;padding-bottom:10px;margin-bottom:12px}
      .tag{display:inline-block;padding:2px 8px;border-radius:4px;font-size:10px;font-weight:800;background:#4f46e5;color:#fff;margin-right:6px;text-transform:uppercase}
      .badge{display:inline-block;padding:3px 10px;border-radius:999px;font-size:10px;font-weight:700;background:${
        sheet.status === 'Client Approved' ? '#d1fae5;color:#065f46' : '#fef3c7;color:#92400e'
      }}
      table{width:100%;border-collapse:collapse;margin-top:8px}
      th,td{border:1px solid #cbd5e1;padding:5.5px 7px;text-align:left}
      th{background:#f1f5f9;font-size:9.5px;text-transform:uppercase;color:#334155}
      .num{text-align:right;font-family:ui-monospace,monospace}
      .tot td{background:#eef2ff;font-weight:800}
      .sum-box{max-width:480px;margin:12px 0 0 auto}
      .ftr{margin-top:16px;font-size:9.5px;color:#64748b;display:flex;justify-content:space-between;border-top:1px solid #e2e8f0;padding-top:8px}
      .pbar{display:flex;justify-content:flex-end;gap:8px;margin-bottom:10px} .pbtn{background:#4f46e5;color:#fff;border:0;border-radius:6px;padding:6px 14px;font-weight:700;font-size:11px;cursor:pointer} @media print{.pbar{display:none!important}}
    </style></head><body><div class="pbar"><button type="button" class="pbtn" onclick="window.print()">Print / Save PDF</button><button type="button" class="pbtn" style="background:#334155" onclick="window.close()">Close</button></div>
    <div class="ribbon"></div>
    <div class="hdr">
      <div style="display:flex;align-items:center;gap:12px">
        <img src="${origin}/brand/apxio-logo-primary.svg" alt="Apxio" style="height:36px"/>
        <div>
          <div style="font-size:15px;font-weight:900;color:#1e1b4b">${esc(sheet.agencyName || agency.legalName)}</div>
          <div style="font-size:11px;margin-top:2px"><span class="tag">${esc(sType)} NetPay Sheet</span> <strong>${esc(sheet.cycle)}</strong> • Ref: <strong>${esc(sheet.invoiceNo)}</strong></div>
          <div style="font-size:10.5px;color:#475569;margin-top:2px">Client: <strong>${esc(sheet.clientName)}</strong>${sheet.poNumber ? ` • PO: <strong>${esc(sheet.poNumber)}</strong>` : ''} • Office: ${esc(sheet.officeLabel || `${agency.city} (${agency.state})`)}</div>
        </div>
      </div>
      <div style="text-align:right">
        <span class="badge">${esc(sheet.status)}</span>
        <div style="font-size:9.5px;color:#64748b;margin-top:4px">Generated: ${esc(sheet.generatedAt)}</div>
        ${sheet.approvedBy ? `<div style="font-size:9.5px;color:#065f46">Approved By: ${esc(sheet.approvedBy)} (${esc(sheet.approvedOn)})</div>` : ''}
      </div>
    </div>
    ${tableHtml}
    ${summaryRows ? `<div class="sum-box"><div style="font-weight:800;font-size:10.5px;color:#312e81;margin-bottom:3px">CLIENT BILLING SUMMARY (${esc(sType.toUpperCase())} — ${esc(sheet.cycle)})</div><table><tbody>${summaryRows}</tbody></table></div>` : ''}
    <div class="ftr">
      <span>${esc(sheet.officeAddress || [agency.address1, agency.city, agency.pincode].filter((x) => x && !x.trim().startsWith('[')).join(', '))} • GSTIN: ${esc(sheet.officeGstin || agency.gstin)}${agency.cin && !agency.cin.startsWith('[') ? ` • CIN: ${esc(agency.cin)}` : ''}${agency.ptRegNumber ? ` • PT: ${esc(agency.ptRegNumber)}` : ''}${agency.lwfNumber ? ` • LWF: ${esc(agency.lwfNumber)}` : ''}${agency.wwfNumber ? ` • WWF: ${esc(agency.wwfNumber)}` : ''}</span>
      <span>Signatory: ${esc(agency.signatoryName)} (${esc(agency.hrEmail)})</span>
    </div>
    </body></html>`;
};
