import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

const MODAL_SIZE_MAP: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-2xl',
  lg: 'max-w-4xl',
  xl: 'max-w-6xl',
  full: 'max-w-[95vw]',
};

interface ModalProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  dark: boolean;
  size?: ModalSize;
  maxW?: string;
  isDirty?: boolean;
  unsavedMessage?: string;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  title,
  subtitle,
  onClose,
  dark,
  size = 'md',
  maxW,
  isDirty = false,
  unsavedMessage = 'You have unsaved changes. Discard them and close this dialog?',
  children,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  const resolvedWidth = maxW ?? MODAL_SIZE_MAP[size];
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const requestClose = useCallback((): void => {
    if (isDirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }, [isDirty, onClose]);

  useEffect(() => {
    if (!isDirty) setConfirmDiscard(false);
  }, [isDirty]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        requestClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [requestClose]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const getFocusables = () =>
      el.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );

    getFocusables()[0]?.focus();

    const onTabKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Tab') return;
      const focusables = getFocusables();
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener('keydown', onTabKeyDown);
    return () => el.removeEventListener('keydown', onTabKeyDown);
  }, []);

  const modalNode = (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm transition-opacity"
        onClick={requestClose}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative z-10 w-full ${resolvedWidth} max-h-[92dvh] sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-2xl border-t sm:border shadow-2xl overflow-hidden ${
          dark
            ? 'bg-[#0F172A] border-slate-700/90 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0">
          <div className={`h-1 w-10 rounded-full ${dark ? 'bg-slate-700' : 'bg-slate-300'}`} />
        </div>

        <div
          className={`flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b shrink-0 ${
            dark ? 'border-slate-800/90 bg-slate-900/60' : 'border-slate-200 bg-slate-50/80'
          }`}
        >
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-extrabold tracking-tight leading-snug">
              {title}
            </h2>
            {subtitle && (
              <p
                className={`text-xs mt-0.5 leading-relaxed ${
                  dark ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={requestClose}
            className={`flex h-8 w-8 items-center justify-center rounded-xl transition cursor-pointer shrink-0 ${
              dark
                ? 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                : 'hover:bg-slate-200/70 text-slate-500 hover:text-slate-800'
            }`}
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {confirmDiscard && (
          <div
            role="alert"
            className={`px-4 sm:px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 ${
              dark
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              {unsavedMessage}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                  dark ? 'border-slate-600 bg-slate-900 text-slate-200' : 'border-slate-300 bg-white text-slate-800'
                }`}
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                Discard &amp; Close
              </button>
            </div>
          </div>
        )}

        <div className="p-4 sm:p-5 pb-safe overflow-y-auto text-xs leading-relaxed space-y-4">
          {children}
        </div>
      </div>
    </div>
  );

  return createPortal(modalNode, document.body);
};
