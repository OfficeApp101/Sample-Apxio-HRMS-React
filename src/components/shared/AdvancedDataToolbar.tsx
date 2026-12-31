import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { DatePicker } from '../ui/DatePicker';
import { NumberInput } from '../ui/NumberInput';

export interface ToolbarFacetOption {
  key: string;
  label: string;
  options: Array<{ value: string; label: string }>;
}

export interface ToolbarCohortChip {
  id: string;
  label: string;
  count?: number;
}

export interface AdvancedDataToolbarProps {
  dark: boolean;
  query: string;
  onQueryChange: (v: string) => void;
  placeholder?: string;
  tokenHint?: string;
  totalCount: number;
  filteredCount: number;
  activeFilterCount: number;
  onResetAll: () => void;
  facets?: ToolbarFacetOption[];
  facetValues?: Record<string, string>;
  onFacetChange?: (key: string, val: string) => void;
  numericLabel?: string;
  numMin?: string;
  numMax?: string;
  onNumMinChange?: (v: string) => void;
  onNumMaxChange?: (v: string) => void;
  dateLabel?: string;
  dateFrom?: string;
  dateTo?: string;
  onDateFromChange?: (v: string) => void;
  onDateToChange?: (v: string) => void;
  cohorts?: ToolbarCohortChip[];
  activeCohortId?: string;
  onCohortChange?: (id: string) => void;
  rightSlot?: React.ReactNode;
}

