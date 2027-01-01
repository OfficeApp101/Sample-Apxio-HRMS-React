// ============================================================================
// Apxio PeopleTech Private Limited — Official Branded A4 Print / PDF Engine
// Brand Spec:
//   • Electric Indigo: #4F46E5 | Emerald Mint: #10B981 | Body Slate: #1E293B
//   • Top & Bottom Brand Ribbons + /brand/apxio-logo-primary.svg Header
//   • /brand/apxio-hr-signature-seal.svg Signatory & Official HR Seal Block
//   • Live Editable Agency Profile Footer (Address, CIN, GSTIN, HR Email)
//   • Clickwrap e-Sign Verification Audit Footer
// ============================================================================
import type { AbscondingCase } from '../services/ops.store';
import type {
  AgencyProfile,
  Associate,
  AssociateLeaveRecord,
  ClientAccount,
  FnfRecord,
  JoiningKitDocKey,
  AnyLetterKey,
  MinWagesTable,
  PayrollCycle,
  PayrollRow,
} from '../types/hrms.types';
import {
  AGENCY_PROFILE,
  CYCLE_META,
  DEFAULT_MIN_WAGES_TABLE,
  addWorkingDaysIso,
  getTodayIso,
} from '../config/statutory.config';
import { JOINING_KIT_META, LETTER_META } from '../config/documents.config';
import type { ClickwrapSignatureRecord } from '../services/clickwrap.store';
import {
  buildAbscondingNoticeFilename,
  buildFnfFilename,
  buildJoiningKitFilename,
  buildLetterFilename,
  buildPayslipFilename,
  buildSalaryQuoteFilename,
} from './fileNaming';
import { escHtml as esc, inr, sumStructure } from './formatters';
import { normalizeInsuranceTagLabel } from './leavePolicyLink.engine';
import { computePayroll } from './payroll.engine';
import { calcFnf } from './fnf.engine';
import { inrToWords } from './documents.engine';
import { maskBankAccount } from './validators.engine';
/** Safely renders **bold**, __underline__, and *italic* inline markers AFTER HTML escaping */
const formatInlineRich = (raw: string): string =>
  esc(raw)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<u>$1</u>')
    .replace(/(^|[\s(>])\*([^\s*][^*]*?)\*(?=[\s).,;:!?<]|$)/g, '$1<em>$2</em>');
const getOrigin = (): string =>
  typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
