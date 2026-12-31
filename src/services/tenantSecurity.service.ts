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
  T extends { clientId?: string; recruiterName?: string }
>(
  items: T[],
  user: Pick<UserAccount, 'dataScope' | 'assignedClientIds' | 'fullName'>
): T[] => {
  if (user.dataScope === 'all') return items;
  const allowedClients = new Set(user.assignedClientIds);
  return items.filter((item) => {
    if (user.dataScope === 'own' && item.recruiterName) {
      return item.recruiterName.trim().toLowerCase() === user.fullName.trim().toLowerCase();
    }
    if (allowedClients.size > 0 && item.clientId) {
      return allowedClients.has(item.clientId);
    }
    return true;
  });
};

/** Creates a frozen, append-only AuditLogEntry (ready for server-side audit middleware) */
export const createImmutableAuditEntry = (params: {
  actor: string;
  action: string;
  cycle: PayrollCycle;
}): Readonly<AuditLogEntry> =>
  Object.freeze({
    id: mintId('aud'),
    timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
    actor: params.actor.trim() || 'System',
    action: params.action.trim(),
    cycle: params.cycle,
  });
