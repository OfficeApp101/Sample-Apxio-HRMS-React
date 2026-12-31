import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Search,
  Shield,
  Users,
} from 'lucide-react';
import type { UserAccount, UserRole } from '../../types/hrms.types';
import { getEffectivePermissions } from '../../config/rbac.config';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';

interface UserSwitcherProps {
  dark: boolean;
  /** Optional shortcut to jump straight to Users & Access management */
  onManageUsers?: () => void;
}

const ROLE_STYLES: Record<
  UserRole,
  { avatar: string; badge: string; short: string }
> = {
  'Super Admin': {
    avatar: 'from-indigo-500 to-violet-600',
    badge: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
    short: 'Admin',
  },
  'HR Head': {
    avatar: 'from-rose-500 to-pink-600',
    badge: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
    short: 'HR Head',
  },
  'Finance Checker': {
    avatar: 'from-emerald-500 to-teal-600',
    badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    short: 'Finance',
  },
  'Payroll Maker': {
    avatar: 'from-cyan-500 to-blue-600',
    badge: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
    short: 'Payroll',
  },
  'Compliance Officer': {
    avatar: 'from-amber-500 to-orange-600',
    badge: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    short: 'Compliance',
  },
  'HR Ops': {
    avatar: 'from-violet-500 to-purple-600',
    badge: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    short: 'HR Ops',
  },
  'Recruitment Lead': {
    avatar: 'from-fuchsia-500 to-pink-600',
    badge: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30',
    short: 'Lead',
  },
  Recruiter: {
    avatar: 'from-teal-500 to-emerald-600',
    badge: 'bg-teal-500/15 text-teal-400 border-teal-500/30',
    short: 'Recruiter',
  },
};

