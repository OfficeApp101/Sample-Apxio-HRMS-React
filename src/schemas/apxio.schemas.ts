/**
 * Apxio HRMS — Shared Runtime DTO Validators & PostgreSQL Mappers (Phase F2)
 * Company: Apxio PeopleTech Pvt Ltd
 *
 * Zero-dependency TypeScript validators matching the PostgreSQL + Drizzle ORM
 * schema (org_id RLS, UUID foreign keys, and NUMERIC(14,2) monetary standard).
 * Designed to validate React forms today and map 1:1 to Drizzle/Zod APIs.
 */

export const APXIO_LEGAL_ENTITY = 'Apxio PeopleTech Pvt Ltd' as const;
export const APXIO_PRODUCT_NAME = 'Apxio HRMS' as const;

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; errors: string[] };

// ============================================================================
// NUMERIC(14,2) Monetary Precision Helpers
// ============================================================================

const MAX_NUMERIC_14_2 = 999_999_999_999.99;

/** Rounds a number to exact 2-decimal NUMERIC(14,2) string representation for PostgreSQL */
export const toNumeric14_2 = (value: number): string => {
  if (!Number.isFinite(value)) return '0.00';
  const clamped = Math.max(-MAX_NUMERIC_14_2, Math.min(MAX_NUMERIC_14_2, value));
  return (Math.round(clamped * 100) / 100).toFixed(2);
};

/** Parses a NUMERIC(14,2) string or number safely into a finite JS number */
export const parseMoney = (value: unknown, fallback = 0): number => {
  const num = typeof value === 'number' ? value : Number(String(value ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(num)) return fallback;
  return Math.round(num * 100) / 100;
};

export const isValidNumeric14_2 = (value: unknown, allowNegative = false): boolean => {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return false;
  if (!allowNegative && num < 0) return false;
  return Math.abs(num) <= MAX_NUMERIC_14_2;
};

// ============================================================================
// camelCase <-> snake_case PostgreSQL Row Mappers
// ============================================================================

export const camelToSnake = (key: string): string =>
  key.replace(/([A-Z])/g, '_$1').toLowerCase();

export const snakeToCamel = (key: string): string =>
  key.replace(/_([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());

export const toSnakeCaseRow = <T extends Record<string, unknown>>(obj: T): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[camelToSnake(k)] = v;
  }
  return out;
};

export const toCamelCaseRow = <T = Record<string, unknown>>(row: Record<string, unknown>): T => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[snakeToCamel(k)] = v;
  }
  return out as T;
};

// ============================================================================
// Domain DTO Validators (1:1 with Backend Tables Master)
// ============================================================================

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface ReimbursementClaimDto {
  associateId: string;
  clientId: string;
  category: string;
  customCategory?: string;
  billDate: string;
  amount: number;
  gstAmount: number;
  billableToClient: boolean;
  payoutMode: 'With Payroll' | 'Off-Cycle NEFT';
  receiptRef: string;
  notes?: string;
}

export const validateReimbursementClaimDto = (
  input: Partial<ReimbursementClaimDto>
): ValidationResult<ReimbursementClaimDto> => {
  const errors: string[] = [];
  if (!input.associateId?.trim()) errors.push('associateId is required');
  if (!input.clientId?.trim()) errors.push('clientId is required');
  if (!input.category?.trim()) errors.push('category is required');
  if (input.category === 'Other' && !input.customCategory?.trim()) {
    errors.push('customCategory is required when category is Other');
  }
  if (!input.billDate || !ISO_DATE_RE.test(input.billDate)) {
    errors.push('billDate must be a valid YYYY-MM-DD date');
  }
  const amount = parseMoney(input.amount, -1);
  if (!isValidNumeric14_2(amount) || amount <= 0) {
    errors.push('amount must be a valid NUMERIC(14,2) value > 0');
  }
  const gstAmount = parseMoney(input.gstAmount, 0);
  if (!isValidNumeric14_2(gstAmount)) {
    errors.push('gstAmount must be a valid non-negative NUMERIC(14,2) value');
  }
  const receiptRef = (input.receiptRef ?? '').trim().toUpperCase();
  if (!receiptRef) errors.push('receiptRef is required');
  const payoutMode = input.payoutMode === 'Off-Cycle NEFT' ? 'Off-Cycle NEFT' : 'With Payroll';

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      associateId: input.associateId!.trim(),
      clientId: input.clientId!.trim(),
      category: input.category!.trim(),
      customCategory: input.category === 'Other' ? input.customCategory?.trim() : undefined,
      billDate: input.billDate!,
      amount,
      gstAmount,
      billableToClient: Boolean(input.billableToClient),
      payoutMode,
      receiptRef,
      notes: input.notes?.trim() || undefined,
    },
  };
};

export interface InvoiceReceiptDto {
  invoiceId: string;
  date: string;
  amount: number;
  tdsDeducted: number;
  utrRef: string;
  mode: 'NEFT/RTGS' | 'IMPS' | 'Cheque';
  remark?: string;
}

