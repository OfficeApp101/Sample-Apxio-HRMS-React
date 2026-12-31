// ============================================================================
// Apxio HRMS — Enterprise Client Billing, Double-Bill Guard, PO Burn & Exporters
// Covers:
//   • Proforma -> Client Approved -> Final IRN + 24-Hour NIC Cancellation Lock
//   • Double-Billing Guard (Payroll Cycle+PO, Reimbursements & F&F Stamping)
//   • PO-Wise / Site-Wise Split + One-Time Onboarding & Transfer Setup Fees
//   • Auto PO Burn (`poUtilized`) Sync on Final Invoices & Credit/Debit Notes
//   • Associate-Wise Billing Backup Annexure (.csv)
//   • Tally Prime & Zoho Books Accounting Voucher Export (.csv)
// ============================================================================

import type {
  AgencyProfile,
  Associate,
  ClientAccount,
  ClientInvoice,
  IndianState,
  CreditDebitNote,
  FnfRecord,
  InvoiceCategory,
  InvoiceWorkflowStage,
  PayrollRow,
  ReimbursementClaim,
} from '../types/hrms.types';
import { getCycleMeta, getTodayIso } from '../config/statutory.config';
import { getCycleDates, normalizeAttendanceStartDay } from './attendanceAndLeave.engine';
import { calcFnf } from './fnf.engine';

export const IRN_CANCEL_WINDOW_HOURS = 24;

export interface InvoiceFinancials {
  linkedNotes: CreditDebitNote[];
  cnTotal: number;
  dnTotal: number;
  /** Cumulative pre-GST taxable value of Credit Notes raised on this invoice */
  cnTaxableTotal: number;
  /** Cumulative pre-GST taxable value of Debit Notes raised on this invoice */
  dnTaxableTotal: number;
  /** Remaining pre-GST taxable value eligible for future Credit Notes (partial CNs allowed until ₹0) */
  eligibleCnTaxable: number;
  netReceivable: number;
  cashReceived: number;
  tdsTotal: number;
  totalSettled: number;
  outstanding: number;
  paidPct: number;
  status: 'Paid' | 'Partial' | 'Unpaid' | 'Overdue' | 'Proforma' | 'Cancelled';
  workflowStage: InvoiceWorkflowStage;
  irnLocked24h: boolean;
}

export interface ReceivablesAgingSummary {
  d0_30: number;
  d31_60: number;
  d61_plus: number;
  totalOutstanding: number;
  avgDso: number;
}

export interface AutoBillingOptions {
  poNumber?: string;
  locationLabel?: string;
  includeSetupFees?: boolean;
  billingMonth?: string;
  reimbursementServiceFeePercentOverride?: number;
  /** Existing invoices used to ensure a new joiner's 1-time setup fee is billed only on their 1st payroll */
  existingInvoices?: ClientInvoice[];
}

export interface ResolvedClientBillingMeta {
  billingModel: 'Centralized HQ' | 'Site-Wise Billing';
  billingState: IndianState;
  billingGstin: string;
  isSezLut: boolean;
  gstType: 'CGST+SGST' | 'IGST' | 'SEZ-LUT (0%)';
  gstRate: number;
  statePrefixInput: string;
}

/**
 * Single source of truth for GST Place of Supply (IGST Sec 12(2)) across Payroll,
 * Reimbursement & F&F invoices:
 * - `Centralized HQ` (default): bills all deployment states to Client HQ GSTIN & State.
 * - `Site-Wise Billing`: bills to the matched deployment site's `billingState || state` & `billingGstin || client.gstin`.
 */
