// ============================================================================
// Apxio HRMS — Pluggable Persistence Adapter + Async Seam + Cross-Tab Sync
// Today: LocalStorageWorkspaceAdapter + BroadcastChannel('apxio_hrms_sync_v1')
// Future Pilot (>1k): IndexedDbWorkspaceAdapter
// Future 500k+ Cloud: CloudApiWorkspaceAdapter (NestJS + PostgreSQL)
// ============================================================================

import type { WorkspaceSnapshot } from '../types/hrms.types';
import type { IAsyncWorkspaceRepository } from '../types/contracts.types';
import { LEGACY_STORAGE_KEY, STORAGE_KEY } from '../config/statutory.config';
import { migrateWorkspaceSnapshot } from '../engine/migrations.engine';
import { storageRepo } from './storageRepository';

export const ESTIMATED_LOCAL_STORAGE_QUOTA_BYTES = 5 * 1024 * 1024;
export const SYNC_CHANNEL_NAME = 'apxio_hrms_sync_v1';

export interface StorageUsageStats {
  usedBytes: number;
  workspaceBytes: number;
  quotaBytes: number;
  pct: number;
}

export interface IWorkspaceAdapter {
  readonly adapterName: string;
  load(): Partial<WorkspaceSnapshot> | null;
  save(snapshot: WorkspaceSnapshot): boolean;
  clear(): void;
  getUsage(): StorageUsageStats;
}

export interface CrossTabSyncMessage {
  kind: 'workspace_updated' | 'aux_updated';
  key?: string;
  version?: number;
  sentAtIso: string;
}

/** Broadcasts a lightweight mutation ping to other open browser tabs */
export const broadcastWorkspaceSync = (msg: Omit<CrossTabSyncMessage, 'sentAtIso'>): void => {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.postMessage({ ...msg, sentAtIso: new Date().toISOString() } satisfies CrossTabSyncMessage);
    ch.close();
  } catch {
    // Ignore unsupported / restricted contexts
  }
};

/** Subscribes to cross-tab BroadcastChannel + window storage events */
export const subscribeWorkspaceSync = (onSync: (msg: CrossTabSyncMessage) => void): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;

  const onStorage = (e: StorageEvent): void => {
    if (!e.key) return;
    onSync({
      kind: e.key === STORAGE_KEY ? 'workspace_updated' : 'aux_updated',
      key: e.key,
      sentAtIso: new Date().toISOString(),
    });
  };
  window.addEventListener('storage', onStorage);

  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.onmessage = (ev: MessageEvent<CrossTabSyncMessage>) => {
        if (ev.data) onSync(ev.data);
      };
    } catch {
      ch = null;
    }
  }

  return () => {
    window.removeEventListener('storage', onStorage);
    try {
      ch?.close();
    } catch {
      // Ignore close error
    }
  };
};

class LocalStorageWorkspaceAdapter implements IWorkspaceAdapter, IAsyncWorkspaceRepository<WorkspaceSnapshot> {
  readonly adapterName = 'Browser LocalStorage (Auto-Migrated + Cross-Tab Sync)';
  readonly driver = 'local' as const;
  private versionCounter = 1;

  load(): Partial<WorkspaceSnapshot> | null {
    try {
      const rawNew = storageRepo.getItem(STORAGE_KEY);
      const rawLegacy = !rawNew ? storageRepo.getItem(LEGACY_STORAGE_KEY) : null;
      const raw = rawNew ?? rawLegacy;
      if (!raw) return null;

      const parsed: unknown = JSON.parse(raw);
      return migrateWorkspaceSnapshot(parsed);
    } catch {
      return null;
    }
  }

  save(snapshot: WorkspaceSnapshot): boolean {
    const ok = storageRepo.setJson(STORAGE_KEY, snapshot);
    if (ok) {
      this.versionCounter += 1;
      broadcastWorkspaceSync({ kind: 'workspace_updated', key: STORAGE_KEY, version: this.versionCounter });
    }
    return ok;
  }

  clear(): void {
    storageRepo.removeItem(STORAGE_KEY);
    storageRepo.removeItem(LEGACY_STORAGE_KEY);
    broadcastWorkspaceSync({ kind: 'workspace_updated', key: STORAGE_KEY });
  }

  getUsage(): StorageUsageStats {
    const { totalBytes, keyBytes } = storageRepo.getUsageBytes();
    const workspaceBytes =
      (keyBytes[STORAGE_KEY] ?? 0) + (keyBytes[LEGACY_STORAGE_KEY] ?? 0);
    const pct = Math.min(
      100,
      Math.round((totalBytes / ESTIMATED_LOCAL_STORAGE_QUOTA_BYTES) * 100)
    );
    return {
      usedBytes: totalBytes,
      workspaceBytes,
      quotaBytes: ESTIMATED_LOCAL_STORAGE_QUOTA_BYTES,
      pct,
    };
  }

  async loadAsync(): Promise<Partial<WorkspaceSnapshot> | null> {
    return this.load();
  }

  async saveAsync(
    snapshot: WorkspaceSnapshot,
    expectedVersion?: number
  ): Promise<{ ok: boolean; version: number; conflict?: boolean }> {
    if (expectedVersion !== undefined && expectedVersion !== this.versionCounter) {
      return { ok: false, version: this.versionCounter, conflict: true };
    }
    const ok = this.save(snapshot);
    return { ok, version: this.versionCounter };
  }

  async clearAsync(): Promise<void> {
    this.clear();
  }
}

export const workspaceAdapter: IWorkspaceAdapter & IAsyncWorkspaceRepository<WorkspaceSnapshot> =
  new LocalStorageWorkspaceAdapter();

export {
  activeDataAdapter,
  createDataAdapter,
  generateIdempotencyKey,
  HttpApiDataAdapter,
  LocalFallbackDataAdapter,
  type DataAdapterMutateOptions,
  type IDataAdapter,
  type PresignUploadRequest,
  type PresignUploadResponse,
} from './httpApiAdapter';
