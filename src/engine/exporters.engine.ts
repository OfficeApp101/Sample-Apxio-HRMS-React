// ============================================================================
// Apxio HRMS — Indian Statutory Portal & NIC e-Invoice (v1.1) Exporters
// Formats:
//   1. EPFO Unified Portal ECR v2.0 (Strict 11 `#~#`-delimited columns, .txt)
//   2. ESIC Monthly Contribution Upload (Strict 6-column template, .csv)
//   3. State Professional Tax / MH PTRC Form IIIB (.csv)
//   4. State LWF Form A-1 Return (.csv)
//   5. TRACES Income Tax TDS Form 24Q (.csv)
//   6. Govt. NIC e-Invoice Bulk JSON Schema v1.1 (B2B + SEZWOP 0% LUT + CRN + DBN)
//   7. Bank NEFT Disbursement Batch (Full 9–18 Digit A/C) & Principal Employer Audit Pack
// ============================================================================

import type {
  AgencyProfile,
  Associate,
  ClientAccount,
  ClientInvoice,
  ComplianceFiling,
  CreditDebitNote,
  PayrollCycle,
  PayrollCycleStatus,
  PayrollRow,
} from '../types/hrms.types';
import { AGENCY_PROFILE, STATE_GST_CODES } from '../config/statutory.config';
import { csvQuote, formatDateDDMMYYYY, getEsicLockLabel, inr } from './formatters';

export interface ExportResult {
  filename: string;
  content: string;
  mimeType: string;
  rowCount: number;
  warnings: string[];
}

export const buildEpfoEcrV2 = (
  payrollRows: PayrollRow[],
  associates: Associate[],
  cycle: PayrollCycle
): ExportResult => {
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const warnings: string[] = [];
  const lines: string[] = [];

  payrollRows.forEach((r) => {
    const asc = ascMap.get(r.associateId);
    if (!asc || asc.category === 'NAPS Apprentice') return;
    if (r.earnedGross <= 0 && r.payableDays === 0) return;

    const cleanUan = asc.uanNumber.replace(/\D/g, '');
    if (cleanUan.length !== 12) {
      warnings.push(`${asc.fullName} (${asc.empCode}): Invalid UAN "${asc.uanNumber}" (must be 12 digits)`);
    }

    const ncpDays = Math.max(0, r.totalDays - r.payableDays);
    const cols = [
      cleanUan || '000000000000',
      asc.fullName.toUpperCase(),
      Math.round(r.earnedGross),
      Math.round(r.pfWage),
      Math.round(r.epsWage),
      Math.round(r.edliWage),
      Math.round(r.epfEmployee + (r.vpfEmployee ?? 0)),
      Math.round(r.epsEmployer),
      Math.round(r.epfDiffEmployer),
      ncpDays,
      0,
    ];
    lines.push(cols.join('#~#'));
  });

  return {
    filename: `Apxio_EPFO_ECR_v2_${cycle.replace(' ', '_')}.txt`,
    content: lines.join('\n'),
    mimeType: 'text/plain',
    rowCount: lines.length,
    warnings,
  };
};

export const buildEsicPortalCsv = (
  payrollRows: PayrollRow[],
  associates: Associate[],
  cycle: PayrollCycle,
  fnfLwdMap: Map<string, string>
): ExportResult => {
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const warnings: string[] = [];
  const rows: string[] = [];

  payrollRows.forEach((r) => {
    const asc = ascMap.get(r.associateId);
    if (!asc || asc.category === 'NAPS Apprentice') return;
    const isEsicMember = r.esicEmployee > 0 || r.esicEmployer > 0 || Boolean(asc.esicNumber);
    if (!isEsicMember) return;

    const cleanIp = (asc.esicNumber ?? '').replace(/\D/g, '');
    if (cleanIp.length !== 10) {
      warnings.push(`${asc.fullName} (${asc.empCode}): ESIC IP "${asc.esicNumber ?? 'MISSING'}" is not 10 digits`);
    }

    const lwd = fnfLwdMap.get(asc.id);
    const reasonCode = r.payableDays > 0 ? '0' : lwd ? '2' : '1';
    const lwdFormatted = lwd ? formatDateDDMMYYYY(lwd) : '';

    rows.push(
      [
        cleanIp || '0000000000',
        csvQuote(asc.fullName.toUpperCase()),
        r.payableDays,
        Math.round(r.esicWage),
        reasonCode,
        lwdFormatted,
      ].join(',')
    );
  });

  const header =
    'IP Number (10 Digits),IP Name,No of Days for which wages paid,Total Monthly Wages,Reason Code for Zero workings days,Last Working Day (DD/MM/YYYY)';

  return {
    filename: `Apxio_ESIC_Portal_6Col_${cycle.replace(' ', '_')}.csv`,
    content: [header, ...rows].join('\n'),
    mimeType: 'text/csv',
    rowCount: rows.length,
    warnings,
  };
};