export const resolveClientBillingMeta = (
  client: ClientAccount,
  agencyOffice: Pick<AgencyProfile, 'state'>,
  locationLabel?: string,
  poNumber?: string
): ResolvedClientBillingMeta => {
  const billingModel = client.billingModel ?? 'Centralized HQ';
  const locTrim = (locationLabel ?? '').trim();
  const poTrim = (poNumber ?? '').trim();
  const matchedLoc = locTrim
    ? client.workLocations.find((l) => l.label === locTrim)
    : poTrim
    ? client.workLocations.find((l) => l.pos.some((p) => p.poNumber === poTrim))
    : undefined;

  const isSezLut = matchedLoc
    ? Boolean(matchedLoc.isSezLut)
    : client.workLocations.length > 0 && client.workLocations.every((l) => Boolean(l.isSezLut));

  const billingState: IndianState =
    billingModel === 'Site-Wise Billing' && matchedLoc
      ? matchedLoc.billingState || matchedLoc.state || client.state
      : client.state;

  const billingGstin =
    billingModel === 'Site-Wise Billing' && matchedLoc?.billingGstin?.trim()
      ? matchedLoc.billingGstin.trim().toUpperCase()
      : client.gstin;

  const gstType: 'CGST+SGST' | 'IGST' | 'SEZ-LUT (0%)' = isSezLut
    ? 'SEZ-LUT (0%)'
    : billingState === agencyOffice.state
    ? 'CGST+SGST'
    : 'IGST';

  return {
    billingModel,
    billingState,
    billingGstin,
    isSezLut,
    gstType,
    gstRate: isSezLut ? 0 : 18,
    statePrefixInput: billingState || billingGstin,
  };
};

export interface AutoBillingResult {
  baseValue: number;
  serviceFeeAmount: number;
  taxable: number;
  summary: string;
  sourceIds: string[];
  matchedCount: number;
  setupFeeTotal: number;
  setupFeeCount: number;
  skippedAlreadyBilledCount: number;
  isSezLut: boolean;
}

/**
 * Computes F&F Agency Service Fee using the exact same Payroll rate card rules
 * (Sourcing vs. Transfer; Fixed Fee / Associate vs. % Markup).
 */
export const computeFnfServiceFeeForClient = (
  client: ClientAccount,
  fnfPrincipalEarnings: number,
  engagementType: Associate['engagementType'] = 'Sourcing'
): number => {
  if (fnfPrincipalEarnings <= 0) return 0;
  const isTransfer = engagementType === 'Transfer';
  if (client.serviceFeeType === 'Fixed Fee / Associate') {
    const fixed = isTransfer ? client.transferServiceFeeFixed : client.serviceFeeFixed;
    return Math.max(0, Math.round(Number(fixed) || 0));
  }
  const pct = isTransfer ? client.transferMarkupPercent : client.markupPercent;
  return Math.max(0, Math.round((fnfPrincipalEarnings * (Number(pct) || 0)) / 100));
};

export interface PoBurnUpdateResult {
  nextClients: ClientAccount[];
  updated: boolean;
  matchedPoNumber?: string;
  newUtilized: number;
  budget: number;
  newBurnPct: number;
  burnAlertTriggered: boolean;
}

/** Resolves workflow stage safely for both legacy and new invoices */
export const getInvoiceWorkflowStage = (inv: ClientInvoice): InvoiceWorkflowStage => {
  if (inv.workflowStage) return inv.workflowStage;
  if (inv.irnStatus === 'IRN Generated' || inv.payments.length > 0) return 'Final IRN';
  return 'Proforma';
};

/** Enforces NIC 24-hour IRN cancellation window once a Final IRN is issued */
export const isIrnCancellationLocked = (
  inv: ClientInvoice,
  nowMs = Date.now()
): boolean => {
  const stage = getInvoiceWorkflowStage(inv);
  if (stage !== 'Final IRN') return false;
  if (inv.irnIssuedAt) {
    const issuedMs = new Date(inv.irnIssuedAt).getTime();
    if (!Number.isNaN(issuedMs)) {
      return nowMs - issuedMs > IRN_CANCEL_WINDOW_HOURS * 3_600_000;
    }
  }
  // Legacy finalized invoices dated before today are automatically locked (>24h)
  return inv.issueDate < getTodayIso();
};

