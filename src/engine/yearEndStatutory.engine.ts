// ============================================================================
// Apxio HRMS — Annual Year-End Statutory Outputs Engine
//   1. Form 16 (Part A + Part B) Printable A4 Certificate (u/s 203)
//   2. TRACES Quarterly 24Q — Q4 Annexure II (.csv)
//   3. Annual Statutory Bonus Register — Form C (.csv)
// 100% Pure TypeScript (Zero React imports — directly reusable in Cloud Phase 3)
// ============================================================================

import type {
  AgencyProfile,
  Associate,
  MinWagesTable,
  PayrollCycle,
} from '../types/hrms.types';
import {
  DEFAULT_MIN_WAGES_TABLE,
  STATUTORY_2026,
  getFinancialYearLabel,
  getTodayIso,
} from '../config/statutory.config';
import type { AssociateFyYtdRow } from './tax.engine';
import { calculateCodeWages } from './codeWages';
import { csvQuote as escCsv, escHtml as esc, inr } from './formatters';
import { buildSalaryComponentsForCodeWages } from './leavePolicyLink.engine';

export interface AnnualBonusFormCRow {
  associateId: string;
  empCode: string;
  fullName: string;
  clientName: string;
  state: string;
  skillLevel: string;
  monthlyStatutoryWage: number;
  stateMinWage: number;
  bonusCalcBase: number;
  eligibleMonths: number;
  statutoryEligible: boolean;
  bonusRatePct: number;
  grossAnnualBonus: number;
  alreadyPaidMonthlyBonus: number;
  netBonusPayable: number;
  remarks: string;
}

const fmtInr = (n: number): string => `₹${Math.round(n).toLocaleString('en-IN')}`;

/**
 * 1. Computes Annual Statutory Bonus Register (Form C — Code on Wages Sec 26 / Bonus Act)
 */
export const computeAnnualBonusFormC = (params: {
  associates: Associate[];
  ytdRows: AssociateFyYtdRow[];
  minWagesTable?: MinWagesTable;
  bonusRatePct?: number;
}): AnnualBonusFormCRow[] => {
  const {
    associates,
    ytdRows,
    minWagesTable = DEFAULT_MIN_WAGES_TABLE,
    bonusRatePct = 8.33,
  } = params;

  const safeRate = Math.min(20, Math.max(8.33, Number(bonusRatePct) || 8.33));
  const ytdByAsc = new Map(ytdRows.map((r) => [r.associateId, r]));

  return associates
    .filter((a) => a.status !== 'Pre-Joining')
    .map((a) => {
      const isApprentice = a.category === 'NAPS Apprentice';
      const monthlyStatutoryWage = Math.round(
        calculateCodeWages(buildSalaryComponentsForCodeWages(a, 1)).codeWages
      );
      const stateWages = minWagesTable[a.state] ?? DEFAULT_MIN_WAGES_TABLE[a.state];
      const stateMinWage = stateWages[a.skillLevel];
      const bonusCalcBase = Math.max(STATUTORY_2026.BONUS_FLOOR_BASE, stateMinWage);
      const statutoryEligible =
        !isApprentice && monthlyStatutoryWage <= STATUTORY_2026.BONUS_ELIGIBILITY_WAGE;

      const ytd = ytdByAsc.get(a.id);
      const eligibleMonths = Math.min(12, Math.max(1, ytd?.monthsElapsed ?? 12));
      const grossAnnualBonus = statutoryEligible
        ? Math.round((bonusCalcBase * (safeRate / 100)) * eligibleMonths)
        : 0;
      const alreadyPaidMonthlyBonus =
        statutoryEligible && a.includeMonthlyBonus
          ? Math.round(bonusCalcBase * STATUTORY_2026.BONUS_MIN_RATE * eligibleMonths)
          : 0;
      const netBonusPayable = Math.max(0, grossAnnualBonus - alreadyPaidMonthlyBonus);

      const remarks = isApprentice
        ? 'Exempt (NAPS Apprentice)'
        : !statutoryEligible
        ? `Not Applicable (Wages ${fmtInr(monthlyStatutoryWage)} > ₹21,000)`
        : a.includeMonthlyBonus
        ? 'Paid Monthly in CTC (Diff Payable if Rate > 8.33%)'
        : 'Payable Annually (Within 8 Months of FY Close)';

      return {
        associateId: a.id,
        empCode: a.empCode,
        fullName: a.fullName,
        clientName: a.clientName,
        state: a.state,
        skillLevel: a.skillLevel,
        monthlyStatutoryWage,
        stateMinWage,
        bonusCalcBase,
        eligibleMonths,
        statutoryEligible,
        bonusRatePct: safeRate,
        grossAnnualBonus,
        alreadyPaidMonthlyBonus,
        netBonusPayable,
        remarks,
      };
    });
};

