// ============================================================================
// Apxio HRMS — Executive Analytics, MIS Exporters & Bank UTR Reconciler Engine
// 100% Pure TypeScript (Zero React imports — directly reusable in Cloud Phase 3)
// ============================================================================

import type {
  Associate,
  AtsCandidate,
  ClientAccount,
  ClientInvoice,
  ComplianceFiling,
  CreditDebitNote,
  FnfRecord,
  PayrollCycle,
  PayrollRow,
  ReimbursementClaim,
  SalaryAdvance,
} from '../types/hrms.types';
import { getCycleMeta, getTodayIso } from '../config/statutory.config';
import { computeReceivablesAging, getInvoiceWorkflowStage } from './billing.engine';
import { calcFnf } from './fnf.engine';
import { maskBankAccount, validateIfsc, validatePan, validateUan } from './validators.engine';
import { daysUntil } from './formatters';

export interface FundingCostAnalysis {
  avgDsoDays: number;
  annualInterestRatePct: number;
  monthlyBilling: number;
  grossMarginAmount: number;
  grossMarginPct: number;
  monthlyFundingCost: number;
  netMarginAfterFunding: number;
  netMarginPctAfterFunding: number;
}

export interface UnbilledWipSummary {
  unbilledPayroll: number;
  unbilledPayrollClients: number;
  unbilledReimbursements: number;
  unbilledReimbCount: number;
  unbilledFnf: number;
  unbilledFnfCount: number;
  totalWip: number;
}

export interface ExpiryRadarItem {
  id: string;
  kind: 'Associate Contract' | 'Client PO / SOW';
  title: string;
  subtitle: string;
  clientName: string;
  expiryDate: string;
  daysRemaining: number;
}

export interface ComplianceHealthSummary {
  score: number;
  kycReadyPct: number;
  wageCompliantPct: number;
  filingReadyPct: number;
  missingBankCount: number;
  missingUanCount: number;
  minWageRiskCount: number;
}

export interface BankReverseFeedRow {
  empCode: string;
  associateName: string;
  amount: number;
  utrRef: string;
  status: 'Credited' | 'Bounced' | 'Pending';
  reason: string;
  matchedAssociateId?: string;
  clientName?: string;
}

const escCsv = (v: string | number | undefined | null): string =>
  `"${String(v ?? '').replace(/"/g, '""')}"`;


/** 1. Working Capital / Funding-Cost Adjusted Net Margin (Staffing CFO Metric) */
export const computeFundingCostMargin = (params: {
  monthlyBilling: number;
  monthlyEmployerCtc: number;
  invoices: ClientInvoice[];
  notes: CreditDebitNote[];
  clients: ClientAccount[];
  annualInterestRatePct?: number;
}): FundingCostAnalysis => {
  const {
    monthlyBilling,
    monthlyEmployerCtc,
    invoices,
    notes,
    clients,
    annualInterestRatePct = 11,
  } = params;

  const aging = computeReceivablesAging(invoices, notes);
  const fallbackTerms =
    clients.length > 0
      ? Math.round(clients.reduce((s, c) => s + (c.paymentTermsDays || 30), 0) / clients.length)
      : 30;
  const avgDsoDays = aging.avgDso > 0 ? aging.avgDso : fallbackTerms;

  const grossMarginAmount = monthlyBilling - monthlyEmployerCtc;
  const grossMarginPct =
    monthlyBilling > 0 ? Number(((grossMarginAmount / monthlyBilling) * 100).toFixed(1)) : 0;

  // Working capital required = Employer CTC funded for `avgDsoDays` before client settles invoice
  const monthlyFundingCost = Math.round(
    monthlyEmployerCtc * (annualInterestRatePct / 100) * (avgDsoDays / 365)
  );
  const netMarginAfterFunding = grossMarginAmount - monthlyFundingCost;
  const netMarginPctAfterFunding =
    monthlyBilling > 0 ? Number(((netMarginAfterFunding / monthlyBilling) * 100).toFixed(1)) : 0;

  return {
    avgDsoDays,
    annualInterestRatePct,
    monthlyBilling,
    grossMarginAmount,
    grossMarginPct,
    monthlyFundingCost,
    netMarginAfterFunding,
    netMarginPctAfterFunding,
  };
};