export const getInvoiceFinancials = (
  inv: ClientInvoice,
  notes: CreditDebitNote[],
  referenceDateIso = getTodayIso()
): InvoiceFinancials => {
  const workflowStage = getInvoiceWorkflowStage(inv);
  const irnLocked24h = isIrnCancellationLocked(inv);
  const linkedNotes = notes.filter((n) => n.invoiceId === inv.id);
  const cnNotes = linkedNotes.filter((n) => n.type === 'CN');
  const dnNotes = linkedNotes.filter((n) => n.type === 'DN');
  const cnTotal = cnNotes.reduce((s, n) => s + n.totalAmount, 0);
  const dnTotal = dnNotes.reduce((s, n) => s + n.totalAmount, 0);
  const cnTaxableTotal = cnNotes.reduce((s, n) => s + n.taxableAmount, 0);
  const dnTaxableTotal = dnNotes.reduce((s, n) => s + n.taxableAmount, 0);
  const eligibleCnTaxable = Math.max(0, inv.taxableValue + dnTaxableTotal - cnTaxableTotal);

  if (workflowStage === 'Cancelled') {
    return {
      linkedNotes,
      cnTotal,
      dnTotal,
      cnTaxableTotal,
      dnTaxableTotal,
      eligibleCnTaxable: 0,
      netReceivable: 0,
      cashReceived: 0,
      tdsTotal: 0,
      totalSettled: 0,
      outstanding: 0,
      paidPct: 0,
      status: 'Cancelled',
      workflowStage,
      irnLocked24h,
    };
  }

  const netReceivable = Math.max(0, inv.totalAmount - cnTotal + dnTotal);
  const cashReceived = inv.payments.reduce((s, p) => s + p.amount, 0);
  const tdsTotal = inv.payments.reduce((s, p) => s + p.tdsDeducted, 0);
  const totalSettled = cashReceived + tdsTotal;
  const outstanding = Math.max(0, netReceivable - totalSettled);
  const paidPct =
    netReceivable > 0 ? Math.min(100, Math.round((totalSettled / netReceivable) * 100)) : 100;
  const isPastDue = inv.dueDate < referenceDateIso;

  const status: InvoiceFinancials['status'] =
    workflowStage === 'Proforma' || workflowStage === 'Client Approved'
      ? 'Proforma'
      : outstanding === 0
      ? 'Paid'
      : totalSettled > 0
      ? 'Partial'
      : isPastDue
      ? 'Overdue'
      : 'Unpaid';

  return {
    linkedNotes,
    cnTotal,
    dnTotal,
    cnTaxableTotal,
    dnTaxableTotal,
    eligibleCnTaxable,
    netReceivable,
    cashReceived,
    tdsTotal,
    totalSettled,
    outstanding,
    paidPct,
    status,
    workflowStage,
    irnLocked24h,
  };
};

/** Validates whether a proposed Credit Note (pre-GST taxable amount) fits within the invoice's remaining eligible balance */
export const checkCreditNoteEligibility = (
  inv: ClientInvoice,
  notes: CreditDebitNote[],
  proposedTaxable: number
): { allowed: boolean; eligibleTaxable: number; cnTaxableSoFar: number; dnTaxableSoFar: number; reason?: string } => {
  const fin = getInvoiceFinancials(inv, notes);
  if (fin.workflowStage !== 'Final IRN') {
    return {
      allowed: false,
      eligibleTaxable: 0,
      cnTaxableSoFar: fin.cnTaxableTotal,
      dnTaxableSoFar: fin.dnTaxableTotal,
      reason: 'Credit Notes can only be raised against Final IRN Tax Invoices.',
    };
  }
  const cleanAmt = Math.max(0, Math.round(proposedTaxable));
  if (fin.eligibleCnTaxable <= 0) {
    return {
      allowed: false,
      eligibleTaxable: 0,
      cnTaxableSoFar: fin.cnTaxableTotal,
      dnTaxableSoFar: fin.dnTaxableTotal,
      reason: '100% of this invoice (including Debit Notes) has already been credited.',
    };
  }
  if (cleanAmt > fin.eligibleCnTaxable) {
    return {
      allowed: false,
      eligibleTaxable: fin.eligibleCnTaxable,
      cnTaxableSoFar: fin.cnTaxableTotal,
      dnTaxableSoFar: fin.dnTaxableTotal,
      reason: `CN taxable amount exceeds remaining eligible balance (₹${fin.eligibleCnTaxable.toLocaleString('en-IN')}).`,
    };
  }
  return {
    allowed: true,
    eligibleTaxable: fin.eligibleCnTaxable,
    cnTaxableSoFar: fin.cnTaxableTotal,
    dnTaxableSoFar: fin.dnTaxableTotal,
  };
};

