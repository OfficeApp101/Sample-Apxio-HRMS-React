// ============================================================================
// Apxio HRMS — Tenant Isolation, Margin-Masking DTO & Immutable Audit Helpers
// Mirrors the exact security contract NestJS interceptors/guards will enforce
// server-side (JWT tenant scoping + role-based commercial field stripping).
// ============================================================================
import type {
  AuditLogEntry,
  PayrollCycle,
  PayrollRow,
  UserAccount,
  UserPermissions,
} from '../types/hrms.types';
import { mintId } from '../engine/idGenerator';
/** Strips commercial bill-rate & margin fields when the active role lacks `viewCommercialMargins` */
export const stripCommercialFieldsForRole = (
  row: PayrollRow,
  perms: Pick<UserPermissions, 'viewCommercialMargins'>
): PayrollRow => {
  if (perms.viewCommercialMargins) return row;
  return {
    ...row,
    billAmount: 0,
    grossMarginAmount: 0,
    grossMarginPercent: 0,
  };
};
/** Enforces row-level tenant/client/owner scoping matching UserAccount.dataScope */
export const filterByTenantScope = <
  T extends { clientId?: string; recruiterUserId?: string; recruiterName?: string }
>(
  items: T[],
  user: Pick<UserAccount, 'id' | 'dataScope' | 'assignedClientIds' | 'fullName'>
): T[] => {
  if (user.dataScope === 'all') return items;
  const allowedClients = new Set(user.assignedClientIds);
  if (user.dataScope === 'clients') {
    if (allowedClients.size === 0) return [];
    return items.filter((item) => Boolean(item.clientId && allowedClients.has(item.clientId)));
  }
  return items.filter((item) => {
    if (item.recruiterUserId) {
      return item.recruiterUserId === user.id;
    }
    if (item.clientId && allowedClients.size > 0) {
      return allowedClients.has(item.clientId);
    }
    return false;
  });
};
/** Creates a frozen, append-only AuditLogEntry (ready for server-side audit middleware) */
export const createImmutableAuditEntry = (params: {
  actorUserId?: string;
  impersonatedByUserId?: string;
  actor: string;
  action: string;
  cycle: PayrollCycle;
}): Readonly<AuditLogEntry> =>
  Object.freeze({
    id: mintId('aud'),
    timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
    actorUserId: params.actorUserId,
    impersonatedByUserId: params.impersonatedByUserId,
    actor: params.actor.trim() || 'System',
    action: params.action.trim(),
    cycle: params.cycle,
  });
