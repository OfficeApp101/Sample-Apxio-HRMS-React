// ============================================================================
// Apxio HRMS — Zero-Dependency Async Query & Mutation Hooks (Phase F3)
// Company: Apxio PeopleTech Pvt Ltd
//
// Drop-in server-state primitives (compatible with future TanStack Query swap)
// providing loading/saving/error states, cache-key invalidation, and optimistic
// rollback for domain repository calls.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiError, ApiResult } from '../types/api.types';

const QUERY_INVALIDATE_EVENT = 'apxio:query-invalidate';

/** Triggers refetch on all active `useAsyncQuery` hooks matching `queryKey` */
export const invalidateQueryKey = (queryKey: string): void => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(QUERY_INVALIDATE_EVENT, { detail: { queryKey } }));
};

export interface AsyncQueryState<T> {
  data: T | null;
  loading: boolean;
  error: ApiError | null;
  refetch: () => Promise<void>;
}

export const useAsyncQuery = <T>(
  queryKey: string,
  fetcher: () => Promise<ApiResult<T>>,
  enabled = true
): AsyncQueryState<T> => {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [error, setError] = useState<ApiError | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const refetch = useCallback(async (): Promise<void> => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    const res = await fetcherRef.current();
    if (res.ok) {
      setData(res.data);
      setError(null);
    } else {
      setError(res.error);
    }
    setLoading(false);
  }, [enabled]);

  useEffect(() => {
    void refetch();
  }, [queryKey, refetch]);

  useEffect(() => {
    if (typeof window === 'undefined') return () => undefined;
    const onInvalidate = (ev: Event): void => {
      const detail = (ev as CustomEvent<{ queryKey?: string }>).detail;
      if (detail?.queryKey === queryKey || detail?.queryKey === '*') {
        void refetch();
      }
    };
    window.addEventListener(QUERY_INVALIDATE_EVENT, onInvalidate);
    return () => window.removeEventListener(QUERY_INVALIDATE_EVENT, onInvalidate);
  }, [queryKey, refetch]);

  return { data, loading, error, refetch };
};

export interface AsyncMutationHookResult<TReq, TRes> {
  saving: boolean;
  error: ApiError | null;
  lastData: TRes | null;
  mutate: (payload: TReq, opts?: { onRollback?: () => void }) => Promise<ApiResult<TRes>>;
  resetError: () => void;
}

export const useAsyncMutation = <TReq, TRes>(
  mutator: (payload: TReq) => Promise<ApiResult<TRes>>,
  invalidateKeys: string[] = []
): AsyncMutationHookResult<TReq, TRes> => {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [lastData, setLastData] = useState<TRes | null>(null);
  const mutatorRef = useRef(mutator);
  mutatorRef.current = mutator;

  const mutate = useCallback(
    async (payload: TReq, opts?: { onRollback?: () => void }): Promise<ApiResult<TRes>> => {
      setSaving(true);
      setError(null);
      const res = await mutatorRef.current(payload);
      setSaving(false);
      if (res.ok) {
        setLastData(res.data);
        invalidateKeys.forEach((k) => invalidateQueryKey(k));
      } else {
        setError(res.error);
        opts?.onRollback?.();
      }
      return res;
    },
    [invalidateKeys]
  );

  const resetError = useCallback(() => setError(null), []);

  return { saving, error, lastData, mutate, resetError };
};