export const buildStatePtCsv = (
  payrollRows: PayrollRow[],
  associates: Associate[],
  cycle: PayrollCycle
): ExportResult => {
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const rows = payrollRows.map((r) => {
    const asc = ascMap.get(r.associateId);
    return [
      r.empCode,
      csvQuote(r.fullName),
      asc?.gender ?? 'Male',
      csvQuote(r.clientName),
      r.state,
      cycle,
      Math.round(r.earnedGross),
      Math.round(r.professionalTax),
      csvQuote(r.ptNote || 'Standard State Slab'),
    ].join(',');
  });

  return {
    filename: `Apxio_State_PT_Return_${cycle.replace(' ', '_')}.csv`,
    content: [
      'EmpCode,AssociateName,Gender,Client,State,Cycle,EarnedGrossINR,PT_Deducted_INR,SlabNote',
      ...rows,
    ].join('\n'),
    mimeType: 'text/csv',
    rowCount: rows.length,
    warnings: [],
  };
};

export const buildLwfFormA1Csv = (payrollRows: PayrollRow[], cycle: PayrollCycle): ExportResult => {
  const rows = payrollRows.map((r) =>
    [
      r.empCode,
      csvQuote(r.fullName),
      csvQuote(r.clientName),
      csvQuote(r.state),
      csvQuote(cycle),
      r.lwfEmployee,
      r.lwfEmployer,
      Number((r.lwfEmployee + r.lwfEmployer).toFixed(2)),
      csvQuote(r.lwfNote),
    ].join(',')
  );

  return {
    filename: `Apxio_LWF_FormA1_${cycle.replace(' ', '_')}.csv`,
    content: [
      'EmpCode,AssociateName,Client,State,Cycle,LWF_Employee_INR,LWF_Employer_INR,LWF_Total_INR,ApplicabilityNote',
      ...rows,
    ].join('\n'),
    mimeType: 'text/csv',
    rowCount: rows.length,
    warnings: [],
  };
};

export const buildTds24QCsv = (
  payrollRows: PayrollRow[],
  associates: Associate[],
  cycle: PayrollCycle
): ExportResult => {
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const warnings: string[] = [];

  const rows = payrollRows.map((r) => {
    const asc = ascMap.get(r.associateId);
    const pan = (asc?.panNumber ?? '').toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
      warnings.push(`${r.fullName} (${r.empCode}): Invalid PAN format "${pan}"`);
    }
    const baseTax = Math.round(r.tdsEstimated / 1.04);
    const cess = Math.max(0, r.tdsEstimated - baseTax);
    return [
      r.empCode,
      pan,
      csvQuote(r.fullName),
      csvQuote(r.clientName),
      csvQuote(cycle),
      '192B (115BAC)',
      Math.round(r.earnedGross),
      baseTax,
      cess,
      Math.round(r.tdsEstimated),
    ].join(',');
  });

  return {
    filename: `Apxio_TDS_24Q_${cycle.replace(' ', '_')}.csv`,
    content: [
      'EmpCode,PAN,AssociateName,Client,Cycle,SectionRegime,TaxableGrossINR,IncomeTaxINR,EduCess4PctINR,TotalTDSINR',
      ...rows,
    ].join('\n'),
    mimeType: 'text/csv',
    rowCount: rows.length,
    warnings,
  };
};

/**
 * 6. Govt. NIC e-Invoice Bulk JSON Schema v1.1 (B2B + SEZWOP 0% LUT + Credit/Debit Notes)
 */