/** 2. Unbilled Revenue (WIP) Across Payroll, Approved Reimbursements & F&F */
export const computeUnbilledWip = (params: {
  activeCycle: PayrollCycle;
  clients: ClientAccount[];
  associates: Associate[];
  payrollRows: PayrollRow[];
  claims: ReimbursementClaim[];
  fnfs: FnfRecord[];
  invoices: ClientInvoice[];
}): UnbilledWipSummary => {
  const { activeCycle, clients, associates, payrollRows, claims, fnfs, invoices } = params;
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const normCycle = activeCycle.trim().toLowerCase();

  // Clients that already have a non-cancelled Payroll invoice for `activeCycle`
  const billedPayrollClientIds = new Set(
    invoices
      .filter(
        (inv) =>
          inv.category === 'Payroll' &&
          getInvoiceWorkflowStage(inv) !== 'Cancelled' &&
          inv.billingMonth.trim().toLowerCase() === normCycle
      )
      .map((inv) => inv.clientId)
  );

  let unbilledPayroll = 0;
  const unbilledClientSet = new Set<string>();
  payrollRows.forEach((r) => {
    const asc = ascMap.get(r.associateId);
    if (!asc || billedPayrollClientIds.has(asc.clientId) || r.billAmount <= 0) return;
    unbilledPayroll += r.billAmount;
    unbilledClientSet.add(asc.clientId);
  });

  const unbilledClaims = claims.filter(
    (c) => c.billableToClient && c.status !== 'Rejected' && !c.billedInvoiceNo
  );
  const unbilledReimbursements = unbilledClaims.reduce((s, c) => s + c.amount, 0);

  const validClientNames = new Set(clients.map((c) => c.name));
  const unbilledFnfRows = fnfs.filter(
    (f) => !f.billedInvoiceNo && (validClientNames.size === 0 || validClientNames.has(f.clientName))
  );
  const unbilledFnf = unbilledFnfRows.reduce(
    (s, f) => s + Math.max(0, calcFnf(f, associates).earnings),
    0
  );

  return {
    unbilledPayroll,
    unbilledPayrollClients: unbilledClientSet.size,
    unbilledReimbursements,
    unbilledReimbCount: unbilledClaims.length,
    unbilledFnf,
    unbilledFnfCount: unbilledFnfRows.length,
    totalWip: unbilledPayroll + unbilledReimbursements + unbilledFnf,
  };
};

/** 3. Unified 30 / 60 / 90-Day Contract & Client PO Expiry Radar */
export const computeExpiryRadar = (
  clients: ClientAccount[],
  associates: Associate[],
  maxWindowDays = 90
): ExpiryRadarItem[] => {
  const today = getTodayIso();
  const items: ExpiryRadarItem[] = [];

  associates
    .filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited')
    .forEach((a) => {
      const d = daysUntil(a.contractEndDate, today);
      if (d !== null && d <= maxWindowDays) {
        items.push({
          id: `asc-exp-${a.id}`,
          kind: 'Associate Contract',
          title: `${a.fullName} (${a.empCode})`,
          subtitle: `${a.role} • PO ${a.poNumber || '—'}`,
          clientName: a.clientName,
          expiryDate: a.contractEndDate,
          daysRemaining: d,
        });
      }
    });

  clients.forEach((cli) => {
    cli.workLocations.forEach((loc) => {
      loc.pos.forEach((po) => {
        const d = daysUntil(po.poExpiryDate, today);
        if (d !== null && d <= maxWindowDays) {
          const burnPct =
            po.poBudget > 0 ? Math.round((po.poUtilized / po.poBudget) * 100) : 0;
          items.push({
            id: `po-exp-${po.id}`,
            kind: 'Client PO / SOW',
            title: `${po.poType}: ${po.poNumber}`,
            subtitle: `${loc.label} (${loc.state}) • ${burnPct}% Burned`,
            clientName: cli.name,
            expiryDate: po.poExpiryDate,
            daysRemaining: d,
          });
        }
      });
    });
  });

  return items.sort((a, b) => a.daysRemaining - b.daysRemaining);
};

