import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Info } from 'lucide-react';

interface PageInfoPopoverProps {
  dark: boolean;
  summary: string;
  items: string[];
  label?: string;
}

interface PopoverCoords {
  top: number;
  left: number;
  width: number;
}

export const PageInfoPopover: React.FC<PageInfoPopoverProps> = ({
  dark,
  summary,
  items,
  label = 'Highlights',
}) => {
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const open = coords !== null;

  const computeCoords = useCallback((): PopoverCoords | null => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const width = Math.min(380, window.innerWidth - 24);
    let left = rect.left;
    if (left + width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - width - 12);
    }
    const spaceBelow = window.innerHeight - rect.bottom;
    const estHeight = Math.min(260, 64 + items.length * 40);
    const top =
      spaceBelow < estHeight && rect.top > estHeight
        ? Math.max(12, rect.top - estHeight - 8)
        : rect.bottom + 8;
    return { top, left, width };
  }, [items.length]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent): void => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setCoords(null);
    };
    const onEsc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setCoords(null);
    };
    const onReposition = (): void => {
      const next = computeCoords();
      if (next) setCoords(next);
    };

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
  }, [open, computeCoords]);

  const muted = dark ? 'text-slate-400' : 'text-slate-600';

  const popoverNode = coords
    ? createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            width: coords.width,
          }}
          className={`z-[140] rounded-2xl border p-3.5 shadow-2xl space-y-2 text-xs ${
            dark
              ? 'bg-[#0F172A] border-slate-700 text-slate-100'
              : 'bg-[#F2F5F9] border-slate-300 text-slate-900'
          }`}
        >
          <div className="font-extrabold text-indigo-400 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>Key Capabilities &amp; Workflow Highlights</span>
          </div>
          <ul className="space-y-1.5 list-disc pl-4 leading-relaxed">
            {items.map((item, idx) => (
              <li key={idx} className={dark ? 'text-slate-200' : 'text-slate-700'}>
                {item}
              </li>
            ))}
          </ul>
        </div>,
        document.body
      )
    : null;

  return (
    <div className="flex flex-wrap items-center gap-2 mt-0.5">
      <p className={`text-xs sm:text-sm ${muted}`}>{summary}</p>
      {items.length > 0 && (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => {
            if (open) {
              setCoords(null);
            } else {
              setCoords(computeCoords());
            }
          }}
          aria-expanded={open}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold transition cursor-pointer ${
            dark
              ? 'border-slate-700 bg-slate-900/70 text-indigo-300 hover:border-indigo-500/60'
              : 'border-slate-300 bg-white/70 text-indigo-700 hover:border-indigo-500'
          }`}
        >
          <Info className="w-3 h-3 shrink-0" />
          <span>{label}</span>
          <ChevronDown
            className={`w-3 h-3 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
      )}
      {popoverNode}
    </div>
  );
};