/** Checks whether a non-cancelled Payroll invoice already exists for the same Client + Month + PO */
export const checkDuplicatePayrollInvoice = (
  invoices: ClientInvoice[],
  clientId: string,
  billingMonth: string,
  poNumber?: string
): ClientInvoice | null => {
  const normMonth = billingMonth.trim().toLowerCase();
  const normPo = (poNumber ?? '').trim().toLowerCase();
  return (
    invoices.find((inv) => {
      if (inv.clientId !== clientId || inv.category !== 'Payroll') return false;
      if (getInvoiceWorkflowStage(inv) === 'Cancelled') return false;
      if (inv.billingMonth.trim().toLowerCase() !== normMonth) return false;
      const existingPo = (inv.poNumber ?? '').trim().toLowerCase();
      // Conflict if either invoice covers ALL POs or both match the exact same PO
      return !normPo || !existingPo || existingPo === normPo;
    }) ?? null
  );
};

/**
 * Computes auto-billing amount with Double-Billing Guard (excludes already-billed Reimbursements & F&F),
 * optional PO/Site filtering, SEZ/LUT detection, and optional One-Time Setup Fees for new cycle joinees.
 */
export const computeAutoBillingAmount = (
  clientId: string,
  category: InvoiceCategory,
  clients: ClientAccount[],
  associates: Associate[],
  payrollRows: PayrollRow[],
  claims: ReimbursementClaim[],
  fnfs: FnfRecord[],
  options?: AutoBillingOptions
): AutoBillingResult => {
  const cli = clients.find((c) => c.id === clientId);
  if (!cli) {
    return {
      baseValue: 0,
      serviceFeeAmount: 0,
      taxable: 0,
      summary: '',
      sourceIds: [],
      matchedCount: 0,
      setupFeeTotal: 0,
      setupFeeCount: 0,
      skippedAlreadyBilledCount: 0,
      isSezLut: false,
    };
  }

  const filterPo = (options?.poNumber ?? '').trim();
  const filterLoc = (options?.locationLabel ?? '').trim();
  const matchedLocObj = filterLoc
    ? cli.workLocations.find((l) => l.label === filterLoc)
    : filterPo
    ? cli.workLocations.find((l) => l.pos.some((p) => p.poNumber === filterPo))
    : undefined;
  const isSezLut = matchedLocObj
    ? Boolean(matchedLocObj.isSezLut)
    : cli.workLocations.length > 0 && cli.workLocations.every((l) => Boolean(l.isSezLut));

  const ascById = new Map(associates.map((a) => [a.id, a]));

  if (category === 'Payroll') {
    const cliRows = payrollRows.filter((r) => {
      const asc = ascById.get(r.associateId);
      if (!asc || asc.clientId !== clientId) return false;
      if (filterLoc && asc.location !== filterLoc) return false;
      if (filterPo && asc.poNumber !== filterPo) return false;
      return true;
    });

    const manpowerTaxable = cliRows.reduce((s, r) => s + r.billAmount, 0);
    const payrollBaseCtc = cliRows.reduce((s, r) => s + r.totalEmployerCTC, 0);
    const payrollServiceFee = Math.max(0, manpowerTaxable - payrollBaseCtc);

    // Default One-Time Onboarding (Sourcing) & Transfer Setup Fees on each new joiner's 1st payroll
    // Uses client's actual attendance cut-off window (e.g. 21st–20th or 1st–31st) and prevents repeat setup billing.
    let setupFeeTotal = 0;
    let setupFeeCount = 0;
    const includeSetup = options?.includeSetupFees !== false;
    if (includeSetup && options?.billingMonth) {
      const meta = getCycleMeta(options.billingMonth);
      const cycDates = getCycleDates(
        options.billingMonth,
        normalizeAttendanceStartDay(cli.attendanceCycleStartDay)
      );
      const winStart = cycDates[0] ?? meta.firstDayIso;
      const winEnd = cycDates[cycDates.length - 1] ?? meta.lastDayIso;

      const priorBilledAscIds = new Set<string>();
      (options.existingInvoices ?? []).forEach((inv) => {
        if (
          inv.clientId === clientId &&
          inv.category === 'Payroll' &&
          inv.billingMonth !== options.billingMonth &&
          getInvoiceWorkflowStage(inv) !== 'Cancelled'
        ) {
          (inv.sourceIds ?? []).forEach((id) => priorBilledAscIds.add(id));
        }
      });

      cliRows.forEach((r) => {
        const asc = ascById.get(r.associateId);
        if (!asc) return;
        const inFirstCycleWindow = asc.joiningDate >= winStart && asc.joiningDate <= winEnd;
        if (inFirstCycleWindow && !priorBilledAscIds.has(asc.id)) {
          const fee =
            asc.engagementType === 'Transfer'
              ? Math.max(0, cli.transferSetupFee ?? 0)
              : Math.max(0, cli.onboardingFee ?? 0);
          if (fee > 0) {
            setupFeeTotal += fee;
            setupFeeCount += 1;
          }
        }
      });
    }

    const scopeSuffix = filterPo
      ? ` • PO ${filterPo}`
      : filterLoc
      ? ` • ${filterLoc}`
      : '';
    const setupSuffix =
      setupFeeTotal > 0 ? ` + ${setupFeeCount} Setup Fee(s)` : '';

    return {
      baseValue: payrollBaseCtc,
      serviceFeeAmount: payrollServiceFee,
      taxable: manpowerTaxable + setupFeeTotal,
      summary: `Monthly Manpower Supply (${cliRows.length} Associates${scopeSuffix}${setupSuffix})`,
      sourceIds: cliRows.map((r) => r.associateId),
      matchedCount: cliRows.length,
      setupFeeTotal,
      setupFeeCount,
      skippedAlreadyBilledCount: 0,
      isSezLut,
    };
  }

  if (category === 'Reimbursement') {
    const allEligible = claims.filter((c) => {
      if (c.clientName !== cli.name || !c.billableToClient || c.status === 'Rejected') return false;
      const asc = ascById.get(c.associateId);
      if (filterLoc && asc && asc.location !== filterLoc) return false;
      if (filterPo && asc && asc.poNumber !== filterPo) return false;
      return true;
    });
    const unbilled = allEligible.filter((c) => !c.billedInvoiceNo);
    const skippedAlreadyBilledCount = allEligible.length - unbilled.length;
    const baseValue = unbilled.reduce((s, c) => s + c.amount, 0);
    const feePct = Math.max(
      0,
      Number(options?.reimbursementServiceFeePercentOverride ?? cli.reimbursementServiceFeePercent) || 0
    );
    const serviceFeeAmount = feePct > 0 ? Math.round((baseValue * feePct) / 100) : 0;
    const taxable = baseValue + serviceFeeAmount;

    return {
      baseValue,
      serviceFeeAmount,
      taxable,
      summary: `Client-Billable Expense Pass-Through (${unbilled.length} Unbilled Claims${
        serviceFeeAmount > 0 ? ` + ${feePct}% Service Fee` : ''
      }${filterPo ? ` • PO ${filterPo}` : ''})`,
      sourceIds: unbilled.map((c) => c.id),
      matchedCount: unbilled.length,
      setupFeeTotal: 0,
      setupFeeCount: 0,
      skippedAlreadyBilledCount,
      isSezLut,
    };
  }

  // F&F Billing Stream (with Double-Billing Guard)
  const allFnfs = fnfs.filter((f) => {
    if (f.clientName !== cli.name) return false;
    const asc = ascById.get(f.associateId);
    if (filterLoc && asc && asc.location !== filterLoc) return false;
    if (filterPo && asc && asc.poNumber !== filterPo) return false;
    return true;
  });
  const unbilledFnfs = allFnfs.filter((f) => !f.billedInvoiceNo);
  const skippedAlreadyBilledCount = allFnfs.length - unbilledFnfs.length;
  let baseValue = 0;
  let serviceFeeAmount = 0;
  unbilledFnfs.forEach((f) => {
    const principal = Math.max(0, calcFnf(f, associates).earnings);
    const asc = ascById.get(f.associateId);
    baseValue += principal;
    serviceFeeAmount += computeFnfServiceFeeForClient(cli, principal, asc?.engagementType ?? 'Sourcing');
  });
  const taxable = baseValue + serviceFeeAmount;

  return {
    baseValue,
    serviceFeeAmount,
    taxable,
    summary: `F&F Terminal Settlement Billing (${unbilledFnfs.length} Unbilled Exits${
      serviceFeeAmount > 0 ? ' + Agency Service Fee' : ''
    }${filterPo ? ` • PO ${filterPo}` : ''})`,
    sourceIds: unbilledFnfs.map((f) => f.id),
    matchedCount: unbilledFnfs.length,
    setupFeeTotal: 0,
    setupFeeCount: 0,
    skippedAlreadyBilledCount,
    isSezLut,
  };
};

