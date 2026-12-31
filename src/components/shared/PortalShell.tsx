import React from 'react';
import { UserCheck } from 'lucide-react';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { KpiCard } from '../ui/KpiCard';
import { PageInfoPopover } from '../ui/PageInfoPopover';
import { StatusPill } from '../ui/StatusPill';
import { MobileBottomNav, type MobileNavItem } from '../layout/MobileBottomNav';

export interface PortalKpiItem {
  label: string;
  value: string;
  sub: string;
  accent?: string;
}

export interface PortalTabItem<K extends string> {
  key: K;
  label: string;
  icon?: React.ReactNode;
}

export interface PortalSubPillItem {
  key: string;
  label: string;
  active: boolean;
  onClick: () => void;
}

export interface PortalShellProps<K extends string> {
  dark: boolean;
  icon: React.ReactNode;
  avatarInitials?: string;
  title: string;
  statusText?: string;
  idBadgeText?: string;
  badgeText?: string;
  badgeCls?: string;
  subtitle: string;
  highlights?: string[];
  onOpenIdCard?: () => void;
  idCardLabel?: string;
  headerRight?: React.ReactNode;
  bannerSlot?: React.ReactNode;
  kpis?: PortalKpiItem[];
  tabs: ReadonlyArray<PortalTabItem<K>>;
  activeTab: K;
  onTabChange: (key: K) => void;
  activeTabCls?: string;
  subPills?: ReadonlyArray<PortalSubPillItem>;
  mobileNavItems?: MobileNavItem[];
  mobileAriaLabel?: string;
  children: React.ReactNode;
}

export function PortalShell<K extends string>({
  dark,
  icon,
  avatarInitials,
  title,
  statusText,
  idBadgeText,
  badgeText,
  badgeCls = 'bg-cyan-500/15 text-cyan-400',
  subtitle,
  highlights,
  onOpenIdCard,
  idCardLabel = 'Digital ID Card',
  headerRight,
  bannerSlot,
  kpis = [],
  tabs,
  activeTab,
  onTabChange,
  activeTabCls = 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow',
  subPills,
  mobileNavItems,
  mobileAriaLabel = 'Portal Navigation',
  children,
}: PortalShellProps<K>): React.ReactElement {
  const { card, bdr, muted } = getThemeClasses(dark);

  return (
    <div className="space-y-4">
      {/* Standardized Identity Header (Matches Associate / Core Team / Advisor Spec) */}
      <div className={`rounded-2xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 ${card}`}>
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-indigo-600 text-white font-extrabold text-base shadow-lg">
            {avatarInitials || icon}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-extrabold truncate">{title}</h1>
              {statusText && <StatusPill status={statusText} />}
              {idBadgeText && (
                <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-400">
                  {idBadgeText}
                </span>
              )}
              {badgeText && (
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badgeCls}`}>
                  {badgeText}
                </span>
              )}
            </div>
            {highlights && highlights.length > 0 ? (
              <PageInfoPopover dark={dark} summary={subtitle} items={highlights} />
            ) : (
              <p className={`text-xs mt-0.5 ${muted}`}>{subtitle}</p>
            )}
          </div>
        </div>
        {(onOpenIdCard || headerRight) && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenIdCard && (
              <button
                type="button"
                onClick={onOpenIdCard}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-2 text-xs font-bold text-white shadow cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5" /> {idCardLabel}
              </button>
            )}
            {headerRight}
          </div>
        )}
      </div>

      {/* Optional DPDP / Alumni / Compliance Banner */}
      {bannerSlot}

      {/* Standardized 4-Card KPI Strip */}
      {kpis.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {kpis.map((k) => (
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

      {/* Standardized 5-Pillar Tab Bar */}
      <div
        className={`flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar items-center gap-1.5 rounded-2xl border p-1.5 ${
          dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => onTabChange(t.key)}
            className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
              activeTab === t.key ? activeTabCls : `${muted} hover:text-indigo-400`
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* Contextual Sub-Pills inside Active Pillar */}
      {subPills && subPills.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {subPills.map((sp) => (
            <button
              key={sp.key}
              type="button"
              onClick={sp.onClick}
              className={`rounded-full px-3 py-1 text-[11px] font-bold transition cursor-pointer ${
                sp.active
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : `border ${bdr} ${muted} hover:text-indigo-400`
              }`}
            >
              {sp.label}
            </button>
          ))}
        </div>
      )}

      {/* Active Tab Content */}
      <div>{children}</div>

      {/* Standardized Mobile Bottom Navigation */}
      {mobileNavItems && mobileNavItems.length > 0 && (
        <MobileBottomNav dark={dark} items={mobileNavItems} ariaLabel={mobileAriaLabel} />
      )}
    </div>
  );
}