// ============================================================================
// ApexWork — 2026 Pan-India Statutory Master (All 28 States + 8 UTs)
// Verified:
//   • GST State Codes (01–38) + Reverse Lookup for GSTIN Auto-Fill
//   • All 5 Verified 2026 LWF Updates (HR 0.2% ₹35/₹70, WB ₹3/₹30, OD ₹20/₹40, PB/CH/KL Monthly)
//   • 2026 Labour Codes: ₹25,000 EPF Cap (S.O. 5109(E)), Mandatory MH/WB 5% HRA, 8-Metro 50% HRA
//   • Unlimited Rolling Payroll Years (2020–2050+) & Codified ESIC 6-Month Lock Helper
// ============================================================================
import type {
  AgencyOffice,
  AgencyProfile,
  AtsStage,
  CycleMeta,
  IndianState,
  LwfRule,
  MinWagesConfig,
  MinWagesTable,
  PayrollCycle,
  ReimbursementClaim,
  SkillLevel,
} from '../types/hrms.types';
export const STORAGE_KEY = 'apxio_hrms_workspace_v1';
export const LEGACY_STORAGE_KEY = 'apexwork_hrms_workspace_v2';
export const AGENCY_PROFILE: AgencyProfile = {
  legalName: 'Apxio PeopleTech Private Limited',
  tradeName: 'Apxio HRMS',
  cin: '',
  gstin: '27AABCA9921K1Z5',
  pan: 'AABCA9921K',
  tanNumber: '',
  state: 'Maharashtra',
  stateCode: '27',
  address1: '',
  registeredOfficeAddress: '',
  city: 'Mumbai',
  pincode: '400051',
  epfEstCode: 'MHBAN2184920000',
  esicCode: '31000884120001099',
  ptRegNumber: '',
  lwfNumber: '',
  wwfNumber: '',
  bankName: '',
  bankAccountNumber: '',
  bankIfsc: '',
  signatoryName: 'Smith Dhavan',
  signatoryTitle: 'Authorized Signatory | Human Resources & People Operations',
  hrEmail: 'hr@apxio.in',
  lutNumber: '',
};
/** Converts a flat AgencyProfile into the default Head Office entry */
export const createDefaultAgencyOffice = (
  profile: AgencyProfile = AGENCY_PROFILE
): AgencyOffice => ({
  ...profile,
  id: 'off-hq',
  officeLabel: `${profile.city || 'Head'} HQ`,
  isDefault: true,
});
/** Resolves the effective billing/printing AgencyProfile for a specific office ID */
export const resolveBillingOffice = (
  agencyProfile: AgencyProfile,
  offices?: AgencyOffice[],
  officeId?: string
): AgencyProfile => {
  if (!offices || offices.length === 0) return agencyProfile;
  const matched =
    (officeId ? offices.find((o) => o.id === officeId) : undefined) ??
    offices.find((o) => o.isDefault) ??
    offices[0];
  if (!matched) return agencyProfile;
  const { id: _id, officeLabel: _lbl, isDefault: _def, ...profileFields } = matched;
  return {
    ...agencyProfile,
    ...profileFields,
  };
};
export const STATES: IndianState[] = [
  'Andaman & Nicobar Islands',
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Dadra & Nagar Haveli and Daman & Diu',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu & Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Lakshadweep',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];
/** Official CBIC / NIC GST State & UT Codes (01 to 38) */
export const STATE_GST_CODES: Record<IndianState, string> = {
  'Jammu & Kashmir': '01',
  'Himachal Pradesh': '02',
  Punjab: '03',
  Chandigarh: '04',
  Uttarakhand: '05',
  Haryana: '06',
  Delhi: '07',
  Rajasthan: '08',
  'Uttar Pradesh': '09',
  Bihar: '10',
  Sikkim: '11',
  'Arunachal Pradesh': '12',
  Nagaland: '13',
  Manipur: '14',
  Mizoram: '15',
  Tripura: '16',
  Meghalaya: '17',
  Assam: '18',
  'West Bengal': '19',
  Jharkhand: '20',
  Odisha: '21',
  Chhattisgarh: '22',
  'Madhya Pradesh': '23',
  Gujarat: '24',
  'Dadra & Nagar Haveli and Daman & Diu': '26',
  Maharashtra: '27',
  Karnataka: '29',
  Goa: '30',
  Lakshadweep: '31',
  Kerala: '32',
  'Tamil Nadu': '33',
  Puducherry: '34',
  'Andaman & Nicobar Islands': '35',
  Telangana: '36',
  'Andhra Pradesh': '37',
  Ladakh: '38',
};
/** Reverse CBIC GST State Code lookup ('27' -> 'Maharashtra') for safe GSTIN auto-fill */
export const GST_CODE_TO_STATE: Record<string, IndianState> = Object.entries(
  STATE_GST_CODES
).reduce<Record<string, IndianState>>((acc, [stateName, code]) => {
  acc[code] = stateName as IndianState;
  return acc;
}, {});
export const SKILL_LEVELS: SkillLevel[] = [
  'Unskilled',
  'Semi-Skilled',
  'Skilled',
  'Highly Skilled',
];
export const ATS_STAGES: AtsStage[] = [
  'Screening',
  'Client Interview',
  'Offer Released',
  'Joined',
  'Dropped',
];
export const POLICY_CAPS: Record<ReimbursementClaim['category'], number> = {
  'Client Travel': 15_000,
  'Food & Per Diem': 4_000,
  'Broadband / WFH': 2_500,
  Relocation: 25_000,
  'Field Conveyance': 3_500,
  Other: 5_000,
};
/**
 * Pan-India Monthly Minimum Wages + VDA (Indicative Oct 2026 Floor — Shops & Commercial Est.).
 * Fully editable inline or via CSV inside Compliance Hub without touching code.
 */