/** 4. Compliance Health Score (0–100%) */
export const computeComplianceHealth = (
  associates: Associate[],
  payrollRows: PayrollRow[],
  compliance: ComplianceFiling[]
): ComplianceHealthSummary => {
  const active = associates.filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited');
  if (active.length === 0) {
    return {
      score: 100,
      kycReadyPct: 100,
      wageCompliantPct: 100,
      filingReadyPct: 100,
      missingBankCount: 0,
      missingUanCount: 0,
      minWageRiskCount: 0,
    };
  }

  let kycReady = 0;
  let missingBankCount = 0;
  let missingUanCount = 0;

  active.forEach((a) => {
    const cleanAcc = (a.bankAccountNumber ?? '').replace(/\D/g, '');
    const bankOk = cleanAcc.length >= 9 && validateIfsc(a.ifscCode).valid;
    const uanOk = a.category === 'NAPS Apprentice' || validateUan(a.uanNumber).valid;
    const panOk = validatePan(a.panNumber).valid;
    if (!bankOk) missingBankCount += 1;
    if (!uanOk) missingUanCount += 1;
    if (bankOk && uanOk && panOk) kycReady += 1;
  });

  const minWageRiskCount = payrollRows.filter(
    (r) => r.belowMinWage || r.belowMandatoryHra
  ).length;
  const kycReadyPct = Math.round((kycReady / active.length) * 100);
  const wageCompliantPct =
    payrollRows.length > 0
      ? Math.round(((payrollRows.length - minWageRiskCount) / payrollRows.length) * 100)
      : 100;
  const filingReadyPct =
    compliance.length > 0
      ? Math.round((compliance.filter((c) => c.status === 'Filed').length / compliance.length) * 100)
      : 100;

  const score = Math.round(kycReadyPct * 0.45 + wageCompliantPct * 0.35 + filingReadyPct * 0.2);

  return {
    score,
    kycReadyPct,
    wageCompliantPct,
    filingReadyPct,
    missingBankCount,
    missingUanCount,
    minWageRiskCount,
  };
};

/** 5. Hiring vs. Attrition Funnel Metrics */
export const computeHiringAttritionSummary = (
  candidates: AtsCandidate[],
  associates: Associate[],
  fnfs: FnfRecord[]
) => {
  const screening = candidates.filter((c) => c.stage === 'Screening').length;
  const interview = candidates.filter((c) => c.stage === 'Client Interview').length;
  const offered = candidates.filter((c) => c.stage === 'Offer Released').length;
  const joined = candidates.filter((c) => c.stage === 'Joined').length;
  const dropped = candidates.filter((c) => c.stage === 'Dropped').length;
  const activeHeadcount = associates.filter(
    (a) => a.status !== 'Pre-Joining' && a.status !== 'Exited'
  ).length;
  const exitedCount = fnfs.length;
  const offerToJoinPct =
    offered + joined > 0 ? Math.round((joined / (offered + joined)) * 100) : 0;

  return {
    screening,
    interview,
    offered,
    joined,
    dropped,
    activeHeadcount,
    exitedCount,
    offerToJoinPct,
  };
};

// ============================================================================
// MIS & STATUTORY REGISTER EXPORTERS (USED BY STAGE 6B MIS & REPORTS HUB)
// ============================================================================

/** 6. TPA Insurance Monthly Additions / Deletions Endorsement CSV */
export const buildTpaInsuranceEndorsementCsv = (
  mode: 'additions' | 'deletions',
  cycle: PayrollCycle,
  associates: Associate[],
  clients: ClientAccount[],
  fnfs: FnfRecord[]
): { filename: string; content: string; rowCount: number } => {
  const meta = getCycleMeta(cycle);
  const cliMap = new Map(clients.map((c) => [c.id, c]));
  const slug = cycle.replace(/\s+/g, '_');

  if (mode === 'additions') {
    // Include new joinees in `cycle` (or all active insured if none joined specifically in this cycle)
    const cycleJoinees = associates.filter(
      (a) =>
        a.status !== 'Pre-Joining' &&
        a.joiningDate >= meta.firstDayIso &&
        a.joiningDate <= meta.lastDayIso
    );
    const pool =
      cycleJoinees.length > 0
        ? cycleJoinees
        : associates.filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited');

    const header =
      'EndorsementType,EmpCode,MemberName,Relation,Gender,DOB,DOJ,ClientName,GMCCoverage,MonthlyPremiumINR,MobileNumber';
    const rows: string[] = [];

    pool.forEach((a) => {
      const cli = cliMap.get(a.clientId);
      const gmcLabel = cli?.insurance.gmcEnabled ? cli.insurance.gmcSumInsured : 'GPA/WC Only';
      rows.push(
        [
          'ADDITION',
          a.empCode,
          escCsv(a.fullName),
          'Self',
          a.gender,
          a.dob || '',
          a.joiningDate,
          escCsv(a.clientName),
          escCsv(gmcLabel),
          a.insuranceMonthlyCost,
          a.mobileNumber || '',
        ].join(',')
      );
      if (cli?.insurance.gmcEnabled && cli.insurance.gmcCoverageType !== 'Self Only') {
        a.familyMembers.forEach((fm) => {
          rows.push(
            [
              'ADDITION',
              a.empCode,
              escCsv(fm.name),
              fm.relationship,
              '',
              fm.dob || '',
              a.joiningDate,
              escCsv(a.clientName),
              escCsv(gmcLabel),
              0,
              '',
            ].join(',')
          );
        });
      }
    });

    return {
      filename: `Apxio_TPA_Insurance_Additions_${slug}.csv`,
      content: [header, ...rows].join('\n'),
      rowCount: rows.length,
    };
  }

  // Deletions (Exits from F&F to stop GMC premium leakage)
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const header =
    'EndorsementType,EmpCode,AssociateName,ClientName,LastWorkingDay,ExitReason,MonthlyPremiumSavedINR,FnFStatus';
  const rows = fnfs.map((f) => {
    const asc = ascMap.get(f.associateId);
    return [
      'DELETION',
      f.empCode,
      escCsv(f.fullName),
      escCsv(f.clientName),
      f.lastWorkingDay,
      escCsv(f.exitReason),
      asc?.insuranceMonthlyCost ?? 0,
      f.status,
    ].join(',');
  });

  return {
    filename: `Apxio_TPA_Insurance_Deletions_${slug}.csv`,
    content: [header, ...rows].join('\n'),
    rowCount: rows.length,
  };
};