/** Exports Annual Bonus Register (Form C) CSV */
export const buildAnnualBonusFormCCsv = (
  rows: AnnualBonusFormCRow[],
  cycle: PayrollCycle
): { filename: string; content: string; rowCount: number } => {
  const fyLabel = getFinancialYearLabel(cycle).replace(/\s+/g, '_');
  const header = [
    'SlNo',
    'EmpCode',
    'AssociateName',
    'ClientName',
    'State',
    'SkillLevel',
    'MonthlyStatutoryWageINR',
    'StateMinWageINR',
    'BonusCalcBaseINR',
    'EligibleMonths',
    'StatutoryEligible',
    'BonusRatePct',
    'GrossAnnualBonusINR',
    'AlreadyPaidMonthlyINR',
    'NetBonusPayableINR',
    'Remarks',
  ].join(',');

  const lines = rows.map((r, idx) =>
    [
      idx + 1,
      r.empCode,
      escCsv(r.fullName),
      escCsv(r.clientName),
      escCsv(r.state),
      escCsv(r.skillLevel),
      r.monthlyStatutoryWage,
      r.stateMinWage,
      r.bonusCalcBase,
      r.eligibleMonths,
      r.statutoryEligible ? 'Yes' : 'No',
      r.bonusRatePct,
      r.grossAnnualBonus,
      r.alreadyPaidMonthlyBonus,
      r.netBonusPayable,
      escCsv(r.remarks),
    ].join(',')
  );

  return {
    filename: `Apxio_Annual_Bonus_FormC_${fyLabel}.csv`,
    content: [header, ...lines].join('\n'),
    rowCount: lines.length,
  };
};

/**
 * 2. Exports TRACES Quarterly Form 24Q (Q4 Annexure II — Annual Salary & Tax Breakup) CSV
 */
export const buildQuarterly24QAnnexureIICsv = (
  ytdRows: AssociateFyYtdRow[],
  associates: Associate[],
  cycle: PayrollCycle
): { filename: string; content: string; rowCount: number } => {
  const ascMap = new Map(associates.map((a) => [a.id, a]));
  const fyLabel = getFinancialYearLabel(cycle).replace(/\s+/g, '_');

  const header = [
    'SlNo',
    'EmpCode',
    'EmployeePAN',
    'EmployeeName',
    'ClientName',
    'FinancialYear',
    'TaxRegime',
    'GrossSalaryCurrentEmployerINR',
    'PrevEmployerSalaryINR',
    'TotalGrossSalaryINR',
    'StandardDeductionINR',
    'ProfessionalTaxINR',
    'Sec80C_INR',
    'Sec80D_INR',
    'HRAExemptionINR',
    'NetTaxableIncomeINR',
    'AnnualTaxInclCess4PctINR',
    'PrevEmployerTDS_INR',
    'CurrentEmployerYTD_TDS_INR',
    'BalanceTaxPayableINR',
  ].join(',');

  const lines = ytdRows.map((r, idx) => {
    const asc = ascMap.get(r.associateId);
    const isOld = r.declaration.regime === 'Old';
    const stdDed = isOld ? 50_000 : 75_000;
    const taxableIncome = isOld ? r.tax.oldRegimeTaxable : r.tax.newRegimeTaxable;
    const currGross = Math.max(0, r.projectedAnnualGross - r.declaration.prevEmployerIncome);

    return [
      idx + 1,
      r.empCode,
      (asc?.panNumber || 'PANMISSING').toUpperCase(),
      escCsv(r.fullName),
      escCsv(r.clientName),
      escCsv(r.fyLabel),
      isOld ? 'Old Regime' : 'New Regime (115BAC)',
      currGross,
      r.declaration.prevEmployerIncome,
      r.projectedAnnualGross,
      stdDed,
      isOld ? r.ytdPt : 0,
      isOld ? r.declaration.sec80C : 0,
      isOld ? r.declaration.sec80D : 0,
      isOld ? r.declaration.hraExemption : 0,
      taxableIncome,
      r.tax.chosenAnnualTax,
      r.declaration.prevEmployerTds,
      r.ytdTdsPaid,
      r.tax.remainingTaxPayable,
    ].join(',');
  });

  return {
    filename: `Apxio_24Q_Q4_AnnexureII_${fyLabel}.csv`,
    content: [header, ...lines].join('\n'),
    rowCount: lines.length,
  };
};

