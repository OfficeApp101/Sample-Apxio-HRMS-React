// ============================================================================
// Apxio HRMS — Client Portal Bulk Upload Parsers
//   1. Bulk Monthly Timesheet CSV/TSV Parser (EmpCode, PayableDays, BillableDays, OTHours)
//   2. Bulk Payment Advice CSV/TSV Parser (InvoiceNo, CreditDate, CashAmount, TdsDeducted, UtrRef)
// ============================================================================

export interface ParsedClientTimesheetRow {
  rowNumber: number;
  empCode: string;
  payableDays: number;
  billableDays: number;
  overtimeHours: number;
  error?: string;
}

export interface ParsedClientPaymentAdviceRow {
  rowNumber: number;
  invoiceNo: string;
  creditDate: string;
  cashAmount: number;
  tdsDeducted: number;
  utrRef: string;
  error?: string;
}

const splitLines = (raw: string): string[] =>
  raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

const splitCols = (line: string): string[] =>
  (line.includes('\t') ? line.split('\t') : line.split(',')).map((c) => c.trim().replace(/^"|"$/g, ''));

export const parseClientTimesheetBulkCsv = (
  csvText: string,
  maxDaysInMonth = 31
): ParsedClientTimesheetRow[] => {
  const lines = splitLines(csvText);
  if (lines.length === 0) return [];
  const startIdx = /emp/i.test(lines[0]) ? 1 : 0;
  const out: ParsedClientTimesheetRow[] = [];

  for (let i = startIdx; i < lines.length; i += 1) {
    const cols = splitCols(lines[i]);
    const empCode = cols[0] ?? '';
    const payableDays = Number(cols[1]);
    const billableDays = cols[2] !== undefined && cols[2] !== '' ? Number(cols[2]) : payableDays;
    const overtimeHours = cols[3] !== undefined && cols[3] !== '' ? Number(cols[3]) : 0;

    let error: string | undefined;
    if (!empCode) error = 'Missing EmpCode';
    else if (!Number.isFinite(payableDays) || payableDays < 0 || payableDays > maxDaysInMonth) {
      error = `Invalid payableDays (${cols[1]}) — must be 0..${maxDaysInMonth}`;
    } else if (!Number.isFinite(billableDays) || billableDays < 0 || billableDays > maxDaysInMonth) {
      error = `Invalid billableDays (${cols[2]})`;
    } else if (!Number.isFinite(overtimeHours) || overtimeHours < 0) {
      error = `Invalid overtimeHours (${cols[3]})`;
    }

    out.push({
      rowNumber: i + 1,
      empCode,
      payableDays: Number.isFinite(payableDays) ? payableDays : 0,
      billableDays: Number.isFinite(billableDays) ? billableDays : 0,
      overtimeHours: Number.isFinite(overtimeHours) ? overtimeHours : 0,
      error,
    });
  }
  return out;
};

export const parseClientPaymentAdviceBulkCsv = (csvText: string): ParsedClientPaymentAdviceRow[] => {
  const lines = splitLines(csvText);
  if (lines.length === 0) return [];
  const startIdx = /invoice/i.test(lines[0]) ? 1 : 0;
  const out: ParsedClientPaymentAdviceRow[] = [];
  const seenUtr = new Set<string>();

  for (let i = startIdx; i < lines.length; i += 1) {
    const cols = splitCols(lines[i]);
    const invoiceNo = (cols[0] ?? '').toUpperCase();
    const creditDate = cols[1] ?? '';
    const cashAmount = Number(cols[2]);
    const tdsDeducted = cols[3] !== undefined && cols[3] !== '' ? Number(cols[3]) : 0;
    const utrRef = (cols[4] ?? '').toUpperCase();

    let error: string | undefined;
    if (!invoiceNo) error = 'Missing InvoiceNo';
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(creditDate)) error = 'CreditDate must be YYYY-MM-DD';
    else if (!Number.isFinite(cashAmount) || cashAmount < 0) error = 'Invalid CashAmount';
    else if (!Number.isFinite(tdsDeducted) || tdsDeducted < 0) error = 'Invalid TdsDeducted';
    else if (!utrRef || utrRef.length < 6) error = 'UTR Reference must be >= 6 chars';
    else if (seenUtr.has(`${invoiceNo}::${utrRef}`)) error = `Duplicate UTR ${utrRef} for ${invoiceNo}`;
    else seenUtr.add(`${invoiceNo}::${utrRef}`);

    out.push({
      rowNumber: i + 1,
      invoiceNo,
      creditDate,
      cashAmount: Number.isFinite(cashAmount) ? cashAmount : 0,
      tdsDeducted: Number.isFinite(tdsDeducted) ? tdsDeducted : 0,
      utrRef,
      error,
    });
  }
  return out;
};
