// ============================================================================
// Apxio HRMS — Server-Ready Table Query & Pagination Hook (Phase F4)
// Company: Apxio PeopleTech Pvt Ltd
// Product: Apxio HRMS
//
// Standardizes table filter/sort/pagination state into a single `PaginatedRequest`
// contract compatible with PostgreSQL cursor/offset endpoints (2,500+ clients).
// ============================================================================

import { useCallback, useMemo, useState } from 'react';
import type { PaginatedRequest } from '../types/api.types';

export interface TableQueryState {
  page: number;
  pageSize: number;
  query: string;
  clientId: string;
  status: string;
  sortBy: string;
  sortDir: 'asc' | 'desc';
}

export interface UseTableQueryOptions {
  initialPageSize?: number;
  initialSortBy?: string;
  initialSortDir?: 'asc' | 'desc';
}

export const useTableQueryParams = (opts?: UseTableQueryOptions) => {
  const [state, setState] = useState<TableQueryState>({
    page: 1,
    pageSize: opts?.initialPageSize ?? 25,
    query: '',
    clientId: 'ALL',
    status: 'ALL',
    sortBy: opts?.initialSortBy ?? 'createdAt',
    sortDir: opts?.initialSortDir ?? 'desc',
  });

  const setPage = useCallback((page: number) => {
    setState((s) => ({ ...s, page: Math.max(1, page) }));
  }, []);

  const setPageSize = useCallback((pageSize: number) => {
    setState((s) => ({ ...s, pageSize: Math.max(1, pageSize), page: 1 }));
  }, []);

  const setQuery = useCallback((query: string) => {
    setState((s) => ({ ...s, query, page: 1 }));
  }, []);

  const setClientId = useCallback((clientId: string) => {
    setState((s) => ({ ...s, clientId, page: 1 }));
  }, []);

  const setStatus = useCallback((status: string) => {
    setState((s) => ({ ...s, status, page: 1 }));
  }, []);

  const toggleSort = useCallback((column: string) => {
    setState((s) => ({
      ...s,
      sortBy: column,
      sortDir: s.sortBy === column && s.sortDir === 'asc' ? 'desc' : 'asc',
      page: 1,
    }));
  }, []);

  const resetFilters = useCallback(() => {
    setState((s) => ({
      ...s,
      page: 1,
      query: '',
      clientId: 'ALL',
      status: 'ALL',
    }));
  }, []);

  const paginatedRequest = useMemo<PaginatedRequest>(() => {
    const filters: Record<string, string> = {};
    if (state.clientId !== 'ALL') filters.clientId = state.clientId;
    if (state.status !== 'ALL') filters.status = state.status;
    return {
      page: state.page,
      pageSize: state.pageSize,
      query: state.query.trim() || undefined,
      sortBy: state.sortBy,
      sortDir: state.sortDir,
      filters,
    };
  }, [state]);

  return {
    state,
    paginatedRequest,
    setPage,
    setPageSize,
    setQuery,
    setClientId,
    setStatus,
    toggleSort,
    resetFilters,
  };
};