/**
 * 3. Generates Printable A4 TRACES-Style Form 16 (Part A + Part B) Certificate HTML
 */
export const buildForm16PartABHtml = (
  row: AssociateFyYtdRow,
  associate: Associate,
  agency: AgencyProfile
): string => {
  const isOld = row.declaration.regime === 'Old';
  const stdDed = isOld ? 50_000 : 75_000;
  const taxableIncome = isOld ? row.tax.oldRegimeTaxable : row.tax.newRegimeTaxable;
  const totalTaxInclCess = row.tax.chosenAnnualTax;
  const baseTax = Math.round(totalTaxInclCess / 1.04);
  const eduCess = Math.max(0, totalTaxInclCess - baseTax);
  const totalTdsDeposited = row.ytdTdsPaid + row.declaration.prevEmployerTds;
  const { q1, q2, q3, q4 } = row.quarters;
  const fyStartNum = Number(row.fyLabel.replace(/[^0-9]/g, '').slice(0, 4)) || 2026;
  const ayLabel = `AY ${fyStartNum + 1}-${String((fyStartNum + 2) % 100).padStart(2, '0')}`;

  return `<!doctype html><html><head><title>Form 16 (${esc(row.fyLabel)}) — ${esc(associate.fullName)}</title>
    <style>
      @page{size:A4 portrait;margin:12mm}
      body{font-family:Inter,system-ui,sans-serif;color:#0f172a;margin:0;padding:12px;font-size:11px;line-height:1.45}
      .hdr{border:2px solid #1e293b;padding:12px;text-align:center;background:#f8fafc}
      .hdr h1{margin:0;font-size:16px;letter-spacing:.03em;color:#1e1b4b}
      .hdr p{margin:3px 0 0;font-size:10px;color:#475569}
      .sec{margin-top:12px;font-weight:800;font-size:11px;background:#eef2ff;color:#312e81;padding:5px 8px;border:1px solid #cbd5e1;border-bottom:none}
      table{width:100%;border-collapse:collapse}
      th,td{border:1px solid #cbd5e1;padding:5px 8px;text-align:left;vertical-align:top}
      th{background:#f1f5f9;font-size:10px;text-transform:uppercase;color:#334155}
      .num{text-align:right;font-family:ui-monospace,monospace}
      .bold{font-weight:800;background:#f8fafc}
      .sign{margin-top:16px;border:1px solid #cbd5e1;padding:10px 12px;display:flex;justify-content:space-between;align-items:flex-end}
      .pbar{display:flex;justify-content:flex-end;gap:8px;margin-bottom:10px} .pbtn{background:#4f46e5;color:#fff;border:0;border-radius:6px;padding:6px 14px;font-weight:700;font-size:11px;cursor:pointer} @media print{.pbar{display:none!important}}
    </style></head><body><div class="pbar"><button type="button" class="pbtn" onclick="window.print()">Print / Save PDF</button><button type="button" class="pbtn" style="background:#334155" onclick="window.close()">Close</button></div>
    <div class="hdr">
      <h1>FORM NO. 16 — PART A &amp; PART B</h1>
      <p>[See Rule 31(1)(a)] • Certificate under Section 203 of the Income-tax Act, 1961 for Tax Deducted at Source on Salary</p>
      <p><strong>${esc(agency.legalName)}</strong> • Financial Year: <strong>${esc(row.fyLabel)}</strong> • Assessment Year: <strong>${esc(ayLabel)}</strong></p>
    </div>

    <div class="sec">PART A — EMPLOYER, EMPLOYEE &amp; QUARTERLY TDS SUMMARY</div>
    <table>
      <tr>
        <td style="width:50%"><strong>Name &amp; Address of Employer (Deductor)</strong><br/>${esc(agency.legalName)}<br/>${esc(agency.address1)}, ${esc(agency.city)} ${esc(agency.pincode)}<br/>PAN: <strong>${esc(agency.pan)}</strong> • TAN: <strong>${esc(agency.tanNumber || '[TAN Pending]')}</strong> • GSTIN: ${esc(agency.gstin)}</td>
        <td style="width:50%"><strong>Name &amp; Details of Employee (Deductee)</strong><br/>${esc(associate.fullName)} (ID: <strong>${esc(associate.empCode)}</strong>)<br/>Client Site: ${esc(associate.clientName)} (${esc(associate.location)})<br/>Employee PAN: <strong>${esc(associate.panNumber || 'PENDING')}</strong> • Regime: <strong>${isOld ? 'Old Regime' : 'New (115BAC)'}</strong></td>
      </tr>
    </table>
    <table style="margin-top:-1px">
      <thead><tr><th>Quarter</th><th>Period</th><th class="num">Amount Paid / Credited</th><th class="num">Tax Deducted</th><th class="num">Tax Deposited</th></tr></thead>
      <tbody>
        <tr><td>Q1</td><td>Apr – Jun</td><td class="num">${fmtInr(q1.gross)}</td><td class="num">${fmtInr(q1.tds)}</td><td class="num">${fmtInr(q1.tds)}</td></tr>
        <tr><td>Q2</td><td>Jul – Sep</td><td class="num">${fmtInr(q2.gross)}</td><td class="num">${fmtInr(q2.tds)}</td><td class="num">${fmtInr(q2.tds)}</td></tr>
        <tr><td>Q3</td><td>Oct – Dec</td><td class="num">${fmtInr(q3.gross)}</td><td class="num">${fmtInr(q3.tds)}</td><td class="num">${fmtInr(q3.tds)}</td></tr>
        <tr><td>Q4</td><td>Jan – Mar</td><td class="num">${fmtInr(q4.gross)}</td><td class="num">${fmtInr(q4.tds)}</td><td class="num">${fmtInr(q4.tds)}</td></tr>
        <tr class="bold"><td colspan="2">Total (Current Employer YTD)</td><td class="num">${fmtInr(row.ytdGross)}</td><td class="num">${fmtInr(row.ytdTdsPaid)}</td><td class="num">${fmtInr(row.ytdTdsPaid)}</td></tr>
      </tbody>
    </table>

    <div class="sec">PART B — DETAILS OF SALARY PAID, DEDUCTIONS &amp; TAX COMPUTATION (${isOld ? 'OLD REGIME' : 'NEW REGIME u/s 115BAC'})</div>
    <table>
      <thead><tr><th style="width:72%">Particulars</th><th class="num">Amount (INR)</th></tr></thead>
      <tbody>
        <tr><td>1. Gross Salary u/s 17(1) — Projected Annual (Current Employer)</td><td class="num">${fmtInr(Math.max(0, row.projectedAnnualGross - row.declaration.prevEmployerIncome))}</td></tr>
        <tr><td>2. Reported Income from Previous Employer(s)</td><td class="num">${fmtInr(row.declaration.prevEmployerIncome)}</td></tr>
        <tr class="bold"><td>3. Total Gross Salary (1 + 2)</td><td class="num">${fmtInr(row.projectedAnnualGross)}</td></tr>
        <tr><td>4. Less: Standard Deduction u/s 16(ia)</td><td class="num">-${fmtInr(stdDed)}</td></tr>
        <tr><td>5. Less: Professional Tax u/s 16(iii) ${isOld ? '' : '(N/A under New Regime)'}</td><td class="num">-${fmtInr(isOld ? row.ytdPt : 0)}</td></tr>
        <tr><td>6. Less: HRA Exemption u/s 10(13A) ${isOld ? '' : '(N/A under New Regime)'}</td><td class="num">-${fmtInr(isOld ? row.declaration.hraExemption : 0)}</td></tr>
        <tr><td>7. Less: Chapter VI-A Deductions — Sec 80C (${fmtInr(isOld ? row.declaration.sec80C : 0)}) + Sec 80D (${fmtInr(isOld ? row.declaration.sec80D : 0)}) + Other (${fmtInr(isOld ? row.declaration.otherDeductions : 0)})</td><td class="num">-${fmtInr(isOld ? row.declaration.sec80C + row.declaration.sec80D + row.declaration.otherDeductions : 0)}</td></tr>
        <tr class="bold"><td>8. Net Taxable Income (Rounded u/s 288A)</td><td class="num">${fmtInr(taxableIncome)}</td></tr>
        <tr><td>9. Tax on Total Income (After Sec 87A Rebate / Marginal Relief)</td><td class="num">${fmtInr(baseTax)}</td></tr>
        <tr><td>10. Add: Health &amp; Education Cess @ 4%</td><td class="num">${fmtInr(eduCess)}</td></tr>
        <tr class="bold"><td>11. Total Annual Tax Payable (9 + 10)</td><td class="num">${fmtInr(totalTaxInclCess)}</td></tr>
        <tr><td>12. Less: Total TDS Deducted (Current Employer ${fmtInr(row.ytdTdsPaid)} + Prev Employer ${fmtInr(row.declaration.prevEmployerTds)})</td><td class="num">-${fmtInr(totalTdsDeposited)}</td></tr>
        <tr class="bold"><td>13. Net Tax Payable / (Refundable)</td><td class="num">${fmtInr(row.tax.remainingTaxPayable)}</td></tr>
      </tbody>
    </table>

    <div class="sign">
      <div style="font-size:10px;color:#475569">
        <strong>Verification:</strong> Certified that the tax deducted above has been/will be deposited to the credit of the Central Government.<br/>
        Place: ${esc(agency.city)} • Issue Date: ${esc(getTodayIso())} • Contact: ${esc(agency.hrEmail)}
      </div>
      <div style="text-align:right">
        <div style="font-weight:800">${esc(agency.signatoryName)}</div>
        <div style="font-size:10px;color:#475569">${esc(agency.signatoryTitle)}</div>
        <div style="font-size:10px;color:#475569">For ${esc(agency.legalName)}</div>
      </div>
    </div>
    </body></html>`;
};

