import { describe, expect, it } from 'vitest';
import type { Associate, PayrollRow } from '../../types/hrms.types';
import { AGENCY_PROFILE, DEFAULT_MIN_WAGES_TABLE, createDefaultAgencyOffice, resolveBillingOffice } from '../../config/statutory.config';
import { DEFAULT_LETTER_TEMPLATES, LETTER_META } from '../../config/documents.config';
import { SEED_ASSOCIATES, SEED_CLIENTS } from '../../data/seed.data';
import {
  buildConsultancyAgreementText,
  computeConsultantPayout,
  computeInternalSalaryJvByDepartment,
  getEmploymentClass,
  isConsultant,
  isInternalStaff,
} from '../internalAndConsultant.engine';
import {
  buildCoreRosterCsv,
  countCoreLeaveDaysByMonth,
  defaultCoreInsuranceConfig,
  getCoreUnifiedLeaveUsage,
  summarizeCoreInsurance,
  syncCoreLeavesMapFromEntries,
  validateMobile10,
} from '../../modules/coreTeam/coreTeamHelpers';
import { renderAutoFilledLetter } from '../documents.engine';
import { buildBrandedLetterHtml } from '../brandedPrint.engine';
import { CURRENT_SCHEMA_VERSION, migrateWorkspaceSnapshot } from '../migrations.engine';
import type { InternalLeaveEntry } from '../../services/internalStaff.store';

const makeCore = (overrides: Partial<Associate> = {}): Associate => ({
  ...SEED_ASSOCIATES[0],
  id: 'int-1', empCode: 'APX101', fullName: 'Core Lead', department: 'IT & Product',
  employmentClass: 'Internal Staff', clientId: 'INTERNAL', clientName: 'Apxio Internal',
  aadhaarMasked: 'XXXX-XXXX-[Redacted]',
  ...overrides,
});

