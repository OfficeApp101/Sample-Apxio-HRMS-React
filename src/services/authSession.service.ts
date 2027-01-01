// ============================================================================
// Apxio HRMS — Auth Session, org_id Tenant Context & Audited Impersonation
// Company: Apxio PeopleTech Pvt Ltd
// Product: Apxio HRMS
//
// Provides a zero-trust frontend session boundary:
//   • Stores active org_id, authenticated userId, role & optional impersonation actor
//   • Supplies X-Org-Id and X-Impersonated-By headers to HttpApiDataAdapter
//   • Routes Super Admin "Preview As" through an audited session transition
// ============================================================================
import type { ApiResult } from '../types/api.types';
import type { AuthSessionState } from '../types/contracts.types';
import type { PortalMode, UserAccount, UserPermissions, UserRole } from '../types/hrms.types';
import { getEffectivePermissions } from '../config/rbac.config';
export interface ApxioSessionContext extends AuthSessionState {
  orgId: string;
  legalEntity: string;
  impersonatedByUserId?: string;
  effectivePermissions: UserPermissions;
}
const resolveDefaultOrgId = (): string => {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return (env?.VITE_ORG_ID ?? '').trim() || 'org-apxio-peopletech-hq';
};
const DEFAULT_ORG_ID = resolveDefaultOrgId();
export const getActiveOrgId = (): string => currentSession?.orgId || DEFAULT_ORG_ID;
const LEGAL_ENTITY = 'Apxio PeopleTech Pvt Ltd';
const SESSION_UPDATED_EVENT = 'apxio:auth-session-updated';
let currentSession: ApxioSessionContext | null = null;
export const getAuthSession = (): ApxioSessionContext | null => currentSession;
export const setAuthSessionFromUser = (params: {
  user: UserAccount;
  orgId?: string;
  portal?: PortalMode;
  isDemoMode?: boolean;
  impersonatedByUserId?: string;
}): ApxioSessionContext => {
  const next: ApxioSessionContext = {
    orgId: params.orgId?.trim() || currentSession?.orgId || DEFAULT_ORG_ID,
    legalEntity: LEGAL_ENTITY,
    userId: params.user.id,
    role: params.user.role,
    portal: params.portal ?? currentSession?.portal ?? 'agency',
    tenantClientIds: [...params.user.assignedClientIds],
    isDemoMode: params.isDemoMode ?? true,
    issuedAtIso: new Date().toISOString(),
    impersonatedByUserId: params.impersonatedByUserId,
    effectivePermissions: getEffectivePermissions(params.user),
  };
  currentSession = next;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SESSION_UPDATED_EVENT, { detail: next }));
  }
  return next;
};
export const clearAuthSession = (): void => {
  currentSession = null;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SESSION_UPDATED_EVENT, { detail: null }));
  }
};
export const subscribeAuthSession = (
  listener: (session: ApxioSessionContext | null) => void
): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (ev: Event): void => {
    const ce = ev as CustomEvent<ApxioSessionContext | null>;
    listener(ce.detail ?? currentSession);
  };
  window.addEventListener(SESSION_UPDATED_EVENT, handler);
  return () => window.removeEventListener(SESSION_UPDATED_EVENT, handler);
};
/** Headers automatically attached by HttpApiDataAdapter for PostgreSQL org_id RLS & audit trails */
export const getSessionSecurityHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {
    'X-Org-Id': currentSession?.orgId || DEFAULT_ORG_ID,
  };
  if (currentSession?.impersonatedByUserId) {
    headers['X-Impersonated-By'] = currentSession.impersonatedByUserId;
  }
  return headers;
};
/** Validates whether the caller is allowed to start/stop an audited impersonation session */
export const validateImpersonationTransition = (params: {
  currentUser: UserAccount;
  targetUser: UserAccount;
  existingImpersonatorId: string | null;
}): { allowed: boolean; nextImpersonatorId: string | null; reason?: string } => {
  const { currentUser, targetUser, existingImpersonatorId } = params;
  if (targetUser.status !== 'Active') {
    return { allowed: false, nextImpersonatorId: existingImpersonatorId, reason: 'Only Active users can be previewed.' };
  }
  // Exiting back to the original Super Admin account
  if (existingImpersonatorId && targetUser.id === existingImpersonatorId) {
    return { allowed: true, nextImpersonatorId: null };
  }
  // Switching to another user while already impersonating as a Super Admin
  if (existingImpersonatorId) {
    return { allowed: true, nextImpersonatorId: existingImpersonatorId };
  }
  // Starting a fresh impersonation session requires Super Admin role
  if (currentUser.role !== 'Super Admin') {
    return {
      allowed: false,
      nextImpersonatorId: null,
      reason: 'Only Super Admin can start an audited View-As impersonation session.',
    };
  }
  if (targetUser.id === currentUser.id) {
    return { allowed: true, nextImpersonatorId: null };
  }
  return { allowed: true, nextImpersonatorId: currentUser.id };
};
export interface ServerSessionPayload {
  orgId: string;
  userId: string;
  role: UserRole;
  portal: PortalMode;
  tenantClientIds: string[];
  impersonatedByUserId?: string;
  effectivePermissions: UserPermissions;
}
/** Hydrates session from backend `/api/v1/auth/session` when HTTP API driver is active */
export const hydrateServerSession = async (
  baseUrl: string
): Promise<ApiResult<ApxioSessionContext>> => {
  if (!baseUrl) {
    return {
      ok: false,
      error: { code: 'LOCAL_DRIVER_ACTIVE', message: 'Backend API not configured; using local workspace session.' },
    };
  }
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/v1/auth/session`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return {
        ok: false,
        error: { code: `HTTP_${res.status}`, message: `Session fetch failed (${res.status})`, status: res.status },
      };
    }
    const body = (await res.json()) as ServerSessionPayload;
    const session: ApxioSessionContext = {
      orgId: body.orgId,
      legalEntity: LEGAL_ENTITY,
      userId: body.userId,
      role: body.role,
      portal: body.portal,
      tenantClientIds: body.tenantClientIds ?? [],
      isDemoMode: false,
      issuedAtIso: new Date().toISOString(),
      impersonatedByUserId: body.impersonatedByUserId,
      effectivePermissions: body.effectivePermissions,
    };
    currentSession = session;
    return { ok: true, data: session };
  } catch (err) {
    return {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message: err instanceof Error ? err.message : 'Unable to reach auth session endpoint',
      },
    };
  }
};
