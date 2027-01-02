import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download } from 'lucide-react';

export interface DownloadMenuItem {
  id: string;
  label: string;
  hint?: string;
  disabled?: boolean;
  onClick: () => void;
}

export interface CompactDownloadMenuProps {
  dark: boolean;
  label?: string;
  items: DownloadMenuItem[];
}

export const CompactDownloadMenu: React.FC<CompactDownloadMenuProps> = ({
  dark,
  label = 'Downloads',
  items,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const bdr = dark ? 'border-slate-700/80' : 'border-slate-200';
  const btnCls = dark
    ? 'bg-slate-900/60 hover:bg-slate-800/80 text-slate-200'
    : 'bg-white hover:bg-slate-50 text-slate-700';
  const menuCls = dark
    ? 'bg-[#1E293B] border-slate-700/90 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const mutedCls = dark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div ref={wrapRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${bdr} ${btnCls}`}
      >
        <Download className="w-3.5 h-3.5 text-indigo-500" />
        <span>{label}</span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          className={`absolute right-0 mt-1.5 w-60 rounded-2xl border p-1.5 shadow-2xl z-40 space-y-0.5 text-xs ${menuCls}`}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
              className={`w-full text-left rounded-xl px-3 py-2 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                dark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
              }`}
            >
              <div className="font-bold">{item.label}</div>
              {item.hint && <div className={`text-[11px] ${mutedCls}`}>{item.hint}</div>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
