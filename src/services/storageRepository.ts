// ============================================================================
// Apxio HRMS — Pluggable Storage Repository (Backend-Ready Persistence Boundary)
// Today: LocalStorageRepository (browser localStorage)
// Future Cloud (NestJS + PostgreSQL / Redis): swap via `setStorageRepository(...)`
// using RestHydratedStorageRepository with zero UI or domain-store rewrites.
// ============================================================================

export interface IStorageRepository {
  readonly name: string;
  getItem(key: string): string | null;
  setItem(key: string, value: string): boolean;
  removeItem(key: string): void;
  keys(): string[];
  getJson<T>(key: string, fallback: T): T;
  setJson(key: string, value: unknown): boolean;
  getUsageBytes(): { totalBytes: number; keyBytes: Record<string, number> };
}

class LocalStorageRepository implements IStorageRepository {
  readonly name = 'Browser LocalStorage Repository';
  private readonly memoryFallback = new Map<string, string>();

  private hasStorage(): boolean {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  }

  getItem(key: string): string | null {
    if (!this.hasStorage()) return this.memoryFallback.get(key) ?? null;
    try {
      return window.localStorage.getItem(key);
    } catch {
      return this.memoryFallback.get(key) ?? null;
    }
  }

  setItem(key: string, value: string): boolean {
    if (!this.hasStorage()) {
      this.memoryFallback.set(key, value);
      return true;
    }
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }

  removeItem(key: string): void {
    if (!this.hasStorage()) {
      this.memoryFallback.delete(key);
      return;
    }
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
  }

  keys(): string[] {
    if (!this.hasStorage()) return Array.from(this.memoryFallback.keys());
    const out: string[] = [];
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k) out.push(k);
      }
    } catch {
      // Ignore storage errors
    }
    return out;
  }

  getJson<T>(key: string, fallback: T): T {
    const raw = this.getItem(key);
    if (raw === null) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  setJson(key: string, value: unknown): boolean {
    try {
      return this.setItem(key, JSON.stringify(value));
    } catch {
      return false;
    }
  }

  getUsageBytes(): { totalBytes: number; keyBytes: Record<string, number> } {
    const keyBytes: Record<string, number> = {};
    let totalBytes = 0;
    if (!this.hasStorage()) return { totalBytes, keyBytes };
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (!key) continue;
        const val = window.localStorage.getItem(key) ?? '';
        const bytes = (key.length + val.length) * 2;
        keyBytes[key] = bytes;
        totalBytes += bytes;
      }
    } catch {
      // Ignore storage errors
    }
    return { totalBytes, keyBytes };
  }
}

/**
 * In-memory repository for deterministic unit tests or SSR hydration.
 */
export class InMemoryStorageRepository implements IStorageRepository {
  readonly name = 'In-Memory Repository';
  private readonly store = new Map<string, string>();

  constructor(initial?: Record<string, string>) {
    if (initial) {
      Object.entries(initial).forEach(([k, v]) => this.store.set(k, v));
    }
  }

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  setItem(key: string, value: string): boolean {
    this.store.set(key, value);
    return true;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  keys(): string[] {
    return Array.from(this.store.keys());
  }

  getJson<T>(key: string, fallback: T): T {
    const raw = this.getItem(key);
    if (raw === null) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  setJson(key: string, value: unknown): boolean {
    try {
      return this.setItem(key, JSON.stringify(value));
    } catch {
      return false;
    }
  }

  getUsageBytes(): { totalBytes: number; keyBytes: Record<string, number> } {
    const keyBytes: Record<string, number> = {};
    let totalBytes = 0;
    this.store.forEach((val, key) => {
      const bytes = (key.length + val.length) * 2;
      keyBytes[key] = bytes;
      totalBytes += bytes;
    });
    return { totalBytes, keyBytes };
  }
}

export interface RemoteSyncHooks {
  onWrite?: (key: string, value: string) => void | Promise<void>;
  onDelete?: (key: string) => void | Promise<void>;
}

/**
 * Write-through cache repository for future REST/Postgres backends:
 * Reads synchronously from hydrated memory/local cache while asynchronously
 * pushing mutations to the NestJS / Postgres API.
 */
export class RestWriteThroughRepository implements IStorageRepository {
  readonly name = 'REST Write-Through Cache Repository';
  private readonly cache: IStorageRepository;
  private readonly hooks: RemoteSyncHooks;

  constructor(cache: IStorageRepository, hooks: RemoteSyncHooks) {
    this.cache = cache;
    this.hooks = hooks;
  }

  getItem(key: string): string | null {
    return this.cache.getItem(key);
  }

  setItem(key: string, value: string): boolean {
    const ok = this.cache.setItem(key, value);
    if (ok && this.hooks.onWrite) {
      void Promise.resolve(this.hooks.onWrite(key, value)).catch(() => {
        // Handled by outbox / retry middleware
      });
    }
    return ok;
  }

  removeItem(key: string): void {
    this.cache.removeItem(key);
    if (this.hooks.onDelete) {
      void Promise.resolve(this.hooks.onDelete(key)).catch(() => {
        // Handled by outbox / retry middleware
      });
    }
  }

  keys(): string[] {
    return this.cache.keys();
  }

  getJson<T>(key: string, fallback: T): T {
    return this.cache.getJson(key, fallback);
  }

  setJson(key: string, value: unknown): boolean {
    try {
      return this.setItem(key, JSON.stringify(value));
    } catch {
      return false;
    }
  }

  getUsageBytes(): { totalBytes: number; keyBytes: Record<string, number> } {
    return this.cache.getUsageBytes();
  }
}

let activeRepository: IStorageRepository = new LocalStorageRepository();

/** Returns the active storage repository (defaults to Browser LocalStorage) */
export const getStorageRepository = (): IStorageRepository => activeRepository;

/** Swap the persistence backend (e.g., REST/Cache hydration or In-Memory for tests) */
export const setStorageRepository = (repo: IStorageRepository): void => {
  activeRepository = repo;
};

/** Convenience facade that always delegates to the currently active repository */
export const storageRepo: IStorageRepository = {
  get name() {
    return activeRepository.name;
  },
  getItem: (key) => activeRepository.getItem(key),
  setItem: (key, value) => activeRepository.setItem(key, value),
  removeItem: (key) => activeRepository.removeItem(key),
  keys: () => activeRepository.keys(),
  getJson: <T,>(key: string, fallback: T) => activeRepository.getJson<T>(key, fallback),
  setJson: (key, value) => activeRepository.setJson(key, value),
  getUsageBytes: () => activeRepository.getUsageBytes(),
};