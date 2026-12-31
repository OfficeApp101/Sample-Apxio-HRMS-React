// ============================================================================
// Apxio HRMS — Unified Advanced Search, Multi-Facet, Range & Pagination Hook
// Supports 2,500+ row lists with zero duplication across all modules.
// Smart tokens: `state:mh`, `status:active`, `dept:hr`, `gross:>30000`, `gross:<60000`
// ============================================================================

import { useMemo, useState } from 'react';
import { useDebouncedValue } from './useDebouncedValue';

export interface SmartSearchParsed {
  freeTerms: string[];
  fieldTokens: Array<{
    field: string;
    op: 'contains' | 'gt' | 'gte' | 'lt' | 'lte' | 'eq';
    value: string;
    numValue?: number;
  }>;
}

export const parseSmartSearchQuery = (raw: string): SmartSearchParsed => {
  const freeTerms: string[] = [];
  const fieldTokens: SmartSearchParsed['fieldTokens'] = [];
  const tokens = (raw ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  for (const tok of tokens) {
    const colonIdx = tok.indexOf(':');
    if (colonIdx > 0 && colonIdx < tok.length - 1) {
      const field = tok.slice(0, colonIdx).toLowerCase().trim();
      const valRaw = tok.slice(colonIdx + 1).trim();
      const numMatch = /^(>=|<=|>|<|=)?(\d+(?:\.\d+)?)$/.exec(valRaw);
      if (numMatch && numMatch[1]) {
        const opMap: Record<string, 'gt' | 'gte' | 'lt' | 'lte' | 'eq'> = {
          '>': 'gt',
          '>=': 'gte',
          '<': 'lt',
          '<=': 'lte',
          '=': 'eq',
        };
        fieldTokens.push({
          field,
          op: opMap[numMatch[1]],
          value: numMatch[2],
          numValue: Number(numMatch[2]),
        });
      } else {
        fieldTokens.push({
          field,
          op: 'contains',
          value: valRaw.toLowerCase(),
        });
      }
    } else {
      freeTerms.push(tok.toLowerCase());
    }
  }

  return { freeTerms, fieldTokens };
};

export interface AdvancedFacetDef<T> {
  key: string;
  label: string;
  options: Array<{ value: string; label: string }>;
  accessor: (item: T) => string;
}

export interface AdvancedCohortDef<T> {
  id: string;
  label: string;
  predicate: (item: T) => boolean;
}

export interface AdvancedFilterConfig<T> {
  getSearchText: (item: T) => string;
  /** Optional map of smart token aliases (e.g. state, dept, status, pan, gross) -> string/number value */
  tokenFields?: Record<string, (item: T) => string | number | boolean | undefined | null>;
  facets?: AdvancedFacetDef<T>[];
  numericRange?: {
    label: string;
    accessor: (item: T) => number;
  };
  dateRange?: {
    label: string;
    accessor: (item: T) => string | undefined;
  };
  cohorts?: AdvancedCohortDef<T>[];
  defaultPageSize?: number;
}

export interface AdvancedFilterState {
  query: string;
  facetValues: Record<string, string>;
  numMin: string;
  numMax: string;
  dateFrom: string;
  dateTo: string;
  cohortId: string;
  page: number;
  pageSize: number;
}

/** Pure filter function (directly unit-testable on 2,500+ items without React) */
export const filterListItems = <T,>(
  items: readonly T[],
  state: Pick<
    AdvancedFilterState,
    'query' | 'facetValues' | 'numMin' | 'numMax' | 'dateFrom' | 'dateTo' | 'cohortId'
  >,
  config: AdvancedFilterConfig<T>
): T[] => {
  const parsed = parseSmartSearchQuery(state.query);
  const minVal = state.numMin.trim() !== '' ? Number(state.numMin) : undefined;
  const maxVal = state.numMax.trim() !== '' ? Number(state.numMax) : undefined;
  const activeCohort = config.cohorts?.find((c) => c.id === state.cohortId);

  return items.filter((item) => {
    // 1. Cohort preset
    if (activeCohort && !activeCohort.predicate(item)) return false;

    // 2. Facet dropdown filters
    if (config.facets) {
      for (const f of config.facets) {
        const wanted = state.facetValues[f.key];
        if (wanted && wanted !== 'ALL') {
          if ((f.accessor(item) ?? '').toLowerCase() !== wanted.toLowerCase()) {
            return false;
          }
        }
      }
    }

    // 3. Numeric range
    if (config.numericRange && (minVal !== undefined || maxVal !== undefined)) {
      const val = config.numericRange.accessor(item);
      if (minVal !== undefined && Number.isFinite(minVal) && val < minVal) return false;
      if (maxVal !== undefined && Number.isFinite(maxVal) && val > maxVal) return false;
    }

    // 4. Date range (ISO YYYY-MM-DD lexical comparison)
    if (config.dateRange && (state.dateFrom || state.dateTo)) {
      const iso = (config.dateRange.accessor(item) ?? '').trim();
      if (!iso) return false;
      if (state.dateFrom && iso < state.dateFrom) return false;
      if (state.dateTo && iso > state.dateTo) return false;
    }

    // 5. Structured field tokens (`state:mh`, `gross:>30000`)
    if (parsed.fieldTokens.length > 0 && config.tokenFields) {
      for (const tk of parsed.fieldTokens) {
        const getter = config.tokenFields[tk.field];
        if (!getter) continue;
        const rawVal = getter(item);
        if (tk.op === 'contains') {
          if (!String(rawVal ?? '').toLowerCase().includes(tk.value)) return false;
        } else if (tk.numValue !== undefined) {
          const n = Number(rawVal ?? 0);
          if (tk.op === 'gt' && !(n > tk.numValue)) return false;
          if (tk.op === 'gte' && !(n >= tk.numValue)) return false;
          if (tk.op === 'lt' && !(n < tk.numValue)) return false;
          if (tk.op === 'lte' && !(n <= tk.numValue)) return false;
          if (tk.op === 'eq' && !(n === tk.numValue)) return false;
        }
      }
    }

    // 6. Multi-term free text search (all terms must match somewhere)
    if (parsed.freeTerms.length > 0) {
      const hay = config.getSearchText(item).toLowerCase();
      for (const term of parsed.freeTerms) {
        if (!hay.includes(term)) return false;
      }
    }

    return true;
  });
};

export const useAdvancedListFilter = <T,>(
  items: readonly T[],
  config: AdvancedFilterConfig<T>
) => {
  const [query, setQueryState] = useState('');
  const debouncedQuery = useDebouncedValue(query, 150);
  const [facetValues, setFacetValues] = useState<Record<string, string>>({});
  const [numMin, setNumMinState] = useState('');
  const [numMax, setNumMaxState] = useState('');
  const [dateFrom, setDateFromState] = useState('');
  const [dateTo, setDateToState] = useState('');
  const [cohortId, setCohortIdState] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(config.defaultPageSize ?? 25);

  const filtered = useMemo(
    () =>
      filterListItems(
        items,
        {
          query: debouncedQuery,
          facetValues,
          numMin,
          numMax,
          dateFrom,
          dateTo,
          cohortId,
        },
        config
      ),
    [items, debouncedQuery, facetValues, numMin, numMax, dateFrom, dateTo, cohortId, config]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage, pageSize]);

  const activeFilterCount = useMemo(() => {
    let n = 0;
    Object.values(facetValues).forEach((v) => {
      if (v && v !== 'ALL') n += 1;
    });
    if (numMin.trim() !== '' || numMax.trim() !== '') n += 1;
    if (dateFrom || dateTo) n += 1;
    if (cohortId !== 'ALL') n += 1;
    return n;
  }, [facetValues, numMin, numMax, dateFrom, dateTo, cohortId]);

  const cohortCounts = useMemo(() => {
    const out: Record<string, number> = { ALL: items.length };
    (config.cohorts ?? []).forEach((c) => {
      out[c.id] = items.filter(c.predicate).length;
    });
    return out;
  }, [items, config.cohorts]);

  const setQuery = (v: string) => {
    setQueryState(v);
    setPage(1);
  };
  const setFacet = (key: string, val: string) => {
    setFacetValues((prev) => ({ ...prev, [key]: val }));
    setPage(1);
  };
  const setNumMin = (v: string) => {
    setNumMinState(v);
    setPage(1);
  };
  const setNumMax = (v: string) => {
    setNumMaxState(v);
    setPage(1);
  };
  const setDateFrom = (v: string) => {
    setDateFromState(v);
    setPage(1);
  };
  const setDateTo = (v: string) => {
    setDateToState(v);
    setPage(1);
  };
  const setCohortId = (v: string) => {
    setCohortIdState(v);
    setPage(1);
  };
  const setPageSize = (size: number) => {
    setPageSizeState(size);
    setPage(1);
  };
  const resetAll = () => {
    setQueryState('');
    setFacetValues({});
    setNumMinState('');
    setNumMaxState('');
    setDateFromState('');
    setDateToState('');
    setCohortIdState('ALL');
    setPage(1);
  };

  return {
    query,
    setQuery,
    facetValues,
    setFacet,
    numMin,
    setNumMin,
    numMax,
    setNumMax,
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    cohortId,
    setCohortId,
    cohortCounts,
    activeFilterCount,
    filtered,
    pagedItems,
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    resetAll,
  };
};
