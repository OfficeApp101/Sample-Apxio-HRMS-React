import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { getThemeClasses } from '../../store/WorkspaceContext';

export interface ActionMenuItem {
  label: string;
  subtitle?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
}

interface ActionMenuProps {
  label: string;
  icon?: React.ReactNode;
  items: ActionMenuItem[];
  dark: boolean;
  align?: 'left' | 'right';
}

export const ActionMenu: React.FC<ActionMenuProps> = ({
  label,
  icon,
  items,
  dark,
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 80, left: 16 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const { bdr, muted } = getThemeClasses(dark);

  const updatePosition = useCallback((): void => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuWidth = 256;
    const estHeight = Math.min(360, items.length * 46 + 16);
    const rawLeft = align === 'right' ? rect.right - menuWidth : rect.left;
    const left = Math.max(12, Math.min(window.innerWidth - menuWidth - 12, rawLeft));
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= estHeight + 10
        ? rect.bottom + 8
        : Math.max(12, rect.top - estHeight - 8);
    setCoords({ top, left });
  }, [items.length, align]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onPointerDown = (e: MouseEvent): void => {
      const target = e.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, updatePosition]);

  const menuNode = open
    ? createPortal(
        <div
          ref={panelRef}
          style={{ top: coords.top, left: coords.left, width: 256 }}
          className={`fixed z-[140] max-h-[75vh] overflow-y-auto rounded-xl border p-1.5 shadow-2xl ${
            dark
              ? 'bg-[#0F172A] border-slate-700 text-slate-100'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={item.disabled}
              onClick={() => {
                if (item.disabled) return;
                setOpen(false);
                item.onClick();
              }}
              className={`w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                item.disabled
                  ? 'opacity-40 cursor-not-allowed'
                  : dark
                  ? 'hover:bg-slate-800 cursor-pointer'
                  : 'hover:bg-slate-100 cursor-pointer'
              }`}
            >
              {item.icon && <span className="mt-0.5 shrink-0">{item.icon}</span>}
              <span className="min-w-0">
                <span className="block font-bold leading-snug">{item.label}</span>
                {item.subtitle && (
                  <span className={`block text-[10px] leading-snug ${muted}`}>{item.subtitle}</span>
                )}
              </span>
            </button>
          ))}
        </div>,
        document.body
      )
    : null;

  return (
    <div className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${bdr} ${
          dark ? 'bg-slate-900/80 hover:bg-slate-800/90' : 'bg-white hover:bg-slate-50'
        }`}
      >
        {icon}
        <span>{label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''} ${muted}`}
        />
      </button>
      {menuNode}
    </div>
  );
};