const SHARED_A4_CSS = `
  @page { size: A4 portrait; margin: 12mm 14mm 14mm 14mm; }
  * { box-sizing: border-box; }
  body {
    font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    color: #1E293B;
    background: #F1F5F9;
    margin: 0;
    padding: 20px;
    font-size: 11px;
    line-height: 1.5;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sheet {
    max-width: 794px;
    margin: 0 auto;
    background: #FFFFFF;
    border-radius: 8px;
    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.12);
    overflow: hidden;
  }
  .ribbon-top {
    height: 6px;
    background: linear-gradient(90deg, #4F46E5 0%, #6466EE 65%, #10B981 100%);
  }
  .ribbon-bottom {
    height: 5px;
    background: linear-gradient(90deg, #10B981 0%, #4F46E5 100%);
  }
  .inner { padding: 20px 28px 22px; }
  .lh-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-bottom: 12px;
    border-bottom: 1.5px solid #E2E8F0;
    margin-bottom: 14px;
  }
  .lh-logo { height: 42px; width: auto; display: block; }
  .lh-right { text-align: right; }
  .lh-dept {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.14em;
    color: #4F46E5;
    text-transform: uppercase;
  }
  .lh-entity { font-size: 11px; font-weight: 700; color: #0F172A; margin-top: 2px; }
  .lh-sub { font-size: 9.5px; color: #64748B; }
  .doc-banner {
    background: #F7F8FA;
    border-left: 4px solid #4F46E5;
    border-top: 1px solid #E2E8F0;
    border-right: 1px solid #E2E8F0;
    border-bottom: 1px solid #E2E8F0;
    padding: 9px 14px;
    margin-bottom: 14px;
    border-radius: 0 6px 6px 0;
  }
  .doc-title {
    font-size: 14px;
    font-weight: 900;
    color: #0F172A;
    letter-spacing: 0.02em;
    margin: 0;
  }
  .doc-sub {
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: #4F46E5;
    text-transform: uppercase;
    margin-top: 2px;
  }
  .meta-grid {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 14px;
    font-size: 10.5px;
  }
  .meta-grid td {
    border: 1px solid #E2E8F0;
    padding: 5px 9px;
    vertical-align: top;
  }
  .meta-lbl {
    font-size: 9px;
    font-weight: 700;
    color: #64748B;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    display: block;
  }
  .meta-val { font-weight: 700; color: #0F172A; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .sec-hdr {
    font-size: 11px;
    font-weight: 800;
    color: #312E81;
    background: #EEF2FF;
    border: 1px solid #C7D2FE;
    padding: 5px 10px;
    margin: 14px 0 8px;
    border-radius: 4px;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  table.data-tbl {
    width: 100%;
    border-collapse: collapse;
    margin: 8px 0 12px;
    font-size: 10.5px;
  }
  table.data-tbl th {
    background: #F1F5F9;
    color: #334155;
    font-size: 9.5px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    border: 1px solid #CBD5E1;
    padding: 6px 8px;
    text-align: left;
  }
  table.data-tbl td {
    border: 1px solid #E2E8F0;
    padding: 5.5px 8px;
    vertical-align: top;
  }
  .num { text-align: right !important; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .row-sub td { background: #F8FAFC; font-weight: 800; border-top: 1.5px solid #94A3B8; }
  .row-total td { background: #EEF2FF; color: #1E1B4B; font-weight: 900; border-top: 1.5px solid #4F46E5; }
  .row-net td { background: #ECFDF5; color: #065F46; font-weight: 900; border-top: 1.5px solid #10B981; }
  .net-callout {
    background: linear-gradient(135deg, #ECFDF5 0%, #EEF2FF 100%);
    border: 1.5px solid #10B981;
    border-radius: 8px;
    padding: 11px 14px;
    margin: 12px 0;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .sig-block {
    margin-top: 18px;
    padding-top: 12px;
    border-top: 1px solid #E2E8F0;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
    page-break-inside: avoid;
  }
  .sig-img { height: 118px; width: auto; display: block; }
  .accept-box {
    margin-top: 14px;
    border: 1px solid #CBD5E1;
    border-radius: 6px;
    padding: 10px 12px;
    background: #F8FAFC;
    page-break-inside: avoid;
  }
  .esign-badge {
    margin-top: 10px;
    border: 1px solid #10B981;
    background: #ECFDF5;
    color: #065F46;
    border-radius: 6px;
    padding: 7px 10px;
    font-size: 9.5px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .lh-footer {
    margin-top: 18px;
    padding-top: 9px;
    border-top: 1px solid #E2E8F0;
    font-size: 9px;
    color: #64748B;
    display: flex;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }
  .letter-body p { margin: 0 0 7px; text-align: justify; }
  .letter-body .bullet-line { padding-left: 12px; margin: 0 0 4px; }
  .letter-body .callout-box {
    background: #EEF2FF;
    border-left: 3.5px solid #4F46E5;
    padding: 8px 12px;
    border-radius: 4px;
    margin: 9px 0;
    font-size: 10.5px;
    color: #1E293B;
    page-break-inside: avoid;
  }
  .letter-body .check-line {
    padding-left: 4px;
    margin: 0 0 4px;
    display: flex;
    gap: 6px;
    align-items: flex-start;
  }
  .letter-body .chk-sq {
    display: inline-block;
    width: 10px;
    height: 10px;
    min-width: 10px;
    border: 1.2px solid #475569;
    border-radius: 2px;
    margin-top: 2px;
  }
  .letter-body table.info-tbl {
    width: 100%;
    border-collapse: collapse;
    margin: 7px 0 10px;
    font-size: 10px;
    page-break-inside: avoid;
  }
  .letter-body table.info-tbl th {
    background: #1E293B;
    color: #FFFFFF;
    text-align: left;
    padding: 5px 8px;
    font-size: 9.5px;
    font-weight: 700;
  }
  .letter-body table.info-tbl td {
    padding: 5px 8px;
    border: 1px solid #CBD5E1;
    vertical-align: top;
  }
  .letter-body table.info-tbl tr:nth-child(even) td { background: #F8FAFC; }
  .row-part-hdr td {
    background: #F1F5F9;
    color: #312E81;
    font-weight: 800;
    font-size: 9.5px;
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  .letter-body .clause-title {
    font-size: 11px;
    font-weight: 800;
    color: #312E81;
    margin: 11px 0 4px;
    padding-bottom: 2px;
    border-bottom: 1px solid #E2E8F0;
  }
  .print-bar {
    max-width: 794px;
    margin: 0 auto 12px;
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .print-btn {
    background: #4F46E5;
    color: #FFFFFF;
    border: none;
    border-radius: 8px;
    padding: 8px 16px;
    font-weight: 700;
    font-size: 12px;
    cursor: pointer;
  }
  @media print {
    body { background: #FFFFFF; padding: 0; }
    .sheet { box-shadow: none; border-radius: 0; max-width: 100%; }
    .print-bar { display: none !important; }
    .inner { padding: 10px 6px 12px; }
  }
`;
const buildLetterheadHeader = (agency: AgencyProfile, deptLabel = 'HUMAN RESOURCES'): string => {
  const origin = getOrigin();
  return `
    <div class="lh-header">
      <div>
        <img src="${origin}/brand/apxio-logo-primary.svg" alt="${esc(agency.tradeName)}" class="lh-logo" />
      </div>
      <div class="lh-right">
        <div class="lh-dept">${esc(deptLabel)}</div>
        <div class="lh-entity">${esc(agency.legalName)}</div>
        <div class="lh-sub">GSTIN: ${esc(agency.gstin)} • ${esc(agency.hrEmail)}</div>
      </div>
    </div>
  `;
};
const buildLetterheadFooter = (agency: AgencyProfile, note?: string): string => {
  const cleanField = (v?: string): string => {
    const t = (v ?? '').trim();
    return t && !t.startsWith('[') ? t : '';
  };
  const addrParts = cleanField(agency.registeredOfficeAddress)
    ? [cleanField(agency.registeredOfficeAddress)]
    : [cleanField(agency.address1), [cleanField(agency.city), cleanField(agency.pincode)].filter(Boolean).join(' - ')].filter(Boolean);
  const cinClean = cleanField(agency.cin);
  const leftParts = [`<strong>${esc(agency.legalName)}</strong>`];
  if (addrParts.length > 0) leftParts.push(`Regd. Office: ${esc(addrParts.join(', '))}`);
  const rightParts: string[] = [];
  if (cinClean) rightParts.push(`CIN: ${esc(cinClean)}`);
  if (cleanField(agency.ptRegNumber)) rightParts.push(`PT: ${esc(cleanField(agency.ptRegNumber))}`);
  rightParts.push(esc(note ?? agency.hrEmail));
  return `
  <div class="lh-footer">
    <span>${leftParts.join(' • ')}</span>
    <span>${rightParts.join(' • ')}</span>
  </div>
`;
};
const buildSignatoryBlock = (
  agency: AgencyProfile,
  clickwrap?: ClickwrapSignatureRecord
): string => {
  const origin = getOrigin();
  return `
    <div class="sig-block">
      <div>
        <div style="font-size:10px;font-weight:700;color:#475569;margin-bottom:4px;">For ${esc(agency.legalName)}</div>
        <img src="${origin}/brand/apxio-hr-signature-seal.svg" alt="Authorized Signatory & Official HR Seal" class="sig-img" />
      </div>
      <div style="text-align:right;font-size:10px;color:#475569;">
        <div style="font-weight:800;color:#0F172A;font-size:11px;">${esc(agency.signatoryName)}</div>
        <div>${esc(agency.signatoryTitle)}</div>
        <div style="color:#10B981;font-weight:700;margin-top:3px;">VERIFIED DIGITAL HR RECORD</div>
        <div style="font-size:9px;color:#64748B;">Verify: ${esc(agency.hrEmail)}</div>
      </div>
    </div>
    ${
      clickwrap
        ? `<div class="esign-badge">
            ✓ DIGITALLY ACKNOWLEDGED VIA APXIO CLICKWRAP e-SIGN • Signer: <strong>${esc(clickwrap.signerName)}</strong> (${esc(clickwrap.empCodeOrRef)}) • Timestamp (UTC): ${esc(clickwrap.signedAtIso)} • Hash: <strong>${esc(clickwrap.auditHash)}</strong>
          </div>`
        : ''
    }
  `;
};
const buildAnnexureASalaryHtml = (
  asc: Associate,
  cycle: PayrollCycle,
  fnfLwd?: string,
  minWagesTable: MinWagesTable = DEFAULT_MIN_WAGES_TABLE
): string => {
  const days = CYCLE_META[cycle].daysInMonth;
  const pr = computePayroll(
    { ...asc, payableDays: days, billableDays: days, totalDays: days, overtimeHours: 0, arrearsAmount: 0 },
    cycle,
    fnfLwd,
    minWagesTable
  );
  const full = asc.salaryStructure;
  const gross = sumStructure(full) || asc.monthlyGross;
  const erStat =
    pr.epfEmployer +
    pr.edliAndAdmin +
    pr.esicEmployer +
    pr.lwfEmployer +
    pr.bonusProvision +
    pr.gratuityProvision +
    (pr.lwwProvision ?? 0);
  const totalCtc = gross + erStat + asc.insuranceMonthlyCost;
  const partARows = [
    `<tr><td>Basic Salary + DA</td><td class="num">${inr(full.basic)}</td><td class="num">${inr(full.basic * 12)}</td><td>Code on Wages (Base for statutory)</td></tr>`,
    ...(full.hra > 0
      ? [`<tr><td>House Rent Allowance (HRA)</td><td class="num">${inr(full.hra)}</td><td class="num">${inr(full.hra * 12)}</td><td>State / Metro HRA Policy</td></tr>`]
      : []),
    ...(full.specialAllowance > 0
      ? [`<tr><td>Special Allowance</td><td class="num">${inr(full.specialAllowance)}</td><td class="num">${inr(full.specialAllowance * 12)}</td><td>Fixed Balancing Allowance</td></tr>`]
      : []),
    ...full.customComponents
      .filter((c) => c.amount > 0)
      .map(
        (c) => `<tr>
          <td>${esc(c.name)}</td>
          <td class="num">${inr(c.amount)}</td>
          <td class="num">${inr(c.amount * 12)}</td>
          <td>Client / Role Component</td>
        </tr>`
      ),
  ].join('');
  const partBRows = [
    ...(pr.epfEmployer > 0
      ? [`<tr><td>Employer Contribution to EPF (12%)</td><td class="num">${inr(pr.epfEmployer)}</td><td class="num">${inr(pr.epfEmployer * 12)}</td><td>EPFO Statutory Contribution</td></tr>`]
      : []),
    ...(pr.edliAndAdmin > 0
      ? [`<tr><td>Employer EDLI &amp; Admin Charges (1%)</td><td class="num">${inr(pr.edliAndAdmin)}</td><td class="num">${inr(pr.edliAndAdmin * 12)}</td><td>EPFO Scheme 1976</td></tr>`]
      : []),
    ...(pr.esicEmployer > 0
      ? [`<tr><td>Employer ESIC Contribution (3.25%)</td><td class="num">${inr(pr.esicEmployer)}</td><td class="num">${inr(pr.esicEmployer * 12)}</td><td>ESIC Act, 1948</td></tr>`]
      : []),
    ...(pr.lwfEmployer > 0
      ? [`<tr><td>Employer LWF Contribution</td><td class="num">${inr(pr.lwfEmployer)}</td><td class="num">${inr(pr.lwfEmployer * 12)}</td><td>${esc(pr.lwfNote || 'State LWF Act')}</td></tr>`]
      : []),
    ...(pr.bonusProvision > 0
      ? [`<tr><td>${esc(pr.bonusLabel ?? 'Monthly Statutory Bonus (8.33%)')}</td><td class="num">${inr(pr.bonusProvision)}</td><td class="num">${inr(pr.bonusProvision * 12)}</td><td>Code on Wages / Bonus</td></tr>`]
      : []),
    ...(pr.gratuityProvision > 0
      ? [`<tr><td>Provisional Gratuity Accrual (4.81%)</td><td class="num">${inr(pr.gratuityProvision)}</td><td class="num">${inr(pr.gratuityProvision * 12)}</td><td>Notional — tenure eligibility applies</td></tr>`]
      : []),
    ...((pr.lwwProvision ?? 0) > 0
      ? [`<tr><td>Leave With Wages Provision (LWW_PROVISION)</td><td class="num">${inr(pr.lwwProvision ?? 0)}</td><td class="num">${inr((pr.lwwProvision ?? 0) * 12)}</td><td>Client Opt-In (${esc(pr.lwwWageBaseUsed || 'CODE_WAGES')})</td></tr>`]
      : []),
    ...(asc.insuranceMonthlyCost > 0
      ? [`<tr><td>Group Insurance (${esc(asc.insuranceTags.map(normalizeInsuranceTagLabel).join(', ') || 'GMC/GPA')})</td><td class="num">${inr(asc.insuranceMonthlyCost)}</td><td class="num">${inr(asc.insuranceMonthlyCost * 12)}</td><td>100% Employer Funded</td></tr>`]
      : []),
  ].join('');
  const partCRows = [
    ...(pr.epfEmployee > 0
      ? [`<tr><td>Employee EPF Contribution (12%)</td><td class="num">${inr(pr.epfEmployee)}</td><td class="num">${inr(pr.epfEmployee * 12)}</td><td>Statutory PF Deduction</td></tr>`]
      : []),
    ...((pr.vpfEmployee ?? 0) > 0
      ? [`<tr><td>Voluntary Provident Fund (VPF)</td><td class="num">${inr(pr.vpfEmployee ?? 0)}</td><td class="num">${inr((pr.vpfEmployee ?? 0) * 12)}</td><td>Associate Opted</td></tr>`]
      : []),
    ...(pr.esicEmployee > 0
      ? [`<tr><td>Employee ESIC Contribution (0.75%)</td><td class="num">${inr(pr.esicEmployee)}</td><td class="num">${inr(pr.esicEmployee * 12)}</td><td>ESIC Act, 1948</td></tr>`]
      : []),
    ...(pr.professionalTax > 0
      ? [`<tr><td>State Professional Tax (PT)</td><td class="num">${inr(pr.professionalTax)}</td><td class="num">${inr(pr.professionalTax * 12)}</td><td>${esc(pr.ptNote || `${asc.state} Slab`)}</td></tr>`]
      : []),
    ...(pr.lwfEmployee > 0
      ? [`<tr><td>Employee LWF Contribution</td><td class="num">${inr(pr.lwfEmployee)}</td><td class="num">${inr(pr.lwfEmployee * 12)}</td><td>${esc(pr.lwfNote || 'State LWF Act')}</td></tr>`]
      : []),
    ...(pr.tdsEstimated > 0
      ? [`<tr><td>Estimated Income Tax (TDS)</td><td class="num">${inr(pr.tdsEstimated)}</td><td class="num">${inr(pr.tdsEstimated * 12)}</td><td>Indicative — depends on tax regime</td></tr>`]
      : []),
  ].join('');
  return `
    <table class="data-tbl">
      <thead>
        <tr>
          <th style="width:40%">Compensation Component</th>
          <th class="num" style="width:17%">Monthly (INR)</th>
          <th class="num" style="width:18%">Annual (INR)</th>
          <th style="width:25%">Statutory / Policy Basis</th>
        </tr>
      </thead>
      <tbody>
        <tr class="row-part-hdr"><td colspan="4">Part A — Fixed Monthly Earnings</td></tr>
        ${partARows}
        <tr class="row-sub"><td>Sub-Total (A) — Monthly Gross Salary</td><td class="num">${inr(gross)}</td><td class="num">${inr(gross * 12)}</td><td>Fixed monthly earnings</td></tr>
        <tr class="row-part-hdr"><td colspan="4">Part B — Employer Statutory &amp; Retiral Benefits</td></tr>
        ${partBRows || '<tr><td colspan="4" style="color:#64748B;">No additional employer statutory contributions applicable.</td></tr>'}
        <tr class="row-total"><td>TOTAL COST TO COMPANY (CTC = A + B)</td><td class="num">${inr(totalCtc)}</td><td class="num">${inr(totalCtc * 12)}</td><td>Incl. applicable retirals &amp; insurance</td></tr>
        <tr class="row-part-hdr"><td colspan="4">Part C — Estimated Employee Deductions (Indicative)</td></tr>
        ${partCRows || '<tr><td colspan="4" style="color:#64748B;">Nil statutory deductions applicable at this wage level.</td></tr>'}
        <tr class="row-net"><td>Estimated Net In-Hand Take-Home (A − C)</td><td class="num">${inr(pr.netTakeHome)}</td><td class="num">${inr(pr.netTakeHome * 12)}</td><td>Total Deductions: ${inr(pr.totalDeductions)}/mo</td></tr>
      </tbody>
    </table>
  `;
};
const wrapA4Html = (docTitle: string, innerHtml: string): string => `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(docTitle)}</title>
  <style>${SHARED_A4_CSS}</style>
</head>
<body>
  <div class="print-bar">
    <button type="button" class="print-btn" onclick="window.print()">Print / Save PDF</button>
    <button type="button" class="print-btn" style="background:#334155;margin-left:8px" onclick="window.close()">Close</button>
  </div>
  <div class="sheet">
    <div class="ribbon-top"></div>
    <div class="inner">${innerHtml}</div>
    <div class="ribbon-bottom"></div>
  </div>
</body>
</html>`;
/** Opens any branded A4 HTML document in a clean preview/print window */
export const openBrandedPrintWindow = (html: string): void => {
  const win = window.open('', '_blank', 'width=940,height=820');
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
  try {
    win.opener = null;
  } catch {
    // Ignore cross-origin opener restrictions
  }
};
/**
 * 1. Branded A4 HR Lifecycle Letter (Supports all 12 Apxio templates + edited custom copy)
 */
