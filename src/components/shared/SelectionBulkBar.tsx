import React from 'react';
import { X } from 'lucide-react';

export interface SelectionBulkBarProps {
  dark: boolean;
  count: number;
  entityLabel?: string;
  onClear: () => void;
  children: React.ReactNode;
}

export const SelectionBulkBar: React.FC<SelectionBulkBarProps> = ({
  dark,
  count,
  entityLabel = 'item',
  onClear,
  children,
}) => {
  if (count <= 0) return null;

  return (
    <div
      className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${
        dark
          ? 'bg-indigo-950/60 border-indigo-500/35 text-indigo-100'
          : 'bg-indigo-50 border-indigo-200 text-indigo-950'
      }`}
    >
      <div className="flex items-center gap-2 font-bold">
        <span className="rounded-full bg-indigo-600 px-2 py-0.5 font-mono text-[11px] text-white">
          {count}
        </span>
        <span>
          {count} {entityLabel}
          {count === 1 ? '' : 's'} selected
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <button
          type="button"
          onClick={onClear}
          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold cursor-pointer ${
            dark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-indigo-100 text-slate-700'
          }`}
        >
          <X className="w-3.5 h-3.5" /> Clear
        </button>
      </div>
    </div>
  );
};