export const buildNicEInvoiceJsonV11 = (
  invoices: ClientInvoice[],
  notes: CreditDebitNote[],
  clients: ClientAccount[],
  filenameOverride?: string,
  agency: AgencyProfile = AGENCY_PROFILE
): ExportResult => {
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const warnings: string[] = [];

  const toBuyerBlock = (cli: ClientAccount | undefined, fallbackName: string) => {
    const stateCode = cli ? STATE_GST_CODES[cli.state] : '27';
    const loc = cli?.workLocations[0];
    if (!cli || cli.gstin.length !== 15) {
      warnings.push(`${fallbackName}: GSTIN "${cli?.gstin ?? 'MISSING'}" is not 15 characters`);
    }
    return {
      Gstin: cli?.gstin ?? '27AAAAA0000A1Z5',
      LglNm: cli?.name ?? fallbackName,
      TrdNm: cli?.name ?? fallbackName,
      Pos: stateCode,
      Addr1: loc?.address ?? 'Client Registered Office',
      Loc: loc?.city ?? 'Mumbai',
      Pin: Number(loc?.pincode) || 400051,
      Stcd: stateCode,
    };
  };

  const sellerBlock = {
    Gstin: agency.gstin,
    LglNm: agency.legalName,
    TrdNm: agency.tradeName,
    Addr1: agency.address1,
    Loc: agency.city,
    Pin: Number(agency.pincode) || 400051,
    Stcd: agency.stateCode,
  };

  const invPayloads = invoices.map((inv) => {
    const cli = clientMap.get(inv.clientId);
    const isSezLut = inv.gstType === 'SEZ-LUT (0%)' || inv.gstRate === 0;
    const isIntra = !isSezLut && inv.gstType === 'CGST+SGST';
    const cgst = isIntra ? Number((inv.gstAmount / 2).toFixed(2)) : 0;
    const sgst = isIntra ? Number((inv.gstAmount / 2).toFixed(2)) : 0;
    const igst = isSezLut || isIntra ? 0 : Number(inv.gstAmount.toFixed(2));

    return {
      Version: '1.1',
      TranDtls: {
        TaxSch: 'GST',
        SupTyp: isSezLut ? 'SEZWOP' : 'B2B',
        RegRev: 'N',
        IgstOnIntra: 'N',
      },
      DocDtls: { Typ: 'INV', No: inv.invoiceNo, Dt: formatDateDDMMYYYY(inv.issueDate) },
      SellerDtls: sellerBlock,
      BuyerDtls: toBuyerBlock(cli, inv.clientName),
      ...(isSezLut && agency.lutNumber
        ? { RefDtls: { InvRm: `Zero-Rated SEZ Supply Without Payment of Tax under LUT: ${agency.lutNumber}` } }
        : {}),
      ItemList: [
        {
          SlNo: '1',
          PrdDesc: `${inv.category} — ${inv.lineSummary}`,
          IsServc: 'Y',
          HsnCd: inv.sacCode,
          Qty: 1,
          Unit: 'NOS',
          UnitPrice: inv.taxableValue,
          TotAmt: inv.taxableValue,
          AssAmt: inv.taxableValue,
          GstRt: isSezLut ? 0 : inv.gstRate,
          IgstAmt: igst,
          CgstAmt: cgst,
          SgstAmt: sgst,
          TotItemVal: inv.totalAmount,
        },
      ],
      ValDtls: {
        AssVal: inv.taxableValue,
        CgstVal: cgst,
        SgstVal: sgst,
        IgstVal: igst,
        TotInvVal: inv.totalAmount,
      },
    };
  });

  const notePayloads = notes.map((n) => {
    const cli = clientMap.get(n.clientId);
    const isSezLut = n.gstType === 'SEZ-LUT (0%)' || n.gstRate === 0;
    const isIntra = !isSezLut && n.gstType === 'CGST+SGST';
    const cgst = isIntra ? Number((n.gstAmount / 2).toFixed(2)) : 0;
    const sgst = isIntra ? Number((n.gstAmount / 2).toFixed(2)) : 0;
    const igst = isSezLut || isIntra ? 0 : Number(n.gstAmount.toFixed(2));

    return {
      Version: '1.1',
      TranDtls: {
        TaxSch: 'GST',
        SupTyp: isSezLut ? 'SEZWOP' : 'B2B',
        RegRev: 'N',
        IgstOnIntra: 'N',
      },
      DocDtls: {
        Typ: n.type === 'CN' ? 'CRN' : 'DBN',
        No: n.noteNo,
        Dt: formatDateDDMMYYYY(n.issueDate),
      },
      SellerDtls: sellerBlock,
      BuyerDtls: toBuyerBlock(cli, n.clientName),
      ItemList: [
        {
          SlNo: '1',
          PrdDesc: `${n.type} (${n.invoiceNo}) — ${n.reason}`,
          IsServc: 'Y',
          HsnCd: '998513',
          Qty: 1,
          Unit: 'NOS',
          UnitPrice: n.taxableAmount,
          TotAmt: n.taxableAmount,
          AssAmt: n.taxableAmount,
          GstRt: isSezLut ? 0 : n.gstRate,
          IgstAmt: igst,
          CgstAmt: cgst,
          SgstAmt: sgst,
          TotItemVal: n.totalAmount,
        },
      ],
      ValDtls: {
        AssVal: n.taxableAmount,
        CgstVal: cgst,
        SgstVal: sgst,
        IgstVal: igst,
        TotInvVal: n.totalAmount,
      },
    };
  });

  const allDocs = [...invPayloads, ...notePayloads];
  return {
    filename: filenameOverride ?? `Apxio_NIC_eInvoice_v1.1_${allDocs.length}_Docs.json`,
    content: JSON.stringify(allDocs, null, 2),
    mimeType: 'application/json',
    rowCount: allDocs.length,
    warnings,
  };
};

