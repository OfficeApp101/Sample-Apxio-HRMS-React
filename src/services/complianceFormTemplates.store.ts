// ============================================================================
// Apxio HRMS — Law-Prescribed Compliance Form Template Registry (2026-2027)
// Effective-dated & jurisdiction-overridable so future Central/State format
// changes require ZERO code edits.
// ============================================================================
import type { ComplianceFormTemplate, IndianState } from '../types/hrms.types';
import { getTodayIso } from '../config/statutory.config';
import { storageRepo } from './storageRepository';

const STORAGE_KEY = 'apxio_compliance_form_templates_v1';

export const DEFAULT_COMPLIANCE_FORM_TEMPLATES: ComplianceFormTemplate[] = [
  {
    id: 'tpl-cow-form-i-central-2026',
    formCode: 'FORM_I_EMPLOYEE_REG',
    title: 'Form I — Employee Register (Code on Wages Central Rules, 2026 — Rule 51)',
    governingAct: 'Code on Wages (Central) Rules, 2026 (G.S.R. 343(E))',
    jurisdictionState: 'CENTRAL',
    effectiveFrom: '2026-05-08',
    effectiveTo: null,
    version: 1,
    retentionYears: 5,
    filingDueRule: 'Maintain electronically; retain 5 years from last entry',
    headerDeclaration: 'Maintained under Rule 51 of the Code on Wages (Central) Rules, 2026.',
    columns: [
      { columnNo: 1, headerTitle: 'Sl. No. / Emp Code', sourceFieldPath: 'empCode', formatRule: 'text', visible: true },
      { columnNo: 2, headerTitle: 'Name & Father/Spouse Name', sourceFieldPath: 'fullName', formatRule: 'text', visible: true },
      { columnNo: 3, headerTitle: 'Gender / Category', sourceFieldPath: 'gender', formatRule: 'text', visible: true },
      { columnNo: 4, headerTitle: 'Designation & Skill Level', sourceFieldPath: 'role', formatRule: 'text', visible: true },
      { columnNo: 5, headerTitle: 'Date of Joining', sourceFieldPath: 'joiningDate', formatRule: 'date_dmy', visible: true },
      { columnNo: 6, headerTitle: 'UAN / ESIC IP No.', sourceFieldPath: 'uanNumber', formatRule: 'text', visible: true },
      { columnNo: 7, headerTitle: 'Bank A/C (Last 4) & IFSC', sourceFieldPath: 'bankAccountLast4', formatRule: 'text', visible: true },
    ],
  },
  {
    id: 'tpl-cow-form-iv-central-2026',
    formCode: 'FORM_IV_WAGE_REGISTER',
    title: 'Form IV — Register of Wages, Overtime, Fines & Deductions (Rule 51)',
    governingAct: 'Code on Wages (Central) Rules, 2026 (Sec. 18 50% Cap Enforced)',
    jurisdictionState: 'CENTRAL',
    effectiveFrom: '2026-05-08',
    effectiveTo: null,
    version: 1,
    retentionYears: 5,
    filingDueRule: 'Monthly on/before wage payment date; retain 5 years',
    headerDeclaration: 'Aggregate deductions capped strictly at 50% of wages u/s 18(3); excess carried forward per Rule 13.',
    columns: [
      { columnNo: 1, headerTitle: 'Emp Code', sourceFieldPath: 'empCode', formatRule: 'text', visible: true },
      { columnNo: 2, headerTitle: 'Employee Name', sourceFieldPath: 'fullName', formatRule: 'text', visible: true },
      { columnNo: 3, headerTitle: 'Payable Days', sourceFieldPath: 'payableDays', formatRule: 'number', visible: true },
      { columnNo: 4, headerTitle: 'Earned Gross Wages', sourceFieldPath: 'earnedGross', formatRule: 'currency', visible: true },
      { columnNo: 5, headerTitle: 'Overtime Wages (2x)', sourceFieldPath: 'overtimePay', formatRule: 'currency', visible: true },
      { columnNo: 6, headerTitle: 'Total Deductions (<=50% Cap)', sourceFieldPath: 'totalDeductions', formatRule: 'currency', visible: true },
      { columnNo: 7, headerTitle: 'Rule 13 Excess Carried Fwd', sourceFieldPath: 'sec18ExcessCarriedForward', formatRule: 'currency', visible: true },
      { columnNo: 8, headerTitle: 'Net Wages Paid', sourceFieldPath: 'netTakeHome', formatRule: 'currency', visible: true },
    ],
  },
  {
    id: 'tpl-cow-form-ix-central-2026',
    formCode: 'FORM_IX_MUSTER_ROLL',
    title: 'Form IX — Attendance Register-cum-Muster Roll (Rule 51)',
    governingAct: 'Code on Wages (Central) Rules, 2026',
    jurisdictionState: 'CENTRAL',
    effectiveFrom: '2026-05-08',
    effectiveTo: null,
    version: 1,
    retentionYears: 5,
    filingDueRule: 'Updated daily; retain 5 years from last entry',
    headerDeclaration: 'Electronic Attendance-cum-Muster Roll maintained per Rule 51.',
    columns: [
      { columnNo: 1, headerTitle: 'Emp Code', sourceFieldPath: 'empCode', formatRule: 'text', visible: true },
      { columnNo: 2, headerTitle: 'Worker Name', sourceFieldPath: 'fullName', formatRule: 'text', visible: true },
      { columnNo: 3, headerTitle: 'Work Site / State', sourceFieldPath: 'location', formatRule: 'text', visible: true },
      { columnNo: 4, headerTitle: 'Days Present / HD / LOP', sourceFieldPath: 'payableDays', formatRule: 'number', visible: true },
      { columnNo: 5, headerTitle: 'OT Hours', sourceFieldPath: 'overtimeHours', formatRule: 'number', visible: true },
    ],
  },
  {
    id: 'tpl-osh-form-xvii-central-2026',
    formCode: 'FORM_XVII_UNIFIED_ANNUAL',
    title: 'Form XVII — Unified Annual Return & PE Contract Labour Part-III (OSH Rule 74 / 98(9))',
    governingAct: 'OSH&WC (Central) Rules, 2026',
    jurisdictionState: 'CENTRAL',
    effectiveFrom: '2026-05-08',
    effectiveTo: null,
    version: 1,
    retentionYears: 5,
    filingDueRule: 'Annual filing on Shram Suvidha on or before 28/29 February',
    headerDeclaration: 'Part-III covers Principal Employer Contract Labour disclosures.',
    columns: [
      { columnNo: 1, headerTitle: 'LIN / Establishment Code', sourceFieldPath: 'agency.epfEstCode', formatRule: 'text', visible: true },
      { columnNo: 2, headerTitle: 'Client / Principal Employer', sourceFieldPath: 'clientName', formatRule: 'text', visible: true },
      { columnNo: 3, headerTitle: 'Max Contract Workers Deployed', sourceFieldPath: 'headcount', formatRule: 'number', visible: true },
      { columnNo: 4, headerTitle: 'Total Wages Disbursed', sourceFieldPath: 'totalWages', formatRule: 'currency', visible: true },
    ],
  },
  {
    id: 'tpl-osh-form-xviii-central-2026',
    formCode: 'FORM_XVIII_CONTRACTOR_HALF_YEARLY',
    title: 'Form XVIII — Contractor Half-Yearly Return (OSH Rule 98(7))',
    governingAct: 'OSH&WC (Central) Rules, 2026',
    jurisdictionState: 'CENTRAL',
    effectiveFrom: '2026-05-08',
    effectiveTo: null,
    version: 1,
    retentionYears: 5,
    filingDueRule: 'Within 30 days of half-year close (30 Jul / 30 Jan)',
    headerDeclaration: 'Half-yearly contractor deployment, wage & welfare return.',
    columns: [
      { columnNo: 1, headerTitle: 'Client / Site', sourceFieldPath: 'clientName', formatRule: 'text', visible: true },
      { columnNo: 2, headerTitle: 'CLRA Licence Ref', sourceFieldPath: 'licenceNo', formatRule: 'text', visible: true },
      { columnNo: 3, headerTitle: 'Man-Days Worked', sourceFieldPath: 'manDays', formatRule: 'number', visible: true },
      { columnNo: 4, headerTitle: 'Total Gross Wages', sourceFieldPath: 'totalWages', formatRule: 'currency', visible: true },
    ],
  },
  {
    id: 'tpl-osh-form-xx-central-2026',
    formCode: 'FORM_XX_LEAVE_WITH_WAGES',
    title: 'Form XX — Register for Leave With Wages (OSH Rule 76 — Opt-In LWW Only)',
    governingAct: 'OSH&WC (Central) Rules, 2026 (Sec. 32)',
    jurisdictionState: 'CENTRAL',
    effectiveFrom: '2026-05-08',
    effectiveTo: null,
    version: 1,
    retentionYears: 5,
    filingDueRule: 'Calendar-year ledger; retain 5 years; strictly LWW-enrolled individuals',
    headerDeclaration: 'Lists only individuals opted into Leave With Wages (LWW) during onboarding.',
    columns: [
      { columnNo: 1, headerTitle: 'Emp Code', sourceFieldPath: 'empCode', formatRule: 'text', visible: true },
      { columnNo: 2, headerTitle: 'Worker Name', sourceFieldPath: 'fullName', formatRule: 'text', visible: true },
      { columnNo: 3, headerTitle: 'Days Worked (CY)', sourceFieldPath: 'daysActuallyWorked', formatRule: 'number', visible: true },
      { columnNo: 4, headerTitle: 'Earned Leave (1/20d or 1/15d)', sourceFieldPath: 'earnedCurrentYear', formatRule: 'number', visible: true },
      { columnNo: 5, headerTitle: 'Refused Leave (Unlimited CF)', sourceFieldPath: 'refusedCarryForward', formatRule: 'number', visible: true },
      { columnNo: 6, headerTitle: 'Excess Encashment (>30d)', sourceFieldPath: 'yearEndEncashmentInr', formatRule: 'currency', visible: true },
    ],
  },
  {
    id: 'tpl-coss-form-iii-central-2026',
    formCode: 'FORM_III_GRATUITY_NOMINATION',
    title: 'Form III — Gratuity Nomination (Social Security Central Rules, 2026 — Rule 32)',
    governingAct: 'Code on Social Security (Central) Rules, 2026 (G.S.R. 344(E))',
    jurisdictionState: 'CENTRAL',
    effectiveFrom: '2026-05-08',
    effectiveTo: null,
    version: 1,
    retentionYears: 5,
    filingDueRule: 'Collected at onboarding; updated on family status change',
    r2BlankPdfKey: 'public/forms/form-iii-gratuity.pdf',
    headerDeclaration: 'Replaces legacy Payment of Gratuity Form F.',
    columns: [
      { columnNo: 1, headerTitle: 'Employee Name & Emp Code', sourceFieldPath: 'fullName', formatRule: 'text', visible: true },
      { columnNo: 2, headerTitle: 'Nominee Name & Relationship', sourceFieldPath: 'nomineeName', formatRule: 'text', visible: true },
      { columnNo: 3, headerTitle: 'Share %', sourceFieldPath: 'nomineeSharePct', formatRule: 'percent', visible: true },
    ],
  },
  {
    id: 'tpl-ita2025-form-138-2026',
    formCode: 'FORM_138_TDS_SALARY',
    title: 'Form 138 — Quarterly Salary TDS Return (Income-tax Act, 2025 — replaces 24Q)',
    governingAct: 'Income-tax Act, 2025 (RPU/FVU 1.2 Numeric Code 1001)',
    jurisdictionState: 'CENTRAL',
    effectiveFrom: '2026-04-01',
    effectiveTo: null,
    version: 1,
    retentionYears: 8,
    filingDueRule: 'Quarterly (31 Jul / 31 Oct / 31 Jan / 31 May); 2-year correction window',
    headerDeclaration: 'Tax Year salary TDS return with TRACES numeric code 1001 (Sec. 392(1)).',
    columns: [
      { columnNo: 1, headerTitle: 'Employee PAN', sourceFieldPath: 'panNumber', formatRule: 'text', visible: true },
      { columnNo: 2, headerTitle: 'Employee Name', sourceFieldPath: 'fullName', formatRule: 'text', visible: true },
      { columnNo: 3, headerTitle: 'TRACES Code', sourceFieldPath: 'tracesCode', formatRule: 'text', visible: true },
      { columnNo: 4, headerTitle: 'Taxable Salary', sourceFieldPath: 'earnedGross', formatRule: 'currency', visible: true },
      { columnNo: 5, headerTitle: 'TDS Deducted', sourceFieldPath: 'tdsEstimated', formatRule: 'currency', visible: true },
    ],
  },
];