export const buildBrandedLetterHtml = (params: {
  letterKey: AnyLetterKey;
  renderedText: string;
  associate: Associate;
  cycle: PayrollCycle;
  agency?: AgencyProfile;
  fnfLwd?: string;
  minWagesTable?: MinWagesTable;
  clickwrap?: ClickwrapSignatureRecord;
  customTitle?: string;
  customSubtitle?: string;
  customCode?: string;
  requiresAcceptance?: boolean;
  instanceNo?: number;
  versionNo?: number;
  isCoreTeam?: boolean;
}): string => {
  const {
    letterKey,
    renderedText,
    associate,
    cycle,
    agency = AGENCY_PROFILE,
    fnfLwd,
    minWagesTable = DEFAULT_MIN_WAGES_TABLE,
    clickwrap,
    customTitle,
    customSubtitle,
    customCode,
    requiresAcceptance,
    instanceNo,
    versionNo,
    isCoreTeam,
  } = params;
  const isCustom = typeof letterKey === 'string' && letterKey.startsWith('custom:');
  const matchedMeta = !isCustom ? LETTER_META.find((l) => l.key === letterKey) : undefined;
  const meta = {
    code: customCode || matchedMeta?.code || (isCustom ? 'CST' : 'LTR'),
    title: customTitle || matchedMeta?.title || 'Official Letter',
    bannerSubtitle:
      customSubtitle ||
      matchedMeta?.bannerSubtitle ||
      'PRIVATE & CONFIDENTIAL  •  ASSOCIATE CONSENT & ACKNOWLEDGEMENT RECORD',
    idPolicy: matchedMeta?.idPolicy ?? 'associate',
    requiresAcceptanceBlock:
      requiresAcceptance !== undefined
        ? requiresAcceptance
        : matchedMeta?.requiresAcceptanceBlock ?? true,
  };
  const isOffer = meta.idPolicy === 'application';
  const idLabel = isOffer ? 'Application ID' : 'Associate ID';
  const idValue = isOffer
    ? associate.applicationRef || 'APP-PENDING'
    : associate.empCode || associate.applicationRef || 'PENDING-DAY1';
  // Detect ASCII salary table, Markdown pipe tables, callouts (>), checkboxes ([ ]), clauses & inline rich markers
  const salaryHtml = buildAnnexureASalaryHtml(associate, cycle, fnfLwd, minWagesTable);
  const rawLines = renderedText.split('\n');
  const htmlParts: string[] = [];
  let inAsciiTable = false;
  let insertedSalaryTable = false;
  let pipeRows: string[][] = [];
  const flushPipeTable = (): void => {
    if (pipeRows.length === 0) return;
    const isTwoColMeta =
      pipeRows.length > 0 && pipeRows[0].length === 2 && !/^(field|component)/i.test(pipeRows[0][0].replace(/\*/g, '').trim());
    if (isTwoColMeta) {
      const body = pipeRows
        .map((r) => `<tr><td style="width:36%;font-weight:700;background:#F8FAFC;">${formatInlineRich(r[0])}</td><td>${formatInlineRich(r[1] ?? '')}</td></tr>`)
        .join('');
      htmlParts.push(`<table class="info-tbl"><tbody>${body}</tbody></table>`);
    } else {
      const hdr = pipeRows[0]
        .map((c) => `<th>${formatInlineRich(c)}</th>`)
        .join('');
      const body = pipeRows
        .slice(1)
        .filter((r) => !r.every((c) => /^[-:]+$/.test(c.trim())))
        .map((r) => `<tr>${r.map((c) => `<td>${formatInlineRich(c)}</td>`).join('')}</tr>`)
        .join('');
      htmlParts.push(`<table class="info-tbl"><thead><tr>${hdr}</tr></thead><tbody>${body}</tbody></table>`);
    }
    pipeRows = [];
  };
  rawLines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (idx === 0 && trimmed === trimmed.toUpperCase() && trimmed.length > 8 && !trimmed.startsWith('|')) return;
    if (/^={8,}$/.test(trimmed)) return;
    // 1. Detect ASCII salary table from buildSalaryTableText
    if (/^Component\s+\|\s+Monthly/i.test(trimmed)) {
      flushPipeTable();
      inAsciiTable = true;
      if (!insertedSalaryTable) {
        htmlParts.push(salaryHtml);
        insertedSalaryTable = true;
      }
      return;
    }
    if (inAsciiTable) {
      if (trimmed === '' || /^[-+]+$/.test(trimmed) || trimmed.includes('|')) {
        if (trimmed === '') inAsciiTable = false;
        return;
      }
      inAsciiTable = false;
    }
    // 2. Detect Markdown pipe tables (`| Col 1 | Col 2 |`)
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length > 3) {
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      pipeRows.push(cells);
      return;
    }
    flushPipeTable();
    if (!trimmed) return;
    // 3. Callout box (`> ...`)
    if (trimmed.startsWith('>')) {
      htmlParts.push(`<div class="callout-box">${formatInlineRich(trimmed.replace(/^>\s*/, ''))}</div>`);
    // 4. Checklist item (`[ ] ...`)
    } else if (/^\[\s?\]\s+/.test(trimmed)) {
      htmlParts.push(`<div class="check-line"><span class="chk-sq"></span><span>${formatInlineRich(trimmed.replace(/^\[\s?\]\s+/, ''))}</span></div>`);
    // 5. Clause / Annexure section header
    } else if (
      /^(CLAUSE\s+\d+|ANNEXURE\s+[A-Z]|\d+\.\s+[A-Z][A-Z\s&/(),.:-]{3,}|REVISED\s+[A-Z\s&]+)$/.test(
        trimmed.replace(/\*\*/g, '')
      )
    ) {
      htmlParts.push(`<div class="clause-title">${formatInlineRich(trimmed.replace(/\*\*/g, ''))}</div>`);
    // 6. Bullet item
    } else if (trimmed.startsWith('•') || trimmed.startsWith('- ')) {
      htmlParts.push(`<div class="bullet-line">${formatInlineRich(trimmed)}</div>`);
    // 7. Standard rich paragraph
    } else {
      htmlParts.push(`<p>${formatInlineRich(trimmed)}</p>`);
    }
  });
  flushPipeTable();
  const acceptanceBlock = meta.requiresAcceptanceBlock
    ? `
      <div class="accept-box">
        <div style="font-weight:800;font-size:10.5px;color:#0F172A;margin-bottom:4px;">
          ${
            isOffer
              ? 'Candidate Acceptance &amp; Pre-Joining Consent'
              : letterKey === 'showCause' || letterKey === 'secondShowCause'
              ? 'Associate Receipt Acknowledgement (Non-Admission)'
              : letterKey === 'warning'
              ? 'Associate Receipt Acknowledgement'
              : 'Associate Declaration &amp; Acceptance'
          }
        </div>
        <div style="font-size:10px;color:#475569;margin-bottom:8px;">
          ${
            letterKey === 'showCause' || letterKey === 'secondShowCause'
              ? `I, <strong>${esc(associate.fullName)}</strong> (${idLabel}: <strong class="mono">${esc(idValue)}</strong>), acknowledge receipt of this ${esc(meta.title)}. Acknowledgement of receipt does <strong>not</strong> constitute admission of allegations; written explanation may be submitted separately within the stated deadline.`
              : letterKey === 'warning'
              ? `I, <strong>${esc(associate.fullName)}</strong> (${idLabel}: <strong class="mono">${esc(idValue)}</strong>), acknowledge receipt of this Formal Written Warning and understand the corrective expectations and escalation consequences outlined above.`
              : letterKey === 'appointment'
              ? `I, <strong>${esc(associate.fullName)}</strong> (${idLabel}: <strong class="mono">${esc(idValue)}</strong>), confirm that I have carefully read, understood, and voluntarily accepted all 12 Clauses of this Appointment Letter along with Annexures A, B, and C.`
              : letterKey === 'extension'
              ? `I, <strong>${esc(associate.fullName)}</strong> (${idLabel}: <strong class="mono">${esc(idValue)}</strong>), confirm that I have read, understood, and accepted this Fixed-Term Contract Extension Letter strictly up to ${esc(associate.contractEndDate)}.`
              : `I, <strong>${esc(associate.fullName)}</strong> (${idLabel}: <strong class="mono">${esc(idValue)}</strong>), confirm that I have read, understood, and accepted the terms stated in this ${esc(meta.title)}.`
          }
        </div>
        <table class="meta-grid" style="margin-bottom:0;">
          <tr>
            <td style="width:36%"><span class="meta-lbl">${isOffer ? 'Candidate Signature' : 'Associate Signature'}</span><div style="height:22px;"></div></td>
            <td style="width:32%"><span class="meta-lbl">${idLabel}</span><span class="meta-val mono">${esc(idValue)}</span></td>
            <td style="width:32%"><span class="meta-lbl">Date &amp; Place of Signing</span><span class="meta-val">____/____/______ • ${esc(associate.state)}</span></td>
          </tr>
        </table>
      </div>
    `
    : '';
  const inner = `
    ${buildLetterheadHeader(agency, 'HUMAN RESOURCES & PEOPLE OPERATIONS')}
    <div class="doc-banner">
      <div class="doc-title">${esc(meta.title.toUpperCase())}</div>
      <div class="doc-sub">${esc(meta.bannerSubtitle)}</div>
    </div>
    <table class="meta-grid">
      <tr>
        <td style="width:34%"><span class="meta-lbl">${idLabel}</span><span class="meta-val mono">${esc(idValue)}</span></td>
        <td style="width:33%"><span class="meta-lbl">Date of Issue</span><span class="meta-val mono">${esc(getTodayIso())}</span></td>
        <td style="width:33%"><span class="meta-lbl">Client / Deployment</span><span class="meta-val">${esc(associate.clientName)} (${esc(associate.state)})</span></td>
      </tr>
    </table>
    <div class="letter-body">${htmlParts.join('\n')}</div>
    ${buildSignatoryBlock(agency, clickwrap)}
    ${acceptanceBlock}
    ${buildLetterheadFooter(agency, `Ref: APX/${meta.code}/${idValue}`)}
  `;
  const shortDocName = buildLetterFilename({
    letterKey: String(letterKey),
    customTitle,
    empCodeOrRef: idValue,
    fullName: associate.fullName,
    isCoreTeam,
    isPreJoining: associate.status === 'Pre-Joining',
    instanceNo,
    versionNo,
  });
  return wrapA4Html(shortDocName, inner);
};
/**
 * 2. Branded A4 Monthly Payslip (Strict Privacy: Zero Employer CTC or Client Bill Rate)
 */