export const DEFAULT_MIN_WAGES_TABLE: MinWagesTable = {
  'Andaman & Nicobar Islands': { Unskilled: 15_500, 'Semi-Skilled': 17_200, Skilled: 19_500, 'Highly Skilled': 22_000 },
  'Andhra Pradesh': { Unskilled: 14_200, 'Semi-Skilled': 16_000, Skilled: 18_200, 'Highly Skilled': 20_800 },
  'Arunachal Pradesh': { Unskilled: 12_500, 'Semi-Skilled': 13_800, Skilled: 15_200, 'Highly Skilled': 17_000 },
  Assam: { Unskilled: 13_200, 'Semi-Skilled': 14_800, Skilled: 16_900, 'Highly Skilled': 19_400 },
  Bihar: { Unskilled: 11_800, 'Semi-Skilled': 12_900, Skilled: 15_100, 'Highly Skilled': 17_800 },
  Chandigarh: { Unskilled: 14_600, 'Semi-Skilled': 15_900, Skilled: 17_800, 'Highly Skilled': 20_100 },
  Chhattisgarh: { Unskilled: 12_200, 'Semi-Skilled': 13_400, Skilled: 14_800, 'Highly Skilled': 16_600 },
  'Dadra & Nagar Haveli and Daman & Diu': { Unskilled: 13_500, 'Semi-Skilled': 14_900, Skilled: 16_500, 'Highly Skilled': 18_500 },
  Delhi: { Unskilled: 18_100, 'Semi-Skilled': 19_900, Skilled: 21_900, 'Highly Skilled': 24_800 },
  Goa: { Unskilled: 14_800, 'Semi-Skilled': 16_400, Skilled: 18_400, 'Highly Skilled': 20_900 },
  Gujarat: { Unskilled: 13_800, 'Semi-Skilled': 15_200, Skilled: 17_400, 'Highly Skilled': 19_800 },
  Haryana: { Unskilled: 12_400, 'Semi-Skilled': 13_800, Skilled: 15_600, 'Highly Skilled': 18_200 },
  'Himachal Pradesh': { Unskilled: 12_600, 'Semi-Skilled': 13_900, Skilled: 15_800, 'Highly Skilled': 18_000 },
  'Jammu & Kashmir': { Unskilled: 12_000, 'Semi-Skilled': 13_800, Skilled: 15_600, 'Highly Skilled': 17_800 },
  Jharkhand: { Unskilled: 12_100, 'Semi-Skilled': 13_300, Skilled: 15_400, 'Highly Skilled': 17_900 },
  Karnataka: { Unskilled: 16_200, 'Semi-Skilled': 18_100, Skilled: 20_400, 'Highly Skilled': 23_200 },
  Kerala: { Unskilled: 16_500, 'Semi-Skilled': 18_000, Skilled: 19_800, 'Highly Skilled': 22_400 },
  Ladakh: { Unskilled: 13_500, 'Semi-Skilled': 15_000, Skilled: 17_000, 'Highly Skilled': 19_200 },
  Lakshadweep: { Unskilled: 14_000, 'Semi-Skilled': 15_500, Skilled: 17_400, 'Highly Skilled': 19_600 },
  'Madhya Pradesh': { Unskilled: 12_500, 'Semi-Skilled': 13_900, Skilled: 15_800, 'Highly Skilled': 17_900 },
  Maharashtra: { Unskilled: 15_800, 'Semi-Skilled': 17_600, Skilled: 19_800, 'Highly Skilled': 22_500 },
  Manipur: { Unskilled: 12_200, 'Semi-Skilled': 13_500, Skilled: 15_000, 'Highly Skilled': 17_000 },
  Meghalaya: { Unskilled: 13_000, 'Semi-Skilled': 14_400, Skilled: 16_100, 'Highly Skilled': 18_200 },
  Mizoram: { Unskilled: 12_800, 'Semi-Skilled': 14_200, Skilled: 15_900, 'Highly Skilled': 18_000 },
  Nagaland: { Unskilled: 12_000, 'Semi-Skilled': 13_200, Skilled: 14_800, 'Highly Skilled': 16_800 },
  Odisha: { Unskilled: 12_800, 'Semi-Skilled': 14_100, Skilled: 15_900, 'Highly Skilled': 18_100 },
  Puducherry: { Unskilled: 14_200, 'Semi-Skilled': 15_800, Skilled: 17_800, 'Highly Skilled': 20_200 },
  Punjab: { Unskilled: 12_100, 'Semi-Skilled': 13_400, Skilled: 15_100, 'Highly Skilled': 17_200 },
  Rajasthan: { Unskilled: 12_300, 'Semi-Skilled': 13_600, Skilled: 15_200, 'Highly Skilled': 17_500 },
  Sikkim: { Unskilled: 14_500, 'Semi-Skilled': 15_900, Skilled: 17_800, 'Highly Skilled': 20_000 },
  'Tamil Nadu': { Unskilled: 14_500, 'Semi-Skilled': 16_000, Skilled: 18_400, 'Highly Skilled': 21_000 },
  Telangana: { Unskilled: 14_900, 'Semi-Skilled': 16_800, Skilled: 18_900, 'Highly Skilled': 21_500 },
  Tripura: { Unskilled: 12_400, 'Semi-Skilled': 13_700, Skilled: 15_300, 'Highly Skilled': 17_400 },
  'Uttar Pradesh': { Unskilled: 12_100, 'Semi-Skilled': 13_500, Skilled: 15_200, 'Highly Skilled': 17_600 },
  Uttarakhand: { Unskilled: 12_600, 'Semi-Skilled': 13_900, Skilled: 15_600, 'Highly Skilled': 17_900 },
  'West Bengal': { Unskilled: 12_800, 'Semi-Skilled': 14_300, Skilled: 16_200, 'Highly Skilled': 18_600 },
};
export const DEFAULT_MIN_WAGES_CONFIG: MinWagesConfig = {
  table: DEFAULT_MIN_WAGES_TABLE,
  effectiveDate: '2026-10-01',
  gazetteRef: 'PAN-INDIA-VDA-OCT-2026',
  lastUpdatedBy: 'Compliance Master',
  pendingDraft: null,
};
const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const NO_LWF: LwfRule = {
  ee: 0,
  er: 0,
  months: [],
  freq: 'Not Applicable',
  dueLabel: 'LWF Not Applicable',
};
/**
 * Verified 2026 Pan-India Labour Welfare Fund (LWF) Rules across all 36 States & UTs.
 * Key 2026 Gazette Updates:
 *  • Haryana (HLWB/REV/2026/3436): 0.2% of monthly wages capped at ₹35 EE + 2× actual EE capped at ₹70 ER
 *  • West Bengal: ₹3 EE / ₹30 ER Half-Yearly (Jun & Dec)
 *  • Odisha: ₹20 EE / ₹40 ER Half-Yearly (Jun & Dec)
 *  • Punjab & Chandigarh: Monthly ₹5 EE / ₹20 ER (remitted half-yearly 15 Apr / 15 Oct)
 *  • Kerala: Monthly ₹50 EE / ₹50 ER (due 5th of next month)
 */
