// ============================================================================
// Apxio HRMS — Flexible Header-Driven CSV / TSV Bulk Import & Upsert Engine
// • Required columns are mandatory; all other columns are 100% optional.
// • Match columns by header name (case/space/punctuation insensitive) in any order.
// • Blank cells on UPDATE leave existing values untouched (use `CLEAR` to wipe).
// • Pure TypeScript (Zero React imports — directly reusable in Node/Backend).
// ============================================================================

import { ATS_STAGES, SKILL_LEVELS, STATES } from '../config/statutory.config';
import { parseCsvLine } from './csvClientMatcher';

export type BulkFieldType = 'string' | 'number' | 'boolean' | 'date';

export interface BulkFieldDef {
  /** Canonical header key (used in generated CSV templates) */
  key: string;
  /** Human-readable display label */
  label: string;
  /** Accepted header aliases (lowercase, alphanumeric only) */
  aliases?: string[];
  required?: boolean;
  type: BulkFieldType;
  /** Short format hint shown in template/UI */
  hint?: string;
  /** Allowed system dropdown options (rendered as live Excel Data Validation lists) */
  options?: readonly string[];
  /** Example row 1 value */
  sample?: string;
  /** Example row 2 value */
  sample2?: string;
}

export interface ParsedBulkRow {
  rowNumber: number; // 1-based data row number
  /** Canonical key -> trimmed string value (only present/non-blank keys) */
  values: Record<string, string>;
  /** Raw unparsed line */
  rawLine: string;
}

export interface FlexibleCsvParseResult {
  headers: string[];
  mappedColumns: Array<{ index: number; rawHeader: string; key: string }>;
  presentKeys: string[];
  unknownHeaders: string[];
  missingRequiredKeys: string[];
  rows: ParsedBulkRow[];
  hasHeader: boolean;
}

export const normalizeHeaderToken = (raw: string): string =>
  (raw ?? '')
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

const buildAliasMap = (schema: BulkFieldDef[]): Map<string, string> => {
  const map = new Map<string, string>();
  schema.forEach((f) => {
    map.set(normalizeHeaderToken(f.key), f.key);
    map.set(normalizeHeaderToken(f.label), f.key);
    (f.aliases ?? []).forEach((a) => map.set(normalizeHeaderToken(a), f.key));
  });
  return map;
};

/**
 * Parses header-driven CSV or Excel TSV text.
 * If the first row matches at least 2 known schema headers (or 1 when 1-column),
 * it is treated as a header row and subsequent rows are mapped by column name in ANY order.
 * Otherwise, positional fallback maps against the schema's ordered keys.
 */
export const parseFlexibleCsv = (
  text: string,
  schema: BulkFieldDef[]
): FlexibleCsvParseResult => {
  const rawLines = (text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length === 0) {
    return {
      headers: [],
      mappedColumns: [],
      presentKeys: [],
      unknownHeaders: [],
      missingRequiredKeys: schema.filter((f) => f.required).map((f) => f.key),
      rows: [],
      hasHeader: false,
    };
  }

  const aliasMap = buildAliasMap(schema);
  const firstCols = parseCsvLine(rawLines[0]);
  const headerMatches = firstCols
    .map((h, index) => ({ index, rawHeader: h, key: aliasMap.get(normalizeHeaderToken(h)) }))
    .filter((m): m is { index: number; rawHeader: string; key: string } => Boolean(m.key));

  const hasHeader = headerMatches.length >= Math.min(2, firstCols.length);

  if (hasHeader) {
    const unknownHeaders = firstCols.filter(
      (h, idx) => !headerMatches.some((m) => m.index === idx) && h.trim().length > 0
    );
    const presentKeys = Array.from(new Set(headerMatches.map((m) => m.key)));
    const missingRequiredKeys = schema
      .filter((f) => f.required && !presentKeys.includes(f.key))
      .map((f) => f.key);

    const rows: ParsedBulkRow[] = rawLines.slice(1).map((line, idx) => {
      const cols = parseCsvLine(line);
      const values: Record<string, string> = {};
      headerMatches.forEach((m) => {
        const val = (cols[m.index] ?? '').trim();
        if (val !== '') {
          values[m.key] = val;
        }
      });
      return { rowNumber: idx + 1, values, rawLine: line };
    });

    return {
      headers: firstCols,
      mappedColumns: headerMatches,
      presentKeys,
      unknownHeaders,
      missingRequiredKeys,
      rows,
      hasHeader: true,
    };
  }

  // Positional fallback (no header row provided)
  const mappedColumns = schema.slice(0, firstCols.length).map((f, index) => ({
    index,
    rawHeader: f.key,
    key: f.key,
  }));
  const presentKeys = mappedColumns.map((m) => m.key);
  const missingRequiredKeys = schema
    .filter((f) => f.required && !presentKeys.includes(f.key))
    .map((f) => f.key);

  const rows: ParsedBulkRow[] = rawLines.map((line, idx) => {
    const cols = parseCsvLine(line);
    const values: Record<string, string> = {};
    mappedColumns.forEach((m) => {
      const val = (cols[m.index] ?? '').trim();
      if (val !== '') {
        values[m.key] = val;
      }
    });
    return { rowNumber: idx + 1, values, rawLine: line };
  });

  return {
    headers: presentKeys,
    mappedColumns,
    presentKeys,
    unknownHeaders: [],
    missingRequiredKeys,
    rows,
    hasHeader: false,
  };
};

// ---------------- Safe Field Value Parsers ----------------

