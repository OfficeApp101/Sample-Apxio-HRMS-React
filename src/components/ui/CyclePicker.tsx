import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Lock,
  Unlock,
} from 'lucide-react';
import {
  CYCLE_YEARS,
  MONTH_SHORTS,
  getCurrentCycle,
  getCycleHint,
  getFinancialYearLabel,
  getPreviousCycle,
  parseCycle,
} from '../../config/statutory.config';
import { AUX_UPDATED_EVENT } from '../../services/auxiliaryStore';
import { subscribeWorkspaceSync } from '../../services/dataAdapter';
import { countLockedClientsForCycle } from '../../services/clientCycleLocks.adapter';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';

const MONTH_TAGS: Partial<Record<(typeof MONTH_SHORTS)[number], string>> = {
  Feb: 'PT ₹300',
  Mar: 'FY End',
  Jun: 'LWF',
  Dec: 'LWF',
};

export const CyclePicker: React.FC<{ dark: boolean }> = ({ dark }) => {
  const { activeCycle, setActiveCycle, currentCycleStatus, cycleStatusMap, clients } = useWorkspace();
  const { bdr, muted } = getThemeClasses(dark);

  const { monthShort, year } = parseCycle(activeCycle);
  const fyLabel = getFinancialYearLabel(activeCycle);
  const cycleHint = getCycleHint(activeCycle);

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(year);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 64, left: 16 });
  const [auxRev, setAuxRev] = useState(0);

  useEffect(() => {
    const sync = (): void => setAuxRev((v) => v + 1);
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    const unsub = subscribeWorkspaceSync(sync);
    return () => {
      window.removeEventListener(AUX_UPDATED_EVENT, sync);
      unsub();
    };
  }, []);

  const partialClientLockCount = useMemo(() => {
    void auxRev;
    if (currentCycleStatus === 'Locked' || clients.length === 0) return 0;
    return countLockedClientsForCycle(
      activeCycle,
      clients.map((c) => c.id)
    );
  }, [auxRev, currentCycleStatus, clients, activeCycle]);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setViewYear(year);
  }, [year]);

  const updatePosition = (): void => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const panelWidth = 304;
    const left = Math.max(12, Math.min(window.innerWidth - panelWidth - 12, rect.right - panelWidth));
    const top = Math.min(window.innerHeight - 310, rect.bottom + 8);
    setCoords({ top: Math.max(12, top), left });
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

  const minYear = CYCLE_YEARS[0];
  const maxYear = CYCLE_YEARS[CYCLE_YEARS.length - 1];

  const selectMonth = (m: (typeof MONTH_SHORTS)[number]): void => {
    setActiveCycle(`${m} ${viewYear}`);
    setOpen(false);
  };

  const popoverNode = open
    ? createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Select Payroll Cycle"
          style={{ top: coords.top, left: coords.left, width: 304 }}
          className={`fixed z-[120] rounded-2xl border p-3.5 shadow-2xl space-y-3 ${
            dark
              ? 'bg-[#0F172A] border-slate-700 text-slate-100'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={viewYear <= minYear}
              onClick={() => setViewYear((y) => Math.max(minYear, y - 1))}
              className={`rounded-lg border p-1.5 ${
                viewYear <= minYear ? 'opacity-35 cursor-not-allowed' : 'cursor-pointer hover:bg-indigo-500/15'
              } ${bdr}`}
              aria-label="Previous Year"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2">
              <select
                aria-label="Select Year"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className={`rounded-lg border px-2.5 py-1 text-xs font-extrabold font-mono outline-none cursor-pointer ${
                  dark
                    ? 'bg-slate-900 border-slate-700 text-indigo-300'
                    : 'bg-slate-50 border-slate-300 text-indigo-700'
                }`}
              >
                {CYCLE_YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-400">
                {getFinancialYearLabel(`${monthShort} ${viewYear}`)}
              </span>
            </div>

            <button
              type="button"
              disabled={viewYear >= maxYear}
              onClick={() => setViewYear((y) => Math.min(maxYear, y + 1))}
              className={`rounded-lg border p-1.5 ${
                viewYear >= maxYear ? 'opacity-35 cursor-not-allowed' : 'cursor-pointer hover:bg-indigo-500/15'
              } ${bdr}`}
              aria-label="Next Year"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {MONTH_SHORTS.map((m) => {
              const cyc = `${m} ${viewYear}`;
              const isSelected = cyc === activeCycle;
              const isCurrentCal = cyc === getCurrentCycle();
              const st = cycleStatusMap[cyc];
              const tag = MONTH_TAGS[m];
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => selectMonth(m)}
                  className={`relative rounded-xl border px-2 py-2 text-center transition cursor-pointer ${
                    isSelected
                      ? 'bg-gradient-to-br from-indigo-600 to-violet-600 border-indigo-500 text-white shadow'
                      : isCurrentCal
                      ? 'border-cyan-500/60 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20'
                      : `${bdr} hover:border-indigo-500/50 hover:bg-indigo-500/10`
                  }`}
                >
                  <div className="text-xs font-extrabold leading-none">{m}</div>
                  <div
                    className={`mt-1 text-[9px] font-semibold leading-none ${
                      isSelected ? 'text-indigo-100' : muted
                    }`}
                  >
                    {st === 'Locked' ? 'Locked' : tag ?? 'Std'}
                  </div>
                </button>
              );
            })}
          </div>

          <div className={`rounded-xl border px-2.5 py-1.5 text-[10px] ${bdr} ${muted}`}>
            <strong className="text-indigo-400">{activeCycle}:</strong> {cycleHint}
          </div>

          <div className={`flex items-center justify-between gap-1.5 pt-2 border-t text-[11px] ${bdr}`}>
            <button
              type="button"
              onClick={() => {
                setActiveCycle(getPreviousCycle(activeCycle, 1));
                setOpen(false);
              }}
              className={`rounded-lg border px-2.5 py-1 font-bold cursor-pointer hover:bg-indigo-500/15 ${bdr}`}
            >
              ← Prev
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveCycle(getCurrentCycle());
                setOpen(false);
              }}
              className="rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/40 px-2.5 py-1 font-bold text-cyan-400 cursor-pointer"
            >
              This Month
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveCycle(getPreviousCycle(activeCycle, -1));
                setOpen(false);
              }}
              className={`rounded-lg border px-2.5 py-1 font-bold cursor-pointer hover:bg-indigo-500/15 ${bdr}`}
            >
              Next →
            </button>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        title={`${fyLabel} • ${cycleHint}`}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 transition cursor-pointer ${bdr} ${
          dark ? 'bg-slate-900/70 hover:bg-slate-800/80' : 'bg-slate-50 hover:bg-slate-100'
        }`}
      >
        <Calendar className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
        <span className="text-xs font-extrabold text-indigo-400 whitespace-nowrap">
          {monthShort} {year}
        </span>
        <span
          className={`hidden 2xl:inline-block rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
            dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-200/80 text-slate-700'
          }`}
        >
          {fyLabel}
        </span>
        <span
          className={`hidden xl:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
            currentCycleStatus === 'Locked'
              ? 'bg-emerald-500/15 text-emerald-400'
              : currentCycleStatus === 'Verified'
              ? 'bg-cyan-500/15 text-cyan-400'
              : 'bg-amber-500/15 text-amber-400'
          }`}
        >
          {currentCycleStatus === 'Locked' || partialClientLockCount > 0 ? (
            <Lock className="w-2.5 h-2.5" />
          ) : (
            <Unlock className="w-2.5 h-2.5" />
          )}
          {currentCycleStatus === 'Locked'
            ? 'Locked'
            : partialClientLockCount > 0
            ? `${partialClientLockCount}/${clients.length} Lock`
            : currentCycleStatus}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''} ${muted}`} />
      </button>
      {popoverNode}
    </>
  );
};