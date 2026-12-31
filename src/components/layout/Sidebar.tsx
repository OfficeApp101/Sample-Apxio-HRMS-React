import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Building2,
  CalendarCheck,
  ChevronDown,
  Landmark,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  Flag,
  IndianRupee,
  Kanban,
  KeyRound,
  LayoutDashboard,
  Receipt,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import type { NavSection } from '../../types/hrms.types';
import { canAccessNav } from '../../config/rbac.config';
import { AUX_UPDATED_EVENT } from '../../services/auxiliaryStore';
import { getAllUnifiedApprovals } from '../../services/unifiedApprovals.service';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { prefetchNavModule } from '../../utils/prefetchModules';

interface SidebarProps {
  nav: NavSection;
  setNav: (section: NavSection) => void;
  dark: boolean;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
}

interface SidebarPillar {
  id: 'command_inbox' | 'people_talent' | 'monthly_ops' | 'control_plane';
  header: string;
  items: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

const NAV_PILLARS: SidebarPillar[] = [
  {
    id: 'command_inbox',
    header: '1. Overview & Inbox',
    items: [
      { id: 'command', label: 'Command Center', icon: LayoutDashboard },
      { id: 'audit', label: 'Approvals & Audit', icon: ClipboardList },
      { id: 'support', label: 'Support & Flags', icon: Flag },
    ],
  },
  {
    id: 'people_talent',
    header: '2. Workforce & Clients',
    items: [
      { id: 'clients', label: 'Client 360°', icon: Building2 },
      { id: 'ats', label: 'ATS Tracker', icon: Kanban },
      { id: 'associates', label: 'Associate 360°', icon: Users },
      { id: 'coreTeam', label: 'Core Team', icon: UserCog },
      { id: 'advisors', label: 'Advisors', icon: Briefcase },
    ],
  },
  {
    id: 'monthly_ops',
    header: '3. Payroll & Finance',
    items: [
      { id: 'all_attendance', label: 'All-Staff Attendance', icon: CalendarCheck },
      { id: 'payroll', label: 'Payroll Engine', icon: IndianRupee },
      { id: 'reimbursements', label: 'Reimbursements', icon: Receipt },
      { id: 'fnf', label: 'F&F Settlements', icon: UserCheck },
      { id: 'billing', label: 'Client Billing', icon: FileText },
      { id: 'bank_recon', label: 'Bank Reconciliation', icon: Landmark },
    ],
  },
  {
    id: 'control_plane',
    header: '4. Governance & Admin',
    items: [
      { id: 'compliance', label: 'Compliance Hub', icon: ShieldCheck },
      { id: 'mis', label: 'MIS & Reports', icon: FileSpreadsheet },
      { id: 'users', label: 'Users & Access', icon: KeyRound },
      { id: 'integrations', label: 'Rules & Settings', icon: SlidersHorizontal },
    ],
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  nav,
  setNav,
  dark,
  menuOpen,
  setMenuOpen,
}) => {
  const {
    activeCycle,
    lastSavedAt,
    agencyProfile,
    activeUser,
    openFlagsCount,
    claims,
  } = useWorkspace();
  const [auxRev, setAuxRev] = useState(0);
  useEffect(() => {
    const sync = (): void => setAuxRev((v) => v + 1);
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(AUX_UPDATED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const { bdr, muted } = getThemeClasses(dark);
  const [logoMissing, setLogoMissing] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setLogoMissing(false);
  }, [dark]);

  useEffect(() => {
    const owner = NAV_PILLARS.find((p) => p.items.some((it) => it.id === nav));
    if (owner) {
      setCollapsed((prev) => (prev[owner.id] ? { ...prev, [owner.id]: false } : prev));
    }
  }, [nav]);

  const pendingApprovalsCount = useMemo(() => {
    void auxRev;
    return getAllUnifiedApprovals({ claims, onlyPending: true }).length;
  }, [claims, auxRev]);

  const logoSrc = dark ? '/brand/apxio-logo-dark.svg' : '/brand/apxio-logo-primary.svg';

  const renderBrandHeader = () => (
    <div className="flex items-center gap-2.5 min-w-0">
      {!logoMissing ? (
        <img
          src={logoSrc}
          alt={agencyProfile.tradeName || 'Apxio HRMS'}
          onError={() => setLogoMissing(true)}
          className="h-9 max-w-[168px] object-contain"
        />
      ) : (
        <>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-emerald-500 text-white font-extrabold text-sm shadow-lg">
            AX
          </div>
          <div className="min-w-0">
            <div className="text-base font-extrabold leading-none tracking-tight truncate">
              {agencyProfile.tradeName || 'Apxio HRMS'}
            </div>
            <div className={`text-[10px] font-semibold mt-0.5 truncate ${muted}`}>
              PeopleTech Staffing
            </div>
          </div>
        </>
      )}
    </div>
  );

  const renderNavItems = (onSelect?: () => void) => (
    <nav aria-label="Agency Modules" className="flex-1 overflow-y-auto px-3 py-3.5 space-y-3.5">
      {NAV_PILLARS.map((g) => {
        const allowedItems = g.items.filter((item) => canAccessNav(activeUser, item.id));
        if (allowedItems.length === 0) return null;
        const isCollapsed = Boolean(collapsed[g.id]);

        return (
          <div key={g.id}>
            <button
              type="button"
              aria-expanded={!isCollapsed}
              data-sound="none"
              onClick={() => setCollapsed((prev) => ({ ...prev, [g.id]: !prev[g.id] }))}
              className={`w-full flex items-center justify-between px-3 py-1 mb-0.5 text-[10px] font-extrabold uppercase tracking-wider cursor-pointer hover:text-indigo-400 transition-colors ${muted}`}
            >
              <span>{g.header}</span>
              <ChevronDown
                className={`w-3 h-3 transition-transform duration-200 ${
                  isCollapsed ? '-rotate-90' : ''
                }`}
              />
            </button>
            <div
              className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                isCollapsed ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'
              }`}
            >
              <div className="overflow-hidden space-y-0.5">
                {allowedItems.map((item) => {
                  const Icon = item.icon;
                  const active = nav === item.id;
                  const badgeVal =
                    item.id === 'audit'
                      ? pendingApprovalsCount
                      : item.id === 'support'
                      ? openFlagsCount
                      : 0;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onMouseEnter={() => prefetchNavModule(item.id)}
                      onFocus={() => prefetchNavModule(item.id)}
                      onClick={() => {
                        setNav(item.id);
                        onSelect?.();
                      }}
                      className={`group relative w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold transition-all duration-200 ease-out cursor-pointer active:scale-[0.98] ${
                        active
                          ? 'bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 text-white shadow-md shadow-indigo-500/25'
                          : dark
                          ? 'text-slate-400 hover:bg-gradient-to-r hover:from-indigo-500/15 hover:to-violet-500/10 hover:text-white hover:translate-x-1'
                          : 'text-slate-600 hover:bg-gradient-to-r hover:from-indigo-500/12 hover:to-violet-500/8 hover:text-slate-950 hover:translate-x-1'
                      }`}
                    >
                      <span
                        className={`pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 w-1 rounded-r-full transition-all duration-200 ${
                          active
                            ? 'h-5 bg-white/90 shadow-[0_0_8px_rgba(255,255,255,0.85)]'
                            : 'h-0 group-hover:h-4 bg-gradient-to-b from-indigo-400 to-fuchsia-400 shadow-[0_0_8px_rgba(129,140,248,0.7)]'
                        }`}
                      />
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                            active
                              ? 'scale-105'
                              : 'group-hover:scale-110 group-hover:-rotate-6 group-hover:text-indigo-400'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {badgeVal > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-extrabold ${
                            active
                              ? 'bg-white/20 text-white'
                              : item.id === 'audit'
                              ? dark
                                ? 'bg-indigo-500/20 text-indigo-300'
                                : 'bg-indigo-100 text-indigo-700'
                              : dark
                              ? 'bg-amber-500/20 text-amber-400'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {badgeVal > 99 ? '99+' : badgeVal}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
    </nav>
  );

  return (
    <>
      <aside
        className={`hidden lg:flex lg:flex-col w-60 shrink-0 border-r ${
          dark ? 'bg-[#0B1120] border-slate-800/90' : 'bg-white border-slate-200'
        }`}
      >
        <div className={`flex h-16 items-center px-4 border-b ${bdr}`}>
          {renderBrandHeader()}
        </div>

        {renderNavItems()}

        <div className={`p-3 border-t ${bdr}`}>
          <div
            className={`rounded-xl border px-3 py-2 text-[10px] space-y-0.5 ${bdr} ${
              dark ? 'bg-slate-900/70' : 'bg-slate-50'
            }`}
          >
            <div className="font-bold truncate text-indigo-400" title={agencyProfile.legalName}>
              {agencyProfile.legalName}
            </div>
            <div className="flex items-center justify-between pt-0.5">
              <span className={muted}>Role</span>
              <span className="font-bold text-amber-500 truncate max-w-[120px]">{activeUser.role}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className={muted}>Cycle</span>
              <span className="font-mono font-bold text-cyan-500">{activeCycle}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className={muted}>Auto-Save</span>
              <span className="font-mono text-emerald-500">{lastSavedAt}</span>
            </div>
          </div>
        </div>
      </aside>

      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMenuOpen(false)} />
          <aside
            className={`relative z-10 flex flex-col w-64 h-full border-r ${
              dark ? 'bg-[#0B1120] border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className={`flex h-16 items-center justify-between px-4 border-b ${bdr}`}>
              {renderBrandHeader()}
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMenuOpen(false)}
                className="p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNavItems(() => setMenuOpen(false))}
          </aside>
        </div>
      )}
    </>
  );
};
