import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CreditCard,
  Flag,
  LayoutDashboard,
  Menu,
  Users,
  Wallet,
} from 'lucide-react';
import type { NavSection, PortalMode } from './types/hrms.types';
import { setDeepLinkSubTab } from './utils/deepLinkNav';
import { canAccessNav, isAccessExpired } from './config/rbac.config';
import { useWorkspace } from './store/WorkspaceContext';
import { Sidebar } from './components/layout/Sidebar';
import { TopHeader } from './components/layout/TopHeader';
import { MobileBottomNav, type MobileNavItem } from './components/layout/MobileBottomNav';
import { ToastStack } from './components/ui/ToastStack';
import { ErrorBoundary } from './components/shared/ErrorBoundary';
import { ScrollEdgeControl } from './components/ui/ScrollEdgeControl';
import { SearchableSelect } from './components/ui/SearchableSelect';
import { useViewportMode } from './hooks/useViewportMode';
import { useTableDensity } from './hooks/useTableDensity';
import { KeyboardShortcutsModal } from './components/shared/KeyboardShortcutsModal';
import './styles/apxio-theme-sync.css';
// Route-level & modal-level code-splitting (Vite chunks each heavy module on demand)
const CommandCenterView = lazy(() =>
  import('./modules/command/CommandCenterView').then((m) => ({ default: m.CommandCenterView }))
);
const Client360View = lazy(() =>
  import('./modules/clients/Client360View').then((m) => ({ default: m.Client360View }))
);
const Associate360View = lazy(() =>
  import('./modules/associates/Associate360View').then((m) => ({ default: m.Associate360View }))
);
const PayrollEngineView = lazy(() =>
  import('./modules/payroll/PayrollEngineView').then((m) => ({ default: m.PayrollEngineView }))
);
const AllStaffAttendanceView = lazy(() =>
  import('./modules/payroll/AllStaffAttendanceView').then((m) => ({ default: m.AllStaffAttendanceView }))
);
const BankReconciliationView = lazy(() =>
  import('./modules/payroll/BankReconciliationView').then((m) => ({ default: m.BankReconciliationView }))
);
const ReimbursementsView = lazy(() =>
  import('./modules/reimbursements/ReimbursementsView').then((m) => ({ default: m.ReimbursementsView }))
);
const FnfSettlementView = lazy(() =>
  import('./modules/fnf/FnfSettlementView').then((m) => ({ default: m.FnfSettlementView }))
);
const ComplianceHubView = lazy(() =>
  import('./modules/compliance/ComplianceHubView').then((m) => ({ default: m.ComplianceHubView }))
);
const ClientBillingView = lazy(() =>
  import('./modules/billing/ClientBillingView').then((m) => ({ default: m.ClientBillingView }))
);
const AtsTrackerView = lazy(() =>
  import('./modules/ats/AtsTrackerView').then((m) => ({ default: m.AtsTrackerView }))
);
const AuditApprovalsView = lazy(() =>
  import('./modules/audit/AuditApprovalsView').then((m) => ({ default: m.AuditApprovalsView }))
);
const UsersAccessView = lazy(() =>
  import('./modules/users/UsersAccessView').then((m) => ({ default: m.UsersAccessView }))
);
const SupportCenterView = lazy(() =>
  import('./modules/support/SupportCenterView').then((m) => ({ default: m.SupportCenterView }))
);
const MisReportsHubView = lazy(() =>
  import('./modules/mis/MisReportsHubView').then((m) => ({ default: m.MisReportsHubView }))
);
const ApiAutomationHubView = lazy(() =>
  import('./modules/integrations/ApiAutomationHubView').then((m) => ({ default: m.ApiAutomationHubView }))
);
const ClientPortalView = lazy(() =>
  import('./modules/portals/ClientPortalView').then((m) => ({ default: m.ClientPortalView }))
);
const CoreTeamView = lazy(() =>
  import('./modules/coreTeam/CoreTeamView').then((m) => ({ default: m.CoreTeamView }))
);
const AdvisorsView = lazy(() =>
  import('./modules/advisors/AdvisorsView').then((m) => ({ default: m.AdvisorsView }))
);
const UnifiedWorkforceEssView = lazy(() =>
  import('./modules/portals/UnifiedWorkforceEssView').then((m) => ({
    default: m.UnifiedWorkforceEssView,
  }))
);
const BackupRestoreModal = lazy(() =>
  import('./modules/backup/BackupRestoreModal').then((m) => ({ default: m.BackupRestoreModal }))
);
const GlobalSearchModal = lazy(() =>
  import('./components/ui/GlobalSearchModal').then((m) => ({ default: m.GlobalSearchModal }))
);
const QuickSalaryCalculatorModal = lazy(() =>
  import('./components/ui/QuickSalaryCalculatorModal').then((m) => ({
    default: m.QuickSalaryCalculatorModal,
  }))
);
const getDefaultNavForRole = (role: string): NavSection => {
  if (role === 'Finance Checker') return 'billing';
  if (role === 'Compliance Officer') return 'compliance';
  if (role === 'Recruiter' || role === 'Recruitment Lead') return 'ats';
  if (role === 'Payroll Maker') return 'payroll';
  return 'command';
};
export default function App(): React.ReactElement {
  const { activeUser, users, setActiveUserId, clients, openFlagsCount } = useWorkspace();
  const viewport = useViewportMode();
  const { density: tableDensity, toggleDensity } = useTableDensity();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [dark, setDark] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('apxio_theme_v1');
      if (saved === 'light') return false;
      if (saved === 'dark') return true;
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
        return false;
      }
    } catch {
      // Fallback to dark theme
    }
    return true;
  });
  const [portal, setPortal] = useState<PortalMode>('agency');
  const [menuOpen, setMenuOpen] = useState(false);
  const [nav, setNav] = useState<NavSection>('command');
  const [backupOpen, setBackupOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [previewClientId, setPreviewClientId] = useState<string>('');
  const effectiveClientId = useMemo(
    () => (clients.some((c) => c.id === previewClientId) ? previewClientId : clients[0]?.id ?? ''),
    [clients, previewClientId]
  );
  // Sync .light-theme, data-theme, colorScheme & localStorage so pre-paint script and portals match
  useEffect(() => {
    const root = document.documentElement;
    const mode = dark ? 'dark' : 'light';
    root.classList.toggle('light-theme', !dark);
    root.setAttribute('data-theme', mode);
    root.style.colorScheme = mode;
    try {
      window.localStorage.setItem('apxio_theme_v1', mode);
    } catch {
      // Ignore storage quota / private mode errors
    }
  }, [dark]);
  // Land on the switched user's primary workspace (respecting RBAC)
  useEffect(() => {
    const preferred = getDefaultNavForRole(activeUser.role);
    setNav(canAccessNav(activeUser, preferred) ? preferred : 'command');
    if (activeUser.role !== 'Super Admin') {
      setBackupOpen(false);
    }
  }, [activeUser]);
  // Close Agency Global Search if switching to Client or Associate portal (zero cross-tenant leak)
  useEffect(() => {
    if (portal !== 'agency') setSearchOpen(false);
  }, [portal]);
  // Global Keyboard Shortcuts: Ctrl+K (Search), Alt+T (Theme), Alt+D (Density), Shift+? (Shortcuts)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (portal !== 'agency') return;
        e.preventDefault();
        setSearchOpen((v) => !v);
        return;
      }
      if (isTyping) return;
      if (e.altKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        setDark((d) => !d);
      } else if (e.altKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        toggleDensity();
      } else if (e.shiftKey && e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [portal]);
  // Thumb-friendly bottom bar for Agency Ops on mobile (< lg)
  const agencyMobileNavItems = useMemo<MobileNavItem[]>(() => {
    const items: MobileNavItem[] = [];
    const pushIf = (section: NavSection, label: string, icon: React.ReactNode, badge?: number) => {
      if (canAccessNav(activeUser, section)) {
        items.push({
          id: section,
          label,
          icon,
          active: nav === section,
          badge,
          onClick: () => {
            setNav(section);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          },
        });
      }
    };
    pushIf('command', 'Home', <LayoutDashboard className="w-4 h-4" />);
    if (activeUser.role === 'Recruiter' || activeUser.role === 'Recruitment Lead') {
      pushIf('ats', 'ATS', <Briefcase className="w-4 h-4" />);
    } else {
      pushIf('associates', 'Staff', <Users className="w-4 h-4" />);
    }
    if (activeUser.role === 'Finance Checker') {
      pushIf('billing', 'Billing', <CreditCard className="w-4 h-4" />);
    } else if (canAccessNav(activeUser, 'payroll')) {
      pushIf('payroll', 'Payroll', <Wallet className="w-4 h-4" />);
    }
    pushIf('support', 'Flags', <Flag className="w-4 h-4" />, openFlagsCount);
    // Keep max 4 quick tabs + Menu button (5 total)
    const trimmed = items.slice(0, 4);
    trimmed.push({
      id: 'menu',
      label: 'Menu',
      icon: <Menu className="w-4 h-4" />,
      active: menuOpen,
      onClick: () => setMenuOpen(true),
    });
    return trimmed;
  }, [activeUser, nav, openFlagsCount, menuOpen]);
  return (
    <div
      data-theme={dark ? 'dark' : 'light'}
      data-device={viewport.deviceTier}
      data-density={tableDensity}
      data-view-mode={viewport.preference === 'auto' ? viewport.effectiveLayout : viewport.preference}
      className={`min-h-[100dvh] flex overflow-x-clip ${
        dark ? 'bg-[#0B1120] text-slate-100' : 'bg-[#F8FAFC] text-slate-900'
      }`}
    >
      <a href="#apx-main-content" className="apx-skip-link">
        Skip to main content
      </a>
      {portal === 'agency' && (
        <Sidebar
          nav={nav}
          setNav={setNav}
          dark={dark}
          menuOpen={menuOpen}
          setMenuOpen={setMenuOpen}
        />
      )}
      <div className="flex-1 flex flex-col min-w-0">
        <TopHeader
          dark={dark}
          setDark={setDark}
          portal={portal}
          setPortal={setPortal}
          viewportPref={viewport.preference}
          deviceTier={viewport.deviceTier}
          onCycleViewport={viewport.cyclePreference}
          tableDensity={tableDensity}
          onToggleDensity={toggleDensity}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onOpenMenu={() => setMenuOpen(true)}
          onOpenBackup={() => { if (activeUser.role === 'Super Admin') setBackupOpen(true); }}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenCalculator={() => setCalcOpen(true)}
          onNavigate={(section) => {
            if (!canAccessNav(activeUser, section)) return;
            setPortal('agency');
            setNav(section);
          }}
        />
        <main id="apx-main-content" className="apx-main-container flex-1 px-3 py-4 sm:p-5 lg:p-6 pb-24 lg:pb-6 space-y-5 sm:space-y-6">
          <ErrorBoundary key={`${portal}-${nav}`} dark={dark} moduleName={portal === 'agency' ? nav : `${portal} portal`}>
          <Suspense fallback={null}>
          {isAccessExpired(activeUser) ? (
            <div className={`max-w-lg mx-auto my-12 rounded-2xl border border-rose-500/45 bg-rose-500/10 p-6 text-center space-y-3 text-xs`}>
              <div className="text-base font-extrabold text-rose-400">
                Time-Boxed Access Grant Expired
              </div>
              <p className="text-slate-300">
                Access for <strong>{activeUser.fullName}</strong> ({activeUser.role}) expired on{' '}
                <span className="font-mono font-bold">{activeUser.accessExpiresAt?.slice(0, 10)}</span>.
                Contact your Super Admin to extend your audit/review grant.
              </p>
              {users.some((u) => u.role === 'Super Admin' && u.status === 'Active') && (
                <button
                  type="button"
                  onClick={() => {
                    const sa = users.find((u) => u.role === 'Super Admin' && u.status === 'Active');
                    if (sa) setActiveUserId(sa.id);
                  }}
                  className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
                >
                  Return to Super Admin Session
                </button>
              )}
            </div>
          ) : (
          <>
          {portal === 'agency' && (
            <>
              {nav === 'command' && (
                <CommandCenterView
                  dark={dark}
                  onNavigate={(section, subTab) => {
                    if (!canAccessNav(activeUser, section)) return;
                    setDeepLinkSubTab(section, subTab);
                    setNav(section);
                  }}
                />
              )}
              {nav === 'mis' && (
                <MisReportsHubView
                  dark={dark}
                  onNavigate={(section, subTab) => {
                    if (!canAccessNav(activeUser, section)) return;
                    setDeepLinkSubTab(section, subTab);
                    setNav(section);
                  }}
                />
              )}
              {nav === 'clients' && <Client360View dark={dark} />}
              {nav === 'associates' && <Associate360View dark={dark} />}
              {nav === 'coreTeam' && <CoreTeamView dark={dark} />}
              {nav === 'advisors' && <AdvisorsView dark={dark} />}
              {nav === 'all_attendance' && <AllStaffAttendanceView dark={dark} />}
              {nav === 'payroll' && <PayrollEngineView dark={dark} />}
              {nav === 'bank_recon' && <BankReconciliationView dark={dark} />}
              {nav === 'reimbursements' && <ReimbursementsView dark={dark} />}
              {nav === 'fnf' && <FnfSettlementView dark={dark} />}
              {nav === 'compliance' && <ComplianceHubView dark={dark} />}
              {nav === 'billing' && <ClientBillingView dark={dark} />}
              {nav === 'ats' && <AtsTrackerView dark={dark} />}
              {nav === 'audit' && <AuditApprovalsView dark={dark} />}
              {nav === 'users' && <UsersAccessView dark={dark} />}
              {nav === 'support' && <SupportCenterView dark={dark} />}
              {nav === 'integrations' && <ApiAutomationHubView dark={dark} />}
            </>
          )}
          {portal === 'client' && (
            <>
              {activeUser.role === 'Super Admin' && clients.length > 1 && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-amber-300">
                    Internal Super Admin Preview — Hidden from Client Logins (Clients never see other accounts)
                  </span>
                  <SearchableSelect
                    ariaLabel="Super Admin Preview Client"
                    value={effectiveClientId}
                    onChange={setPreviewClientId}
                    dark={dark}
                    searchPlaceholder="Switch preview client..."
                    className="w-full sm:w-64"
                    options={clients.map((c) => ({
                      value: c.id,
                      label: c.name,
                      sublabel: `${c.clientCode ? `${c.clientCode} • ` : ''}${c.state}`,
                      badge: c.status === 'Exited' ? 'Exited' : undefined,
                    }))}
                  />
                </div>
              )}
              <ClientPortalView dark={dark} clientId={effectiveClientId} />
            </>
          )}
          {portal === 'associate' && <UnifiedWorkforceEssView dark={dark} memberType="associate" />}
          {portal === 'coreTeam' && <UnifiedWorkforceEssView dark={dark} memberType="core_team" />}
          {portal === 'advisor' && <UnifiedWorkforceEssView dark={dark} memberType="advisor" />}
          </>
          )}
          </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      {portal === 'agency' && (
        <MobileBottomNav
          dark={dark}
          items={agencyMobileNavItems}
          ariaLabel="Agency Operations Navigation"
        />
      )}
      <Suspense fallback={null}>
      {backupOpen && activeUser.role === 'Super Admin' && <BackupRestoreModal dark={dark} onClose={() => setBackupOpen(false)} />}
      {searchOpen && portal === 'agency' && (
        <GlobalSearchModal
          dark={dark}
          onClose={() => setSearchOpen(false)}
          onOpenCalculator={() => setCalcOpen(true)}
          onNavigate={(section) => {
            if (!canAccessNav(activeUser, section)) return;
            setPortal('agency');
            setNav(section);
            setSearchOpen(false);
          }}
        />
      )}
      {calcOpen && portal === 'agency' && (
        <QuickSalaryCalculatorModal dark={dark} onClose={() => setCalcOpen(false)} />
      )}
      </Suspense>
      {shortcutsOpen && (
        <KeyboardShortcutsModal
          dark={dark}
          portal={portal}
          onClose={() => setShortcutsOpen(false)}
          onJump={(section, subTab) => {
            if (!canAccessNav(activeUser, section)) return;
            if (subTab) setDeepLinkSubTab(section, subTab);
            setPortal('agency');
            setNav(section);
          }}
        />
      )}
      <ScrollEdgeControl dark={dark} />
      <ToastStack dark={dark} />
    </div>
  );
}