const getInitials = (name: string): string => {
  const parts = (name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const formatScopeLabel = (u: UserAccount): string => {
  if (u.dataScope === 'all') return 'All Clients';
  if (u.dataScope === 'own') return 'Own Scope';
  return u.assignedClientIds.length > 0
    ? `${u.assignedClientIds.length} Client${u.assignedClientIds.length === 1 ? '' : 's'}`
    : 'All Clients';
};

/**
 * Executive, portalized Multi-User & Role Switcher dropdown.
 * Replaces generic native `<select>` elements in TopHeader with avatars,
 * role badges, data-scope chips, margin visibility tags, and live search.
 */
const IS_DEMO_SWITCHER_ENABLED =
  import.meta.env.VITE_DEMO_MODE === 'true' || import.meta.env.DEV;

export const UserSwitcher: React.FC<UserSwitcherProps> = ({
  dark,
  onManageUsers,
}) => {
  const { users, activeUser, setActiveUserId, effectivePermissions } = useWorkspace();
  const { bdr, muted, inp } = getThemeClasses(dark);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 64, left: 16 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const activeUsers = useMemo(
    () => users.filter((u) => u.status === 'Active'),
    [users]
  );
  const inactiveCount = users.length - activeUsers.length;

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return activeUsers;
    return activeUsers.filter((u) =>
      `${u.fullName} ${u.role} ${u.email} ${formatScopeLabel(u)}`.toLowerCase().includes(q)
    );
  }, [activeUsers, query]);

  const updatePosition = (): void => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const panelWidth = Math.min(348, window.innerWidth - 24);
    const left = Math.max(
      12,
      Math.min(window.innerWidth - panelWidth - 12, rect.right - panelWidth)
    );
    const top = Math.min(window.innerHeight - 400, rect.bottom + 8);
    setCoords({ top: Math.max(12, top), left });
  };

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    updatePosition();
    const focusTimer = window.setTimeout(() => searchRef.current?.focus(), 40);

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
      window.clearTimeout(focusTimer);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const curStyle = ROLE_STYLES[activeUser.role] ?? ROLE_STYLES['Super Admin'];

  const activeCaps: [string, boolean][] = [
    ['Payroll', effectivePermissions.canRunPayroll],
    ['Lock', effectivePermissions.canLockPayroll],
    ['Billing', effectivePermissions.canManageBilling],
    ['Compliance', effectivePermissions.canManageCompliance],
    ['ATS', effectivePermissions.canAccessAts],
    ['Margins', effectivePermissions.viewCommercialMargins],
    ['Core Approval', effectivePermissions.canApproveCoreTeam],
    ['Users', effectivePermissions.canManageUsers],
  ];

  const popover = open
    ? createPortal(
        <div
          ref={panelRef}
          role="listbox"
          aria-label="Switch Active User"
          style={{ top: coords.top, left: coords.left, width: Math.min(348, window.innerWidth - 24) }}
          className={`fixed z-[130] rounded-2xl border shadow-2xl overflow-hidden ${
            dark
              ? 'bg-[#0F172A]/95 border-slate-700/80 text-slate-100 backdrop-blur-xl'
              : 'bg-white/95 border-slate-200 text-slate-900 backdrop-blur-xl'
          }`}
        >
          {/* Header */}
          <div className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 ${bdr}`}>
            <div className="flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-indigo-400" />
              <span className="text-xs font-extrabold">Switch Workspace User</span>
            </div>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-mono font-bold ${dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
              {activeUsers.length} Active
            </span>
          </div>

          {/* Search Filter */}
          {activeUsers.length >= 4 && (
            <div className={`p-2.5 border-b ${bdr}`}>
              <div className="relative">
                <Search className={`w-3.5 h-3.5 absolute left-2.5 top-2 ${muted}`} />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search user, role, or email..."
                  className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-[11px] outline-none ${inp}`}
                />
              </div>
            </div>
          )}

          {/* User Cards */}
          <div className="max-h-72 overflow-y-auto p-1.5 space-y-1">
            {filteredUsers.length === 0 ? (
              <div className={`py-6 text-center text-xs ${muted}`}>
                No active users match &quot;{query}&quot;.
              </div>
            ) : (
              filteredUsers.map((u) => {
                const st = ROLE_STYLES[u.role] ?? ROLE_STYLES['HR Ops'];
                const isSelected = u.id === activeUser.id;
                const perms = getEffectivePermissions(u);
                return (
                  <button
                    key={u.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setActiveUserId(u.id);
                      setOpen(false);
                    }}
                    className={`w-full text-left rounded-xl p-2.5 flex items-start gap-2.5 transition cursor-pointer border ${
                      isSelected
                        ? dark
                          ? 'bg-indigo-500/15 border-indigo-500/50'
                          : 'bg-indigo-50 border-indigo-300'
                        : dark
                        ? 'border-transparent hover:bg-slate-800/70'
                        : 'border-transparent hover:bg-slate-100'
                    }`}
                  >
                    <div className="relative shrink-0 mt-0.5">
                      <div
                        className={`w-8 h-8 rounded-xl bg-gradient-to-br ${st.avatar} flex items-center justify-center text-[11px] font-black text-white shadow-sm`}
                      >
                        {getInitials(u.fullName)}
                      </div>
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 bg-emerald-400 ${
                          dark ? 'border-[#0F172A]' : 'border-white'
                        }`}
                      />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold truncate">{u.fullName}</span>
                        {isSelected && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400 shrink-0">
                            <Check className="w-2.5 h-2.5" /> Active
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        <span className={`rounded-md border px-1.5 py-0.5 text-[9px] font-bold ${st.badge}`}>
                          {u.role}
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[9px] font-semibold ${
                            dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-200/80 text-slate-700'
                          }`}
                        >
                          {formatScopeLabel(u)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[9px] font-semibold ${
                            perms.viewCommercialMargins
                              ? 'bg-emerald-500/10 text-emerald-400'
                              : 'bg-rose-500/10 text-rose-400'
                          }`}
                        >
                          {perms.viewCommercialMargins ? (
                            <>
                              <Eye className="w-2.5 h-2.5" /> Margins
                            </>
                          ) : (
                            <>
                              <EyeOff className="w-2.5 h-2.5" /> Masked
                            </>
                          )}
                        </span>
                      </div>

                      {u.email && (
                        <div className={`text-[10px] font-mono truncate ${muted}`}>{u.email}</div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Active Role Permissions Snapshot Footer */}
          <div className={`px-3 py-2.5 border-t space-y-2 ${bdr} ${dark ? 'bg-slate-950/60' : 'bg-slate-50'}`}>
            <div className="flex flex-wrap items-center gap-1">
              <Shield className="w-3 h-3 text-indigo-400 mr-0.5" />
              {activeCaps.map(([label, enabled]) => (
                <span
                  key={label}
                  className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                    enabled
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : dark
                      ? 'bg-slate-800/80 text-slate-500 line-through'
                      : 'bg-slate-200/70 text-slate-400 line-through'
                  }`}
                >
                  {label}
                </span>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className={muted}>
                {inactiveCount > 0
                  ? `${inactiveCount} suspended/archived hidden`
                  : 'RBAC simulation active'}
              </span>
              {onManageUsers && effectivePermissions.canManageUsers && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onManageUsers();
                  }}
                  className="inline-flex items-center gap-1 font-bold text-indigo-400 hover:text-indigo-300 cursor-pointer"
                >
                  Manage Team <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  if (!IS_DEMO_SWITCHER_ENABLED) {
    return (
      <div
        className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs ${bdr} ${
          dark ? 'bg-slate-900/70' : 'bg-slate-50'
        }`}
        title={`${activeUser.fullName} (${activeUser.role})`}
      >
        <span className="font-bold truncate max-w-[120px]">{activeUser.fullName}</span>
        <span className={`font-mono text-[10px] ${muted}`}>{activeUser.role}</span>
      </div>
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Switch active user (current: ${activeUser.fullName}, ${activeUser.role})`}
        className={`inline-flex items-center gap-2 rounded-xl border pl-1.5 pr-2.5 py-1 transition cursor-pointer ${bdr} ${
          open
            ? 'ring-2 ring-indigo-500/40 border-indigo-500/60'
            : dark
            ? 'bg-slate-900/70 hover:bg-slate-800/80'
            : 'bg-white hover:bg-slate-50 shadow-sm'
        }`}
      >
        <div className="relative shrink-0">
          <div
            className={`w-7 h-7 rounded-lg bg-gradient-to-br ${curStyle.avatar} flex items-center justify-center text-[10px] font-black text-white shadow-sm`}
          >
            {getInitials(activeUser.fullName)}
          </div>
          <span
            className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border bg-emerald-400 ${
              dark ? 'border-slate-900' : 'border-white'
            }`}
          />
        </div>
        <div className="hidden sm:flex flex-col items-start leading-tight max-w-[140px]">
          <span className="text-[11px] font-extrabold truncate max-w-full">
            {activeUser.fullName}
          </span>
          <span className={`text-[9px] font-bold truncate ${muted}`}>
            {curStyle.short} • {formatScopeLabel(activeUser)}
          </span>
        </div>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${open ? 'rotate-180 text-indigo-400' : muted}`}
        />
      </button>
      {popover}
    </>
  );
};