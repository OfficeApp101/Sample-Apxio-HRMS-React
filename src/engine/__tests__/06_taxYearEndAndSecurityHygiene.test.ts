import { describe, expect, it } from 'vitest';
import { AGENCY_PROFILE, DEFAULT_MIN_WAGES_TABLE, getFinancialYearShortCode } from '../../config/statutory.config';
import { SEED_ASSOCIATES } from '../../data/seed.data';
import {
  computeFyYtdTaxSummary,
  computeNewRegimeAnnualTax,
  computeOldRegimeAnnualTax,
  defaultTaxDeclaration,
  getFyCyclesUpTo,
} from '../tax.engine';
import {
  buildAnnualBonusFormCCsv,
  buildForm16PartABHtml,
  buildForm16PartBHtml,
  buildQuarterly24QAnnexureIICsv,
  computeAnnualBonusFormC,
} from '../yearEndStatutory.engine';
import {
  computeGstinChecksum,
  validateBankAccount,
  validateGstin,
  validateIfsc,
  validatePan,
  validateTan,
  validateUan,
} from '../validators.engine';
import {
  buildQrSvgString,
  escapeHtml,
  generateQrMatrix,
  neutralizeCsvFormula,
  safeCsvCell,
  sanitizeFileName,
} from '../../utils/hygiene';
import { buildScorecardCsv } from '../scorecard.engine';

describe('06. FY 2026–27 Tax, Form 16 Old/New Regression, Validators & Security Hygiene', () => {
  it('computes New Regime 115BAC (₹75k Std Ded + ₹12L 87A + Marginal Relief) & Old Regime 80C/80D caps', () => {
    expect(computeNewRegimeAnnualTax(1_275_000)).toEqual({ taxable: 1_200_000, tax: 0 });
    expect(computeNewRegimeAnnualTax(1_300_000)).toEqual({ taxable: 1_225_000, tax: 26_000 });
    expect(computeNewRegimeAnnualTax(2_500_000)).toEqual({ taxable: 2_425_000, tax: 319_800 });

    const decl = { ...defaultTaxDeclaration('asc-1'), regime: 'Old' as const, sec80C: 250_000, sec80D: 50_000, hraExemption: 120_000 };
    expect(computeOldRegimeAnnualTax(1_000_000, 2_400, decl)).toEqual({ taxable: 627_600, tax: 39_541 });

    expect(getFyCyclesUpTo('Jun 2026')).toEqual(['Apr 2026', 'May 2026', 'Jun 2026']);
    expect(getFinancialYearShortCode('Dec 2026')).toBe('26-27');
  });

  it('fixes Form 16 Part B Old Regime slabs vs New Regime marginal relief and escapes HTML XSS', () => {
    const asc = { ...SEED_ASSOCIATES[0], fullName: 'Riya <script>alert(1)</script>' };

    // Old Regime: YTD Gross ₹10,00,000, EPF ₹1,50,000, PT ₹2,400 -> Std ₹50k -> Taxable = 7,97,600
    // Old slab tax = 12,500 + (797,600 - 500,000)*0.20 = 72,020; + 4% cess = 74,901
    const oldHtml = buildForm16PartBHtml({
      associate: asc, agency: AGENCY_PROFILE, fyLabel: 'FY 2026-27', regime: 'Old',
      ytdGross: 1_000_000, ytdEpf: 150_000, ytdPt: 2_400, ytdTdsPaid: 40_000,
    });
    expect(oldHtml).toContain('Old Regime Slabs');
    expect(oldHtml).toContain('₹72,020');
    expect(oldHtml).toContain('₹74,901');
    expect(oldHtml).not.toContain('<script>alert(1)</script>');
    expect(oldHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

    // New Regime Marginal Relief: Gross ₹13,00,000 -> Taxable ₹12,25,000 -> Marginal relief caps tax to ₹25,000 + 4% cess = ₹26,000
    const newHtml = buildForm16PartBHtml({
      associate: SEED_ASSOCIATES[0], agency: AGENCY_PROFILE, fyLabel: 'FY 2026-27', regime: 'New',
      ytdGross: 1_300_000, ytdEpf: 36_000, ytdPt: 2_400, ytdTdsPaid: 20_000,
    });
    expect(newHtml).toContain('₹26,000');
  });

  it('builds Annual Bonus Form C, Quarterly 24Q Annexure II & Form 16 Part A+B with CSV formula neutralization', () => {
    const sample = [{ ...SEED_ASSOCIATES[0], fullName: '=CMD|calc' }, SEED_ASSOCIATES[1]];
    const ytd = computeFyYtdTaxSummary({ associates: sample, activeCycle: 'Dec 2026', cycleOverrides: {}, fnfLwdMap: new Map(), minWagesTable: DEFAULT_MIN_WAGES_TABLE, declarations: {} });
    const bonus = computeAnnualBonusFormC({ associates: sample, ytdRows: ytd, minWagesTable: DEFAULT_MIN_WAGES_TABLE });
    const formC = buildAnnualBonusFormCCsv(bonus, 'Dec 2026');
    expect(formC.content).toContain(`"'=CMD|calc"`);

    const q24 = buildQuarterly24QAnnexureIICsv(ytd, sample, 'Dec 2026');
    expect(q24.rowCount).toBe(2);
    expect(buildForm16PartABHtml(ytd[0], sample[0], AGENCY_PROFILE)).toContain('FORM NO. 16');
  });

  it('validates CBIC Mod-36 GSTIN, PAN corporate/individual warnings, TAN, UAN, Bank A/C & IFSC', () => {
    const chk = computeGstinChecksum('29AABCA9921K1Z');
    const validGstin = `29AABCA9921K1Z${chk}`;
    const res = validateGstin(validGstin, 'Karnataka', 'AABCA9921K');
    expect(res.valid).toBe(true);
    expect(res.checksumValid).toBe(true);
    expect(res.derivedState).toBe('Karnataka');
    expect(validateGstin(validGstin, 'Maharashtra', 'AABCA9921K').warning).toContain('differs from selected Billing State');
    expect(validatePan('ABCPE1234F', 'corporate').warning).toContain("4th PAN letter is 'P'");
    expect(validateTan('MUMA12345B').valid).toBe(true);
    expect(validateUan('101482910384').valid).toBe(true);
    expect(validateBankAccount('50100284719284').valid).toBe(true);
    expect(validateIfsc('HDFC0000240').valid).toBe(true);
  });

  it('hardens HTML escaping, CSV formula neutralization, filename sanitization & ISO QR matrix', () => {
    expect(escapeHtml(`<img src=x onerror="x" />`)).not.toContain('<');
    expect(neutralizeCsvFormula('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(safeCsvCell('+1+1,2')).toBe(`"'+1+1,2"`);
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');

    const sc = buildScorecardCsv(
      [{ clientId: 'c1', clientName: '=HYPERLINK("bad")', activeHeadcount: 1, totalSourced: 1, offered: 1, joined: 1, offerToJoinPct: 100, avgTimeToFillDays: 5, earlyAttritionCount: 0, earlyAttritionPct: 0, guaranteeDays: 60 }],
      []
    );
    expect(sc.content).toContain(`"'=HYPERLINK(""bad"")"`);

    const qr = generateQrMatrix('APXIO-VERIFY|ID:1000001');
    expect(qr.size).toBeGreaterThanOrEqual(21);
    expect(buildQrSvgString('APXIO-VERIFY|ID:1000001')).toContain('shape-rendering="crispEdges"');
  });
});