/** 7. Bank NEFT Salary Disbursement Batch (Full 9–18 Digit A/C + Reimbursements + Batch 2 Filter) */
export const buildBankNeftCsv = (
  payrollRows: PayrollRow[],
  associates: Associate[],
  cycle: PayrollCycle,
  batchFilter: 'all' | 'regular' | 'supplementary' = 'all'
): ExportResult & { skippedHoldCount: number } => {
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const batchScoped = payrollRows.filter((r) => {
    if (batchFilter === 'supplementary') return r.supplementaryBatch;
    if (batchFilter === 'regular') return !r.supplementaryBatch;
    return true;
  });
  const payableRows = batchScoped.filter((r) => !r.salaryHold && r.netTakeHome > 0);
  const skippedHoldCount = batchScoped.filter((r) => r.salaryHold).length;
  const warnings: string[] = [];

  const rows = payableRows.map((r) => {
    const asc = ascMap.get(r.associateId);
    const fullAcc = (asc?.bankAccountNumber ?? '').replace(/\D/g, '');
    if (fullAcc.length < 9 || fullAcc.length > 18) {
      warnings.push(
        `${r.fullName} (${r.empCode}): Missing full 9–18 digit Bank Account Number (update in Associate 360°).`
      );
    }
    const accountCell =
      fullAcc.length >= 9 ? fullAcc : `XXXX${asc?.bankAccountLast4 ?? '0000'}`;

    return [
      r.empCode,
      csvQuote(r.fullName),
      accountCell,
      asc?.ifscCode ?? '',
      Math.round(r.netTakeHome),
      Math.round(r.reimbursementPayout),
      Math.round(r.variableIncentive),
      Math.round(r.arrearsAmount),
      r.supplementaryBatch ? 'Batch 2 (Supp)' : 'Batch 1',
      cycle,
    ].join(',');
  });

  const batchTag =
    batchFilter === 'supplementary'
      ? 'Batch2_Supp_'
      : batchFilter === 'regular'
      ? 'Batch1_'
      : '';

  return {
    filename: `Apxio_Bank_NEFT_${batchTag}${cycle.replace(' ', '_')}.csv`,
    content: [
      'EmpCode,BeneficiaryName,BankAccountNumber,IFSC,TotalNetPayoutINR,ReimbursementsIncludedINR,VariableIncentiveINR,ArrearsIncludedINR,BatchType,PayrollCycle',
      ...rows,
    ].join('\n'),
    mimeType: 'text/csv',
    rowCount: rows.length,
    warnings,
    skippedHoldCount,
  };
};