export const readComplianceFormTemplates = (): ComplianceFormTemplate[] => {
  try {
    const raw = storageRepo.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_COMPLIANCE_FORM_TEMPLATES;
    const parsed = JSON.parse(raw) as ComplianceFormTemplate[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_COMPLIANCE_FORM_TEMPLATES;
  } catch {
    return DEFAULT_COMPLIANCE_FORM_TEMPLATES;
  }
};

export const upsertComplianceFormTemplate = (tpl: ComplianceFormTemplate): ComplianceFormTemplate[] => {
  const existing = readComplianceFormTemplates();
  const next = [tpl, ...existing.filter((x) => x.id !== tpl.id)];
  storageRepo.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
};

/**
 * Resolves the active statutory form format for a given formCode, work state, and date.
 * State-specific gazette overrides automatically take precedence over CENTRAL defaults.
 */
export const resolveComplianceFormTemplate = (
  formCode: string,
  state?: IndianState | 'CENTRAL',
  asOfIso: string = getTodayIso(),
  templatesOverride?: ComplianceFormTemplate[]
): ComplianceFormTemplate | null => {
  const list = templatesOverride ?? readComplianceFormTemplates();
  const active = list.filter(
    (t) =>
      t.formCode === formCode &&
      t.effectiveFrom <= asOfIso &&
      (!t.effectiveTo || t.effectiveTo >= asOfIso)
  );
  if (active.length === 0) return null;
  const stateMatches = state && state !== 'CENTRAL'
    ? active.filter((t) => t.jurisdictionState === state)
    : [];
  const pool = stateMatches.length > 0
    ? stateMatches
    : active.filter((t) => t.jurisdictionState === 'CENTRAL');
  const sorted = [...(pool.length > 0 ? pool : active)].sort((a, b) => {
    if (b.effectiveFrom !== a.effectiveFrom) return b.effectiveFrom.localeCompare(a.effectiveFrom);
    return b.version - a.version;
  });
  return sorted[0] ?? null;
};