/** Pure Receivables Aging & DSO Calculator (excludes Cancelled & Proforma drafts) */
export const computeReceivablesAging = (
  invoices: ClientInvoice[],
  notes: CreditDebitNote[],
  referenceDateIso = getTodayIso()
): ReceivablesAgingSummary => {
  const todayMs = new Date(`${referenceDateIso}T00:00:00`).getTime();
  let d0_30 = 0;
  let d31_60 = 0;
  let d61_plus = 0;
  let totalOutstanding = 0;
  let totalAgeWeighted = 0;

  invoices.forEach((inv) => {
    const stage = getInvoiceWorkflowStage(inv);
    if (stage !== 'Final IRN') return;
    const fin = getInvoiceFinancials(inv, notes, referenceDateIso);
    if (fin.outstanding <= 0) return;
    const ageDays = Math.max(
      0,
      Math.round((todayMs - new Date(`${inv.issueDate}T00:00:00`).getTime()) / 86_400_000)
    );
    if (ageDays <= 30) d0_30 += fin.outstanding;
    else if (ageDays <= 60) d31_60 += fin.outstanding;
    else d61_plus += fin.outstanding;

    totalOutstanding += fin.outstanding;
    totalAgeWeighted += ageDays * fin.outstanding;
  });

  return {
    d0_30,
    d31_60,
    d61_plus,
    totalOutstanding,
    avgDso: totalOutstanding > 0 ? Math.round(totalAgeWeighted / totalOutstanding) : 0,
  };
};