export const validateInvoiceReceiptDto = (
  input: Partial<InvoiceReceiptDto>
): ValidationResult<InvoiceReceiptDto> => {
  const errors: string[] = [];
  if (!input.invoiceId?.trim()) errors.push('invoiceId is required');
  if (!input.date || !ISO_DATE_RE.test(input.date)) errors.push('date must be YYYY-MM-DD');
  const amount = parseMoney(input.amount, 0);
  const tdsDeducted = parseMoney(input.tdsDeducted, 0);
  if (!isValidNumeric14_2(amount) || !isValidNumeric14_2(tdsDeducted)) {
    errors.push('amount and tdsDeducted must be non-negative NUMERIC(14,2) values');
  }
  if (amount + tdsDeducted <= 0) errors.push('amount + tdsDeducted must be > 0');
  const utrRef = (input.utrRef ?? '').trim().toUpperCase();
  if (!utrRef) errors.push('utrRef is required');
  const mode =
    input.mode === 'IMPS' || input.mode === 'Cheque' ? input.mode : 'NEFT/RTGS';

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      invoiceId: input.invoiceId!.trim(),
      date: input.date!,
      amount,
      tdsDeducted,
      utrRef,
      mode,
      remark: input.remark?.trim() || undefined,
    },
  };
};

export interface PayrollOverrideDto {
  cycle: string;
  personId: string;
  payableDays?: number;
  billableDays?: number;
  overtimeHours?: number;
  variableIncentive?: number;
  adhocRecovery?: number;
  arrearsAmount?: number;
  arrearsEpfEeDiff?: number;
  arrearsEpfErDiff?: number;
  arrearsEsicEeDiff?: number;
  arrearsEsicErDiff?: number;
  arrearsPtDiff?: number;
  salaryHold?: boolean;
  supplementaryBatch?: boolean;
}

export const validatePayrollOverrideDto = (
  input: Partial<PayrollOverrideDto>,
  maxDaysInMonth = 31
): ValidationResult<PayrollOverrideDto> => {
  const errors: string[] = [];
  if (!input.cycle?.trim()) errors.push('cycle is required');
  if (!input.personId?.trim()) errors.push('personId is required');
  if (
    input.payableDays !== undefined &&
    (!Number.isFinite(input.payableDays) || input.payableDays < 0 || input.payableDays > maxDaysInMonth)
  ) {
    errors.push(`payableDays must be between 0 and ${maxDaysInMonth}`);
  }
  if (
    input.billableDays !== undefined &&
    (!Number.isFinite(input.billableDays) || input.billableDays < 0 || input.billableDays > maxDaysInMonth)
  ) {
    errors.push(`billableDays must be between 0 and ${maxDaysInMonth}`);
  }
  for (const field of ['variableIncentive', 'adhocRecovery', 'arrearsAmount'] as const) {
    if (input[field] !== undefined && !isValidNumeric14_2(input[field])) {
      errors.push(`${field} must be a valid non-negative NUMERIC(14,2) value`);
    }
  }
  for (const diffField of [
    'arrearsEpfEeDiff',
    'arrearsEpfErDiff',
    'arrearsEsicEeDiff',
    'arrearsEsicErDiff',
    'arrearsPtDiff',
  ] as const) {
    if (input[diffField] !== undefined && !isValidNumeric14_2(input[diffField], true)) {
      errors.push(`${diffField} must be a valid NUMERIC(14,2) value`);
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      cycle: input.cycle!.trim(),
      personId: input.personId!.trim(),
      payableDays: input.payableDays,
      billableDays: input.billableDays,
      overtimeHours: input.overtimeHours,
      variableIncentive: input.variableIncentive !== undefined ? parseMoney(input.variableIncentive) : undefined,
      adhocRecovery: input.adhocRecovery !== undefined ? parseMoney(input.adhocRecovery) : undefined,
      arrearsAmount: input.arrearsAmount !== undefined ? parseMoney(input.arrearsAmount) : undefined,
      arrearsEpfEeDiff: input.arrearsEpfEeDiff !== undefined ? parseMoney(input.arrearsEpfEeDiff) : undefined,
      arrearsEpfErDiff: input.arrearsEpfErDiff !== undefined ? parseMoney(input.arrearsEpfErDiff) : undefined,
      arrearsEsicEeDiff: input.arrearsEsicEeDiff !== undefined ? parseMoney(input.arrearsEsicEeDiff) : undefined,
      arrearsEsicErDiff: input.arrearsEsicErDiff !== undefined ? parseMoney(input.arrearsEsicErDiff) : undefined,
      arrearsPtDiff: input.arrearsPtDiff !== undefined ? parseMoney(input.arrearsPtDiff) : undefined,
      salaryHold: input.salaryHold,
      supplementaryBatch: input.supplementaryBatch,
    },
  };
};

export interface SupportFlagDto {
  channel: 'Internal Flag' | 'Associate Ticket';
  category: string;
  priority: 'Normal' | 'High' | 'Urgent';
  title: string;
  description: string;
  assignedToRole: string;
  linkedModule: string;
  linkedEntityRef?: string;
  clientId?: string;
  clientName?: string;
}

export const validateSupportFlagDto = (
  input: Partial<SupportFlagDto>
): ValidationResult<SupportFlagDto> => {
  const errors: string[] = [];
  if (!input.title?.trim()) errors.push('title is required');
  if (!input.category?.trim()) errors.push('category is required');
  if (!input.assignedToRole?.trim()) errors.push('assignedToRole is required');
  if (!input.linkedModule?.trim()) errors.push('linkedModule is required');
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      channel: input.channel === 'Associate Ticket' ? 'Associate Ticket' : 'Internal Flag',
      category: input.category!.trim(),
      priority:
        input.priority === 'Urgent' || input.priority === 'Normal' ? input.priority : 'High',
      title: input.title!.trim(),
      description: (input.description ?? '').trim(),
      assignedToRole: input.assignedToRole!.trim(),
      linkedModule: input.linkedModule!.trim(),
      linkedEntityRef: input.linkedEntityRef?.trim() || undefined,
      clientId: input.clientId?.trim() || undefined,
      clientName: input.clientName?.trim() || undefined,
    },
  };
};