export const buildBrandedPayslipHtml = (params: {
  associate: Associate;
  payroll: PayrollRow;
  cycle: PayrollCycle;
  leavesMap: Record<string, AssociateLeaveRecord>;
  clients: ClientAccount[];
  agency?: AgencyProfile;
  isCoreTeam?: boolean;
}): string => {
  const {
    associate,
    payroll: pr,
    cycle,
    leavesMap,
    clients,
    agency = AGENCY_PROFILE,
  } = params;
  const cli = clients.find((c) => c.id === associate.clientId);
  const lv = leavesMap[associate.id] ?? {
    clUsed: 0,
    slUsed: 0,
    elUsed: 0,
    pendingRequests: 0,
    lastLeaveDate: '—',
  };
  const clBal = Math.max(0, (cli?.leavePolicy.casualLeaves ?? 8) - lv.clUsed);
  const slBal = Math.max(0, (cli?.leavePolicy.sickLeaves ?? 7) - lv.slUsed);
  const elBal = Math.max(0, (cli?.leavePolicy.earnedLeaves ?? 15) - lv.elUsed);
  const lopDays = Math.max(0, pr.totalDays - pr.payableDays);
  const earnings: [string, number][] = [
    ['Basic Salary + DA', pr.basic],
    ['House Rent Allowance (HRA)', pr.hra],
    ['Special Allowance', pr.specialAllowance],
    ...pr.customComponents.map((c): [string, number] => [c.name, c.amount]),
    ...(pr.overtimePay > 0 ? ([['Overtime Wages (2.0×)', pr.overtimePay]] as [string, number][]) : []),
    ...(pr.variableIncentive > 0
      ? ([[associate.variableIncentiveLabel || 'Variable Incentive', pr.variableIncentive]] as [string, number][])
      : []),
    ...(pr.arrearsAmount > 0 ? ([['Retroactive Arrears', pr.arrearsAmount]] as [string, number][]) : []),
  ];
  const deductions: [string, number][] = [
    [`Employee EPF (12% on ${inr(pr.pfWage)})`, pr.epfEmployee],
    ...((pr.vpfEmployee ?? 0) > 0
      ? ([[`Voluntary PF (VPF ${associate.vpfPercent ?? 0}%)`, pr.vpfEmployee ?? 0]] as [string, number][])
      : []),
    ...(pr.esicEmployee > 0 ? ([['Employee ESIC (0.75%)', pr.esicEmployee]] as [string, number][]) : []),
    [`Professional Tax (${associate.state})`, pr.professionalTax],
    ...(pr.lwfEmployee > 0 ? ([['Labour Welfare Fund (LWF)', pr.lwfEmployee]] as [string, number][]) : []),
    ...(pr.tdsEstimated > 0 ? ([['Income Tax (TDS u/s 192)', pr.tdsEstimated]] as [string, number][]) : []),
    ...(pr.advanceRecovery > 0 ? ([['Salary Advance / Imprest EMI', pr.advanceRecovery]] as [string, number][]) : []),
    ...(pr.adhocRecovery > 0
      ? ([[associate.adhocRecoveryReason || 'Ad-Hoc Recovery', pr.adhocRecovery]] as [string, number][])
      : []),
  ];
  const maxLen = Math.max(earnings.length, deductions.length);
  const sideBySideRows = Array.from({ length: maxLen }, (_, i) => {
    const e = earnings[i];
    const d = deductions[i];
    return `<tr>
      <td>${e ? esc(e[0]) : ''}</td>
      <td class="num">${e ? inr(e[1]) : ''}</td>
      <td>${d ? esc(d[0]) : ''}</td>
      <td class="num">${d ? inr(d[1]) : ''}</td>
    </tr>`;
  }).join('');
  const inner = `
    ${buildLetterheadHeader(agency, `PAYSLIP • ${cycle.toUpperCase()}`)}
    <div class="doc-banner">
      <div class="doc-title">MONTHLY SALARY SLIP — ${esc(cycle.toUpperCase())}${pr.supplementaryBatch ? ' (BATCH 2 SUPPLEMENTARY)' : ''}</div>
      <div class="doc-sub">CONFIDENTIAL PAYROLL STATEMENT  |  EPF EST: ${esc(agency.epfEstCode)}  |  ESIC: ${esc(agency.esicCode)}</div>
    </div>
    <table class="meta-grid">
      <tr>
        <td style="width:26%"><span class="meta-lbl">Associate Name</span><span class="meta-val">${esc(associate.fullName)}</span></td>
        <td style="width:24%"><span class="meta-lbl">Associate ID</span><span class="meta-val mono">${esc(associate.empCode)}</span></td>
        <td style="width:25%"><span class="meta-lbl">Designation</span><span class="meta-val">${esc(associate.role)}</span></td>
        <td style="width:25%"><span class="meta-lbl">Date of Joining</span><span class="meta-val mono">${esc(associate.joiningDate)}</span></td>
      </tr>
      <tr>
        <td><span class="meta-lbl">Deputed Client</span><span class="meta-val">${esc(associate.clientName)}</span></td>
        <td><span class="meta-lbl">Work Site &amp; State</span><span class="meta-val">${esc(associate.location)}, ${esc(associate.state)}</span></td>
        <td><span class="meta-lbl">PAN / EPFO UAN</span><span class="meta-val mono">${esc(associate.panNumber || '—')} / ${esc(associate.uanNumber || '—')}</span></td>
        <td><span class="meta-lbl">ESIC IP / Bank A/C</span><span class="meta-val mono">${esc(associate.esicNumber ?? 'N/A')} / ${esc(maskBankAccount(associate.bankAccountNumber, associate.bankAccountLast4))}</span></td>
      </tr>
      <tr>
        <td><span class="meta-lbl">Paid Days / Month Days</span><span class="meta-val mono">${pr.payableDays} / ${pr.totalDays} Days</span></td>
        <td><span class="meta-lbl">LOP Days</span><span class="meta-val mono">${lopDays} Days</span></td>
        <td><span class="meta-lbl">IFSC Code</span><span class="meta-val mono">${esc(associate.ifscCode || '—')}</span></td>
        <td><span class="meta-lbl">Leave Balance</span><span class="meta-val mono">CL ${clBal} • SL ${slBal} • EL ${elBal}</span></td>
      </tr>
    </table>
    <table class="data-tbl">
      <thead>
        <tr>
          <th style="width:33%">Earnings</th>
          <th class="num" style="width:17%">Amount (INR)</th>
          <th style="width:33%">Deductions</th>
          <th class="num" style="width:17%">Amount (INR)</th>
        </tr>
      </thead>
      <tbody>
        ${sideBySideRows}
        ${
          pr.reimbursementPayout > 0
            ? `<tr><td><strong>+ Approved Reimbursements (Non-Taxable)</strong></td><td class="num"><strong>+${inr(pr.reimbursementPayout)}</strong></td><td></td><td></td></tr>`
            : ''
        }
        <tr class="row-sub">
          <td>Total Earned Gross</td>
          <td class="num">${inr(pr.earnedGross)}</td>
          <td>Total Deductions</td>
          <td class="num">${inr(pr.totalDeductions)}</td>
        </tr>
      </tbody>
    </table>
    <div class="net-callout">
      <div>
        <div style="font-size:10px;font-weight:800;text-transform:uppercase;color:#065F46;letter-spacing:0.05em;">
          Net Take-Home Pay Disbursed ${pr.salaryHold ? '(SALARY ON HOLD)' : '(Via NEFT)'}
        </div>
        <div style="font-size:10.5px;color:#334155;margin-top:2px;">
          ${esc(inrToWords(pr.netTakeHome))}
        </div>
      </div>
      <div class="mono" style="font-size:20px;font-weight:900;color:#065F46;white-space:nowrap;">
        ${inr(pr.netTakeHome)}
      </div>
    </div>
    <div style="margin-top:12px;font-size:9.5px;color:#64748B;text-align:center;padding:8px;border:1px dashed #CBD5E1;border-radius:6px;">
      This is a computer-generated payslip issued by <strong>${esc(agency.legalName)}</strong> and does not require a physical signature. For payroll queries, contact <strong>${esc(agency.hrEmail)}</strong>.
    </div>
    ${buildLetterheadFooter(agency, `Cycle: ${cycle} • Associate ID: ${associate.empCode}`)}
  `;
  return wrapA4Html(
    buildPayslipFilename({
      empCode: associate.empCode || associate.id,
      fullName: associate.fullName,
      cycle,
      isCoreTeam: params.isCoreTeam,
    }),
    inner
  );
};
/**
 * 3. Branded A4 Full & Final Settlement Statement & No-Dues Receipt (Template 10)
 */
