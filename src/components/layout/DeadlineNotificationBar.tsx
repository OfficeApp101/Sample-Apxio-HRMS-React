import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Bell, Clock, X } from 'lucide-react';
import type { NavSection, PortalMode } from '../../types/hrms.types';
import { computeActiveDeadlines } from '../../engine/deadlineMonitor.engine';
import { useDpdpConsentStore } from '../../services/dpdpConsent.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';

export interface DeadlineNotificationBarProps {
  dark: boolean;
  portal: PortalMode;
  onNavigate?: (section: NavSection) => void;
}

export const DeadlineNotificationBar: React.FC<DeadlineNotificationBarProps> = ({
  dark,
  portal,
  onNavigate,
}) => {
  const { compliance, fnfs, clients, invoices } = useWorkspace();
  const { breachIncidents } = useDpdpConsentStore();
  const { bdr, muted } = getThemeClasses(dark);
  const [open, setOpen] = useState(false);
  const [snoozedIds, setSnoozedIds] = useState<string[]>([]);
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setOpen(false);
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

  const deadlines = useMemo(
    () =>
      computeActiveDeadlines({
        portal,
        compliance,
        fnfs,
        clients,
        invoices,
        breachIncidents,
        snoozedIds: new Set(snoozedIds),
      }),
    [portal, compliance, fnfs, clients, invoices, breachIncidents, snoozedIds]
  );

  if (portal !== 'agency') return null;

  const urgentCount = deadlines.filter((d) => d.severity === 'overdue' || d.severity === 'critical').length;

  return (
    <div ref={popRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Deadline Notifications"
        aria-expanded={open}
        title="Statutory, F&F, PO & DPDP Deadlines"
        className={`relative inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${bdr} ${
          urgentCount > 0
            ? 'border-rose-500/50 bg-rose-500/10 text-rose-300'
            : dark
            ? 'bg-slate-900/60 hover:bg-slate-800/80 text-slate-300'
            : 'bg-slate-50 hover:bg-slate-100 text-slate-700'
        }`}
      >
        <Bell className={`w-3.5 h-3.5 shrink-0 ${urgentCount > 0 ? 'text-rose-400' : 'text-indigo-400'}`} />
        {deadlines.length > 0 && (
          <span
            className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] font-extrabold ${
              urgentCount > 0 ? 'bg-rose-600 text-white' : 'bg-indigo-600 text-white'
            }`}
          >
            {deadlines.length > 99 ? '99+' : deadlines.length}
          </span>
        )}
      </button>

      {open && (
        <div
          className={`absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border shadow-2xl overflow-hidden z-50 text-xs ${
            dark
              ? 'bg-[#0F172A] border-slate-700/90 text-slate-100'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          <div className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 ${bdr}`}>
            <span className="font-extrabold flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-indigo-400" />
              Deadline Command Bar ({deadlines.length})
            </span>
            <span className={`text-[10px] font-mono ${urgentCount > 0 ? 'text-rose-400 font-bold' : muted}`}>
              {urgentCount} Urgent
            </span>
          </div>

          <div className="max-h-80 overflow-y-auto p-2 space-y-1.5">
            {deadlines.length === 0 ? (
              <div className={`py-8 text-center text-xs ${muted}`}>
                All statutory, F&amp;F, PO &amp; DPDP deadlines are clear.
              </div>
            ) : (
              deadlines.slice(0, 12).map((item) => (
                <div
                  key={item.id}
                  className={`rounded-xl border p-2.5 space-y-1.5 ${
                    item.severity === 'overdue'
                      ? 'border-rose-500/45 bg-rose-500/10'
                      : item.severity === 'critical'
                      ? 'border-amber-500/45 bg-amber-500/10'
                      : bdr
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold flex items-center gap-1.5 leading-snug">
                        {item.severity !== 'upcoming' && (
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        )}
                        <span className="truncate">{item.title}</span>
                      </div>
                      <div className={`text-[10px] mt-0.5 ${muted}`}>{item.subtitle}</div>
                    </div>
                    {item.snoozable && (
                      <button
                        type="button"
                        title="Snooze for this session"
                        onClick={() => setSnoozedIds((prev) => [...prev, item.id])}
                        className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer shrink-0"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-0.5">
                    <span className="rounded bg-slate-800/70 px-1.5 py-0.5 font-mono text-[9px] font-bold text-cyan-300">
                      {item.category}
                    </span>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onNavigate(item.targetNav);
                        }}
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-400 hover:underline cursor-pointer"
                      >
                        Open Module <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
