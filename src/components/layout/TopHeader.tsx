import React, { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Calculator,
  Database,
  Keyboard,
  Menu,
  Monitor,
  Moon,
  Rows3,
  Smartphone,
  Search,
  SlidersHorizontal,
  Sun,
  UserCircle2,
  UserCog,
  Award,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getUiSoundLevel, setUiSoundLevel, type SoundLevel } from '../../plugins/UiSoundPlugin';
import type { NavSection, PortalMode } from '../../types/hrms.types';
import type { DeviceTier, ViewportPreference } from '../../hooks/useViewportMode';
import type { TableDensity } from '../../hooks/useTableDensity';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { CyclePicker } from '../ui/CyclePicker';
import { UserSwitcher } from '../ui/UserSwitcher';
import { DeadlineNotificationBar } from './DeadlineNotificationBar';
interface TopHeaderProps {
  dark: boolean;
  setDark: React.Dispatch<React.SetStateAction<boolean>>;
  portal: PortalMode;
  setPortal: (portal: PortalMode) => void;
  onOpenMenu: () => void;
  onOpenBackup: () => void;
  onOpenSearch: () => void;
  onOpenCalculator?: () => void;
  onNavigate?: (section: NavSection) => void;
  viewportPref?: ViewportPreference;
  deviceTier?: DeviceTier;
  onCycleViewport?: () => void;
  tableDensity?: TableDensity;
  onToggleDensity?: () => void;
  onOpenShortcuts?: () => void;
}
const PORTALS: {
  id: PortalMode;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'agency', label: 'Agency Ops', shortLabel: 'Agency', icon: Briefcase },
  { id: 'client', label: 'Client Portal', shortLabel: 'Client', icon: Building2 },
  { id: 'associate', label: 'Associate ESS', shortLabel: 'ESS', icon: UserCircle2 },
  { id: 'coreTeam', label: 'Core Team ESS', shortLabel: 'Core', icon: UserCog },
  { id: 'advisor', label: 'Advisor Portal', shortLabel: 'Advisor', icon: Award },
];
export const TopHeader: React.FC<TopHeaderProps> = ({
  dark,
  setDark,
  portal,
  setPortal,
  onOpenMenu,
  onOpenBackup,
  onOpenSearch,
  onOpenCalculator,
  onNavigate,
  viewportPref = 'auto',
  deviceTier = 'desktop',
  onCycleViewport,
  tableDensity = 'comfortable',
  onToggleDensity,
  onOpenShortcuts,
}) => {
  const { activeUser, lastSavedAt } = useWorkspace();
  const isSuperAdmin = activeUser.role === 'Super Admin';
  const { bdr, muted } = getThemeClasses(dark);
  const [soundLevel, setSoundState] = useState<SoundLevel>(() => getUiSoundLevel());
  const [utilOpen, setUtilOpen] = useState(false);
  const utilRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const onSync = (e: Event): void => {
      const detail = (e as CustomEvent<SoundLevel>).detail;
      if (detail) setSoundState(detail);
    };
    window.addEventListener('apxio:sound-level', onSync);
    return () => window.removeEventListener('apxio:sound-level', onSync);
  }, []);
  useEffect(() => {
    if (!utilOpen) return;
    const onDown = (e: MouseEvent): void => {
      if (utilRef.current && !utilRef.current.contains(e.target as Node)) {
        setUtilOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setUtilOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [utilOpen]);
  const cycleSound = (): void => {
    const next: SoundLevel =
      soundLevel === 'med' ? 'loud' : soundLevel === 'loud' ? 'off' : 'med';
    setUiSoundLevel(next);
    setSoundState(next);
  };
  return (
    <header
      className={`sticky top-0 z-30 flex flex-wrap sm:flex-nowrap min-h-14 sm:h-16 items-center justify-between gap-2 px-3 py-2 sm:py-0 sm:px-5 border-b backdrop-blur-xl ${
        dark ? 'bg-[#070B14]/95 border-slate-800/90' : 'bg-[#E2E9F2]/95 border-[#BDC9D9] shadow-sm'
      }`}
    >
      {/* Left: Mobile Menu + Portal Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {portal === 'agency' && (
          <button
            type="button"
            onClick={onOpenMenu}
            className={`lg:hidden rounded-lg border p-2 cursor-pointer shrink-0 ${bdr}`}
            aria-label="Open menu"
          >
            <Menu className="w-4 h-4" />
          </button>
        )}
        <select
          aria-label="Switch Portal"
          value={portal}
          onChange={(e) => setPortal(e.target.value as PortalMode)}
          className={`xl:hidden rounded-xl border px-3 py-1.5 text-xs font-bold shrink-0 ${bdr} ${
            dark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'
          }`}
        >
          {PORTALS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <div
          className={`hidden xl:inline-flex items-center rounded-xl border p-0.5 sm:p-1 shrink-0 ${
            dark ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-100/80 border-slate-200'
          }`}
        >
          {PORTALS.map((p) => {
            const Icon = p.icon;
            const active = portal === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPortal(p.id)}
                className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-lg px-2 sm:px-2.5 py-1.5 text-[11px] font-bold transition whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm'
                    : `${muted} hover:text-indigo-400`
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{p.label}</span>
                <span className="sm:hidden">{p.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>
      {/* Right: Search + Calc + Active User + CyclePicker + Compact Utility Menu */}
      <div className="flex items-center justify-between sm:justify-end gap-1.5 sm:gap-2 w-full sm:w-auto min-w-0">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          {portal === 'agency' && (
            <button
              type="button"
              onClick={onOpenSearch}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs transition cursor-pointer shrink-0 ${bdr} ${
                dark ? 'bg-slate-900/60 hover:bg-slate-800/80 text-slate-400' : 'bg-slate-50 hover:bg-slate-100 text-slate-600'
              }`}
              title="Global Quick Search (Ctrl + K)"
              aria-label="Global Quick Search"
            >
              <Search className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <kbd className={`hidden 2xl:inline-block rounded border px-1 font-mono text-[10px] ${bdr}`}>
                Ctrl K
              </kbd>
            </button>
          )}
          {portal === 'agency' && onOpenCalculator && (
            <button
              type="button"
              onClick={onOpenCalculator}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer shrink-0 ${bdr} ${
                dark ? 'bg-slate-900/60 hover:bg-slate-800/80 text-cyan-300' : 'bg-slate-50 hover:bg-slate-100 text-indigo-600'
              }`}
              title="Quick 2026 Salary Calculator (CTC ↔ Gross ↔ Net)"
              aria-label="Open Quick Salary Calculator"
            >
              <Calculator className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden 2xl:inline">Calc</span>
            </button>
          )}
          {portal === 'agency' && (
            <div className="hidden md:flex items-center">
              <UserSwitcher dark={dark} onManageUsers={() => onNavigate?.('users')} />
            </div>
          )}
          <DeadlineNotificationBar dark={dark} portal={portal} onNavigate={onNavigate} />
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            className={`inline-flex items-center justify-center rounded-xl border p-1.5 transition cursor-pointer shrink-0 ${bdr} ${
              dark ? 'bg-slate-900/60 hover:bg-slate-800/80 text-amber-400' : 'bg-slate-50 hover:bg-slate-100 text-indigo-600'
            }`}
            title={dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label={dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          <CyclePicker dark={dark} />
        </div>
        {/* Compact Utility Menu (Settings/Backup, Sound, Theme) */}
        <div ref={utilRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setUtilOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${bdr} ${
              utilOpen
                ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-300'
                : dark
                ? 'bg-slate-900/60 hover:bg-slate-800/80'
                : 'bg-slate-50 hover:bg-slate-100'
            }`}
            title="Workspace Controls (Theme, UI Sound & Backup Settings)"
            aria-label="Workspace Controls"
            aria-expanded={utilOpen}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <span className="hidden 2xl:inline">Controls</span>
          </button>
          {utilOpen && (
            <div
              className={`absolute right-0 mt-2 w-60 rounded-2xl border p-2 shadow-2xl space-y-1 text-xs z-50 ${
                dark
                  ? 'bg-[#0F172A] border-slate-700/90 text-slate-100'
                  : 'bg-white border-slate-200 text-slate-900'
              }`}
            >
              <button
                type="button"
                onClick={() => setDark((d) => !d)}
                className={`w-full flex items-center justify-between rounded-xl px-3 py-2 font-semibold transition cursor-pointer ${
                  dark ? 'hover:bg-slate-800/80' : 'hover:bg-slate-100'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  {dark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-500" />}
                  <span>Appearance</span>
                </span>
                <span className={`font-mono text-[10px] font-bold ${muted}`}>
                  {dark ? 'Dark' : 'Light'}
                </span>
              </button>
              {onCycleViewport && (
                <button
                  type="button"
                  onClick={onCycleViewport}
                  className={`w-full flex items-center justify-between rounded-xl px-3 py-2 font-semibold transition cursor-pointer ${
                    dark ? 'hover:bg-slate-800/80' : 'hover:bg-slate-100'
                  }`}
                  title={`Auto-aligned to ${deviceTier} screen — click to switch Auto / Desktop / Compact`}
                >
                  <span className="inline-flex items-center gap-2">
                    {viewportPref === 'compact' ? (
                      <Smartphone className="w-4 h-4 text-cyan-400" />
                    ) : (
                      <Monitor className="w-4 h-4 text-indigo-400" />
                    )}
                    <span>Device View</span>
                  </span>
                  <span className={`font-mono text-[10px] font-bold uppercase ${muted}`}>
                    {viewportPref === 'auto' ? `Auto (${deviceTier})` : viewportPref}
                  </span>
                </button>
              )}
              {onToggleDensity && (
                <button
                  type="button"
                  onClick={onToggleDensity}
                  className={`w-full flex items-center justify-between rounded-xl px-3 py-2 font-semibold transition cursor-pointer ${
                    dark ? 'hover:bg-slate-800/80' : 'hover:bg-slate-100'
                  }`}
                  title="Switch Compact (40px) / Comfortable (52px) table rows • Alt+D"
                >
                  <span className="inline-flex items-center gap-2">
                    <Rows3 className="w-4 h-4 text-emerald-400" />
                    <span>Table Density</span>
                  </span>
                  <span className={`font-mono text-[10px] font-bold uppercase ${muted}`}>
                    {tableDensity}
                  </span>
                </button>
              )}
              {onOpenShortcuts && (
                <button
                  type="button"
                  onClick={() => {
                    setUtilOpen(false);
                    onOpenShortcuts();
                  }}
                  className={`w-full flex items-center justify-between rounded-xl px-3 py-2 font-semibold transition cursor-pointer ${
                    dark ? 'hover:bg-slate-800/80' : 'hover:bg-slate-100'
                  }`}
                  title="View Keyboard Shortcuts & Quick Jump • Shift+?"
                >
                  <span className="inline-flex items-center gap-2">
                    <Keyboard className="w-4 h-4 text-violet-400" />
                    <span>Shortcuts &amp; Jump</span>
                  </span>
                  <span className={`font-mono text-[10px] font-bold ${muted}`}>Shift+?</span>
                </button>
              )}
              <button
                type="button"
                onClick={cycleSound}
                className={`w-full flex items-center justify-between rounded-xl px-3 py-2 font-semibold transition cursor-pointer ${
                  dark ? 'hover:bg-slate-800/80' : 'hover:bg-slate-100'
                }`}
                title="Click to cycle • Alt+M to mute"
              >
                <span className="inline-flex items-center gap-2">
                  {soundLevel === 'off' ? (
                    <VolumeX className="w-4 h-4 text-slate-400" />
                  ) : soundLevel === 'med' ? (
                    <Volume1 className="w-4 h-4 text-cyan-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-indigo-400" />
                  )}
                  <span>UI Sound</span>
                </span>
                <span className={`font-mono text-[10px] font-bold uppercase ${muted}`}>
                  {soundLevel}
                </span>
              </button>
              {portal === 'agency' && isSuperAdmin && (
                <>
                  <div className={`my-1 border-t ${bdr}`} />
                  <button
                    type="button"
                    onClick={() => {
                      setUtilOpen(false);
                      onOpenBackup();
                    }}
                    className={`w-full flex items-center justify-between rounded-xl px-3 py-2 font-semibold transition cursor-pointer ${
                      dark ? 'hover:bg-slate-800/80' : 'hover:bg-slate-100'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Database className="w-4 h-4 text-emerald-500" />
                      <span>Settings &amp; Backup</span>
                    </span>
                    <span className={`font-mono text-[9px] ${muted}`}>Admin</span>
                  </button>
                  <div className={`px-3 py-1 text-[10px] ${muted}`}>
                    Auto-saved: {lastSavedAt}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};