/** 7. EPFO Unified Portal Date of Exit (Form 10 / DOE Bulk CSV) */
export const buildEpfoExitForm10Csv = (
  fnfs: FnfRecord[],
  associates: Associate[]
): { filename: string; content: string; rowCount: number } => {
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const header =
    'UAN_12Digits,EmpCode,MemberName,DateOfLeaving_YYYYMMDD,ReasonCode,ReasonDescription,ClientName';
  const rows = fnfs
    .filter((f) => ascMap.get(f.associateId)?.category !== 'NAPS Apprentice')
    .map((f) => {
      const asc = ascMap.get(f.associateId);
      const reasonCode =
        f.exitMode === 'Termination'
          ? 'S'
          : 'C'; // EPFO Unified Portal: C = Cessation (Short Service), S = Termination/Superannuation
      return [
        (asc?.uanNumber ?? '').replace(/\D/g, '') || 'MISSING_UAN',
        f.empCode,
        escCsv(f.fullName.toUpperCase()),
        f.lastWorkingDay,
        reasonCode,
        escCsv(`Cessation (${f.exitReason})`),
        escCsv(f.clientName),
      ].join(',');
    });

  return {
    filename: `Apxio_EPFO_Form10_Exits_${getTodayIso()}.csv`,
    content: [header, ...rows].join('\n'),
    rowCount: rows.length,
  };
};