/**
 * Pure PO Burn Sync Helper:
 * Increments (+delta) or decrements (-delta) `poUtilized` on the matched Client PO.
 * Flags `burnAlertTriggered` when utilization hits >= 90% so Finance/Admin gets an auto 🚩 Flag.
 */
export const applyPoBurnDelta = (
  clients: ClientAccount[],
  clientId: string,
  poNumber: string | undefined,
  deltaAmount: number
): PoBurnUpdateResult => {
  const cleanDelta = Math.round(deltaAmount);
  if (cleanDelta === 0) {
    return {
      nextClients: clients,
      updated: false,
      newUtilized: 0,
      budget: 0,
      newBurnPct: 0,
      burnAlertTriggered: false,
    };
  }

  const targetCli = clients.find((c) => c.id === clientId);
  if (!targetCli) {
    return {
      nextClients: clients,
      updated: false,
      newUtilized: 0,
      budget: 0,
      newBurnPct: 0,
      burnAlertTriggered: false,
    };
  }

  // If poNumber isn't explicitly passed, fall back to the client's first PO only if they have exactly 1 PO
  const allPos = targetCli.workLocations.flatMap((l) => l.pos);
  const resolvedPoNo =
    (poNumber ?? '').trim() || (allPos.length === 1 ? allPos[0].poNumber : '');

  if (!resolvedPoNo) {
    return {
      nextClients: clients,
      updated: false,
      newUtilized: 0,
      budget: 0,
      newBurnPct: 0,
      burnAlertTriggered: false,
    };
  }

  let updated = false;
  let newUtilized = 0;
  let budget = 0;
  let newBurnPct = 0;

  const nextClients = clients.map((cli) => {
    if (cli.id !== clientId) return cli;
    return {
      ...cli,
      workLocations: cli.workLocations.map((loc) => ({
        ...loc,
        pos: loc.pos.map((po) => {
          if (po.poNumber !== resolvedPoNo) return po;
          updated = true;
          newUtilized = Math.max(0, po.poUtilized + cleanDelta);
          budget = po.poBudget;
          newBurnPct = budget > 0 ? Math.round((newUtilized / budget) * 100) : 0;
          return { ...po, poUtilized: newUtilized };
        }),
      })),
    };
  });

  return {
    nextClients,
    updated,
    matchedPoNumber: updated ? resolvedPoNo : undefined,
    newUtilized,
    budget,
    newBurnPct,
    burnAlertTriggered: updated && cleanDelta > 0 && newBurnPct >= 90,
  };
};

/**
 * Generates an Enterprise AP-Ready Associate-Wise Billing Backup Annexure (.csv)
 * for any Client Invoice (supports PO/Site filtering & SEZ/LUT 0% GST).
 */
