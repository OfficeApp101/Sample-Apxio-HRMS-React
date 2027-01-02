import React, { useState } from 'react';
import { Bookmark, Plus, X } from 'lucide-react';
import { useSavedFilterPresets } from '../../hooks/useSavedFilterPresets';

export interface SavedFilterPresetsBarProps<T extends Record<string, string>> {
  dark: boolean;
  moduleKey: string;
  currentFilters: T;
  onApplyPreset: (filters: T) => void;
  defaultPresets?: Array<{ id: string; name: string; filters: T }>;
}

export function SavedFilterPresetsBar<T extends Record<string, string>>({
  dark,
  moduleKey,
  currentFilters,
  onApplyPreset,
  defaultPresets = [],
}: SavedFilterPresetsBarProps<T>): React.ReactElement {
  const { presets, savePreset, deletePreset } = useSavedFilterPresets<T>(moduleKey);
  const [adding, setAdding] = useState(false);
  const [draftName, setDraftName] = useState('');

  const bdr = dark ? 'border-slate-700/80' : 'border-slate-200';
  const muted = dark ? 'text-slate-400' : 'text-slate-500';
  const chipCls = dark
    ? 'bg-slate-900/60 hover:bg-slate-800 text-slate-200 border-slate-700/80'
    : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200';
  const inp = dark
    ? 'bg-slate-900 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';

  const handleSave = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!draftName.trim()) return;
    savePreset(draftName, currentFilters);
    setDraftName('');
    setAdding(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
      <span className={`inline-flex items-center gap-1 font-bold mr-1 ${muted}`}>
        <Bookmark className="w-3.5 h-3.5 text-indigo-400" /> Views:
      </span>

      {defaultPresets.map((dp) => (
        <button
          key={dp.id}
          type="button"
          onClick={() => onApplyPreset(dp.filters)}
          className={`rounded-full border px-2.5 py-1 font-semibold transition cursor-pointer ${chipCls}`}
        >
          {dp.name}
        </button>
      ))}

      {presets.map((p) => (
        <span
          key={p.id}
          className={`inline-flex items-center gap-1 rounded-full border pl-2.5 pr-1.5 py-1 font-semibold ${chipCls}`}
        >
          <button
            type="button"
            onClick={() => onApplyPreset(p.filters)}
            className="cursor-pointer hover:text-indigo-400"
          >
            {p.name}
          </button>
          <button
            type="button"
            aria-label={`Remove view ${p.name}`}
            onClick={() => deletePreset(p.id)}
            className="opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}

      {adding ? (
        <form onSubmit={handleSave} className="inline-flex items-center gap-1">
          <input
            autoFocus
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder="View name..."
            className={`w-32 rounded-lg border px-2 py-1 text-[11px] outline-none ${inp}`}
          />
          <button
            type="submit"
            disabled={!draftName.trim()}
            className="rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-2 py-1 font-bold text-white cursor-pointer"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              setDraftName('');
            }}
            className={`rounded-lg border px-1.5 py-1 cursor-pointer ${bdr}`}
          >
            <X className="w-3 h-3" />
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className={`inline-flex items-center gap-1 rounded-full border border-dashed px-2.5 py-1 font-bold text-indigo-400 hover:border-indigo-500 cursor-pointer ${bdr}`}
        >
          <Plus className="w-3 h-3" /> Save Current View
        </button>
      )}
    </div>
  );
}
