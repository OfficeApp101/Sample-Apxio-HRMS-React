import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export interface SlideOverDrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  dark: boolean;
  onClose: () => void;
  widthClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const SlideOverDrawer: React.FC<SlideOverDrawerProps> = ({
  open,
  title,
  subtitle,
  dark,
  onClose,
  widthClass = 'max-w-2xl',
  footer,
  children,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const surfaceCls = dark
    ? 'bg-[#111827] border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const bdrCls = dark ? 'border-slate-800' : 'border-slate-200';
  const mutedCls = dark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`relative w-full ${widthClass} h-full flex flex-col border-l shadow-2xl outline-none ${surfaceCls}`}
      >
        <div className={`px-5 py-4 border-b flex items-start justify-between gap-3 shrink-0 ${bdrCls}`}>
          <div className="min-w-0">
            <h2 className="text-base font-extrabold truncate">{title}</h2>
            {subtitle && <p className={`text-xs mt-0.5 ${mutedCls}`}>{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className={`rounded-xl border p-1.5 cursor-pointer shrink-0 ${bdrCls} ${
              dark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">{children}</div>

        {footer && (
          <div className={`px-5 py-3.5 border-t shrink-0 ${bdrCls}`}>{footer}</div>
        )}
      </div>
    </div>
  );
};
