// ============================================================================
// Apxio HRMS — Client Payroll Cycle Locks Adapter (Backend-Ready)
// Routes all per-client payroll lock reads/writes through `storageRepo` and
// emits typed domain events on Lock / Unlock transitions.
// ============================================================================

import type { PayrollCycle, PayrollCycleStatus } from '../types/hrms.types';
import { emitDomainEvent } from './eventBus';
import { storageRepo } from './storageRepository';

export const CLIENT_CYCLE_LOCKS_KEY = 'apxio_client_cycle_locks_v1';

export type ClientCycleLockStatus = PayrollCycleStatus;
export type ClientCycleLocksMap = Record<PayrollCycle, Record<string, ClientCycleLockStatus>>;

export const readAllClientCycleLocks = (): ClientCycleLocksMap => {
  const parsed = storageRepo.getJson<ClientCycleLocksMap>(CLIENT_CYCLE_LOCKS_KEY, {});
  return parsed && typeof parsed === 'object' ? parsed : {};
};

export const getClientCycleLockStatus = (
  cycle: PayrollCycle,
  clientId?: string
): ClientCycleLockStatus => {
  if (!cycle || !clientId) return 'Draft';
  const map = readAllClientCycleLocks();
  return map[cycle]?.[clientId] ?? 'Draft';
};

export const isClientCycleLockedAdapter = (cycle: PayrollCycle, clientId?: string): boolean =>
  getClientCycleLockStatus(cycle, clientId) === 'Locked';

/** Direct alias matching `auxiliaryStore` export name */
export const isClientCycleLocked = isClientCycleLockedAdapter;

export const getLockedClientIdsAdapter = (cycle: PayrollCycle): Set<string> => {
  const out = new Set<string>();
  if (!cycle) return out;
  const cycMap = readAllClientCycleLocks()[cycle] ?? {};
  Object.entries(cycMap).forEach(([cid, st]) => {
    if (st === 'Locked') out.add(cid);
  });
  return out;
};

/** Direct alias matching `auxiliaryStore` export name */
export const getLockedClientIdsForCycle = getLockedClientIdsAdapter;

export const countLockedClientsForCycle = (
  cycle: PayrollCycle,
  clientIds: ReadonlyArray<string>
): number => {
  if (clientIds.length === 0) return 0;
  const lockedSet = getLockedClientIdsAdapter(cycle);
  return clientIds.filter((id) => lockedSet.has(id)).length;
};

export const setClientCycleLockStatus = (params: {
  cycle: PayrollCycle;
  clientId: string;
  status: ClientCycleLockStatus;
  actor: string;
  onNotify?: (key: string) => void;
}): ClientCycleLocksMap => {
  const { cycle, clientId, status, actor, onNotify } = params;
  const prev = readAllClientCycleLocks();
  const prevStatus = prev[cycle]?.[clientId] ?? 'Draft';
  const next: ClientCycleLocksMap = {
    ...prev,
    [cycle]: {
      ...(prev[cycle] ?? {}),
      [clientId]: status,
    },
  };
  storageRepo.setJson(CLIENT_CYCLE_LOCKS_KEY, next);
  onNotify?.(CLIENT_CYCLE_LOCKS_KEY);

  if (prevStatus !== 'Locked' && status === 'Locked') {
    emitDomainEvent({
      type: 'payroll.locked',
      actor,
      tenantClientId: clientId,
      payload: { cycle, clientId, previousStatus: prevStatus },
    });
  } else if (prevStatus === 'Locked' && status !== 'Locked') {
    emitDomainEvent({
      type: 'payroll.unlocked',
      actor,
      tenantClientId: clientId,
      payload: { cycle, clientId, nextStatus: status },
    });
  }

  return next;
};