describe('07. Core Team, Independent Advisors (194J), 12-Letter Lifecycle & Multi-Office Migrations', () => {
  it('computes Advisor 194J payouts (excl. GST on TDS), Client Service Fees & balanced Internal Salary JV', () => {
    expect(getEmploymentClass({ employmentClass: undefined })).toBe('External Associate');
    const cns = makeCore({
      employmentClass: 'Consultant', clientId: SEED_CLIENTS[0].id, clientName: SEED_CLIENTS[0].name,
      monthlyRetainerFee: 80_000, consultantGstRegistered: true, tds194jRate: 10,
    });
    expect(isConsultant(cns)).toBe(true);
    expect(isInternalStaff(cns)).toBe(false);

    const payout = computeConsultantPayout(cns, 'Dec 2026', undefined, { client: SEED_CLIENTS[0], reimbursementAmount: 5_000 });
    expect(payout.gstAmount).toBe(15_300); // 18% of 85,000
    expect(payout.tds194jAmount).toBe(8_500); // 10% of 85,000 (excl GST)
    expect(payout.clientServiceFee).toBeGreaterThan(0);
    expect(buildConsultancyAgreementText(cns)).toContain('194J');

    const staff = makeCore({ id: 'int-jv', department: 'Tech' });
    const row: PayrollRow = {
      associateId: 'int-jv', empCode: 'APX101', fullName: 'Core Lead', clientName: 'Apxio Internal',
      state: 'Maharashtra', payableDays: 31, billableDays: 0, totalDays: 31,
      basic: 30_000, hra: 15_000, specialAllowance: 5_000, customComponents: [],
      overtimePay: 0, arrearsAmount: 0, variableIncentive: 0, earnedGross: 50_000,
      statutoryWage: 35_000, pfCeilingApplied: 25_000, pfWage: 25_000, epsWage: 25_000, edliWage: 25_000, esicWage: 0,
      epfEmployee: 3_000, vpfEmployee: 0, epfEmployer: 3_000, epsEmployer: 2_083, epfDiffEmployer: 917, edliAndAdmin: 250,
      esicEmployee: 0, esicEmployer: 0, esicLocked: false, esicDailyExempt: false,
      professionalTax: 200, ptNote: '', lwfEmployee: 25, lwfEmployer: 75, lwfNote: '',
      tdsEstimated: 0, insuranceCost: 0, bonusProvision: 0, gratuityProvision: 0,
      advanceRecovery: 0, adhocRecovery: 0, reimbursementPayout: 0, supplementaryBatch: false,
      totalDeductions: 3_225, netTakeHome: 46_775, totalEmployerCTC: 53_325,
      billAmount: 0, grossMarginAmount: 0, grossMarginPercent: 0, minWageRequired: 20_000,
      belowMinWage: false, below50PctBasic: false, mandatoryHraRequired: 0, belowMandatoryHra: false, salaryHold: false,
    };
    const jv = computeInternalSalaryJvByDepartment([row], [staff], 'Dec 2026');
    expect(jv.balanced).toBe(true);
    expect(jv.totalDebit).toBe(53_325);
  });

  it('validates Core Team leave syncing, cross-month splits, EC suppression & CSV formula safety', () => {
    expect(validateMobile10('9820010001').valid).toBe(true);
    expect(validateMobile10('12345').valid).toBe(false);

    const entries: InternalLeaveEntry[] = [
      { id: 'clv-1', staffId: 'int-1', staffName: 'Pooja', leaveType: 'CL', fromDate: '2026-10-28', toDate: '2026-10-28', days: 1, reason: 'Personal', status: 'Approved', appliedOn: '2026-10-20' },
      { id: 'clv-2', staffId: 'int-1', staffName: 'Pooja', leaveType: 'SL', fromDate: '2026-11-10', toDate: '2026-11-10', days: 1, reason: 'Fever', status: 'Pending', appliedOn: '2026-11-09' },
    ];
    const spans = countCoreLeaveDaysByMonth(entries, 'int-1', 'CL', '2026-10-30', '2026-11-02', 4);
    expect(spans.find((s) => s.month === '2026-10')?.totalDays).toBe(3);
    expect(getCoreUnifiedLeaveUsage(entries, {}, 'int-1').CL).toBe(1);
    expect(syncCoreLeavesMapFromEntries(entries, {})['int-1'].pendingRequests).toBe(1);

    const ins = { ...defaultCoreInsuranceConfig(), gmcEnabled: true, gmcPremium: 800, ecEnabled: true, ecPremium: 300 };
    expect(summarizeCoreInsurance(ins, true).ecSuppressedByEsic).toBe(true);
    expect(summarizeCoreInsurance(ins, true).total).toBe(800);

    const csv = buildCoreRosterCsv([makeCore({ fullName: '=SUM(A1:A2)' })]);
    expect(csv).toContain("'=SUM(A1:A2)");
  });

  it('renders all 12 HR lifecycle letters, multi-office billing resolution & v8 snapshot migrations', () => {
    expect(LETTER_META).toHaveLength(12);
    const rendered = renderAutoFilledLetter(DEFAULT_LETTER_TEMPLATES.appointment, SEED_ASSOCIATES[0], SEED_CLIENTS, [], 'Dec 2026', DEFAULT_MIN_WAGES_TABLE, AGENCY_PROFILE);
    expect(rendered).toContain('15 (fifteen) calendar days');
    expect(rendered).toContain('3-Day / 7th-Day / 9th-Day');
    const html = buildBrandedLetterHtml({ letterKey: 'appointment', renderedText: rendered, associate: SEED_ASSOCIATES[0], cycle: 'Dec 2026', agency: AGENCY_PROFILE });
    expect(html).toContain('APPOINTMENT LETTER');

    const hq = createDefaultAgencyOffice(AGENCY_PROFILE);
    const blr = { ...hq, id: 'off-blr', officeLabel: 'BLR', state: 'Karnataka' as const, stateCode: '29', isDefault: false };
    expect(resolveBillingOffice(AGENCY_PROFILE, [hq, blr], 'off-blr').state).toBe('Karnataka');
    expect(resolveBillingOffice(AGENCY_PROFILE, [hq, blr], 'unknown').state).toBe('Maharashtra');

    const migrated = migrateWorkspaceSnapshot({ clients: [], associates: [], agencyProfile: { ...AGENCY_PROFILE, city: 'Pune' } });
    expect(migrated?.version).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated?.agencyOffices?.[0].city).toBe('Pune');
  });
});