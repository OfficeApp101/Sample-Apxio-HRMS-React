// ============================================================================
// Apxio HRMS — Backend-Ready Async DataAdapter & HTTP API Client Seam
// Supports Node.js / Hono / PostgreSQL / Cloudflare R2 backend cutover:
//   • Standard `Idempotency-Key` headers for payroll lock & invoice generation
//   • Optimistic concurrency via `If-Match` / `expectedVersion`
//   • Automatic fallback to local storage driver when `VITE_API_BASE_URL` is unset
// ============================================================================
import type { ApiResult } from '../types/api.types';
import { getSessionSecurityHeaders } from './authSession.service';
import { getIntegrationBaseUrl } from './integrations.service';
export interface DataAdapterMutateOptions {
  method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  idempotencyKey?: string;
  expectedVersion?: number;
}
export interface PresignUploadRequest {
  entityId: string;
  docKey: string;
  mimeType: string;
  sizeBytes: number;
}
export interface PresignUploadResponse {
  uploadUrl: string;
  objectKey: string;
  expiresInSec: number;
}
export interface IDataAdapter {
  readonly driver: 'local' | 'http';
  readonly baseUrl: string;
  get<T>(resource: string, params?: Record<string, string | number | boolean | undefined>): Promise<ApiResult<T>>;
  mutate<TReq, TRes>(resource: string, payload: TReq, opts?: DataAdapterMutateOptions): Promise<ApiResult<TRes>>;
  presignUpload(meta: PresignUploadRequest): Promise<ApiResult<PresignUploadResponse>>;
}
const buildQueryString = (params?: Record<string, string | number | boolean | undefined>): string => {
  if (!params) return '';
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '') sp.set(k, String(v));
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
};
export const generateIdempotencyKey = (scope: string): string => {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `apx_${scope}_${rand}`;
};
export class HttpApiDataAdapter implements IDataAdapter {
  readonly driver = 'http' as const;
  readonly baseUrl: string;
  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }
  async get<T>(
    resource: string,
    params?: Record<string, string | number | boolean | undefined>
  ): Promise<ApiResult<T>> {
    try {
      const path = resource.startsWith('/') ? resource : `/${resource}`;
      const res = await fetch(`${this.baseUrl}${path}${buildQueryString(params)}`, {
        method: 'GET',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          ...getSessionSecurityHeaders(),
        },
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null) as { code?: string; message?: string; fieldErrors?: Record<string, string> } | null;
        return {
          ok: false,
          error: {
            code: errBody?.code || `HTTP_${res.status}`,
            message: errBody?.message || `GET ${path} failed (${res.status})`,
            status: res.status,
            fieldErrors: errBody?.fieldErrors,
          },
        };
      }
      const data = (await res.json()) as T;
      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        error: {
          code: 'NETWORK_ERROR',
          message: err instanceof Error ? err.message : 'Network request failed',
        },
      };
    }
  }
  async mutate<TReq, TRes>(
    resource: string,
    payload: TReq,
    opts?: DataAdapterMutateOptions
  ): Promise<ApiResult<TRes>> {
    try {
      const path = resource.startsWith('/') ? resource : `/${resource}`;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getSessionSecurityHeaders(),
      };
      if (opts?.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
      if (opts?.expectedVersion !== undefined) headers['If-Match'] = `W/"${opts.expectedVersion}"`;
      const res = await fetch(`${this.baseUrl}${path}`, {
        method: opts?.method ?? 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null) as { code?: string; message?: string; fieldErrors?: Record<string, string> } | null;
        return {
          ok: false,
          error: {
            code: errBody?.code || (res.status === 409 ? 'VERSION_CONFLICT' : `HTTP_${res.status}`),
            message: errBody?.message || `${opts?.method ?? 'POST'} ${path} failed (${res.status})`,
            status: res.status,
            fieldErrors: errBody?.fieldErrors,
          },
        };
      }
      const data = (await res.json()) as TRes;
      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        error: {
          code: 'NETWORK_ERROR',
          message: err instanceof Error ? err.message : 'Network mutation failed',
        },
      };
    }
  }
  async presignUpload(meta: PresignUploadRequest): Promise<ApiResult<PresignUploadResponse>> {
    return this.mutate<PresignUploadRequest, PresignUploadResponse>('/vault/presign-upload', meta, {
      method: 'POST',
    });
  }
}
export class LocalFallbackDataAdapter implements IDataAdapter {
  readonly driver = 'local' as const;
  readonly baseUrl = '';
  async get<T>(resource: string): Promise<ApiResult<T>> {
    return {
      ok: false,
      error: {
        code: 'LOCAL_DRIVER_ACTIVE',
        message: `Backend API not configured for ${resource}; using local browser workspace.`,
      },
    };
  }
  async mutate<TReq, TRes>(resource: string, _payload: TReq): Promise<ApiResult<TRes>> {
    void _payload;
    return {
      ok: false,
      error: {
        code: 'LOCAL_DRIVER_ACTIVE',
        message: `Backend API not configured for ${resource}; using local browser workspace.`,
      },
    };
  }
  async presignUpload(): Promise<ApiResult<PresignUploadResponse>> {
    return {
      ok: false,
      error: {
        code: 'LOCAL_DRIVER_ACTIVE',
        message: 'Cloudflare R2 / S3 presigning requires VITE_API_BASE_URL; using local IndexedDB vault.',
      },
    };
  }
}
export const createDataAdapter = (): IDataAdapter => {
  const baseUrl = getIntegrationBaseUrl();
  return baseUrl ? new HttpApiDataAdapter(baseUrl) : new LocalFallbackDataAdapter();
};
export const activeDataAdapter: IDataAdapter = createDataAdapter();