/** 8. Statutory Labour Registers (Form A, Form B, Form C, Form D) */
export const buildStatutoryFormRegisterCsv = (
  formType: 'FormA' | 'FormB' | 'FormC' | 'FormD',
  cycle: PayrollCycle,
  associates: Associate[],
  payrollRows: PayrollRow[],
  advances: SalaryAdvance[]
): { filename: string; content: string; rowCount: number } => {
  const slug = cycle.replace(/\s+/g, '_');
  const confirmed = associates.filter((a) => a.status !== 'Pre-Joining');

  if (formType === 'FormA') {
    const header =
      'SlNo,EmpCode,FullName,Gender,FatherOrSpouseName,DOB,DOJ,Designation,Category,ClientName,WorkLocation,State,UAN,ESIC_IP,PAN,BankMasked,Status';
    const rows = confirmed.map((a, i) =>
      [
        i + 1,
        a.empCode,
        escCsv(a.fullName),
        a.gender,
        escCsv(a.fatherOrSpouseName || ''),
        a.dob || '',
        a.joiningDate,
        escCsv(a.role),
        escCsv(a.category),
        escCsv(a.clientName),
        escCsv(a.location),
        escCsv(a.state),
        a.uanNumber,
        a.esicNumber ?? '',
        a.panNumber,
        maskBankAccount(a.bankAccountNumber, a.bankAccountLast4),
        a.status,
      ].join(',')
    );
    return {
      filename: `Apxio_FormA_EmployeeRegister_${slug}.csv`,
      content: [header, ...rows].join('\n'),
      rowCount: rows.length,
    };
  }

  if (formType === 'FormB') {
    const header =
      'SlNo,EmpCode,FullName,ClientName,State,PayableDays,BasicDA,HRA,SpecialAllow,OvertimePay,VariableIncentive,Arrears,EarnedGross,EPF_EE,VPF_EE,ESIC_EE,PT,LWF_EE,TDS,AdvanceEMI,AdhocRec,TotalDeductions,ReimbPayout,NetPayable';
    const rows = payrollRows.map((r, i) =>
      [
        i + 1,
        r.empCode,
        escCsv(r.fullName),
        escCsv(r.clientName),
        escCsv(r.state),
        r.payableDays,
        r.basic,
        r.hra,
        r.specialAllowance,
        r.overtimePay,
        r.variableIncentive,
        r.arrearsAmount,
        r.earnedGross,
        r.epfEmployee,
        r.vpfEmployee ?? 0,
        r.esicEmployee,
        r.professionalTax,
        r.lwfEmployee,
        r.tdsEstimated,
        r.advanceRecovery,
        r.adhocRecovery,
        r.totalDeductions,
        r.reimbursementPayout,
        r.netTakeHome,
      ].join(',')
    );
    return {
      filename: `Apxio_FormB_WageRegister_${slug}.csv`,
      content: [header, ...rows].join('\n'),
      rowCount: rows.length,
    };
  }

  if (formType === 'FormC') {
    const header =
      'SlNo,AdvanceId,EmpCode,AssociateName,ClientName,RecoveryType,IssueDate,PrincipalINR,MonthlyEMI_INR,RecoveredINR,BalanceINR,Status,Reason';
    const rows = advances.map((adv, i) =>
      [
        i + 1,
        adv.id,
        adv.empCode,
        escCsv(adv.associateName),
        escCsv(adv.clientName),
        escCsv(adv.type),
        adv.issueDate,
        adv.principalAmount,
        adv.monthlyEmi,
        adv.recoveredAmount,
        Math.max(0, adv.principalAmount - adv.recoveredAmount),
        adv.status,
        escCsv(adv.reason),
      ].join(',')
    );
    return {
      filename: `Apxio_FormC_LoanRecoveryRegister_${slug}.csv`,
      content: [header, ...rows].join('\n'),
      rowCount: rows.length,
    };
  }

  // Form D — Attendance Muster Roll
  const header =
    'SlNo,EmpCode,FullName,ClientName,Location,State,TotalDays,PayableDays,BillableDays,LOPDays,OvertimeHours,Cycle';
  const rows = payrollRows.map((r, i) => {
    const asc = associates.find((a) => a.id === r.associateId);
    return [
      i + 1,
      r.empCode,
      escCsv(r.fullName),
      escCsv(r.clientName),
      escCsv(asc?.location ?? ''),
      escCsv(r.state),
      r.totalDays,
      r.payableDays,
      r.billableDays,
      Math.max(0, r.totalDays - r.payableDays),
      asc?.overtimeHours ?? 0,
      escCsv(cycle),
    ].join(',');
  });
  return {
    filename: `Apxio_FormD_AttendanceMuster_${slug}.csv`,
    content: [header, ...rows].join('\n'),
    rowCount: rows.length,
  };
};

/** 9. Bank NEFT Reverse-Feed Parser (Stamps UTRs & Flags Bounced Salaries) */
export const parseBankReverseFeedCsv = (
  csvText: string,
  associates: Associate[]
): BankReverseFeedRow[] => {
  const ascByCode = new Map(associates.map((a) => [a.empCode.toLowerCase(), a]));
  const lines = csvText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.toLowerCase().startsWith('empcode,'));

  return lines.map((line) => {
    const [codeRaw, nameRaw, amtRaw, utrRaw, stRaw, reasonRaw] = line
      .split(',')
      .map((s) => s.trim().replace(/^"|"$/g, ''));
    const asc = ascByCode.get((codeRaw ?? '').toLowerCase());
    const stLower = (stRaw ?? '').toLowerCase();
    const status: BankReverseFeedRow['status'] =
      stLower.includes('bounce') || stLower.includes('fail') || stLower.includes('reject')
        ? 'Bounced'
        : stLower.includes('credit') || stLower.includes('paid') || stLower.includes('success')
        ? 'Credited'
        : 'Pending';

    return {
      empCode: codeRaw || asc?.empCode || 'UNKNOWN',
      associateName: asc?.fullName || nameRaw || 'Unknown Beneficiary',
      amount: Math.max(0, Number(amtRaw) || 0),
      utrRef: (utrRaw || '').toUpperCase(),
      status,
      reason: reasonRaw || (status === 'Bounced' ? 'Invalid IFSC / Account Closed' : 'NEFT Settled'),
      matchedAssociateId: asc?.id,
      clientName: asc?.clientName,
    };
  });
};  