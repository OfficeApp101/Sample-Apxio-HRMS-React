// ============================================================================
// Apxio HRMS — Backend-Ready Async Domain Repositories (Phase F3)
// Company: Apxio PeopleTech Pvt Ltd
// Product: Apxio HRMS
//
// Wraps domain mutations & queries behind Promise-returning repository methods:
//   • Validates payloads via src/schemas/apxio.schemas.ts before dispatch
//   • Uses activeDataAdapter (HttpApiDataAdapter when VITE_API_BASE_URL is set,
//     or executes the provided local fallback callback seamlessly in browser mode)
//   • Attaches Idempotency-Key headers on financial & lock mutations
// ============================================================================

import type { ApiResult, PaginatedRequest, PaginatedResult } from '../types/api.types';
import type {
  ClientInvoice,
  CreditDebitNote,
  CycleAssociateOverride,
  PayrollCycle,
  ReimbursementClaim,
  SupportFlag,
} from '../types/hrms.types';
import {
  toNumeric14_2,
  validateInvoiceReceiptDto,
  validatePayrollOverrideDto,
  validateReimbursementClaimDto,
  validateSupportFlagDto,
  type InvoiceReceiptDto,
  type PayrollOverrideDto,
  type ReimbursementClaimDto,
  type SupportFlagDto,
} from '../schemas/apxio.schemas';
import { activeDataAdapter, generateIdempotencyKey } from './httpApiAdapter';

const isHttpMode = (): boolean => activeDataAdapter.driver === 'http';

export interface QueryListOptions extends Partial<PaginatedRequest> {
  clientId?: string;
  cycle?: PayrollCycle;
  status?: string;
}

// ============================================================================
// 1. Reimbursements Repository
// ============================================================================

export const reimbursementsRepo = {
  async list(
    opts: QueryListOptions,
    localFallback: () => PaginatedResult<ReimbursementClaim>
  ): Promise<ApiResult<PaginatedResult<ReimbursementClaim>>> {
    if (!isHttpMode()) return { ok: true, data: localFallback() };
    return activeDataAdapter.get<PaginatedResult<ReimbursementClaim>>('/api/v1/reimbursements', {
      page: opts.page,
      pageSize: opts.pageSize,
      query: opts.query,
      clientId: opts.clientId,
      status: opts.status,
    });
  },

  async create(
    dto: Partial<ReimbursementClaimDto>,
    localFallback: (validated: ReimbursementClaimDto) => ReimbursementClaim
  ): Promise<ApiResult<ReimbursementClaim>> {
    const check = validateReimbursementClaimDto(dto);
    if (!check.ok) {
      return {
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: check.errors.join('; ') },
      };
    }
    if (!isHttpMode()) {
      return { ok: true, data: localFallback(check.data) };
    }
    return activeDataAdapter.mutate<Record<string, unknown>, ReimbursementClaim>(
      '/api/v1/reimbursements',
      {
        ...check.data,
        amount: toNumeric14_2(check.data.amount),
        gstAmount: toNumeric14_2(check.data.gstAmount),
      },
      { method: 'POST', idempotencyKey: generateIdempotencyKey('reimb_create') }
    );
  },

  async updateStatus(
    claimIds: string[],
    status: ReimbursementClaim['status'],
    localFallback: () => { updated: number; skipped: number }
  ): Promise<ApiResult<{ updated: number; skipped: number }>> {
    if (!isHttpMode()) return { ok: true, data: localFallback() };
    return activeDataAdapter.mutate(
      '/api/v1/reimbursements/bulk-status',
      { claimIds, status },
      { method: 'PATCH', idempotencyKey: generateIdempotencyKey('reimb_status') }
    );
  },
};

// ============================================================================
// 2. Payroll Cycle & Overrides Repository
// ============================================================================

export const payrollRepo = {
  async patchOverride(
    cycle: PayrollCycle,
    personId: string,
    patch: Partial<CycleAssociateOverride>,
    maxDaysInMonth: number,
    localFallback: () => void
  ): Promise<ApiResult<{ ok: boolean }>> {
    const dto: Partial<PayrollOverrideDto> = {
      cycle,
      personId,
      payableDays: patch.payableDays,
      billableDays: patch.billableDays,
      overtimeHours: patch.overtimeHours,
      variableIncentive: patch.variableIncentive,
      adhocRecovery: patch.adhocRecovery,
      arrearsAmount: patch.arrearsAmount,
      arrearsEpfEeDiff: patch.arrearsEpfEeDiff,
      arrearsEpfErDiff: patch.arrearsEpfErDiff,
      arrearsEsicEeDiff: patch.arrearsEsicEeDiff,
      arrearsEsicErDiff: patch.arrearsEsicErDiff,
      arrearsPtDiff: patch.arrearsPtDiff,
      salaryHold: patch.salaryHold,
      supplementaryBatch: patch.supplementaryBatch,
    };
    const check = validatePayrollOverrideDto(dto, maxDaysInMonth);
    if (!check.ok) {
      return {
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: check.errors.join('; ') },
      };
    }
    if (!isHttpMode()) {
      localFallback();
      return { ok: true, data: { ok: true } };
    }
    return activeDataAdapter.mutate(
      `/api/v1/payroll/cycles/${encodeURIComponent(cycle)}/overrides`,
      { personId, patch },
      { method: 'PATCH' }
    );
  },

  async lockScope(
    params: { cycle: PayrollCycle; clientId?: string; allowOverride: boolean },
    localFallback: () => boolean
  ): Promise<ApiResult<{ locked: boolean }>> {
    if (!isHttpMode()) {
      const ok = localFallback();
      return ok
        ? { ok: true, data: { locked: true } }
        : { ok: false, error: { code: 'LOCK_BLOCKED', message: 'Pre-payroll exception gate blocked lock.' } };
    }
    return activeDataAdapter.mutate(
      `/api/v1/payroll/cycles/${encodeURIComponent(params.cycle)}/lock`,
      { clientId: params.clientId ?? null, allowOverride: params.allowOverride },
      { method: 'POST', idempotencyKey: generateIdempotencyKey(`lock_${params.clientId ?? 'global'}`) }
    );
  },
};