export const isClearToken = (val?: string): boolean =>
  (val ?? '').trim().toUpperCase() === 'CLEAR';

export const parseBoolCell = (val?: string): boolean | undefined => {
  const s = (val ?? '').trim().toLowerCase();
  if (!s) return undefined;
  if (['true', 'yes', 'y', '1', 'on', 'active', 'applicable'].includes(s)) return true;
  if (['false', 'no', 'n', '0', 'off', 'na', 'n/a'].includes(s)) return false;
  return undefined;
};

export const parseNumCell = (val?: string): number | undefined => {
  const s = (val ?? '').replace(/[₹,\s]/g, '').trim();
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};

/** Accepts YYYY-MM-DD, DD-MM-YYYY, or DD/MM/YYYY and normalizes to YYYY-MM-DD */
export const parseDateCell = (val?: string): string | undefined => {
  const s = (val ?? '').trim();
  if (!s) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  if (m) {
    const dd = m[1].padStart(2, '0');
    const mm = m[2].padStart(2, '0');
    return `${m[3]}-${mm}-${dd}`;
  }
  return undefined;
};

const csvEscapeCell = (v: string | number | boolean | undefined | null): string => {
  const s = String(v ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

/** Returns schema with dynamic live system options (e.g. onboarded Clients, POs, Sites) merged in */
export const enrichSchemaOptions = (
  schema: BulkFieldDef[],
  dynamicOptions?: Record<string, readonly string[]>
): BulkFieldDef[] => {
  if (!dynamicOptions) return schema;
  return schema.map((f) => {
    const dyn = dynamicOptions[f.key];
    if (!dyn || dyn.length === 0) return f;
    const deduped = Array.from(new Set(dyn.map((v) => v.trim()).filter(Boolean)));
    return deduped.length > 0 ? { ...f, options: deduped } : f;
  });
};

/** Returns 2 realistic pre-filled example rows built directly from schema definitions */
export const buildDefaultSampleRows = (
  schema: BulkFieldDef[]
): Array<Record<string, string>> => {
  const row1: Record<string, string> = {};
  const row2: Record<string, string> = {};
  schema.forEach((f) => {
    const first = f.sample ?? (f.options && f.options.length > 0 ? f.options[0] : '');
    const second =
      f.sample2 ??
      (f.options && f.options.length > 1 ? f.options[1] : first);
    row1[f.key] = first;
    row2[f.key] = second;
  });
  return [row1, row2];
};

/** Builds a Minimal (required-only), Full (all fields), or Pre-filled Export CSV (2 example rows by default) */
export const buildCsvTemplate = (
  schema: BulkFieldDef[],
  mode: 'minimal' | 'full',
  sampleRows?: Array<Record<string, string | number | boolean | undefined>>
): string => {
  const cols = mode === 'minimal' ? schema.filter((f) => f.required) : schema;
  const header = cols.map((f) => f.key).join(',');
  const effectiveRows =
    sampleRows && sampleRows.length > 0 ? sampleRows : buildDefaultSampleRows(cols);
  const lines = effectiveRows.map((row) =>
    cols.map((f) => csvEscapeCell(row[f.key] ?? f.sample ?? '')).join(',')
  );
  return [header, ...lines].join('\n');
};

// ---------------- Shared System Dropdown Option Catalogs ----------------

const BOOL_OPTS = ['true', 'false'] as const;
const GENDER_OPTS = ['Male', 'Female', 'Other'] as const;
const ENGAGEMENT_OPTS = ['Sourcing', 'Transfer'] as const;
const STAFFING_CATEGORY_OPTS = [
  'BFSI Sales',
  'IT Contract',
  'Logistics & Warehouse',
  'General Staffing',
  'Retail & Merchandising',
  'Healthcare Staffing',
  'Manufacturing & Factory',
  'NAPS Apprentice',
] as const;
const ASSOCIATE_STATUS_OPTS = [
  'Active',
  'Pre-Joining',
  'Onboarding',
  'Bench',
  'Maternity Leave',
  'Notice Period',
  'Absconding',
  'Exited',
] as const;
const CORE_DEPT_OPTS = [
  'Management',
  'HR Ops',
  'Recruitment',
  'Payroll & Finance',
  'Compliance & Legal',
  'Client Servicing',
  'IT & Product',
  'Admin & Operations',
] as const;
const BILLING_MODEL_OPTS = ['Centralized HQ', 'State-Wise GSTIN', 'Site-Wise Billing'] as const;
const SERVICE_FEE_OPTS = ['% Markup on CTC', '% Markup on Gross', 'Fixed Fee / Associate'] as const;
const TDS_SECTION_OPTS = ['194C', '194J'] as const;
const SALARY_MODE_OPTS = ['ctc', 'gross', 'net'] as const;
const TIMESHEET_STATUS_OPTS = ['Approved', 'Pending Client', 'Flagged'] as const;
const REIMB_CATEGORY_OPTS = [
  'Client Travel',
  'Food & Per Diem',
  'Broadband / WFH',
  'Relocation',
  'Field Conveyance',
  'Other',
] as const;
const REIMB_PAYOUT_OPTS = ['With Payroll', 'Off-Cycle NEFT'] as const;
const APPROVAL_STATUS_OPTS = ['Pending', 'Approved', 'Paid', 'Rejected'] as const;
const EXIT_REASON_OPTS = ['Resignation', 'Contract Completion', 'Termination'] as const;
const EXIT_MODE_OPTS = ['Clean Exit', 'Absconding', 'Termination'] as const;
const FNF_STATUS_OPTS = ['In Progress', 'Approved', 'Settled'] as const;
const HOLIDAY_TYPE_OPTS = ['Mandatory', 'Optional'] as const;
const ASSET_TYPE_OPTS = ['Laptop', 'Mobile', 'ID Card', 'Access Card', 'Monitor', 'Headset', 'Other'] as const;
const ADVANCE_TYPE_OPTS = ['Salary Advance', 'Staff Loan', 'Field Imprest'] as const;
const LEAVE_TYPE_OPTS = ['CL', 'SL', 'EL', 'OPT', 'CO', 'ML', 'PTL', 'OPL', 'LOP'] as const;

// ---------------- All 12 Universal HRMS Bulk Schemas ----------------

export const CLIENT_BULK_SCHEMA: BulkFieldDef[] = [
  { key: 'name', label: 'Client Legal Name', aliases: ['client', 'company', 'clientname'], required: true, type: 'string', sample: 'Apex FinServe India Pvt Ltd', sample2: 'Meridian Logistics Solutions LLP' },
  { key: 'gstin', label: 'HQ GSTIN (15-char)', aliases: ['gst', 'gstnumber'], required: true, type: 'string', hint: '15-char CBIC GSTIN', sample: '27AAECA1234F1Z5', sample2: '29AABCM5678K1Z2' },
  { key: 'state', label: 'HQ State', aliases: ['billingstate'], required: true, type: 'string', options: STATES, sample: 'Maharashtra', sample2: 'Karnataka' },
  { key: 'industry', label: 'Industry', aliases: ['sector'], type: 'string', sample: 'BFSI & NBFC', sample2: 'Logistics & Supply Chain' },
  { key: 'billingModel', label: 'Billing Model', aliases: ['billingmode'], type: 'string', options: BILLING_MODEL_OPTS, sample: 'Centralized HQ', sample2: 'State-Wise GSTIN' },
  { key: 'serviceFeeType', label: 'Service Fee Basis', aliases: ['feetype'], type: 'string', options: SERVICE_FEE_OPTS, sample: '% Markup on CTC', sample2: 'Fixed Fee / Associate' },
  { key: 'markupPercent', label: 'Markup % / Fixed Fee', aliases: ['markup', 'servicefee'], type: 'number', sample: '8.5', sample2: '10' },
  { key: 'paymentTermsDays', label: 'Payment Terms (Days)', aliases: ['creditdays'], type: 'number', sample: '30', sample2: '45' },
  { key: 'tdsSection', label: 'TDS Section', aliases: ['tds'], type: 'string', options: TDS_SECTION_OPTS, sample: '194C', sample2: '194J' },
  { key: 'contactName', label: 'SPOC Name', aliases: ['spoc', 'contact'], type: 'string', sample: 'Vikram Joshi', sample2: 'Meera Nair' },
  { key: 'contactEmail', label: 'SPOC Email', aliases: ['email'], type: 'string', sample: 'vikram@apexfinserve.in', sample2: 'meera@meridianlog.in' },
  { key: 'siteLabel', label: 'Primary Site', aliases: ['location', 'site'], type: 'string', sample: 'BKC Mumbai HQ', sample2: 'Whitefield Bengaluru Hub' },
  { key: 'poNumber', label: 'Initial PO', aliases: ['po'], type: 'string', sample: 'PO-2026-AF01', sample2: 'PO-2026-ML02' },
];

export const ASSOCIATE_BULK_SCHEMA: BulkFieldDef[] = [
  { key: 'FullName', label: 'Full Name', aliases: ['name', 'associate name', 'employee name'], required: true, type: 'string', sample: 'Amit Rajesh Deshmukh', sample2: 'Sneha Prakash Kulkarni' },
  { key: 'Mobile', label: 'Mobile (10d)', aliases: ['phone', 'mobile number', 'contact'], required: true, type: 'string', hint: '10 digits', sample: '9820199881', sample2: '9819223344' },
  { key: 'ClientId', label: 'Client ID / Name / GSTIN', aliases: ['client', 'company', 'client name', 'gstin'], required: true, type: 'string', sample: 'cli-1', sample2: 'cli-1' },
  { key: 'EmpCode', label: 'EmpCode (Leave blank for auto-ID)', aliases: ['emp code', 'associate id', 'employee id'], type: 'string', hint: 'Blank = auto-mint next ID', sample: '', sample2: '' },
  { key: 'ApplicationRef', label: 'Application Ref', aliases: ['app ref', 'ref'], type: 'string', sample: '', sample2: '' },
  { key: 'Email', label: 'Email', aliases: ['email address', 'mail'], type: 'string', sample: 'amit.deshmukh@example.com', sample2: 'sneha.kulkarni@example.com' },
  { key: 'Gender', label: 'Gender', type: 'string', options: GENDER_OPTS, sample: 'Male', sample2: 'Female' },
  { key: 'DOB', label: 'Date of Birth', aliases: ['date of birth', 'birth date'], type: 'date', hint: 'YYYY-MM-DD', sample: '1996-05-14', sample2: '1998-09-22' },
  { key: 'ResidentialAddress', label: 'Address', aliases: ['address', 'residential address'], type: 'string', sample: 'Mulund West, Mumbai 400080', sample2: 'Indiranagar, Bengaluru 560038' },
  { key: 'JoiningDate', label: 'Joining Date (DOJ)', aliases: ['doj', 'date of joining'], type: 'date', hint: 'YYYY-MM-DD', sample: '2026-12-01', sample2: '2026-12-10' },
  { key: 'ContractEndDate', label: 'Contract End Date', aliases: ['end date', 'contract end'], type: 'date', hint: 'YYYY-MM-DD', sample: '2027-11-30', sample2: '2027-12-09' },
  { key: 'Role', label: 'Role / Designation', aliases: ['designation'], type: 'string', sample: 'Field Sales Officer', sample2: 'Customer Success Associate' },
  { key: 'Department', label: 'Department', aliases: ['dept', 'cost center'], type: 'string', sample: 'Field Sales', sample2: 'Operations' },
  { key: 'Category', label: 'Staffing Category', aliases: ['staffing category'], type: 'string', options: STAFFING_CATEGORY_OPTS, sample: 'BFSI Sales', sample2: 'General Staffing' },
  { key: 'SkillLevel', label: 'Skill Level', aliases: ['skill'], type: 'string', options: SKILL_LEVELS, sample: 'Skilled', sample2: 'Highly Skilled' },
  { key: 'EngagementType', label: 'Type (Sourcing/Transfer)', aliases: ['type', 'engagement'], type: 'string', options: ENGAGEMENT_OPTS, sample: 'Sourcing', sample2: 'Transfer' },
  { key: 'Location', label: 'Site / Location', aliases: ['site', 'work location'], type: 'string', sample: 'Mumbai HQ', sample2: 'Bengaluru Hub' },
  { key: 'PONumber', label: 'PO Number', aliases: ['po', 'po ref'], type: 'string', sample: '', sample2: '' },
  { key: 'State', label: 'State', type: 'string', options: STATES, sample: 'Maharashtra', sample2: 'Karnataka' },
  { key: 'MonthlyGross', label: 'Monthly Gross (₹)', aliases: ['gross', 'gross salary'], type: 'number', sample: '26000', sample2: '34000' },
  { key: 'MonthlyBillRate', label: 'Monthly Bill Rate (₹)', aliases: ['bill rate', 'billrate'], type: 'number', sample: '33500', sample2: '43500' },
  { key: 'PAN', label: 'PAN (10-char)', aliases: ['pan number'], type: 'string', hint: '5L-4D-1L', sample: 'ABCDE1234F', sample2: 'FGHIJ5678K' },
  { key: 'UAN', label: 'EPFO UAN (12d)', aliases: ['uan number'], type: 'string', hint: '12 digits', sample: '101482910384', sample2: '101592837461' },
  { key: 'PFMemberID', label: 'PF Member ID', aliases: ['pf id', 'pf member id'], type: 'string', sample: '', sample2: '' },
  { key: 'ESICNumber', label: 'ESIC IP No.', aliases: ['esic', 'esic no'], type: 'string', sample: '', sample2: '' },
  { key: 'BankAccountNumber', label: 'Bank Account No.', aliases: ['bank account', 'account no', 'bank ac'], type: 'string', hint: '9-18 digits', sample: '50100284719284', sample2: '30918475610293' },
  { key: 'IFSC', label: 'IFSC Code', aliases: ['ifsc code'], type: 'string', hint: '11 chars', sample: 'HDFC0000240', sample2: 'ICIC0000104' },
  { key: 'PFOnActuals', label: 'PF on Actuals', aliases: ['pf actuals'], type: 'boolean', options: BOOL_OPTS, sample: 'false', sample2: 'false' },
  { key: 'VPFPercent', label: 'VPF %', aliases: ['vpf'], type: 'number', sample: '0', sample2: '0' },
  { key: 'IsInternationalWorker', label: 'Intl Worker', aliases: ['iw'], type: 'boolean', options: BOOL_OPTS, sample: 'false', sample2: 'false' },
  { key: 'IsPwd', label: 'PwD', type: 'boolean', options: BOOL_OPTS, sample: 'false', sample2: 'false' },
  { key: 'LWFApplicable', label: 'LWF Applicable', aliases: ['lwf'], type: 'boolean', options: BOOL_OPTS, sample: 'true', sample2: 'true' },
  { key: 'LWWApplicable', label: 'LWW Provision', aliases: ['lww'], type: 'boolean', options: BOOL_OPTS, sample: 'false', sample2: 'false' },
  { key: 'IncludeMonthlyBonus', label: 'Monthly Bonus 8.33%', aliases: ['bonus'], type: 'boolean', options: BOOL_OPTS, sample: 'false', sample2: 'false' },
  { key: 'IncludeContractualExGratia', label: 'Ex-Gratia 8.33%', aliases: ['ex gratia'], type: 'boolean', options: BOOL_OPTS, sample: 'false', sample2: 'false' },
  { key: 'IncludeMonthlyGratuity', label: 'Gratuity 4.81%', aliases: ['gratuity'], type: 'boolean', options: BOOL_OPTS, sample: 'false', sample2: 'false' },
  { key: 'ClientManager', label: 'Client Manager', aliases: ['manager'], type: 'string', sample: '', sample2: '' },
  { key: 'Status', label: 'Status', type: 'string', options: ASSOCIATE_STATUS_OPTS, sample: 'Active', sample2: 'Active' },
];

export const CORE_TEAM_BULK_SCHEMA: BulkFieldDef[] = [
  { key: 'FullName', label: 'Full Name', aliases: ['name', 'employee name'], required: true, type: 'string', sample: 'Neha Suresh Menon', sample2: 'Karan Deepak Shah' },
  { key: 'Mobile', label: 'Mobile (10d)', aliases: ['phone', 'mobile number'], required: true, type: 'string', hint: '10 digits', sample: '9820554411', sample2: '9820667788' },
  { key: 'Department', label: 'Department', aliases: ['dept'], required: true, type: 'string', options: CORE_DEPT_OPTS, sample: 'HR Ops', sample2: 'Payroll & Finance' },
  { key: 'Role', label: 'Designation / Role', aliases: ['designation'], required: true, type: 'string', sample: 'Senior HR Executive', sample2: 'Payroll Specialist' },
  { key: 'State', label: 'Work State', type: 'string', options: STATES, sample: 'Maharashtra', sample2: 'Karnataka' },
  { key: 'Location', label: 'Office / Branch', aliases: ['office', 'site'], type: 'string', sample: 'Mumbai HQ', sample2: 'Bengaluru Branch' },
  { key: 'Gender', label: 'Gender', type: 'string', options: GENDER_OPTS, sample: 'Female', sample2: 'Male' },
  { key: 'Email', label: 'Work Email', type: 'string', sample: 'neha.menon@apxio.in', sample2: 'karan.shah@apxio.in' },
  { key: 'JoiningDate', label: 'Date of Joining (DOJ)', aliases: ['doj'], type: 'date', hint: 'YYYY-MM-DD', sample: '2026-10-01', sample2: '2026-11-15' },
  { key: 'MonthlyGross', label: 'Monthly Gross (₹)', aliases: ['gross'], required: true, type: 'number', sample: '55000', sample2: '68000' },
  { key: 'SkillLevel', label: 'Skill Category', aliases: ['skill'], type: 'string', options: SKILL_LEVELS, sample: 'Highly Skilled', sample2: 'Highly Skilled' },
  { key: 'ReportingManager', label: 'Reporting Manager', aliases: ['manager'], type: 'string', sample: 'Pooja Gupta (HR Head)', sample2: 'Smith Dhavan (CEO & Founder — Super Admin)' },
  { key: 'PAN', label: 'PAN (10-char)', aliases: ['pan number'], type: 'string', sample: 'LMNOP1234Q', sample2: 'QRSTU5678V' },
  { key: 'UAN', label: 'EPFO UAN (12d)', aliases: ['uan number'], type: 'string', sample: '101678901234', sample2: '101789012345' },
  { key: 'BankAccountNumber', label: 'Bank Account No.', aliases: ['bank account'], type: 'string', sample: '50100998877665', sample2: '50100112233445' },
  { key: 'IFSC', label: 'IFSC Code', aliases: ['ifsc code'], type: 'string', sample: 'HDFC0000240', sample2: 'HDFC0000240' },
  { key: 'Status', label: 'Status', type: 'string', options: ASSOCIATE_STATUS_OPTS, sample: 'Active', sample2: 'Active' },
];

export const ADVISOR_BULK_SCHEMA: BulkFieldDef[] = [
  { key: 'FullName', label: 'Advisor Full Name', aliases: ['name', 'consultant name'], required: true, type: 'string', sample: 'Dr. Arvind Narayanan', sample2: 'CA Sunita Deshpande' },
  { key: 'Role', label: 'Advisory Role / Scope', aliases: ['designation', 'scope'], required: true, type: 'string', sample: 'Labour Law Advisor', sample2: 'GST & Direct Tax Consultant' },
  { key: 'MonthlyRetainerFee', label: 'Monthly Retainer (₹ pre-GST)', aliases: ['retainer', 'fee', 'monthly gross'], required: true, type: 'number', sample: '75000', sample2: '60000' },
  { key: 'State', label: 'State', type: 'string', options: STATES, sample: 'Maharashtra', sample2: 'Delhi' },
  { key: 'ClientId', label: 'Mapped Client (or INTERNAL)', aliases: ['client'], type: 'string', sample: 'INTERNAL', sample2: 'INTERNAL' },
  { key: 'Tds194jRate', label: 'TDS 194J Rate (%)', aliases: ['tds', 'tds rate'], type: 'number', sample: '10', sample2: '10' },
  { key: 'GstRegistered', label: 'GST Registered (+18%)', aliases: ['gst'], type: 'boolean', options: BOOL_OPTS, sample: 'true', sample2: 'false' },
  { key: 'ConsultantGstin', label: 'Advisor GSTIN', aliases: ['gstin'], type: 'string', sample: '27AAAPA1234B1Z5', sample2: '' },
  { key: 'PAN', label: 'PAN (10-char)', aliases: ['pan number'], type: 'string', sample: 'AAAPA1234B', sample2: 'BBBPB5678C' },
  { key: 'Mobile', label: 'Mobile (10d)', aliases: ['phone'], type: 'string', sample: '9820112200', sample2: '9811223300' },
  { key: 'Email', label: 'Email', type: 'string', sample: 'arvind.advisor@example.com', sample2: 'sunita.ca@example.com' },
  { key: 'BankAccountNumber', label: 'Bank Account No.', aliases: ['bank account'], type: 'string', sample: '50200123456789', sample2: '00450150987654' },
  { key: 'IFSC', label: 'IFSC Code', aliases: ['ifsc code'], type: 'string', sample: 'HDFC0000240', sample2: 'ICIC0000045' },
  { key: 'ContractEndDate', label: 'Contract End Date', aliases: ['end date'], type: 'date', hint: 'YYYY-MM-DD', sample: '2027-12-31', sample2: '2027-09-30' },
];

export const ATS_BULK_SCHEMA: BulkFieldDef[] = [
  { key: 'FullName', label: 'Full Name', aliases: ['name', 'candidate name'], required: true, type: 'string', sample: 'Riya Rajesh Sharma', sample2: 'Pranav Anil Joshi' },
  { key: 'Mobile', label: 'Mobile (10d)', aliases: ['phone', 'mobile number'], required: true, type: 'string', sample: '9820112233', sample2: '9833445566' },
  { key: 'ClientId', label: 'Client ID / Name / GSTIN', aliases: ['client', 'company'], required: true, type: 'string', sample: 'cli-1', sample2: 'cli-1' },
  { key: 'ApplicationRef', label: 'Application Ref (for Update)', aliases: ['app ref'], type: 'string', sample: '', sample2: '' },
  { key: 'PAN', label: 'PAN (10-char)', aliases: ['pan number'], type: 'string', sample: 'ABCDE1234F', sample2: 'PQRST5678L' },
  { key: 'Email', label: 'Email', type: 'string', sample: 'riya.sharma@example.com', sample2: 'pranav.joshi@example.com' },
  { key: 'Gender', label: 'Gender', type: 'string', options: GENDER_OPTS, sample: 'Female', sample2: 'Male' },
  { key: 'Role', label: 'Role', aliases: ['designation'], type: 'string', sample: 'Relationship Executive', sample2: 'Site Supervisor' },
  { key: 'SkillLevel', label: 'Skill Level', aliases: ['skill'], type: 'string', options: SKILL_LEVELS, sample: 'Skilled', sample2: 'Semi-Skilled' },
  { key: 'EngagementType', label: 'Type (Sourcing/Transfer)', aliases: ['type'], type: 'string', options: ENGAGEMENT_OPTS, sample: 'Sourcing', sample2: 'Transfer' },
  { key: 'Location', label: 'Location / Site', aliases: ['site'], type: 'string', sample: 'Mumbai HQ', sample2: 'Pune Site' },
  { key: 'PONumber', label: 'PO Number', aliases: ['po'], type: 'string', sample: '', sample2: '' },
  { key: 'State', label: 'State', type: 'string', options: STATES, sample: 'Maharashtra', sample2: 'Maharashtra' },
  { key: 'RecruiterName', label: 'Recruiter', aliases: ['recruiter'], type: 'string', sample: 'Anjali Verma', sample2: 'Rohan Kulkarni' },
  { key: 'ExpectedDoj', label: 'Expected DOJ', aliases: ['doj'], type: 'date', hint: 'YYYY-MM-DD', sample: '2027-01-05', sample2: '2027-01-12' },
  { key: 'OfferValidUntil', label: 'Offer Valid Until', type: 'date', hint: 'YYYY-MM-DD', sample: '2027-01-02', sample2: '2027-01-09' },
  { key: 'ExperienceYears', label: 'Experience (Yrs)', aliases: ['exp', 'experience'], type: 'number', sample: '2', sample2: '4' },
  { key: 'NoticePeriodDays', label: 'Notice Period (d)', aliases: ['notice', 'np'], type: 'number', sample: '15', sample2: '30' },
  { key: 'SalaryMode', label: 'Salary Mode', aliases: ['mode'], type: 'string', options: SALARY_MODE_OPTS, sample: 'ctc', sample2: 'gross' },
  { key: 'OfferedSalaryAmount', label: 'Offered Amount (₹)', aliases: ['salary', 'amount', 'offered'], type: 'number', sample: '30000', sample2: '28000' },
  { key: 'BasicPctOfCtc', label: 'Basic % of CTC', aliases: ['basic pct'], type: 'number', sample: '51', sample2: '51' },
  { key: 'Stage', label: 'Stage', type: 'string', options: ATS_STAGES, sample: 'Screening', sample2: 'Client Interview' },
  { key: 'DropReason', label: 'Drop Reason', type: 'string', sample: '', sample2: '' },
  { key: 'Notes', label: 'Notes', aliases: ['remarks'], type: 'string', sample: 'Immediate joiner', sample2: 'Strong BFSI background' },
];

export const PAYROLL_BULK_SCHEMA: BulkFieldDef[] = [
  { key: 'EmpCode', label: 'Associate ID (EmpCode)', aliases: ['emp code', 'associate id', 'id'], required: true, type: 'string', sample: '1000001', sample2: '1000002' },
  { key: 'PayableDays', label: 'Payable Days', aliases: ['payable', 'paid days'], type: 'number', sample: '31', sample2: '29' },
  { key: 'BillableDays', label: 'Billable Days', aliases: ['billable', 'bill days'], type: 'number', sample: '31', sample2: '29' },
  { key: 'OvertimeHours', label: 'OT Hours', aliases: ['ot', 'overtime'], type: 'number', sample: '0', sample2: '4' },
  { key: 'TimesheetStatus', label: 'Timesheet Status', aliases: ['status'], type: 'string', options: TIMESHEET_STATUS_OPTS, sample: 'Approved', sample2: 'Approved' },
  { key: 'VariableIncentive', label: 'Variable Incentive (₹)', aliases: ['variable', 'incentive'], type: 'number', sample: '0', sample2: '2500' },
  { key: 'VariableIncentiveLabel', label: 'Incentive Label', type: 'string', sample: '', sample2: 'Q3 Performance Bonus' },
  { key: 'AdhocRecovery', label: 'Ad-Hoc Recovery (₹)', aliases: ['recovery', 'deduction'], type: 'number', sample: '0', sample2: '0' },
  { key: 'AdhocRecoveryReason', label: 'Recovery Reason', type: 'string', sample: '', sample2: '' },
  { key: 'ArrearsAmount', label: 'Arrears (₹)', aliases: ['arrears'], type: 'number', sample: '0', sample2: '1500' },
  { key: 'ArrearsReason', label: 'Arrears Reason', type: 'string', sample: '', sample2: 'Nov VDA Arrears' },
  { key: 'SalaryHold', label: 'Salary Hold', aliases: ['hold'], type: 'boolean', options: BOOL_OPTS, sample: 'false', sample2: 'false' },
  { key: 'SalaryHoldReason', label: 'Hold Reason', type: 'string', sample: '', sample2: '' },
  { key: 'SupplementaryBatch', label: 'Batch 2 (Supplementary)', aliases: ['batch 2', 'supplementary'], type: 'boolean', options: BOOL_OPTS, sample: 'false', sample2: 'false' },
];

export const REIMBURSEMENT_BULK_SCHEMA: BulkFieldDef[] = [
  { key: 'EmpCode', label: 'Associate ID (EmpCode)', aliases: ['emp code', 'associate id'], required: true, type: 'string', sample: '1000001', sample2: '1000002' },
  { key: 'Category', label: 'Category', required: true, type: 'string', options: REIMB_CATEGORY_OPTS, sample: 'Field Conveyance', sample2: 'Client Travel' },
  { key: 'Amount', label: 'Amount (₹)', aliases: ['claim amount'], required: true, type: 'number', sample: '1500', sample2: '4200' },
  { key: 'ReceiptRef', label: 'Receipt Ref', aliases: ['receipt', 'invoice ref'], required: true, type: 'string', sample: 'UBER-99102', sample2: 'INDIGO-88211' },
  { key: 'ClaimId', label: 'Claim ID (for Update)', aliases: ['id', 'claim id'], type: 'string', sample: '', sample2: '' },
  { key: 'CustomCategory', label: 'Custom Category', type: 'string', sample: '', sample2: '' },
  { key: 'BillDate', label: 'Bill Date', aliases: ['date'], type: 'date', hint: 'YYYY-MM-DD', sample: '2026-12-20', sample2: '2026-12-22' },
  { key: 'GSTAmount', label: 'GST Amount (₹)', aliases: ['gst'], type: 'number', sample: '0', sample2: '210' },
  { key: 'BillableToClient', label: 'Billable to Client', aliases: ['billable'], type: 'boolean', options: BOOL_OPTS, sample: 'true', sample2: 'true' },
  { key: 'PayoutMode', label: 'Payout Mode', aliases: ['payout'], type: 'string', options: REIMB_PAYOUT_OPTS, sample: 'With Payroll', sample2: 'Off-Cycle NEFT' },
  { key: 'Status', label: 'Status', type: 'string', options: APPROVAL_STATUS_OPTS, sample: 'Pending', sample2: 'Approved' },
  { key: 'Notes', label: 'Notes', aliases: ['remarks'], type: 'string', sample: 'Client branch visit', sample2: 'Outstation audit travel' },
];

export const FNF_BULK_SCHEMA: BulkFieldDef[] = [
  { key: 'EmpCode', label: 'Associate ID (EmpCode)', aliases: ['emp code', 'associate id'], required: true, type: 'string', sample: '1000001', sample2: '1000002' },
  { key: 'FnfId', label: 'F&F ID (for Update)', aliases: ['id', 'fnf id'], type: 'string', sample: '', sample2: '' },
  { key: 'LastWorkingDay', label: 'Last Working Day (LWD)', aliases: ['lwd'], type: 'date', hint: 'YYYY-MM-DD', sample: '2026-12-31', sample2: '2026-12-20' },
  { key: 'ExitReason', label: 'Exit Reason', type: 'string', options: EXIT_REASON_OPTS, sample: 'Resignation', sample2: 'Contract Completion' },
  { key: 'ExitMode', label: 'Exit Mode', type: 'string', options: EXIT_MODE_OPTS, sample: 'Clean Exit', sample2: 'Clean Exit' },
  { key: 'WorkedDays', label: 'Worked Days (Exit Mo)', aliases: ['worked days'], type: 'number', sample: '31', sample2: '20' },
  { key: 'UnavailedLeaveDays', label: 'Unavailed EL Days', aliases: ['el days', 'leave days'], type: 'number', sample: '5', sample2: '8' },
  { key: 'NoticeShortfallDays', label: 'Notice Shortfall (d)', aliases: ['notice shortfall'], type: 'number', sample: '0', sample2: '0' },
  { key: 'NoticeRecoveryWaived', label: 'Notice Recovery Waived', aliases: ['waived'], type: 'boolean', options: BOOL_OPTS, sample: 'true', sample2: 'true' },
  { key: 'AdditionalRecovery', label: 'Additional Recovery (₹)', aliases: ['recovery'], type: 'number', sample: '0', sample2: '0' },
  { key: 'AdditionalRecoveryReason', label: 'Recovery Reason', type: 'string', sample: '', sample2: '' },
  { key: 'BonusApplicable', label: 'Bonus Applicable', type: 'boolean', options: BOOL_OPTS, sample: 'true', sample2: 'true' },
  { key: 'BonusAmount', label: 'Bonus Amount (₹)', type: 'number', sample: '0', sample2: '0' },
  { key: 'GratuityApplicable', label: 'Gratuity Applicable', type: 'boolean', options: BOOL_OPTS, sample: 'false', sample2: 'true' },
  { key: 'YearsOfService', label: 'Years of Service', type: 'number', sample: '1', sample2: '2' },
  { key: 'PendingReimbursements', label: 'Pending Reimb (₹)', type: 'number', sample: '0', sample2: '0' },
  { key: 'AssetCleared', label: 'IT Asset Cleared', type: 'boolean', options: BOOL_OPTS, sample: 'true', sample2: 'true' },
  { key: 'ClientNocCleared', label: 'Client KT NOC Cleared', type: 'boolean', options: BOOL_OPTS, sample: 'true', sample2: 'true' },
  { key: 'IdCardReturned', label: 'ID Card Returned', type: 'boolean', options: BOOL_OPTS, sample: 'true', sample2: 'true' },
  { key: 'OpsCleared', label: 'Ops Kit Cleared', type: 'boolean', options: BOOL_OPTS, sample: 'true', sample2: 'true' },
  { key: 'FinanceCleared', label: 'Finance Cleared', type: 'boolean', options: BOOL_OPTS, sample: 'true', sample2: 'true' },
  { key: 'HrCleared', label: 'HR Cleared', type: 'boolean', options: BOOL_OPTS, sample: 'true', sample2: 'true' },
  { key: 'Status', label: 'Status', type: 'string', options: FNF_STATUS_OPTS, sample: 'In Progress', sample2: 'Approved' },
];

export const HOLIDAY_BULK_SCHEMA: BulkFieldDef[] = [
  { key: 'Date', label: 'Holiday Date', aliases: ['dateiso', 'holiday date'], required: true, type: 'date', hint: 'YYYY-MM-DD', sample: '2027-01-26', sample2: '2027-08-15' },
  { key: 'Name', label: 'Holiday Name', aliases: ['holiday', 'title'], required: true, type: 'string', sample: 'Republic Day', sample2: 'Independence Day' },
  { key: 'Type', label: 'Holiday Type', required: true, type: 'string', options: HOLIDAY_TYPE_OPTS, sample: 'Mandatory', sample2: 'Mandatory' },
  { key: 'OfficeScope', label: 'Office / Branch Scope', aliases: ['office', 'scope'], type: 'string', sample: 'ALL', sample2: 'ALL' },
  { key: 'State', label: 'State (Optional)', type: 'string', options: STATES, sample: 'Maharashtra', sample2: 'Karnataka' },
];

export const ASSET_BULK_SCHEMA: BulkFieldDef[] = [
  { key: 'EmpCode', label: 'Employee / Associate ID', aliases: ['emp code', 'id'], required: true, type: 'string', sample: '900001', sample2: '1000001' },
  { key: 'AssetType', label: 'Asset Type', aliases: ['type'], required: true, type: 'string', options: ASSET_TYPE_OPTS, sample: 'Laptop', sample2: 'ID Card' },
  { key: 'SerialNumber', label: 'Serial / Tag No.', aliases: ['serial', 'tag'], required: true, type: 'string', sample: 'DELL-5430-AX01', sample2: 'ID-APX-9001' },
  { key: 'IssuedOn', label: 'Issued Date', aliases: ['date'], type: 'date', hint: 'YYYY-MM-DD', sample: '2026-12-01', sample2: '2026-12-05' },
  { key: 'ConditionNote', label: 'Condition Note', aliases: ['notes'], type: 'string', sample: 'New / Working', sample2: 'Good' },
];

export const ADVANCE_BULK_SCHEMA: BulkFieldDef[] = [
  { key: 'EmpCode', label: 'Employee / Associate ID', aliases: ['emp code', 'id'], required: true, type: 'string', sample: '1000001', sample2: '900001' },
  { key: 'Type', label: 'Advance Type', required: true, type: 'string', options: ADVANCE_TYPE_OPTS, sample: 'Salary Advance', sample2: 'Field Imprest' },
  { key: 'PrincipalAmount', label: 'Principal (₹)', aliases: ['principal', 'amount'], required: true, type: 'number', sample: '15000', sample2: '10000' },
  { key: 'MonthlyEmi', label: 'Monthly EMI (₹)', aliases: ['emi'], required: true, type: 'number', sample: '5000', sample2: '5000' },
  { key: 'IssueDate', label: 'Issue Date', aliases: ['date'], type: 'date', hint: 'YYYY-MM-DD', sample: '2026-12-01', sample2: '2026-12-10' },
  { key: 'Reason', label: 'Reason', type: 'string', sample: 'Medical emergency', sample2: 'Field travel float' },
];

export const LEAVE_BULK_SCHEMA: BulkFieldDef[] = [
  { key: 'EmpCode', label: 'Employee / Associate ID', aliases: ['emp code', 'id'], required: true, type: 'string', sample: '1000001', sample2: '900001' },
  { key: 'LeaveType', label: 'Leave Type', aliases: ['type'], required: true, type: 'string', options: LEAVE_TYPE_OPTS, sample: 'CL', sample2: 'EL' },
  { key: 'FromDate', label: 'From Date', aliases: ['from'], required: true, type: 'date', hint: 'YYYY-MM-DD', sample: '2026-12-15', sample2: '2026-12-22' },
  { key: 'ToDate', label: 'To Date', aliases: ['to'], required: true, type: 'date', hint: 'YYYY-MM-DD', sample: '2026-12-16', sample2: '2026-12-24' },
  { key: 'Reason', label: 'Reason', type: 'string', sample: 'Family event', sample2: 'Annual vacation' },
  { key: 'Status', label: 'Status', type: 'string', options: APPROVAL_STATUS_OPTS, sample: 'Pending', sample2: 'Approved' },
];