export const buildAssociateBillingBackupCsv = (
  inv: ClientInvoice,
  associates: Associate[],
  payrollRows: PayrollRow[]
): { filename: string; content: string; rowCount: number } => {
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const scopedRows = payrollRows.filter((r) => {
    const asc = ascMap.get(r.associateId);
    if (!asc || asc.clientId !== inv.clientId) return false;
    if (inv.sourceIds && inv.sourceIds.length > 0 && inv.category === 'Payroll') {
      return inv.sourceIds.includes(r.associateId);
    }
    if (inv.locationLabel && asc.location !== inv.locationLabel) return false;
    if (inv.poNumber && asc.poNumber !== inv.poNumber) return false;
    return true;
  });

  const gstRate = inv.gstType === 'SEZ-LUT (0%)' ? 0 : inv.gstRate;

  const header = [
    'InvoiceNo',
    'BillingMonth',
    'ClientName',
    'EmpCode',
    'AssociateName',
    'EngagementType',
    'Location',
    'PONumber',
    'PayableDays',
    'TotalDays',
    'EarnedGrossINR',
    'EmployerStatutoryINR',
    'InsuranceINR',
    'EmployerCTCINR',
    'AgencyServiceFeeINR',
    'TaxableBillINR',
    'GSTRatePct',
    'GSTAmountINR',
    'TotalLineINR',
  ].join(',');

  const lines = scopedRows.map((r) => {
    const asc = ascMap.get(r.associateId);
    const erStat =
      r.epfEmployer +
      r.edliAndAdmin +
      r.esicEmployer +
      r.lwfEmployer +
      r.bonusProvision +
      r.gratuityProvision;
    const serviceFee = Math.max(0, r.billAmount - r.totalEmployerCTC);
    const lineGst = Math.round((r.billAmount * gstRate) / 100);
    return [
      `"${inv.invoiceNo}"`,
      `"${inv.billingMonth}"`,
      `"${inv.clientName}"`,
      asc?.empCode ?? r.empCode,
      `"${r.fullName}"`,
      asc?.engagementType ?? 'Sourcing',
      `"${asc?.location ?? ''}"`,
      `"${asc?.poNumber ?? inv.poNumber ?? ''}"`,
      r.payableDays,
      r.totalDays,
      Math.round(r.earnedGross),
      Math.round(erStat),
      Math.round(r.insuranceCost),
      Math.round(r.totalEmployerCTC),
      Math.round(serviceFee),
      Math.round(r.billAmount),
      gstRate,
      lineGst,
      Math.round(r.billAmount) + lineGst,
    ].join(',');
  });

  return {
    filename: `Apxio_Billing_Backup_${inv.invoiceNo.replace(/\//g, '_')}.csv`,
    content: [header, ...lines].join('\n'),
    rowCount: lines.length,
  };
};

/**
 * Generates Accounting Software Import CSVs for Tally Prime or Zoho Books
 * covering Finalized Sales Invoices, Credit/Debit Notes & Payment Receipts (with TDS).
 */
