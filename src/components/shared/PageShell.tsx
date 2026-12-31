import React from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { KpiCard } from '../ui/KpiCard';
import { NextBestActionBanner, type NextBestActionItem } from '../ui/NextBestActionBanner';
import { PageInfoPopover } from '../ui/PageInfoPopover';
import { StatusPill } from '../ui/StatusPill';

export interface PageBreadcrumb {
  label: string;
  onClick?: () => void;
}

export interface PageKpiItem {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}

export interface PageTabItem<K extends string> {
  key: K;
  label: string;
  icon?: React.ReactNode;
  badge?: number;
}

export interface PageSubPillItem {
  key: string;
  label: string;
  active: boolean;
  badge?: number;
  onClick: () => void;
}

export interface PageShellProps<K extends string = string> {
  dark: boolean;
  title: string;
  subtitle: string;
  highlights?: string[];
  statusText?: string;
  metaBadge?: string;
  breadcrumbs?: PageBreadcrumb[];
  onBack?: () => void;
  backLabel?: string;
  primaryAction?: React.ReactNode;
  secondaryActions?: React.ReactNode;
  nextBestActions?: NextBestActionItem[];
  kpis?: PageKpiItem[];
  tabs?: ReadonlyArray<PageTabItem<K>>;
  activeTab?: K;
  onTabChange?: (key: K) => void;
  subPills?: ReadonlyArray<PageSubPillItem>;
  children: React.ReactNode;
}

export function PageShell<K extends string = string>({
  dark,
  title,
  subtitle,
  highlights,
  statusText,
  metaBadge,
  breadcrumbs,
  onBack,
  backLabel = 'Back',
  primaryAction,
  secondaryActions,
  nextBestActions = [],
  kpis = [],
  tabs = [],
  activeTab,
  onTabChange,
  subPills,
  children,
}: PageShellProps<K>): React.ReactElement {
  const { card, bdr, muted } = getThemeClasses(dark);

  return (
    <div className="space-y-4">
      {(onBack || (breadcrumbs && breadcrumbs.length > 0)) && (
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 font-bold transition cursor-pointer ${bdr} ${
                dark ? 'bg-slate-900/70 hover:bg-slate-800 text-slate-200' : 'bg-white hover:bg-slate-100 text-slate-700'
              }`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{backLabel}</span>
            </button>
          )}
          {breadcrumbs && breadcrumbs.length > 0 && (
            <ol className={`flex flex-wrap items-center gap-1 ${muted}`}>
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <li key={`${crumb.label}-${idx}`} className="inline-flex items-center gap-1">
                    {idx > 0 && <ChevronRight className="w-3 h-3 opacity-60" />}
                    {crumb.onClick && !isLast ? (
                      <button
                        type="button"
                        onClick={crumb.onClick}
                        className="font-semibold hover:text-indigo-400 transition cursor-pointer"
                      >
                        {crumb.label}
                      </button>
                    ) : (
                      <span className={isLast ? 'font-bold text-indigo-400' : 'font-semibold'}>
                        {crumb.label}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </nav>
      )}

      <div className={`rounded-2xl border p-4 sm:p-5 flex flex-wrap items-start justify-between gap-4 ${card}`}>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight truncate">{title}</h1>
            {statusText && <StatusPill status={statusText} />}
            {metaBadge && (
              <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-400">
                {metaBadge}
              </span>
            )}
          </div>
          {highlights && highlights.length > 0 ? (
            <PageInfoPopover dark={dark} summary={subtitle} items={highlights} />
          ) : (
            <p className={`text-xs sm:text-sm ${muted}`}>{subtitle}</p>
          )}
        </div>

        {(secondaryActions || primaryAction) && (
          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            {secondaryActions}
            {primaryAction}
          </div>
        )}
      </div>

      {nextBestActions.length > 0 && (
        <NextBestActionBanner dark={dark} items={nextBestActions} />
      )}

      {kpis.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {kpis.slice(0, 4).map((k) => (
            <KpiCard
              key={k.label}
              label={k.label}
              value={k.value}
              sub={k.sub}
              accent={k.accent}
              cardCls={card}
              mutedCls={muted}
            />
          ))}
        </div>
      )}

      {tabs.length > 0 && onTabChange && (
        <div
          role="tablist"
          aria-label={`${title} Sections`}
          className={`flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar items-center gap-1.5 rounded-2xl border p-1.5 ${
            dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          {tabs.map((t) => {
            const isActive = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                onClick={() => onTabChange(t.key)}
                onKeyDown={(e) => {
                  const idx = tabs.findIndex((x) => x.key === t.key);
                  if (idx === -1) return;
                  if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    onTabChange(tabs[(idx + 1) % tabs.length].key);
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    onTabChange(tabs[(idx - 1 + tabs.length) % tabs.length].key);
                  } else if (e.key === 'Home') {
                    e.preventDefault();
                    onTabChange(tabs[0].key);
                  } else if (e.key === 'End') {
                    e.preventDefault();
                    onTabChange(tabs[tabs.length - 1].key);
                  }
                }}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                  isActive
                    ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow'
                    : `${muted} hover:text-indigo-400`
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.badge !== undefined && t.badge > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-extrabold leading-none ${
                      isActive ? 'bg-white/20 text-white' : 'bg-indigo-500/15 text-indigo-400'
                    }`}
                  >
                    {t.badge > 99 ? '99+' : t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {subPills && subPills.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {subPills.map((sp) => (
            <button
              key={sp.key}
              type="button"
              onClick={sp.onClick}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold transition cursor-pointer ${
                sp.active
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : `border ${bdr} ${muted} hover:text-indigo-400`
              }`}
            >
              <span>{sp.label}</span>
              {sp.badge !== undefined && sp.badge > 0 && (
                <span className="font-mono text-[10px] opacity-85">({sp.badge})</span>
              )}
            </button>
          ))}
        </div>
      )}

      <div>{children}</div>
    </div>
  );
}