// ============================================================================
// Phase 4 Backend-Prep: Canonical v2 REST / RPC Route Registry
// Matches Apxio_Backend_Architecture_v2_Unified.xlsx (Tab 6 — 34 Endpoints)
// ============================================================================
export const API_V1_ROUTES = {
  authLogin: '/api/v1/auth/login',
  authRefresh: '/api/v1/auth/refresh',
  authLogout: '/api/v1/auth/logout',
  authEssOtp: '/api/v1/auth/ess/otp',
  users: '/api/v1/users',
  userImpersonate: (userId: string) => `/api/v1/users/${encodeURIComponent(userId)}/impersonate`,
  dpdpConsents: '/api/v1/dpdp/consents',
  workforceMembers: '/api/v1/workforce/members',
  workforceConvertType: (memberId: string) => `/api/v1/workforce/${encodeURIComponent(memberId)}/convert-type`,
  statutoryRules: '/api/v1/rules/statutory',
  payrollOverrides: (cycleMonth: string) => `/api/v1/payroll/cycles/${encodeURIComponent(cycleMonth)}/overrides`,
  payrollLock: (cycleMonth: string) => `/api/v1/payroll/cycles/${encodeURIComponent(cycleMonth)}/lock`,
  payrollUnlock: (cycleMonth: string) => `/api/v1/payroll/cycles/${encodeURIComponent(cycleMonth)}/unlock`,
  payrollJvPnl: (cycleMonth: string) => `/api/v1/payroll/cycles/${encodeURIComponent(cycleMonth)}/jv-pnl`,
  reimbursements: '/api/v1/reimbursements',
  advances: '/api/v1/advances',
  fnf: '/api/v1/fnf',
  advisorInvoices: (memberId: string) => `/api/v1/advisors/${encodeURIComponent(memberId)}/invoices`,
  billingFromStream: '/api/v1/billing/invoices/from-stream',
  billingCancel: (invoiceId: string) => `/api/v1/billing/invoices/${encodeURIComponent(invoiceId)}/cancel`,
  billingNotes: '/api/v1/billing/notes',
  reconOutgoing: '/api/v1/reconciliation/outgoing-feed',
  reconIncoming: '/api/v1/reconciliation/incoming-receipts',
  attendanceDaily: '/api/v1/attendance/daily',
  leavesFormXx: (year: number) => `/api/v1/leaves/form-xx/${year}`,
  taxDeclarations: (fy: string) => `/api/v1/tax/declarations/${encodeURIComponent(fy)}`,
  documentsPresign: '/api/v1/documents/presign',
  documentsBulkIssue: '/api/v1/documents/bulk-issue',
  exportBundle: '/api/v1/jobs/export-bundle',
  exportJobStatus: (jobId: string) => `/api/v1/jobs/${encodeURIComponent(jobId)}`,
  dispatchBatches: '/api/v1/dispatch/batches',
  supportFlags: '/api/v1/support/flags',
} as const;