export const buildBrandedFnfHtml = (params: {
  record: FnfRecord;
  associates: Associate[];
  agency?: AgencyProfile;
}): string => {
  const { record: rec, associates, agency = AGENCY_PROFILE } = params;
  const asc = associates.find((a) => a.id === rec.associateId);
  const c = calcFnf(rec, associates);
  const earnedDue = rec.earnedWagesDueDate ?? addWorkingDaysIso(rec.lastWorkingDay, 2);
  const nocGrid = [
    ['1. Client Manager (KT)', rec.clientNocCleared],
    ['2. IT Assets', rec.assetCleared],
    ['3. Admin / ID Badge', rec.idCardReturned],
    ['4. Operations Kit', rec.opsCleared ?? true],
    ['5. Finance Advances', rec.financeCleared ?? true],
    ['6. HR / Notice', rec.hrCleared ?? true],
  ]
    .map(
      ([lbl, ok]) =>
        `<td><span class="meta-lbl">${esc(String(lbl))}</span><span class="meta-val" style="color:${
          ok ? '#059669' : '#D97706'
        }">${ok ? '✓ Cleared' : 'Pending'}</span></td>`
    )
    .join('');
  const inner = `
    ${buildLetterheadHeader(agency, 'FULL & FINAL SETTLEMENT')}
    <div class="doc-banner">
      <div class="doc-title">FULL &amp; FINAL SETTLEMENT STATEMENT &amp; NO-DUES RECEIPT</div>
      <div class="doc-sub">PRIVATE &amp; CONFIDENTIAL  |  TWO-TRACK STATUTORY EXIT SETTLEMENT  |  ASSOCIATE ID RECORD</div>
    </div>
    <table class="meta-grid">
      <tr>
        <td style="width:25%"><span class="meta-lbl">Associate ID</span><span class="meta-val mono">${esc(rec.empCode)}</span></td>
        <td style="width:25%"><span class="meta-lbl">Associate Name</span><span class="meta-val">${esc(rec.fullName)}</span></td>
        <td style="width:25%"><span class="meta-lbl">Client / Exit Reason</span><span class="meta-val">${esc(rec.clientName)} (${esc(rec.exitReason)})</span></td>
        <td style="width:25%"><span class="meta-lbl">Status / Mode</span><span class="meta-val">${esc(rec.status)} • ${esc(rec.exitMode ?? 'Clean Exit')}</span></td>
      </tr>
      <tr>
        <td><span class="meta-lbl">Date of Joining / LWD</span><span class="meta-val mono">${esc(asc?.joiningDate ?? '—')} / ${esc(rec.lastWorkingDay)}</span></td>
        <td><span class="meta-lbl">Tenure of Service</span><span class="meta-val mono">${rec.yearsOfService} Years</span></td>
        <td><span class="meta-lbl">Track-1 Wages Due (2d)</span><span class="meta-val mono">${esc(earnedDue)} (${rec.earnedWagesSettled ? 'PAID' : 'DUE'})</span></td>
        <td><span class="meta-lbl">UAN / Bank A/C</span><span class="meta-val mono">${esc(asc?.uanNumber ?? '—')} / ${esc(maskBankAccount(asc?.bankAccountNumber, asc?.bankAccountLast4))}</span></td>
      </tr>
    </table>
    <div class="sec-hdr">1. Full &amp; Final Settlement Computation</div>
    <table class="data-tbl">
      <thead>
        <tr>
          <th style="width:52%">Settlement Component</th>
          <th class="num" style="width:20%">Amount (INR)</th>
          <th style="width:28%">Remarks / Statutory Basis</th>
        </tr>
      </thead>
      <tbody>
        <tr class="row-sub"><td colspan="3">A. Earnings &amp; Statutory Dues Payable</td></tr>
        <tr><td>Unpaid Salary for Exit Month (${rec.workedDaysInExitMonth} Worked Days)</td><td class="num">${inr(c.salary)}</td><td>Track 1 (Code on Wages Sec 17)</td></tr>
        <tr><td>Earned / Privilege Leave Encashment (${rec.unavailedLeaveDays} Days)</td><td class="num">${inr(c.leave)}</td><td>Statutory Wage ÷ 26</td></tr>
        <tr><td>Statutory Bonus</td><td class="num">${inr(c.bonus)}</td><td>${rec.bonusApplicable ? 'Applicable' : 'Not Applicable'}</td></tr>
        <tr><td>Statutory Gratuity (${asc?.isFixedTerm !== false ? 'FTE ≥1 Yr' : 'Permanent ≥5 Yrs'}${c.gratuityCapped ? ' — ₹20L Cap' : ''})</td><td class="num">${inr(c.gratuity)}</td><td>Exempt u/s 10(10): ${inr(c.gratuityExempt)}</td></tr>
        <tr><td>Approved Pending Reimbursements</td><td class="num">${inr(c.reimb)}</td><td>Verified expense claims</td></tr>
        <tr class="row-sub"><td>Sub-Total Earnings (A)</td><td class="num">${inr(c.earnings)}</td><td></td></tr>
        <tr class="row-sub"><td colspan="3">B. Statutory Deductions &amp; Authorized Recoveries</td></tr>
        <tr><td>Exit Month Employee EPF (12%)</td><td class="num">-${inr(c.epf)}</td><td>Remitted to UAN</td></tr>
        ${c.vpf > 0 ? `<tr><td>Exit Month Voluntary PF (VPF)</td><td class="num">-${inr(c.vpf)}</td><td>Employee VPF Contribution</td></tr>` : ''}
        <tr><td>Exit Month Professional Tax</td><td class="num">-${inr(c.pt)}</td><td>State PT Slab</td></tr>
        ${c.tds > 0 ? `<tr><td>Income Tax (TDS) on Final Settlement</td><td class="num">-${inr(c.tds)}</td><td>Sec 192 (Leave Exempt u/s 10(10AA): ${inr(c.leaveExempt)})</td></tr>` : ''}
        <tr><td>Notice Period Shortfall Recovery (${rec.noticeShortfallDays} Days)</td><td class="num">-${inr(c.notice)}</td><td>${rec.noticeRecoveryWaived ? 'Waived by Management' : 'Per Appointment Clause 10.1'}</td></tr>
        <tr><td>Unpaid Salary Advance / Field Imprest</td><td class="num">-${inr(c.advanceRecovery)}</td><td>Swept from Advance Ledger</td></tr>
        <tr><td>Additional / Asset Recovery</td><td class="num">-${inr(c.addl)}</td><td>${esc(rec.additionalRecoveryReason || 'None')}</td></tr>
        <tr class="row-sub"><td>Sub-Total Deductions &amp; Recoveries (B)</td><td class="num">-${inr(c.recoveries)}</td><td></td></tr>
        <tr class="row-net">
          <td>${c.net >= 0 ? 'NET PAYABLE AMOUNT (A − B)' : 'NET RECOVERABLE FROM ASSOCIATE (B − A)'}</td>
          <td class="num">${inr(Math.abs(c.net))}</td>
          <td>Track 1: ${inr(c.track1NetWages)} • Track 2: ${inr(c.track2TerminalNet)}</td>
        </tr>
      </tbody>
    </table>
    <div class="net-callout">
      <div>
        <div style="font-size:10px;font-weight:800;text-transform:uppercase;color:${c.net >= 0 ? '#065F46' : '#9F1239'};">
          ${c.net >= 0 ? 'Total Net Settlement Payable' : 'Total Net Balance Recoverable'}
        </div>
        <div style="font-size:10.5px;color:#334155;">${esc(inrToWords(Math.abs(c.net)))}</div>
      </div>
      <div class="mono" style="font-size:18px;font-weight:900;color:${c.net >= 0 ? '#065F46' : '#9F1239'};">
        ${inr(Math.abs(c.net))}
      </div>
    </div>
    <div class="sec-hdr">2. 6-Department No-Dues Clearance Status</div>
    <table class="meta-grid"><tr>${nocGrid}</tr></table>
    ${buildSignatoryBlock(agency)}
    <div class="accept-box">
      <div style="font-weight:800;font-size:10.5px;color:#0F172A;margin-bottom:4px;">Associate Full &amp; Final Discharge Receipt</div>
      <div style="font-size:10px;color:#475569;margin-bottom:8px;">
        I, <strong>${esc(rec.fullName)}</strong> (Associate ID: <strong class="mono">${esc(rec.empCode)}</strong>), confirm that I have verified this Full &amp; Final Settlement Statement and accept the net settlement amount in full and final settlement of all dues and claims against <strong>${esc(agency.legalName)}</strong>.
      </div>
      <table class="meta-grid" style="margin-bottom:0;">
        <tr>
          <td style="width:40%"><span class="meta-lbl">Associate Signature</span><div style="height:20px;"></div></td>
          <td style="width:30%"><span class="meta-lbl">Associate ID</span><span class="meta-val mono">${esc(rec.empCode)}</span></td>
          <td style="width:30%"><span class="meta-lbl">Date &amp; Place</span><span class="meta-val">____/____/______</span></td>
        </tr>
      </table>
    </div>
    ${buildLetterheadFooter(agency, `F&F Ref: ${rec.id} • Associate ID: ${rec.empCode}`)}
  `;
  return wrapA4Html(
    buildFnfFilename({ empCode: rec.empCode, fullName: rec.fullName, lwdIso: rec.lastWorkingDay }),
    inner
  );
};
/**
 * 4. Branded A4 Joining Kit Document (Form 2, Form 11, Form F, ESIC Form 1, NDA)
 */