// ============================================================================
// Official Form 16 (Part B — Annexure) HTML / PDF Generator (merged from form16PartB.engine.ts)
// ============================================================================

export interface Form16PartBInput {
  associate: Associate;
  agency: AgencyProfile;
  fyLabel: string;
  regime: 'New' | 'Old';
  ytdGross: number;
  ytdEpf: number;
  ytdPt: number;
  ytdTdsPaid: number;
}

const computeNewRegimeTax2026 = (taxableIncome: number): { slabTax: number; rebate87A: number; cess: number; total: number } => {
  const ti = Math.max(0, Math.round(taxableIncome));
  let slabTax = 0;
  if (ti > 2_400_000) slabTax += (ti - 2_400_000) * 0.30;
  if (ti > 2_000_000) slabTax += (Math.min(ti, 2_400_000) - 2_000_000) * 0.25;
  if (ti > 1_600_000) slabTax += (Math.min(ti, 2_000_000) - 1_600_000) * 0.20;
  if (ti > 1_200_000) slabTax += (Math.min(ti, 1_600_000) - 1_200_000) * 0.15;
  if (ti > 800_000) slabTax += (Math.min(ti, 1_200_000) - 800_000) * 0.10;
  if (ti > 400_000) slabTax += (Math.min(ti, 800_000) - 400_000) * 0.05;
  slabTax = Math.round(slabTax);
  let rebate87A = 0;
  if (ti <= 1_200_000) {
    rebate87A = Math.min(slabTax, 60_000);
  } else {
    // Sec. 87A Marginal Relief when taxable income slightly exceeds ₹12,00,000
    const excessOver12L = ti - 1_200_000;
    if (slabTax > excessOver12L) {
      rebate87A = slabTax - excessOver12L;
    }
  }
  const afterRebate = Math.max(0, slabTax - rebate87A);
  const cess = Math.round(afterRebate * 0.04);
  return { slabTax, rebate87A, cess, total: afterRebate + cess };
};