export const buildTallyZohoAccountingCsv = (
  target: 'tally' | 'zoho',
  invoices: ClientInvoice[],
  notes: CreditDebitNote[],
  clients: ClientAccount[]
): { filename: string; content: string; rowCount: number } => {
  const cliMap = new Map(clients.map((c) => [c.id, c]));
  const finalInvoices = invoices.filter((inv) => getInvoiceWorkflowStage(inv) === 'Final IRN');
  const today = getTodayIso();

  if (target === 'tally') {
    const header =
      'VoucherDate,VoucherType,VoucherNumber,PartyLedgerName,PartyGSTIN,SACCode,TaxableAmountINR,CGSTINR,SGSTINR,IGSTINR,TotalAmountINR,TDSDeductedINR,Narration';
    const rows: string[] = [];

    finalInvoices.forEach((inv) => {
      const cli = cliMap.get(inv.clientId);
      const isIntra = inv.gstType === 'CGST+SGST';
      const isSez = inv.gstType === 'SEZ-LUT (0%)';
      const cgst = isIntra ? Math.round(inv.gstAmount / 2) : 0;
      const sgst = isIntra ? inv.gstAmount - cgst : 0;
      const igst = isIntra || isSez ? 0 : inv.gstAmount;

      rows.push(
        [
          inv.issueDate,
          'Sales',
          `"${inv.invoiceNo}"`,
          `"${inv.clientName}"`,
          cli?.gstin ?? '',
          inv.sacCode,
          inv.taxableValue,
          cgst,
          sgst,
          igst,
          inv.totalAmount,
          0,
          `"${inv.category} (${inv.billingMonth}) ${inv.poNumber ? `PO ${inv.poNumber}` : ''} — ${inv.lineSummary}"`,
        ].join(',')
      );

      inv.payments.forEach((p) => {
        rows.push(
          [
            p.date,
            'Receipt',
            `"${p.utrRef}"`,
            `"${inv.clientName}"`,
            cli?.gstin ?? '',
            '',
            p.amount,
            0,
            0,
            0,
            p.amount + p.tdsDeducted,
            p.tdsDeducted,
            `"Against ${inv.invoiceNo} via ${p.mode} (TDS u/s ${cli?.tdsSection ?? '194C'})"`,
          ].join(',')
        );
      });
    });

    notes.forEach((n) => {
      const cli = cliMap.get(n.clientId);
      const isIntra = n.gstType === 'CGST+SGST';
      const isSez = n.gstType === 'SEZ-LUT (0%)';
      const cgst = isIntra ? Math.round(n.gstAmount / 2) : 0;
      const sgst = isIntra ? n.gstAmount - cgst : 0;
      const igst = isIntra || isSez ? 0 : n.gstAmount;

      rows.push(
        [
          n.issueDate,
          n.type === 'CN' ? 'Credit Note' : 'Debit Note',
          `"${n.noteNo}"`,
          `"${n.clientName}"`,
          cli?.gstin ?? '',
          '998513',
          n.taxableAmount,
          cgst,
          sgst,
          igst,
          n.totalAmount,
          0,
          `"Ref ${n.invoiceNo} — ${n.reason}"`,
        ].join(',')
      );
    });

    return {
      filename: `Apxio_TallyPrime_Vouchers_${today}.csv`,
      content: [header, ...rows].join('\n'),
      rowCount: rows.length,
    };
  }

  // Zoho Books CSV format
  const header =
    'DocumentType,DocumentNumber,DocumentDate,DueDate,CustomerName,GSTIN,PlaceOfSupply,SAC,ItemDescription,SubTotalINR,TaxTreatment,TaxRatePct,TaxAmountINR,TotalINR,ReferencePO,Status';
  const rows: string[] = [];

  finalInvoices.forEach((inv) => {
    const cli = cliMap.get(inv.clientId);
    const fin = getInvoiceFinancials(inv, notes);
    rows.push(
      [
        'Invoice',
        `"${inv.invoiceNo}"`,
        inv.issueDate,
        inv.dueDate,
        `"${inv.clientName}"`,
        cli?.gstin ?? '',
        `"${cli?.state ?? ''}"`,
        inv.sacCode,
        `"${inv.category} — ${inv.lineSummary}"`,
        inv.taxableValue,
        `"${inv.gstType}"`,
        inv.gstType === 'SEZ-LUT (0%)' ? 0 : inv.gstRate,
        inv.gstAmount,
        inv.totalAmount,
        `"${inv.poNumber ?? ''}"`,
        fin.status,
      ].join(',')
    );
  });

  notes.forEach((n) => {
    const cli = cliMap.get(n.clientId);
    rows.push(
      [
        n.type === 'CN' ? 'Credit Note' : 'Debit Note',
        `"${n.noteNo}"`,
        n.issueDate,
        n.issueDate,
        `"${n.clientName}"`,
        cli?.gstin ?? '',
        `"${cli?.state ?? ''}"`,
        '998513',
        `"Ref ${n.invoiceNo} — ${n.reason}"`,
        n.taxableAmount,
        `"${n.gstType}"`,
        n.gstType === 'SEZ-LUT (0%)' ? 0 : n.gstRate,
        n.gstAmount,
        n.totalAmount,
        `"${n.poNumber ?? ''}"`,
        n.irnStatus,
      ].join(',')
    );
  });

  return {
    filename: `Apxio_ZohoBooks_Ledger_${today}.csv`,
    content: [header, ...rows].join('\n'),
    rowCount: rows.length,
  };
};