export const buildBrandedJoiningKitHtml = (params: {
  docKey: JoiningKitDocKey;
  renderedText: string;
  associate: Associate;
  agency?: AgencyProfile;
  clickwrap?: ClickwrapSignatureRecord;
}): string => {
  const { docKey, renderedText, associate, agency = AGENCY_PROFILE, clickwrap } = params;
  const meta = JOINING_KIT_META.find((k) => k.key === docKey);
  const title = meta?.title ?? 'Joining Kit Form';
  const idVal = associate.empCode || associate.applicationRef || 'PRE-JOIN';
  const bodyLines = renderedText
    .split('\n')
    .filter((l) => !/^={8,}$/.test(l.trim()))
    .map((l) => `<div style="margin-bottom:3px;">${esc(l) || '&nbsp;'}</div>`)
    .join('');
  const inner = `
    ${buildLetterheadHeader(agency, 'ONBOARDING & STATUTORY COMPLIANCE')}
    <div class="doc-banner">
      <div class="doc-title">${esc(title.toUpperCase())}</div>
      <div class="doc-sub">${esc(meta?.subtitle ?? 'STATUTORY JOINING KIT RECORD')}</div>
    </div>
    <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px;line-height:1.55;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;padding:14px;">
      ${bodyLines}
    </div>
    ${buildSignatoryBlock(agency, clickwrap)}
    ${buildLetterheadFooter(agency, `Joining Kit: ${docKey} • ${idVal}`)}
  `;
  return wrapA4Html(
    buildJoiningKitFilename({ empCodeOrRef: idVal, fullName: associate.fullName }),
    inner
  );
};
// ============================================================================
// 3-Step Absconding Notice Escalation Official PDF Generator (merged from abscondingPrint.engine.ts)
// ============================================================================
export const buildAbscondingNoticeHtml = (params: {
  absCase: AbscondingCase;
  stage: 1 | 2 | 3;
  associate?: Associate;
  agency: AgencyProfile;
}): string => {
  const { absCase, stage, associate, agency } = params;
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const today = getTodayIso();
  const meta =
    stage === 1
      ? {
          title: 'FIRST SHOW-CAUSE NOTICE — UNAUTHORIZED ABSENCE (DAY 3)',
          ref: `APX/ABS-1/${absCase.empCode}`,
          subject: `First Show-Cause Notice — Continuous Unapproved Absence Since ${absCase.absentSince}`,
          body: `Our attendance records show that you have remained absent from your deputed assignment at <strong>${esc(absCase.clientName)}</strong> since <strong>${esc(absCase.absentSince)}</strong> for 3 consecutive working days without prior written sanction or medical intimation. Please report for duty or submit a satisfactory written explanation to <strong>${esc(agency.hrEmail)}</strong> <strong>prior to the 7th day</strong>.`,
          action: 'Failure to resume duty or respond prior to the 7th day will result in a Second & Final Show-Cause Notice under Clause 4.2 of your Appointment Letter.',
        }
      : stage === 2
      ? {
          title: 'SECOND & FINAL SHOW-CAUSE NOTICE (DAY 7 — 48 HOURS FINAL WINDOW)',
          ref: `APX/ABS-2/${absCase.empCode}`,
          subject: `Second & Final Show-Cause Notice — Continuous Absence Since ${absCase.absentSince}`,
          body: `Further to First Show-Cause Notice (${esc(absCase.notice1Date || 'Day 3 notice')}), you continue to remain absent from duty at <strong>${esc(absCase.clientName)}</strong> since <strong>${esc(absCase.absentSince)}</strong> without authorization. In accordance with principles of natural justice, you are granted a final window of <strong>48 hours</strong> to report for duty or show satisfactory written cause as to why your employment should not be terminated for voluntary abandonment under Clause 4.2.`,
          action: 'Attach any valid registered medical certificate or supporting proof in your reply to HR Operations. Failing response, the Company shall proceed ex-parte on the 9th day.',
        }
      : {
          title: 'TERMINATION FOR CAUSE — VOLUNTARY ABANDONMENT OF SERVICE (DAY 9)',
          ref: `APX/ABS-3/${absCase.empCode}`,
          subject: `Termination for Cause (Voluntary Abandonment) — Associate ID: ${absCase.empCode}`,
          body: `Despite our First Show-Cause Notice (${esc(absCase.notice1Date || 'Day 3')}) and Second & Final Show-Cause Notice (${esc(absCase.notice2Date || 'Day 7')}), you have neither resumed duty nor submitted a satisfactory explanation for your unauthorized absence since <strong>${esc(absCase.absentSince)}</strong>. Consequently, your employment with <strong>${esc(agency.legalName)}</strong> stands terminated immediately for Cause on the 9th day as <strong>Voluntary Abandonment of Service</strong> under Clause 4.2 and Clause 10.3 of your Appointment Letter.`,
          action: 'You are directed to return all Company/Client assets (laptop, charger, ID/access badge) within 48 hours. Your Full & Final settlement (only applicable statutory dues, less authorized recoveries) shall be processed subject to asset clearance. Surviving Confidentiality (Clause 5), IP (Clause 6) & Non-Solicitation (Clause 7.2) covenants remain enforceable.',
        };
  const shortAbsTitle = buildAbscondingNoticeFilename({
    stage,
    empCode: absCase.empCode,
    fullName: associate?.fullName || absCase.associateName,
    dateIso: getTodayIso(),
  });
  return `<!doctype html><html><head><title>${esc(shortAbsTitle)}</title>
    <style>
      @page{size:A4 portrait;margin:14mm}
      body{font-family:Inter,system-ui,sans-serif;color:#1e293b;background:#f1f5f9;margin:0;padding:18px;font-size:11.5px;line-height:1.55}
      .sheet{max-width:794px;margin:0 auto;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 8px 28px rgba(15,23,42,.12)}
      .ribbon{height:6px;background:linear-gradient(90deg,#4f46e5,#10b981)}
      .inner{padding:22px 28px}
      .hdr{display:flex;justify-content:space-between;align-items:center;border-bottom:1.5px solid #e2e8f0;padding-bottom:12px;margin-bottom:14px}
      .banner{background:#fef2f2;border-left:4px solid #e11d48;padding:10px 14px;margin-bottom:16px}
      .banner h1{margin:0;font-size:13.5px;color:#881337}
      .sig{margin-top:22px;padding-top:12px;border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;align-items:flex-end}
      .ftr{margin-top:18px;padding-top:8px;border-top:1px solid #e2e8f0;font-size:9px;color:#64748b;display:flex;justify-content:space-between}
      .btn-bar{max-width:794px;margin:0 auto 10px;text-align:right}
      .btn{background:#4f46e5;color:#fff;border:none;border-radius:8px;padding:8px 16px;font-weight:700;cursor:pointer}
      @media print{body{background:#fff;padding:0}.sheet{box-shadow:none}.btn-bar{display:none}}
    </style></head><body>
    <div class="btn-bar"><button class="btn" onclick="window.print()">Print / Save PDF</button></div>
    <div class="sheet">
      <div class="ribbon"></div>
      <div class="inner">
        <div class="hdr">
          <img src="${origin}/brand/apxio-logo-primary.svg" alt="Apxio" style="height:38px"/>
          <div style="text-align:right">
            <div style="font-size:10px;font-weight:800;color:#4f46e5;letter-spacing:.12em">DISCIPLINARY &amp; COMPLIANCE</div>
            <div style="font-weight:700;font-size:11px">${esc(agency.legalName)}</div>
            <div style="font-size:9.5px;color:#64748b">Ref: ${esc(meta.ref)} • Date: ${esc(today)}</div>
          </div>
        </div>
        <div class="banner">
          <h1>${esc(meta.title)}</h1>
          <div style="font-size:9.5px;color:#9f1239;font-weight:700">CONFIDENTIAL  |  ASSOCIATE ID: ${esc(absCase.empCode)}  |  STAGE ${stage} OF 3</div>
        </div>
        <p><strong>To:</strong> ${esc(absCase.associateName)} (${esc(absCase.empCode)})<br/>
        <strong>Designation:</strong> ${esc(associate?.role || 'Associate')} | <strong>Client Site:</strong> ${esc(absCase.clientName)}<br/>
        <strong>Last Registered Address / Email:</strong> ${esc(associate?.residentialAddress || associate?.location || 'On Record')} | ${esc(associate?.email || 'On Record')}</p>
        <p><strong>Subject: ${esc(meta.subject)}</strong></p>
        <p>Dear ${esc(absCase.associateName.split(' ')[0])},</p>
        <p>${meta.body}</p>
        <p>${meta.action}</p>
        ${absCase.remarks ? `<p><strong>HR Case Notes:</strong> ${esc(absCase.remarks)}</p>` : ''}
        <div class="sig">
          <div>
            <div style="font-size:10px;font-weight:700;margin-bottom:4px">For ${esc(agency.legalName)}</div>
            <img src="${origin}/brand/apxio-hr-signature-seal.svg" alt="Signatory & Seal" style="height:108px"/>
          </div>
          <div style="text-align:right;font-size:10px;color:#475569">
            <div style="font-weight:800;color:#0f172a">${esc(agency.signatoryName)}</div>
            <div>${esc(agency.signatoryTitle)}</div>
            <div style="color:#10b981;font-weight:700">VERIFIED HR ESCALATION RECORD</div>
          </div>
        </div>
        <div class="ftr">
          <span>${esc(agency.address1)}, ${esc(agency.city)} - ${esc(agency.pincode)} • CIN: ${esc(agency.cin)}</span>
          <span>HR Contact: ${esc(agency.hrEmail)}</span>
        </div>
      </div>
      <div class="ribbon"></div>
    </div>
  </body></html>`;
};
/**
 * 6. Branded A4 Salary Quote & Offer Annexure PDF (Replaces raw plain-text printout)
 */
