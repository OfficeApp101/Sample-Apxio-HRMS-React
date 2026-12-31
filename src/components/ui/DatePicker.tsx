import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { MONTH_SHORTS, getTodayIso } from '../../config/statutory.config';
import { getThemeClasses } from '../../store/WorkspaceContext';

interface DatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (isoDate: string) => void;
  dark: boolean;
  placeholder?: string;
  disabled?: boolean;
  min?: string;
  max?: string;
  clearable?: boolean;
  className?: string;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

const parseIsoParts = (iso?: string): { year: number; month: number; day: number } | null => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return null;
  return { year: y, month: m, day: d };
};

const toIso = (year: number, month: number, day: number): string =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

export const formatPrettyDate = (iso?: string): string => {
  const parts = parseIsoParts(iso);
  if (!parts) return '';
  return `${String(parts.day).padStart(2, '0')} ${MONTH_SHORTS[parts.month - 1]} ${parts.year}`;
};

export const DatePicker: React.FC<DatePickerProps> = ({
  value,
  onChange,
  dark,
  placeholder = 'Select date...',
  disabled = false,
  min,
  max,
  clearable = false,
  className = '',
}) => {
  const { bdr, muted, inp } = getThemeClasses(dark);
  const todayIso = getTodayIso();
  const initialParts = parseIsoParts(value) ?? parseIsoParts(todayIso) ?? { year: 2026, month: 12, day: 1 };

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(initialParts.year);
  const [viewMonth, setViewMonth] = useState<number>(initialParts.month); // 1..12
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 100, left: 100 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const p = parseIsoParts(value);
    if (p) {
      setViewYear(p.year);
      setViewMonth(p.month);
    }
  }, [value]);

  const updatePosition = (): void => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const panelW = 284;
    const panelH = 315;
    const left = Math.max(12, Math.min(window.innerWidth - panelW - 12, rect.left));
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= panelH + 12
        ? rect.bottom + 6
        : Math.max(12, rect.top - panelH - 6);
    setCoords({ top, left });
  };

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
  }, [open]);

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth - 1, 1).getDay(); // 0..6
    const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number): void => {
    const d = new Date(viewYear, viewMonth - 1 + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth() + 1);
  };

  const yearsList = useMemo(() => {
    const start = 1960;
    const end = 2050;
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }, []);

  const popoverNode = open
    ? createPortal(
        <div
          ref={panelRef}
          style={{ top: coords.top, left: coords.left, width: 284 }}
          className={`fixed z-[130] rounded-2xl border p-3 shadow-2xl space-y-2.5 ${
            dark
              ? 'bg-[#0F172A] border-slate-700 text-slate-100'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          {/* Month & Year Controls */}
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className={`rounded-lg border p-1 cursor-pointer hover:bg-indigo-500/15 ${bdr}`}
              aria-label="Previous Month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1">
              <select
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className={`rounded-lg border px-1.5 py-1 text-xs font-bold outline-none cursor-pointer ${inp}`}
              >
                {MONTH_SHORTS.map((m, idx) => (
                  <option key={m} value={idx + 1}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className={`rounded-lg border px-1.5 py-1 text-xs font-bold font-mono outline-none cursor-pointer ${inp}`}
              >
                {yearsList.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className={`rounded-lg border p-1 cursor-pointer hover:bg-indigo-500/15 ${bdr}`}
              aria-label="Next Month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className={`grid grid-cols-7 gap-1 text-center text-[10px] font-bold ${muted}`}>
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-0.5">
                {w}
              </div>
            ))}
          </div>

          {/* Calendar Day Cells */}
          <div className="grid grid-cols-7 gap-1 text-center font-mono text-xs">
            {calendarCells.map((day, idx) => {
              if (day === null) return <div key={`empty-${idx}`} />;
              const iso = toIso(viewYear, viewMonth, day);
              const isSelected = iso === value;
              const isToday = iso === todayIso;
              const isOutOfBounds = Boolean((min && iso < min) || (max && iso > max));
              return (
                <button
                  key={iso}
                  type="button"
                  disabled={isOutOfBounds}
                  onClick={() => {
                    onChange(iso);
                    setOpen(false);
                  }}
                  className={`h-8 w-8 mx-auto rounded-lg flex items-center justify-center font-bold transition ${
                    isOutOfBounds
                      ? 'opacity-25 cursor-not-allowed'
                      : isSelected
                      ? 'bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow cursor-pointer'
                      : isToday
                      ? 'border border-cyan-500 text-cyan-400 hover:bg-cyan-500/15 cursor-pointer'
                      : 'hover:bg-indigo-500/15 cursor-pointer'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          {/* Footer Shortcuts */}
          <div className={`flex items-center justify-between pt-2 border-t text-[11px] ${bdr}`}>
            <button
              type="button"
              onClick={() => {
                onChange(todayIso);
                setOpen(false);
              }}
              className="rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 px-2.5 py-1 font-bold text-cyan-400 cursor-pointer"
            >
              Today
            </button>
            <span className={`font-mono text-[10px] ${muted}`}>{value || 'YYYY-MM-DD'}</span>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <div className={`relative flex items-center ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`w-full inline-flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs text-left transition ${inp} ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <span className={`inline-flex items-center gap-2 truncate ${value ? 'font-mono font-semibold' : muted}`}>
          <Calendar className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <span className="truncate">{value ? formatPrettyDate(value) : placeholder}</span>
        </span>
        {clearable && value && !disabled && (
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.stopPropagation();
                onChange('');
              }
            }}
            className="rounded p-0.5 hover:bg-rose-500/20 text-rose-400"
            title="Clear date"
          >
            <X className="w-3 h-3" />
          </span>
        )}
      </button>
      {popoverNode}
    </div>
  );
};