/** 8. Principal Employer Monthly Compliance Audit Pack (.txt) */
export const buildPrincipalEmployerAuditPack = (
  cli: ClientAccount,
  resolvedAssociates: Associate[],
  payrollRows: PayrollRow[],
  compliance: ComplianceFiling[],
  cycle: PayrollCycle,
  cycleStatus: PayrollCycleStatus,
  agency: AgencyProfile = AGENCY_PROFILE
): ExportResult => {
  const prMap = new Map(payrollRows.map((r) => [r.associateId, r]));
  const cliAscs = resolvedAssociates.filter((a) => a.clientId === cli.id);

  const lines = [
    `======================================================================`,
    `${agency.legalName.toUpperCase()} — PRINCIPAL EMPLOYER AUDIT PACK (${cycle})`,
    `======================================================================`,
    `Client / Principal Employer : ${cli.name} | GSTIN: ${cli.gstin} | PAN: ${cli.panNumber}`,
    `Staffing Agency EPF / ESIC  : ${agency.epfEstCode} / ${agency.esicCode}`,
    `Total Deployed Associates   : ${cliAscs.length} | Cycle Status: ${cycleStatus}`,
    ``,
    `[1] FORM B — WAGE REGISTER & ATTENDANCE MUSTER`,
    `EmpCode | Name | Type | Paid/Total | Basic | HRA | Gross | EPF(EE) | ESIC(EE) | PT | LWF(EE/ER) | NetPay | BankProof`,
    ...cliAscs.map((a) => {
      const pr = prMap.get(a.id);
      if (!pr) return '';
      return `${a.empCode} | ${a.fullName} | ${a.engagementType} | ${pr.payableDays}/${pr.totalDays} | ${inr(pr.basic)} | ${inr(pr.hra)} | ${inr(pr.earnedGross)} | ${inr(pr.epfEmployee)} | ${inr(pr.esicEmployee)} | ${inr(pr.professionalTax)} | ₹${pr.lwfEmployee}/₹${pr.lwfEmployer} | ${inr(pr.netTakeHome)} | ${a.salaryHold ? 'ON HOLD' : `NEFT XXXX${a.bankAccountLast4}`}`;
    }),
    ``,
    `[2] FILTERED EPFO ECR v2.0 SUMMARY (2026 STATUTORY WAGE)`,
    ...cliAscs.map((a) => {
      const pr = prMap.get(a.id);
      if (!pr) return '';
      return `UAN ${a.uanNumber} | ${a.fullName} | PF Wage ${inr(pr.pfWage)} | EE ${inr(pr.epfEmployee)} | ER EPS ${inr(pr.epsEmployer)} + Diff ${inr(pr.epfDiffEmployer)} | EDLI ${inr(pr.edliAndAdmin)}`;
    }),
    ``,
    `[3] FILTERED ESIC STATEMENT (INCL. 6-MONTH CONTRIBUTION LOCK)`,
    ...cliAscs
      .filter((a) => (prMap.get(a.id)?.esicEmployee ?? 0) > 0 || (prMap.get(a.id)?.esicEmployer ?? 0) > 0)
      .map((a) => {
        const pr = prMap.get(a.id)!;
        return `IP ${a.esicNumber ?? 'NA'} | ${a.fullName} | ESIC Wage ${inr(pr.esicWage)} | EE ${inr(pr.esicEmployee)} | ER ${inr(pr.esicEmployer)} | ${getEsicLockLabel(a.esicLockedUntil)}`;
      }),
    ``,
    `[4] STATUTORY CHALLAN REFERENCES`,
    ...compliance.map(
      (c) => `${c.act} (${c.jurisdiction}) | Due ${c.dueDate} | ${c.status} | Ref: ${c.challanRef}`
    ),
  ];

  return {
    filename: `Apxio_Client_Audit_Pack_${cli.name.split(' ')[0]}_${cycle.replace(' ', '_')}.txt`,
    content: lines.join('\n'),
    mimeType: 'text/plain',
    rowCount: cliAscs.length,
    warnings: [],
  };
};