// ============================================================================
// 3. Billing, Credit/Debit Notes & Bank Reconciliation Repository
// ============================================================================

export const billingRepo = {
  async issueInvoice(
    invoice: ClientInvoice,
    localFallback: () => boolean
  ): Promise<ApiResult<ClientInvoice>> {
    if (!isHttpMode()) {
      const ok = localFallback();
      return ok
        ? { ok: true, data: invoice }
        : { ok: false, error: { code: 'INVOICE_REJECTED', message: 'Invoice guard rejected issuance.' } };
    }
    return activeDataAdapter.mutate<Record<string, unknown>, ClientInvoice>(
      '/api/v1/billing/invoices/from-stream',
      {
        ...invoice,
        baseValue: toNumeric14_2(invoice.baseValue ?? 0),
        serviceFeeAmount: toNumeric14_2(invoice.serviceFeeAmount ?? 0),
        taxableValue: toNumeric14_2(invoice.taxableValue),
        gstAmount: toNumeric14_2(invoice.gstAmount),
        totalAmount: toNumeric14_2(invoice.totalAmount),
      },
      { method: 'POST', idempotencyKey: generateIdempotencyKey('inv_issue') }
    );
  },

  async issueNote(
    note: CreditDebitNote,
    localFallback: () => void
  ): Promise<ApiResult<CreditDebitNote>> {
    if (!isHttpMode()) {
      localFallback();
      return { ok: true, data: note };
    }
    return activeDataAdapter.mutate<Record<string, unknown>, CreditDebitNote>(
      '/api/v1/billing/notes',
      {
        ...note,
        taxableAmount: toNumeric14_2(note.taxableAmount),
        gstAmount: toNumeric14_2(note.gstAmount),
        totalAmount: toNumeric14_2(note.totalAmount),
      },
      { method: 'POST', idempotencyKey: generateIdempotencyKey('note_issue') }
    );
  },

  async recordIncomingReceipt(
    dto: Partial<InvoiceReceiptDto>,
    localFallback: (validated: InvoiceReceiptDto) => void
  ): Promise<ApiResult<InvoiceReceiptDto>> {
    const check = validateInvoiceReceiptDto(dto);
    if (!check.ok) {
      return {
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: check.errors.join('; ') },
      };
    }
    if (!isHttpMode()) {
      localFallback(check.data);
      return { ok: true, data: check.data };
    }
    return activeDataAdapter.mutate<Record<string, unknown>, InvoiceReceiptDto>(
      '/api/v1/reconciliation/incoming-receipts',
      {
        ...check.data,
        amount: toNumeric14_2(check.data.amount),
        tdsDeducted: toNumeric14_2(check.data.tdsDeducted),
      },
      { method: 'POST', idempotencyKey: generateIdempotencyKey(`utr_${check.data.utrRef}`) }
    );
  },
};

// ============================================================================
// 4. Support Flags & Users Impersonation Repository
// ============================================================================

export const supportRepo = {
  async createFlag(
    dto: Partial<SupportFlagDto>,
    localFallback: (validated: SupportFlagDto) => SupportFlag
  ): Promise<ApiResult<SupportFlag>> {
    const check = validateSupportFlagDto(dto);
    if (!check.ok) {
      return {
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: check.errors.join('; ') },
      };
    }
    if (!isHttpMode()) {
      return { ok: true, data: localFallback(check.data) };
    }
    return activeDataAdapter.mutate<SupportFlagDto, SupportFlag>(
      '/api/v1/support/flags',
      check.data,
      { method: 'POST', idempotencyKey: generateIdempotencyKey('flag_create') }
    );
  },
};

export const usersRepo = {
  async requestImpersonation(
    targetUserId: string,
    localFallback: () => void
  ): Promise<ApiResult<{ targetUserId: string }>> {
    if (!isHttpMode()) {
      localFallback();
      return { ok: true, data: { targetUserId } };
    }
    return activeDataAdapter.mutate(
      `/api/v1/users/${encodeURIComponent(targetUserId)}/impersonate`,
      { targetUserId },
      { method: 'POST', idempotencyKey: generateIdempotencyKey('impersonate') }
    );
  },
};