export interface BrandedSalaryQuoteParams {
  docKind: 'quote' | 'annexure';
  agency?: AgencyProfile;
  clientName: string;
  engagementType: string;
  state: string;
  skillLevel: string;
  cycle: PayrollCycle;
  rulesVersion: number;
  rulesEffectiveFrom: string;
  rulesGazetteRef: string;
  basicPctCtc: number;
  basicPctGross: number;
  minWageFloor: number;
  isMetroHra: boolean;
  vpfPercent: number;
  epsRatePct: number;
  bonusRatePct: number;
  gratuityRatePct: number;
  showCommercialBilling: boolean;
  payroll: {
    basic: number;
    hra: number;
    specialAllowance: number;
    customComponents: Array<{ id: string; name: string; amount: number }>;
    earnedGross: number;
    statutoryWage: number;
    pfWage: number;
    pfCeilingApplied: number;
    epsWage: number;
    edliWage: number;
    esicWage: number;
    epfEmployee: number;
    vpfEmployee?: number;
    esicEmployee: number;
    professionalTax: number;
    ptNote?: string;
    lwfEmployee: number;
    tdsEstimated: number;
    totalDeductions: number;
    netTakeHome: number;
    epsEmployer: number;
    epfDiffEmployer: number;
    edliAndAdmin: number;
    esicEmployer: number;
    lwfEmployer: number;
    insuranceCost: number;
    bonusLabel?: string;
  };
  insuranceTags: string[];
  bonusProvision: number;
  gratuityProvision: number;
  effectiveEmployerCtc: number;
  serviceFeeLabel: string;
  agencyServiceFee: number;
  clientBillPreGst: number;
  gstType: string;
  gstAmount: number;
  clientBillInclGst: number;
}
export const buildBrandedSalaryQuoteHtml = (params: BrandedSalaryQuoteParams): string => {
  const agency = params.agency ?? AGENCY_PROFILE;
  const p = params.payroll;
  const today = getTodayIso();
  const isAnnexure = params.docKind === 'annexure';
  const docTitle = isAnnexure
    ? 'Compensation Structure — Offer Annexure A'
    : '2026 Staffing Salary & Commercial Quote';
  const docRef = `${isAnnexure ? 'ANX' : 'QTE'}-${today.replace(/-/g, '')}-v${params.rulesVersion}`;
  const row = (label: string, monthly: number, annual: number, cls = '', prefix = ''): string =>
    `<tr class="${cls}"><td>${label}</td><td class="num">${prefix}${inr(monthly)}</td><td class="num">${prefix}${inr(annual)}</td></tr>`;
  const customRows = p.customComponents
    .map((cc) => row(esc(cc.name), cc.amount, cc.amount * 12))
    .join('');
  const billingRows = params.showCommercialBilling
    ? `
      <tr class="row-part-hdr"><td colspan="3">Part D — Client Commercial Billing &amp; GST Summary</td></tr>
      ${row(`Agency Service Fee (${esc(params.serviceFeeLabel)})`, params.agencyServiceFee, params.agencyServiceFee * 12)}
      ${row('Client Monthly Bill Rate (Pre-GST)', params.clientBillPreGst, params.clientBillPreGst * 12, 'row-sub')}
      ${row(`GST @ 18% (${esc(params.gstType)})`, params.gstAmount, params.gstAmount * 12)}
      ${row('TOTAL CLIENT INVOICE (INCL. GST)', params.clientBillInclGst, params.clientBillInclGst * 12, 'row-total')}
    `
    : '';
  const inner = `
    ${buildLetterheadHeader(agency, isAnnexure ? 'COMPENSATION & OFFER ANNEXURE' : 'COMMERCIAL & PAYROLL DESK')}
    <div style="display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #4F46E5;padding-bottom:6px;margin:10px 0 12px;">
      <div style="font-size:14px;font-weight:800;color:#0F172A;">${esc(docTitle)}</div>
      <div style="font-size:10px;font-family:monospace;color:#475569;">Ref: ${esc(docRef)} • Date: ${esc(today)}</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 18px;margin:0 0 12px;padding:10px 14px;border:1px solid #CBD5E1;border-radius:8px;background:#F8FAFC;font-size:10.5px;">
      <div><strong>Client Account:</strong> ${esc(params.clientName)} (${esc(params.engagementType)})</div>
      <div><strong>Payroll Cycle:</strong> ${esc(params.cycle)} • <strong>Date:</strong> ${esc(today)}</div>
      <div><strong>Jurisdiction:</strong> ${esc(params.state)} • <strong>Skill:</strong> ${esc(params.skillLevel)} (MW ${inr(params.minWageFloor)})</div>
      <div><strong>Basic Ratio:</strong> ${params.basicPctCtc}% CTC / ${params.basicPctGross}% Gross • ${params.isMetroHra ? '50% 8-Metro HRA' : '40% HRA'}</div>
      <div style="grid-column:1 / -1;font-size:9.5px;color:#475569;border-top:1px dashed #CBD5E1;padding-top:6px;margin-top:2px;">
        <strong>Master Rules Snapshot:</strong> v${params.rulesVersion} (Effective ${esc(params.rulesEffectiveFrom)}) • ${esc(params.rulesGazetteRef)}
      </div>
    </div>
    <table class="sal-table" style="width:100%;border-collapse:collapse;font-size:10.5px;">
      <thead>
        <tr>
          <th style="text-align:left;">Salary / Statutory Component</th>
          <th class="num" style="text-align:right;width:120px;">Monthly (₹)</th>
          <th class="num" style="text-align:right;width:130px;">Annual (₹)</th>
        </tr>
      </thead>
      <tbody>
        <tr class="row-part-hdr"><td colspan="3">Part A — Fixed Monthly Earnings (Gross Salary)</td></tr>
        ${row(`Basic Pay + DA / VDA (${params.basicPctCtc}% CTC • MW ${inr(params.minWageFloor)})`, p.basic, p.basic * 12)}
        ${row(`House Rent Allowance (HRA — ${params.isMetroHra ? '50% Metro' : '40% Non-Metro'})`, p.hra, p.hra * 12)}
        ${row('Special Allowance', p.specialAllowance, p.specialAllowance * 12)}
        ${customRows}
        ${row(`Total Monthly Gross (A) • Statutory Wage u/s 2(y): ${inr(p.statutoryWage)}`, p.earnedGross, p.earnedGross * 12, 'row-sub')}
        <tr class="row-part-hdr"><td colspan="3">Part B — Employee Statutory Deductions</td></tr>
        ${row(`Employee EPF (12% on ${inr(p.pfWage)} • Cap ${inr(p.pfCeilingApplied)})`, p.epfEmployee, p.epfEmployee * 12, '', '-')}
        ${row(`Voluntary PF (VPF ${params.vpfPercent}% on ${inr(p.pfWage)})`, p.vpfEmployee ?? 0, (p.vpfEmployee ?? 0) * 12, '', '-')}
        ${row(`Employee ESIC (0.75% on ${inr(p.esicWage)}${p.esicEmployee === 0 ? ' — N/A' : ''})`, p.esicEmployee, p.esicEmployee * 12, '', '-')}
        ${row(`Professional Tax (${esc(params.state)}${p.ptNote ? ` — ${esc(p.ptNote)}` : ''})`, p.professionalTax, p.professionalTax * 12, '', '-')}
        ${row(`Employee LWF (${esc(params.state)} • ${esc(params.cycle)})`, p.lwfEmployee, p.lwfEmployee, '', '-')}
        ${row('Est. Income Tax TDS (FY26-27 Sec 115BAC)', p.tdsEstimated, p.tdsEstimated * 12, '', '-')}
        ${row('Total Employee Deductions (B)', p.totalDeductions, p.totalDeductions * 12, 'row-sub', '-')}
        ${row('NET IN-HAND TAKE-HOME PAY (A − B)', p.netTakeHome, p.netTakeHome * 12, 'row-net')}
        <tr class="row-part-hdr"><td colspan="3">Part C — Employer Statutory Contributions, Insurance &amp; CTC</td></tr>
        ${row(`Employer EPS (Pension ${params.epsRatePct}% on ${inr(p.epsWage)})`, p.epsEmployer, p.epsEmployer * 12)}
        ${row('Employer EPF Differential (Balance of 12% ER EPF)', p.epfDiffEmployer, p.epfDiffEmployer * 12)}
        ${row(`Employer EDLI &amp; Admin Charges (1% on ${inr(p.edliWage)})`, p.edliAndAdmin, p.edliAndAdmin * 12)}
        ${row(`Employer ESIC (3.25% on ${inr(p.esicWage)}${p.esicEmployer === 0 ? ' — N/A' : ''})`, p.esicEmployer, p.esicEmployer * 12)}
        ${row(`Employer LWF (${esc(params.state)} • ${esc(params.cycle)})`, p.lwfEmployer, p.lwfEmployer)}
        ${row(`Client Insurance (${esc(params.insuranceTags.join(', ') || 'None')})`, p.insuranceCost, p.insuranceCost * 12)}
        ${row(esc(p.bonusLabel ?? `Monthly Statutory Bonus / Ex-Gratia (${params.bonusRatePct}%)`), params.bonusProvision, params.bonusProvision * 12)}
        ${row(`Provisional Gratuity (${params.gratuityRatePct}% Employer Accrual)`, params.gratuityProvision, params.gratuityProvision * 12)}
        ${row('TOTAL EMPLOYER COST TO COMPANY (CTC)', params.effectiveEmployerCtc, params.effectiveEmployerCtc * 12, 'row-total')}
        ${billingRows}
      </tbody>
    </table>
    <p style="margin-top:10px;font-size:9.5px;color:#475569;line-height:1.45;">
      <strong>Statutory Notes:</strong> Computed under the 2026 Indian Labour Codes (50% Wage Rule u/s 2(y), EPF S.O. 5109(E), ESIC Sec. 2(88) Code Wages, and FY 2026–27 New Tax Regime Sec. 115BAC). Net Take-Home is indicative and subject to actual attendance, investment declarations, and statutory changes.
    </p>
    ${isAnnexure ? buildSignatoryBlock(agency) : ''}
    ${buildLetterheadFooter(agency, `Rules v${params.rulesVersion} • ${params.state} (${params.skillLevel})`)}
  `;
  return wrapA4Html(
    buildSalaryQuoteFilename({ clientName: params.clientName, dateIso: getTodayIso() }),
    inner
  );
};
