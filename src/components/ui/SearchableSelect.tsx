import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface SearchableOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
}

interface SearchableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SearchableOption[];
  dark: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  ariaLabel?: string;
  className?: string;
  maxVisible?: number;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  onChange,
  options,
  dark,
  placeholder = 'Select...',
  searchPlaceholder = 'Type to search...',
  ariaLabel,
  className = '',
  maxVisible = 60,
}) => {
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);
  const [query, setQuery] = useState('');
  const open = coords !== null;
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) =>
      `${o.label} ${o.sublabel ?? ''} ${o.badge ?? ''}`.toLowerCase().includes(q)
    );
  }, [options, query]);

  const visible = useMemo(() => filtered.slice(0, maxVisible), [filtered, maxVisible]);

  const computeCoords = (): { top: number; left: number; width: number } | null => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const menuWidth = Math.min(Math.max(rect.width, 280), window.innerWidth - 16);
    let left = rect.left;
    if (left + menuWidth > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - menuWidth - 8);
    }
    const spaceBelow = window.innerHeight - rect.bottom;
    const estHeight = 310;
    const top =
      spaceBelow < estHeight && rect.top > estHeight
        ? Math.max(8, rect.top - estHeight - 6)
        : rect.bottom + 6;
    return { top, left, width: menuWidth };
  };

  useEffect(() => {
    if (!open) return;
    setTimeout(() => inputRef.current?.focus(), 0);

    const onDocClick = (e: MouseEvent): void => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setCoords(null);
    };
    const onEsc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setCoords(null);
    };
    const onReposition = (): void => { const c = computeCoords(); if (c) setCoords(c); };

    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEsc);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [open]);

  const surfaceCls = dark
    ? 'bg-slate-900/90 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';

  const menuNode = coords
    ? createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            width: coords.width,
          }}
          className={`z-[140] rounded-xl border shadow-2xl overflow-hidden ${
            dark
              ? 'bg-[#0F172A] border-slate-700 text-slate-100'
              : 'bg-[#F8FAFC] border-slate-300 text-slate-900'
          }`}
        >
          <div
            className={`flex items-center gap-2 px-2.5 py-2 border-b ${
              dark ? 'border-slate-800' : 'border-slate-300'
            }`}
          >
            <Search className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="flex-1 bg-transparent text-xs outline-none min-w-0"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-64 overflow-y-auto p-1 space-y-0.5">
            {visible.length === 0 ? (
              <div className={`py-6 text-center text-xs ${dark ? 'text-slate-400' : 'text-slate-500'}`}>
                No matches for &quot;{query}&quot;
              </div>
            ) : (
              visible.map((opt) => {
                const isSel = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setCoords(null);
                      setQuery('');
                    }}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                      isSel
                        ? dark
                          ? 'bg-indigo-600/20 text-indigo-300 font-bold'
                          : 'bg-indigo-100 text-indigo-800 font-bold'
                        : dark
                        ? 'hover:bg-slate-800/70'
                        : 'hover:bg-slate-200/70'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate">{opt.label}</div>
                      {opt.sublabel && (
                        <div className={`text-[10px] truncate ${dark ? 'text-slate-400' : 'text-slate-600'}`}>
                          {opt.sublabel}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {opt.badge && (
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                            dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {opt.badge}
                        </span>
                      )}
                      {isSel && <Check className="w-3.5 h-3.5 text-indigo-500" />}
                    </div>
                  </button>
                );
              })
            )}
            {filtered.length > maxVisible && (
              <div
                className={`px-2.5 py-1.5 text-center text-[10px] ${
                  dark ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                Showing first {maxVisible} of {filtered.length} — type more to narrow down
              </div>
            )}
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <div className={`relative min-w-0 ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => {
          setCoords((prev) => (prev ? null : computeCoords()));
          setQuery('');
        }}
        className={`w-full max-w-full inline-flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold outline-none transition cursor-pointer ${surfaceCls} ${
          open ? 'border-indigo-500 ring-1 ring-indigo-500/40' : 'hover:border-indigo-500/60'
        }`}
      >
        <span className="truncate text-left">
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {menuNode}
    </div>
  );
};