const computeOldRegimeTaxOnTaxable = (taxableIncome: number): { slabTax: number; rebate87A: number; cess: number; total: number } => {
  const ti = Math.max(0, Math.round(taxableIncome));
  let slabTax = 0;
  if (ti > 1_000_000) {
    slabTax = 112_500 + (ti - 1_000_000) * 0.30;
  } else if (ti > 500_000) {
    slabTax = 12_500 + (ti - 500_000) * 0.20;
  } else if (ti > 250_000) {
    slabTax = (ti - 250_000) * 0.05;
  }
  slabTax = Math.round(slabTax);
  const rebate87A = ti <= 500_000 ? Math.min(slabTax, 12_500) : 0;
  const afterRebate = Math.max(0, slabTax - rebate87A);
  const cess = Math.round(afterRebate * 0.04);
  return { slabTax, rebate87A, cess, total: afterRebate + cess };
};

export const buildForm16PartBHtml = (input: Form16PartBInput): string => {
  const { associate, agency, fyLabel, regime, ytdGross, ytdEpf, ytdPt, ytdTdsPaid } = input;
  const agencyExt = agency as unknown as Record<string, string | undefined>;
  const agencyAddress =
    agencyExt.registeredAddress || agencyExt.address || agencyExt.officeAddress || agency.state;
  const agencyTan = agencyExt.tan || agencyExt.tanNumber || 'ON RECORD';
  const signatoryName =
    agencyExt.authorizedSignatoryName ||
    agencyExt.signatoryName ||
    agencyExt.authorizedSignatory ||
    'Authorized Signatory';
  const signatoryTitle =
    agencyExt.authorizedSignatoryTitle ||
    agencyExt.signatoryTitle ||
    agencyExt.signatoryDesignation ||
    'Authorized Signatory';
  const isNew = regime === 'New';
  const stdDeduction = isNew ? 75_000 : 50_000;
  const ptDeduction = isNew ? 0 : ytdPt;
  const sec16Total = stdDeduction + ptDeduction;
  const incomeChargeable = Math.max(0, ytdGross - sec16Total);
  const chap6ADeduction = isNew ? 0 : Math.min(150_000, ytdEpf);
  const totalTaxableIncome = Math.max(0, Math.round((incomeChargeable - chap6ADeduction) / 10) * 10);
  const tax = isNew ? computeNewRegimeTax2026(totalTaxableIncome) : computeOldRegimeTaxOnTaxable(totalTaxableIncome);
  const ayStart = Number(fyLabel.match(/20\d\d/)?.[0] ?? 2026) + 1;
  const ayLabel = `${ayStart}-${String((ayStart + 1) % 100).padStart(2, '0')}`;
  const issuedOn = getTodayIso();

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Form 16 (Part B) — ${esc(associate.fullName)} (${esc(fyLabel)})</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; padding: 20px; background: #fff; font-size: 11px; }
  .sheet { max-width: 820px; margin: 0 auto; border: 1.5px solid #1e293b; padding: 18px 22px; }
  .hdr { text-align: center; border-bottom: 1.5px solid #1e293b; padding-bottom: 10px; margin-bottom: 12px; }
  .hdr h1 { margin: 0; font-size: 16px; letter-spacing: 0.4px; }
  .hdr p { margin: 3px 0 0; font-size: 10px; color: #334155; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  th, td { border: 1px solid #94a3b8; padding: 5px 8px; vertical-align: top; }
  th { background: #f1f5f9; text-align: left; font-weight: 700; }
  .num { text-align: right; font-family: Consolas, monospace; white-space: nowrap; }
  .bold { font-weight: 700; }
  .hl { background: #eff6ff; font-weight: 700; }
  .verif { margin-top: 14px; border: 1px solid #94a3b8; padding: 10px 12px; font-size: 10.5px; line-height: 1.5; }
  .sig-row { display: flex; justify-content: space-between; margin-top: 22px; font-size: 10.5px; }
  .no-print { text-align: right; margin-bottom: 10px; }
  .no-print button { background: #4f46e5; color: #fff; border: 0; border-radius: 6px; padding: 7px 14px; font-weight: 700; cursor: pointer; }
  @media print { .no-print { display: none; } body { padding: 0; } .sheet { border: 1px solid #000; } }
</style>
</head>
<body>
  <div class="no-print">
    <button onclick="window.print()">Print / Save Official PDF</button>
  </div>
  <div class="sheet">
    <div class="hdr">
      <h1>FORM NO. 16 — PART B (ANNEXURE)</h1>
      <p>[See Rule 31(1)(a) of the Income-tax Rules, 1962 • Section 203 of the Income-tax Act, 1961]</p>
      <p><strong>Details of Salary Paid and Any Other Income and Tax Deducted</strong> • Financial Year: <strong>${esc(fyLabel)}</strong> | Assessment Year: <strong>${esc(ayLabel)}</strong></p>
    </div>

    <table>
      <tr>
        <th style="width:50%">Name &amp; Address of the Employer / Deductor</th>
        <th style="width:50%">Name &amp; Designation of the Employee</th>
      </tr>
      <tr>
        <td>
          <strong>${esc(agency.legalName)}</strong><br/>
          ${esc(agencyAddress)}<br/>
          PAN: <strong>${esc(agency.pan)}</strong> | TAN: <strong>${esc(agencyTan)}</strong>
        </td>
        <td>
          <strong>${esc(associate.fullName)}</strong> (${esc(associate.empCode || associate.applicationRef)})<br/>
          ${esc(associate.role)} — Deputed at ${esc(associate.clientName)}<br/>
          PAN: <strong>${esc(associate.panNumber || 'PENDING')}</strong> | Regime: <strong>${isNew ? 'New u/s 115BAC' : 'Old Regime'}</strong>
        </td>
      </tr>
    </table>

    <table>
      <thead>
        <tr>
          <th style="width:6%">Sl.</th>
          <th>Particulars of Salary &amp; Tax Computation</th>
          <th class="num" style="width:20%">Amount (₹)</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>1.</td><td class="bold">Gross Salary u/s 17(1) (YTD Earned Gross)</td><td class="num bold">${inr(ytdGross)}</td></tr>
        <tr><td>2.</td><td>Less: Allowances exempt u/s 10 (HRA / LTA — if applicable)</td><td class="num">${inr(0)}</td></tr>
        <tr><td>3.</td><td>Total Salary received from current employer (1 − 2)</td><td class="num">${inr(ytdGross)}</td></tr>
        <tr><td>4(a).</td><td>Less: Standard Deduction u/s 16(ia) (${isNew ? '₹75,000 New Regime' : '₹50,000 Old Regime'})</td><td class="num">${inr(stdDeduction)}</td></tr>
        <tr><td>4(b).</td><td>Less: Tax on Employment (Professional Tax) u/s 16(iii)</td><td class="num">${inr(ptDeduction)}</td></tr>
        <tr class="hl"><td>5.</td><td>Income Chargeable under the head "Salaries" (3 − 4)</td><td class="num">${inr(incomeChargeable)}</td></tr>
        <tr><td>6.</td><td>Less: Deductions under Chapter VI-A (Sec 80C EPF — Old Regime only)</td><td class="num">${inr(chap6ADeduction)}</td></tr>
        <tr class="hl"><td>7.</td><td>Total Taxable Income (Rounded u/s 288A)</td><td class="num">${inr(totalTaxableIncome)}</td></tr>
        <tr><td>8.</td><td>Tax on Total Income (${esc(fyLabel)} ${isNew ? 'New Regime 115BAC' : 'Old Regime'} Slabs)</td><td class="num">${inr(tax.slabTax)}</td></tr>
        <tr><td>9.</td><td>${isNew ? 'Less: Rebate / Marginal Relief u/s 87A (≤ ₹12,00,000 under 115BAC)' : 'Less: Rebate u/s 87A (applicable if taxable income ≤ ₹5,00,000 under Old Regime)'}</td><td class="num">-${inr(tax.rebate87A)}</td></tr>
        <tr><td>10.</td><td>Add: Health and Education Cess @ 4%</td><td class="num">${inr(tax.cess)}</td></tr>
        <tr class="hl"><td>11.</td><td>Total Tax Payable (8 − 9 + 10)</td><td class="num">${inr(tax.total)}</td></tr>
        <tr><td>12.</td><td class="bold">Total TDS Deducted &amp; Deposited (YTD)</td><td class="num bold">${inr(ytdTdsPaid)}</td></tr>
        <tr><td>13.</td><td>Balance Tax Payable / (Refundable)</td><td class="num">${inr(tax.total - ytdTdsPaid)}</td></tr>
      </tbody>
    </table>

    <div class="verif">
      <strong>Verification:</strong> I, <strong>${esc(signatoryName)}</strong> (${esc(signatoryTitle)}), working in the capacity of Authorized Signatory for <strong>${esc(agency.legalName)}</strong>, do hereby certify that the information given above is true, complete and correct and is based on the books of account, documents, TDS statements, and other available records.
      <div class="sig-row">
        <div>Place: <strong>${esc(agency.state)}</strong><br/>Date: <strong>${esc(issuedOn)}</strong></div>
        <div style="text-align:right">
          <strong>${esc(signatoryName)}</strong><br/>
          ${esc(signatoryTitle)} • ${esc(agency.legalName)}<br/>
          <span style="font-size:9px;color:#64748b">System-generated Part B Annexure (Attach TRACES Part A for final filing)</span>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
};