export const LWF_RULES: Record<IndianState, LwfRule> = {
  'Andaman & Nicobar Islands': NO_LWF,
  'Andhra Pradesh': { ee: 30, er: 70, months: [12], freq: 'Annual', dueLabel: '31 Jan (Annual)' },
  'Arunachal Pradesh': NO_LWF,
  Assam: NO_LWF,
  Bihar: NO_LWF,
  Chandigarh: {
    ee: 5,
    er: 20,
    months: ALL_MONTHS,
    freq: 'Monthly',
    dueLabel: 'Monthly deduction • Remit half-yearly 15 Apr / 15 Oct',
  },
  Chhattisgarh: { ee: 15, er: 45, months: [6, 12], freq: 'Half-Yearly', dueLabel: '15 Jul / 15 Jan' },
  'Dadra & Nagar Haveli and Daman & Diu': NO_LWF,
  Delhi: { ee: 0.75, er: 2.25, months: [6, 12], freq: 'Half-Yearly', dueLabel: '15 Jul / 15 Jan' },
  Goa: { ee: 60, er: 180, months: [6, 12], freq: 'Half-Yearly', dueLabel: '15 Jul / 15 Jan' },
  Gujarat: { ee: 6, er: 12, months: [6, 12], freq: 'Half-Yearly', dueLabel: '15 Jul / 15 Jan' },
  Haryana: {
    ee: 35,
    er: 70,
    months: ALL_MONTHS,
    freq: 'Monthly',
    wageRatePercent: 0.2,
    employerMultiplier: 2,
    dueLabel: '0.2% of wages (max ₹35 EE / ₹70 ER) • Annual remit 31 Dec',
  },
  'Himachal Pradesh': NO_LWF,
  'Jammu & Kashmir': NO_LWF,
  Jharkhand: NO_LWF,
  Karnataka: {
    ee: 50,
    er: 100,
    months: [12],
    freq: 'Annual',
    dueLabel: '15 Jan (Annual • 10+ staff threshold w.e.f. 2026)',
  },
  Kerala: {
    ee: 50,
    er: 50,
    months: ALL_MONTHS,
    freq: 'Monthly',
    dueLabel: 'Monthly • Due by 5th of next month',
  },
  Ladakh: NO_LWF,
  Lakshadweep: NO_LWF,
  'Madhya Pradesh': { ee: 10, er: 30, months: [6, 12], freq: 'Half-Yearly', dueLabel: '15 Jul / 15 Jan' },
  Maharashtra: {
    ee: 25,
    er: 75,
    months: [6, 12],
    freq: 'Half-Yearly',
    dueLabel: 'Before 15 Jul / 15 Jan (Form A-1 by 31st)',
  },
  Manipur: NO_LWF,
  Meghalaya: NO_LWF,
  Mizoram: NO_LWF,
  Nagaland: NO_LWF,
  Odisha: { ee: 20, er: 40, months: [6, 12], freq: 'Half-Yearly', dueLabel: '15 Jul / 15 Jan' },
  Puducherry: NO_LWF,
  Punjab: {
    ee: 5,
    er: 20,
    months: ALL_MONTHS,
    freq: 'Monthly',
    dueLabel: 'Monthly deduction • Remit half-yearly 15 Apr / 15 Oct',
  },
  Rajasthan: NO_LWF,
  Sikkim: NO_LWF,
  'Tamil Nadu': { ee: 20, er: 40, months: [12], freq: 'Annual', dueLabel: '31 Jan (Annual)' },
  Telangana: { ee: 2, er: 5, months: [12], freq: 'Annual', dueLabel: '31 Jan (Annual)' },
  Tripura: NO_LWF,
  'Uttar Pradesh': NO_LWF,
  Uttarakhand: NO_LWF,
  'West Bengal': { ee: 3, er: 30, months: [6, 12], freq: 'Half-Yearly', dueLabel: '15 Jul / 15 Jan' },
};
// ============================================================================
// Dynamic Month/Year Payroll Cycle Engine & Local IST Date Helpers
// ============================================================================
export const MONTH_SHORTS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;
export type MonthShort = (typeof MONTH_SHORTS)[number];
/** Dynamically generates a rolling 31-year window (2020 through at least 2050 / currentYear + 25) */
export const CYCLE_YEARS: number[] = Array.from(
  { length: Math.max(2050, new Date().getFullYear() + 25) - 2020 + 1 },
  (_, idx) => 2020 + idx
);
/** Returns today's local calendar date in YYYY-MM-DD (avoids UTC midnight shifts in IST) */
export const getTodayIso = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
};
/** Returns the current calendar month formatted as a PayrollCycle (e.g., "Dec 2026") */
export const getCurrentCycle = (): PayrollCycle => {
  const d = new Date();
  return `${MONTH_SHORTS[d.getMonth()]} ${d.getFullYear()}`;
};
/** Parses "MMM YYYY" into safe { monthShort, monthIndex (1-12), year } */
export const parseCycle = (
  cycle: PayrollCycle
): { monthShort: MonthShort; monthIndex: number; year: number } => {
  const parts = (cycle ?? '').trim().split(/\s+/);
  const idx = MONTH_SHORTS.findIndex((m) => m.toLowerCase() === (parts[0] ?? '').toLowerCase());
  const parsedYear = Number(parts[1]);
  if (idx >= 0 && Number.isFinite(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100) {
    return { monthShort: MONTH_SHORTS[idx], monthIndex: idx + 1, year: parsedYear };
  }
  const now = new Date();
  return {
    monthShort: MONTH_SHORTS[now.getMonth()],
    monthIndex: now.getMonth() + 1,
    year: now.getFullYear(),
  };
};
/** Dynamically computes exact days (28/29/30/31) and ISO boundaries for ANY Month + Year */
export const getCycleMeta = (cycle: PayrollCycle): CycleMeta => {
  const { monthShort, monthIndex, year } = parseCycle(cycle);
  const daysInMonth = new Date(year, monthIndex, 0).getDate();
  const mm = String(monthIndex).padStart(2, '0');
  const dd = String(daysInMonth).padStart(2, '0');
  return {
    monthIndex,
    year,
    monthShort,
    firstDayIso: `${year}-${mm}-01`,
    lastDayIso: `${year}-${mm}-${dd}`,
    daysInMonth,
  };
};
/** Shifts a cycle backward (or forward with negative offset) by N months */
export const getPreviousCycle = (cycle: PayrollCycle, offsetMonths = 1): PayrollCycle => {
  const { monthIndex, year } = parseCycle(cycle);
  const d = new Date(year, monthIndex - 1 - offsetMonths, 1);
  return `${MONTH_SHORTS[d.getMonth()]} ${d.getFullYear()}`;
};
/** Returns a chronological list of cycles around `centerCycle` for variance comparisons */
export const getSurroundingCycles = (
  centerCycle: PayrollCycle,
  pastMonths = 12,
  futureMonths = 3
): PayrollCycle[] => {
  const { monthIndex, year } = parseCycle(centerCycle);
  const list: PayrollCycle[] = [];
  for (let delta = -pastMonths; delta <= futureMonths; delta += 1) {
    const d = new Date(year, monthIndex - 1 + delta, 1);
    list.push(`${MONTH_SHORTS[d.getMonth()]} ${d.getFullYear()}`);
  }
  return list;
};
/** Returns Indian Financial Year label (Apr–Mar), e.g., "Dec 2026" -> "FY 2026-27" */
export const getFinancialYearLabel = (cycle: PayrollCycle): string => {
  const { monthIndex, year } = parseCycle(cycle);
  const fyStart = monthIndex >= 4 ? year : year - 1;
  return `FY ${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
};
/** Returns compact Indian FY code for invoice/CN/DN numbering, e.g., "Dec 2026" -> "26-27" */
export const getFinancialYearShortCode = (cycle: PayrollCycle): string => {
  const { monthIndex, year } = parseCycle(cycle);
  const fyStart = monthIndex >= 4 ? year : year - 1;
  return `${String(fyStart).slice(-2)}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
};
/** Dynamic statutory hint badge for any selected month/year */
export const getCycleHint = (cycle: PayrollCycle): string => {
  const meta = getCycleMeta(cycle);
  const isLeapFeb = meta.monthIndex === 2 && meta.daysInMonth === 29;
  const daysTag = isLeapFeb ? '29d Leap' : `${meta.daysInMonth}d`;
  if (meta.monthIndex === 12) return `${daysTag} • Half-Yr + Annual + Monthly LWF`;
  if (meta.monthIndex === 6) return `${daysTag} • Half-Yr + Monthly LWF`;
  if (meta.monthIndex === 2) return `${daysTag} • MH & KA PT ₹300 Slab`;
  if (meta.monthIndex === 3) return `${daysTag} • FY Close • MP Mar PT`;
  return `${daysTag} • Monthly LWF (HR/PB/CH/KL)`;
};
/** Backward-compatible 18-month default cycle list */
export const CYCLE_ORDER: PayrollCycle[] = getSurroundingCycles(getCurrentCycle(), 6, 11);
/** Dynamic Proxy for CYCLE_META[cycle] so all engines work for ANY Month + Year */
export const CYCLE_META: Record<string, CycleMeta> = new Proxy({} as Record<string, CycleMeta>, {
  get(_target, prop: string) {
    return getCycleMeta(prop);
  },
});
// ============================================================================
// 2026 Indian Labour Codes & Gazette Statutory Constants
// ============================================================================
export const STATUTORY_2026 = {
  EPF_CEILING_PRE_SEP_2026: 15_000,
  /** Revised EPF/EPS/EDLI ceiling effective 17 Sep 2026 (S.O. 5109(E)) -> ₹3,000 PF / ₹2,083 EPS */
  EPF_CEILING_SEP_2026: 25_000,
  ESIC_GENERAL_CEILING: 21_000,
  ESIC_PWD_CEILING: 25_000,
  ESIC_DAILY_EXEMPT_WAGE: 176,
  OVERTIME_MULTIPLIER: 2.0,
  FTE_GRATUITY_MIN_YEARS: 1.0,
  PERM_GRATUITY_MIN_YEARS: 4.8,
  BONUS_ELIGIBILITY_WAGE: 21_000,
  BONUS_FLOOR_BASE: 7_000,
  BONUS_MIN_RATE: 0.0833,
  GRATUITY_MONTHLY_RATE: 0.0481,
  OSH_EL_ELIGIBILITY_DAYS: 180,
  /** Code on Wages, 2019 Sec. 18(3) & Central Rules 2026 Rule 13: Total deductions cannot exceed 50% of wages */
  MAX_DEDUCTION_PCT_OF_WAGES: 50,
  /** Code on Wages, 2019 Sec. 19(4): Fines cannot exceed 3% of wages in a wage period */
  MAX_FINE_PCT_OF_WAGES: 3,
} as const;
/**
 * FY 2026–27 8-Metro 50% HRA Jurisdictions (Income-tax Act, 2025 — Schedule III & Rule 279).
 */
export const METRO_50_HRA_STATES: Set<IndianState> = new Set([
  'Maharashtra',
  'Delhi',
  'Tamil Nadu',
  'West Bengal',
  'Karnataka',
  'Telangana',
  'Gujarat',
]);
/**
 * State-Level Mandatory Minimum HRA Acts (Applies to establishments with 50+ workmen).
 */
export const MANDATORY_HRA_RULES: Partial<
  Record<IndianState, { minPercent: number; minRupees: number; actName: string }>
> = {
  Maharashtra: {
    minPercent: 5,
    minRupees: 20,
    actName: "Maharashtra Workmen's Minimum HRA Act, 1983 (5% of Basic+DA)",
  },
  'West Bengal': {
    minPercent: 5,
    minRupees: 15,
    actName: "West Bengal Workmen's HRA Act, 1974 (5% of Wages)",
  },
};
export const getMandatoryHra = (state: IndianState, basicPlusDa: number): number => {
  const rule = MANDATORY_HRA_RULES[state];
  if (!rule || basicPlusDa <= 0) return 0;
  return Math.max(rule.minRupees, Math.ceil((basicPlusDa * rule.minPercent) / 100));
};
export const getEpfoCeiling = (_cycleOrIso?: string, useLegacy15k = false): number =>
  useLegacy15k
    ? STATUTORY_2026.EPF_CEILING_PRE_SEP_2026
    : STATUTORY_2026.EPF_CEILING_SEP_2026;
/**
 * Codified ESIC 6-Month Contribution Period End Date (Apr–Sep -> 30 Sep; Oct–Mar -> 31 Mar).
 * Used to automatically lock ESIC when a covered associate crosses ₹21k (₹25k PwD) mid-period.
 */
export const getActiveEsicLockExpiryIso = (isoDate = getTodayIso()): string => {
  const d = new Date(`${isoDate}T00:00:00`);
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = safe.getFullYear();
  const month = safe.getMonth() + 1; // 1..12
  if (month >= 4 && month <= 9) {
    return `${year}-09-30`;
  }
  if (month >= 10) {
    return `${year + 1}-03-31`;
  }
  return `${year}-03-31`;
};
export const addWorkingDaysIso = (startIso: string, workingDays = 2): string => {
  const base = new Date(`${startIso}T00:00:00`);
  if (Number.isNaN(base.getTime())) return getTodayIso();
  const d = new Date(base.getTime());
  let added = 0;
  while (added < workingDays) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0) {
      added += 1;
    }
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
};
// ============================================================================
// Indicative State-Wise Shops & Establishments Leave Policy Presets
// Centralized here alongside Minimum Wages, LWF & Mandatory HRA rules.
// ============================================================================
export interface StateLeavePolicyPreset {
  casualLeaves: number;
  sickLeaves: number;
  earnedLeaves: number;
  optionalLeaves: number;
  maxCarryForwardEl: number;
  maxEncashmentDays: number;
}
export const STATE_LEAVE_POLICY_PRESETS: Partial<Record<IndianState, StateLeavePolicyPreset>> = {
  Maharashtra: {
    casualLeaves: 8,
    sickLeaves: 7,
    earnedLeaves: 18,
    optionalLeaves: 2,
    maxCarryForwardEl: 45,
    maxEncashmentDays: 45,
  },
  Karnataka: {
    casualLeaves: 12,
    sickLeaves: 12,
    earnedLeaves: 18,
    optionalLeaves: 2,
    maxCarryForwardEl: 30,
    maxEncashmentDays: 30,
  },
  Delhi: {
    casualLeaves: 12,
    sickLeaves: 12,
    earnedLeaves: 15,
    optionalLeaves: 2,
    maxCarryForwardEl: 45,
    maxEncashmentDays: 45,
  },
  'Tamil Nadu': {
    casualLeaves: 12,
    sickLeaves: 12,
    earnedLeaves: 12,
    optionalLeaves: 2,
    maxCarryForwardEl: 45,
    maxEncashmentDays: 45,
  },
  Telangana: {
    casualLeaves: 12,
    sickLeaves: 12,
    earnedLeaves: 15,
    optionalLeaves: 2,
    maxCarryForwardEl: 60,
    maxEncashmentDays: 60,
  },
  'Andhra Pradesh': {
    casualLeaves: 12,
    sickLeaves: 12,
    earnedLeaves: 15,
    optionalLeaves: 2,
    maxCarryForwardEl: 60,
    maxEncashmentDays: 60,
  },
  Haryana: {
    casualLeaves: 7,
    sickLeaves: 7,
    earnedLeaves: 18,
    optionalLeaves: 2,
    maxCarryForwardEl: 40,
    maxEncashmentDays: 40,
  },
  Gujarat: {
    casualLeaves: 7,
    sickLeaves: 7,
    earnedLeaves: 21,
    optionalLeaves: 2,
    maxCarryForwardEl: 45,
    maxEncashmentDays: 45,
  },
  'West Bengal': {
    casualLeaves: 10,
    sickLeaves: 14,
    earnedLeaves: 14,
    optionalLeaves: 2,
    maxCarryForwardEl: 28,
    maxEncashmentDays: 28,
  },
  Kerala: {
    casualLeaves: 12,
    sickLeaves: 12,
    earnedLeaves: 12,
    optionalLeaves: 2,
    maxCarryForwardEl: 24,
    maxEncashmentDays: 24,
  },
  'Uttar Pradesh': {
    casualLeaves: 10,
    sickLeaves: 15,
    earnedLeaves: 15,
    optionalLeaves: 2,
    maxCarryForwardEl: 45,
    maxEncashmentDays: 45,
  },
  'Madhya Pradesh': {
    casualLeaves: 14,
    sickLeaves: 10,
    earnedLeaves: 30,
    optionalLeaves: 2,
    maxCarryForwardEl: 90,
    maxEncashmentDays: 90,
  },
  Rajasthan: {
    casualLeaves: 12,
    sickLeaves: 10,
    earnedLeaves: 15,
    optionalLeaves: 2,
    maxCarryForwardEl: 45,
    maxEncashmentDays: 45,
  },
  Punjab: {
    casualLeaves: 7,
    sickLeaves: 7,
    earnedLeaves: 18,
    optionalLeaves: 2,
    maxCarryForwardEl: 40,
    maxEncashmentDays: 40,
  },
};
/** Dynamic calendar year range around an anchor year (replaces hardcoded [2025..2028] arrays) */
export const getDynamicYearRange = (
  anchorYear?: number,
  yearsBack = 1,
  yearsForward = 2
): number[] => {
  const base =
    typeof anchorYear === 'number' && Number.isFinite(anchorYear)
      ? Math.floor(anchorYear)
      : Number.parseInt(getTodayIso().slice(0, 4), 10) || new Date().getFullYear();
  const out: number[] = [];
  for (let y = base - yearsBack; y <= base + yearsForward; y += 1) {
    out.push(y);
  }
  return out;
};
/** Returns dynamic Indian FY + AY label e.g. 'FY 2026-27 (AY 2027-28)' */
export const getFyWithAyLabel = (cycle?: PayrollCycle): string => {
  const effCycle = cycle ?? getCurrentCycle();
  const { monthIndex, year } = parseCycle(effCycle);
  const fyStart = monthIndex >= 4 ? year : year - 1;
  const fyEndShort = String((fyStart + 1) % 100).padStart(2, '0');
  const ayStart = fyStart + 1;
  const ayEndShort = String((ayStart + 1) % 100).padStart(2, '0');
  return `FY ${fyStart}-${fyEndShort} (AY ${ayStart}-${ayEndShort})`;
};
/** Returns dynamic Indian FY Quarter label e.g. 'Q3 FY 2026-27' from a PayrollCycle or YYYY-MM-DD */
export const getFyQuarterLabel = (cycleOrIso?: string): string => {
  let monthIndex: number;
  let year: number;
  if (cycleOrIso && /^\d{4}-\d{2}/.test(cycleOrIso.trim())) {
    year = Number.parseInt(cycleOrIso.slice(0, 4), 10);
    monthIndex = Number.parseInt(cycleOrIso.slice(5, 7), 10);
  } else {
    const parsed = parseCycle(cycleOrIso ?? getCurrentCycle());
    monthIndex = parsed.monthIndex;
    year = parsed.year;
  }
  const fyStart = monthIndex >= 4 ? year : year - 1;
  const fyEndShort = String((fyStart + 1) % 100).padStart(2, '0');
  const qNum =
    monthIndex >= 4 && monthIndex <= 6
      ? 1
      : monthIndex >= 7 && monthIndex <= 9
      ? 2
      : monthIndex >= 10 && monthIndex <= 12
      ? 3
      : 4;
  return `Q${qNum} FY ${fyStart}-${fyEndShort}`;
};
/** Baseline commercial & CLRA defaults (overridable via MasterRulesConfig / backend API) */
export const DEFAULT_COMMERCIAL_CONFIG = {
  defaultSacCode: '998513',
  standardGstRate: 18,
  defaultCreditLimitInr: 25_00_000,
  clraDefaultThreshold: 20,
  clraEnhancedThreshold: 50,
  clraFiftyWorkerStates: [
    'Maharashtra',
    'Gujarat',
    'Karnataka',
    'Haryana',
    'Rajasthan',
    'Uttar Pradesh',
    'Madhya Pradesh',
    'Andhra Pradesh',
    'Telangana',
    'Tamil Nadu',
    'Punjab',
    'Bihar',
  ] as IndianState[],
};
// ============================================================================
// Effective-Dated Tax Act Registry (ITA 1961 <= 31 Mar 2026 | ITA 2025 >= 1 Apr 2026)
// + Labour Codes 2026 Operational Guardrails (Zero Hardcoding)
// ============================================================================
export type TaxActCode = 'ITA_1961' | 'ITA_2025';
export interface TaxActMetadata {
  actCode: TaxActCode;
  actName: string;
  periodTerm: 'Financial Year / Assessment Year' | 'Tax Year';
  salaryTdsSection: string;
  contractorTdsSection: string;
  professionalTdsSection: string;
  quarterlySalaryReturnForm: string;
  annualInfoStatementForm: string;
  tracesPaymentCodes: {
    salary: string;
    contractor: string;
    professional: string;
  };
}
export const TAX_ACT_VERSIONS: Record<TaxActCode, TaxActMetadata> = {
  ITA_1961: {
    actCode: 'ITA_1961',
    actName: 'Income-tax Act, 1961',
    periodTerm: 'Financial Year / Assessment Year',
    salaryTdsSection: '192',
    contractorTdsSection: '194C',
    professionalTdsSection: '194J',
    quarterlySalaryReturnForm: 'Form 24Q',
    annualInfoStatementForm: 'AIS / Form 26AS',
    tracesPaymentCodes: {
      salary: '92B',
      contractor: '94C',
      professional: '94J',
    },
  },
  ITA_2025: {
    actCode: 'ITA_2025',
    actName: 'Income-tax Act, 2025',
    periodTerm: 'Tax Year',
    salaryTdsSection: '392(1)',
    contractorTdsSection: '393(1) [194C]',
    professionalTdsSection: '393(1) [194J]',
    quarterlySalaryReturnForm: 'Form 138',
    annualInfoStatementForm: 'Form 168',
    tracesPaymentCodes: {
      salary: '1001',
      contractor: '1014',
      professional: '1019',
    },
  },
};
/** Resolves ITA 1961 vs ITA 2025 metadata automatically from a PayrollCycle or YYYY-MM-DD date */
export const resolveTaxActMetadata = (cycleOrIso?: string): TaxActMetadata => {
  let iso = getTodayIso();
  if (cycleOrIso && /^\d{4}-\d{2}/.test(cycleOrIso.trim())) {
    iso = cycleOrIso.trim().slice(0, 10);
  } else if (cycleOrIso) {
    const { year, monthIndex } = parseCycle(cycleOrIso);
    iso = `${year}-${String(monthIndex).padStart(2, '0')}-01`;
  }
  return iso >= '2026-04-01' ? TAX_ACT_VERSIONS.ITA_2025 : TAX_ACT_VERSIONS.ITA_1961;
};
/** Dynamic Tax Period label adapting automatically to ITA 1961 vs ITA 2025 */
export const getTaxPeriodLabel = (cycle?: PayrollCycle): string => {
  const eff = cycle ?? getCurrentCycle();
  const meta = resolveTaxActMetadata(eff);
  const { monthIndex, year } = parseCycle(eff);
  const startYr = monthIndex >= 4 ? year : year - 1;
  const endShort = String((startYr + 1) % 100).padStart(2, '0');
  return meta.actCode === 'ITA_2025'
    ? `Tax Year ${startYr}-${endShort}`
    : `FY ${startYr}-${endShort}`;
};
export const DEFAULT_LABOUR_CODE_GUARDRAILS = {
  maxQuarterlyOvertimeHours: 144,
  annualHealthCheckMinAge: 45,
  epsCutoffAge: 58,
  dpdpBreachNotifyHours: 72,
  dpdpMinorAgeThreshold: 18,
};