export const AdvancedDataToolbar: React.FC<AdvancedDataToolbarProps> = ({
  dark,
  query,
  onQueryChange,
  placeholder = 'Search records...',
  tokenHint,
  totalCount,
  filteredCount,
  activeFilterCount,
  onResetAll,
  facets = [],
  facetValues = {},
  onFacetChange,
  numericLabel,
  numMin = '',
  numMax = '',
  onNumMinChange,
  onNumMaxChange,
  dateLabel,
  dateFrom = '',
  dateTo = '',
  onDateFromChange,
  onDateToChange,
  cohorts = [],
  activeCohortId = 'ALL',
  onCohortChange,
  rightSlot,
}) => {
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const hasAdvancedControls =
    facets.length > 0 || Boolean(numericLabel) || Boolean(dateLabel);

  return (
    <div className={`rounded-2xl border p-3.5 space-y-2.5 ${card}`}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[230px]">
          <Search className={`w-4 h-4 absolute left-3 top-2.5 ${muted}`} />
          <input
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={placeholder}
            className={`w-full rounded-xl border pl-9 pr-8 py-2 text-xs outline-none ${inp}`}
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label="Clear search"
              className={`absolute right-2.5 top-2 p-0.5 rounded hover:bg-slate-500/20 cursor-pointer ${muted}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {hasAdvancedControls && (
          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer transition ${
              drawerOpen || activeFilterCount > 0
                ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                : `${bdr} ${muted} hover:text-indigo-400`
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Filters
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-black leading-none text-white">
                {activeFilterCount}
              </span>
            )}
          </button>
        )}

        {(activeFilterCount > 0 || query.trim() !== '') && (
          <button
            type="button"
            onClick={onResetAll}
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-bold cursor-pointer ${bdr} text-amber-400 hover:border-amber-500`}
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        )}

        <span className={`text-[11px] font-mono ${muted}`}>
          {filteredCount}/{totalCount}
        </span>

        {rightSlot}
      </div>

      {cohorts.length > 0 && onCohortChange && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => onCohortChange('ALL')}
            className={`rounded-full px-2.5 py-1 font-bold cursor-pointer transition ${
              activeCohortId === 'ALL'
                ? 'bg-indigo-600 text-white shadow'
                : `border ${bdr} ${muted} hover:text-indigo-400`
            }`}
          >
            All ({totalCount})
          </button>
          {cohorts.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onCohortChange(c.id)}
              className={`rounded-full px-2.5 py-1 font-bold cursor-pointer transition ${
                activeCohortId === c.id
                  ? 'bg-indigo-600 text-white shadow'
                  : `border ${bdr} ${muted} hover:text-indigo-400`
              }`}
            >
              {c.label}
              {c.count !== undefined ? ` (${c.count})` : ''}
            </button>
          ))}
        </div>
      )}

      {drawerOpen && hasAdvancedControls && (
        <div className={`pt-2.5 border-t space-y-2.5 text-xs ${bdr}`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {facets.map((f) => (
              <div key={f.key}>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>{f.label}</label>
                <select
                  value={facetValues[f.key] ?? 'ALL'}
                  onChange={(e) => onFacetChange?.(f.key, e.target.value)}
                  className={`w-full rounded-xl border px-2.5 py-1.5 text-xs ${inp}`}
                >
                  <option value="ALL">All {f.label}</option>
                  {f.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}

            {numericLabel && onNumMinChange && onNumMaxChange && (
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>{numericLabel}</label>
                <div className="flex items-center gap-1.5">
                  <NumberInput
                    min={0}
                    placeholder="Min"
                    value={numMin === '' ? 0 : Number(numMin) || 0}
                    onValueChange={(v) => onNumMinChange(v > 0 ? String(v) : '')}
                    className={`w-full rounded-xl border px-2 py-1.5 font-mono text-xs apx-tabular ${inp}`}
                  />
                  <span className={muted}>–</span>
                  <NumberInput
                    min={0}
                    placeholder="Max"
                    value={numMax === '' ? 0 : Number(numMax) || 0}
                    onValueChange={(v) => onNumMaxChange(v > 0 ? String(v) : '')}
                    className={`w-full rounded-xl border px-2 py-1.5 font-mono text-xs apx-tabular ${inp}`}
                  />
                </div>
              </div>
            )}

            {dateLabel && onDateFromChange && onDateToChange && (
              <>
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${muted}`}>
                    {dateLabel} (From)
                  </label>
                  <DatePicker
                    value={dateFrom}
                    max={dateTo || undefined}
                    onChange={onDateFromChange}
                    dark={dark}
                    placeholder="From"
                    clearable
                  />
                </div>
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${muted}`}>
                    {dateLabel} (To)
                  </label>
                  <DatePicker
                    value={dateTo}
                    min={dateFrom || undefined}
                    onChange={onDateToChange}
                    dark={dark}
                    placeholder="To"
                    clearable
                  />
                </div>
              </>
            )}
          </div>

          {tokenHint && (
            <div className={`text-[10px] ${muted}`}>
              <strong>Filter Syntax:</strong> {tokenHint}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export interface AdvancedPaginationBarProps {
  dark: boolean;
  page: number;
  totalPages: number;
  pageSize: number;
  filteredCount: number;
  onPageChange: (p: number) => void;
  onPageSizeChange: (size: number) => void;
}

export const AdvancedPaginationBar: React.FC<AdvancedPaginationBarProps> = ({
  dark,
  page,
  totalPages,
  pageSize,
  filteredCount,
  onPageChange,
  onPageSizeChange,
}) => {
  const { bdr, muted, inp } = getThemeClasses(dark);
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t text-xs ${bdr}`}>
      <div className={muted}>
        Showing{' '}
        <strong className="font-mono">
          {filteredCount === 0 ? 0 : (page - 1) * pageSize + 1}–
          {Math.min(page * pageSize, filteredCount)}
        </strong>{' '}
        of <strong className="font-mono">{filteredCount}</strong> record
        {filteredCount === 1 ? '' : 's'}
      </div>
      <div className="flex items-center gap-2">
        <select
          aria-label="Rows per page"
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
          className={`rounded-lg border px-2 py-1 text-xs ${inp}`}
        >
          <option value={25}>25 / page</option>
          <option value={50}>50 / page</option>
          <option value={100}>100 / page</option>
          <option value={250}>250 / page</option>
        </select>
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className={`rounded-lg border p-1.5 ${
            page <= 1 ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
          } ${bdr}`}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <span className="font-mono font-bold">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className={`rounded-lg border p-1.5 ${
            page >= totalPages ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
          } ${bdr}`}
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};