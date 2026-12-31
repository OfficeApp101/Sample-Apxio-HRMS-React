import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck,
  FileSpreadsheet,
  FileText,
  HeartPulse,
  IndianRupee,
  Layers,
  Phone,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Upload,
  UserPlus,
  UserX,
} from 'lucide-react';
import type { Associate, IndianState } from '../../types/hrms.types';
import {
  DEFAULT_MIN_WAGES_TABLE,
  STATES,
  getTodayIso,
} from '../../config/statutory.config';
import { canDeleteRecord, isCoreTeamApprover } from '../../config/rbac.config';
import { defaultStructure, downloadFile, inr, normalizeMobile } from '../../engine/formatters';
import { CORE_TEAM_BULK_SCHEMA, parseDateCell, parseNumCell } from '../../engine/flexibleCsv.engine';
import { downloadExcelWorkbook } from '../../engine/excelWorkbook.engine';
import {
  useInternalStaff,
  type CoreMemberInsuranceConfig,
  type CoreMemberLeavePolicy,
} from '../../services/internalStaff.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { DatePicker } from '../../components/ui/DatePicker';
import { DigitalIdCardModal } from '../../components/ui/DigitalIdCardModal';
import { validateBankAccount, validateIfsc, validatePan } from '../../engine/validators.engine';
import { useNameApprovals } from '../../services/approvals.store';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { PiiValue } from '../../components/ui/PiiMask';
import { StatusPill } from '../../components/ui/StatusPill';
import { SmartBulkUploadModal } from '../../components/ui/SmartBulkUploadModal';
import {
  CORE_DEPARTMENTS,
  buildCoreRosterCsv,
  makeBlankCoreMember,
} from './coreTeamHelpers';
import { CoreTeamProfileModal, type CoreProfileTab } from './CoreTeamProfileModal';
import {
  CoreTeamAbscondingPanel,
  CoreTeamApprovalsPanel,
  CoreTeamAssetsPanel,
  CoreTeamLettersVaultPanel,
  CoreTeamMaternityPanel,
  CoreTeamSalaryRevisionsPanel,
} from './CoreTeamOpsPanels';
import { AssociateDnrFlagModal, AssociateDnrWatchlistModal } from '../associates/AssociateDnrModals';

type CoreWorkspaceTab = 'confirmed' | 'prejoining' | 'salaries' | 'letters';
type ReadinessFilter = 'ALL' | 'MISSING_KYC' | 'BELOW_MW' | 'DNR';

const CONFIRMED_STATUSES: Associate['status'][] = [
  'Active',
  'Onboarding',
  'Notice Period',
  'Bench',
  'Maternity Leave',
  'Absconding',
  'Exited',
];

const formatTenureBadge = (doj?: string): string => {
  if (!doj) return '—';
  const start = new Date(`${doj}T00:00:00`).getTime();
  if (Number.isNaN(start)) return '—';
  const days = Math.max(0, Math.floor((Date.now() - start) / 86_400_000));
  if (days < 31) return `${days}d tenure`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}m tenure`;
  const yrs = Math.floor(months / 12);
  const remM = months % 12;
  return remM > 0 ? `${yrs}y ${remM}m tenure` : `${yrs}y tenure`;
};

export const CoreTeamView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    agencyProfile,
    minWagesConfig,
    dnrList,
    setDnrList,
    removeDnr,
    activeUser,
    idSequences,
    mintApplicationRef,
    mintCoreTeamId,
    raiseFlag,
    logAudit,
    toast,
  } = useWorkspace();
  const {
    getPartsForAssociate,
    getRecord: getNameApprovalRec,
    isOnboardingBlockedByName,
    markNameExceptionRequested,
    approveNameException,
  } = useNameApprovals();
  const {
    staff,
    assets,
    maternityCases,
    abscondingCases,
    leaveEntries,
    regularizations,
    claims,
    advances,
    salaryRevisions,
    resignations,
    profileChangeRequests,
    letterReleases,
    fnfs,
    updateBundle,
  } = useInternalStaff();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const canApprove = isCoreTeamApprover(activeUser);

  const [workspaceTab, setWorkspaceTab] = useState<CoreWorkspaceTab>('confirmed');
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [stateFilter, setStateFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | Associate['status']>('ALL');
  const [readinessFilter, setReadinessFilter] = useState<ReadinessFilter>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalInitialTab, setModalInitialTab] = useState<CoreProfileTab>('personal');
  const [bulkCoreOpen, setBulkCoreOpen] = useState(false);
  const [bulkDelOpen, setBulkDelOpen] = useState(false);
  const [confirmModal, setConfirmModal] = useState<{ member: Associate; actualDoj: string } | null>(null);
  const [editingMember, setEditingMember] = useState<Associate | null>(null);
  const [idCardMember, setIdCardMember] = useState<Associate | null>(null);
  const [selIds, setSelIds] = useState<string[]>([]);

  const [maternityOpen, setMaternityOpen] = useState(false);
  const [assetsOpen, setAssetsOpen] = useState(false);
  const [abscondingOpen, setAbscondingOpen] = useState(false);
  const [dnrWatchlistOpen, setDnrWatchlistOpen] = useState(false);
  const [dnrFlagMember, setDnrFlagMember] = useState<Associate | null>(null);
  const [approvalsOpen, setApprovalsOpen] = useState(false);

  const confirmedStaff = useMemo(
    () => staff.filter((s) => s.status !== 'Pre-Joining'),
    [staff]
  );
  const preJoinStaff = useMemo(
    () => staff.filter((s) => s.status === 'Pre-Joining'),
    [staff]
  );

  const pendingApprovalCount = useMemo(() => {
    return (
      leaveEntries.filter((l) => l.status === 'Pending').length +
      regularizations.filter((r) => r.status === 'Pending').length +
      claims.filter((c) => c.status === 'Pending').length +
      salaryRevisions.filter((r) => r.status === 'Pending').length +
      advances.filter((a) => a.approvalStatus === 'Pending').length +
      resignations.filter((r) => r.status === 'Pending').length +
      profileChangeRequests.filter((r) => r.status === 'Pending').length +
      fnfs.filter((f) => f.status === 'In Progress').length
    );
  }, [
    leaveEntries,
    regularizations,
    claims,
    salaryRevisions,
    advances,
    resignations,
    profileChangeRequests,
    fnfs,
  ]);

  const isBelowMinWage = (m: Associate): boolean => {
    const mwRow = minWagesConfig.table[m.state] ?? DEFAULT_MIN_WAGES_TABLE[m.state];
    const req = mwRow?.[m.skillLevel] ?? 0;
    return req > 0 && m.salaryStructure.basic < req;
  };

  const isKycMissing = (m: Associate): boolean =>
    !m.panNumber || !m.uanNumber || !(m.bankAccountNumber || m.bankAccountLast4);

  const activePool = workspaceTab === 'prejoining' ? preJoinStaff : confirmedStaff;

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activePool.filter((m) => {
      if (deptFilter !== 'ALL' && (m.department || 'Core') !== deptFilter) return false;
      if (stateFilter !== 'ALL' && m.state !== stateFilter) return false;
      if (workspaceTab !== 'prejoining' && statusFilter !== 'ALL' && m.status !== statusFilter) {
        return false;
      }
      if (workspaceTab === 'confirmed') {
        if (readinessFilter === 'MISSING_KYC' && !isKycMissing(m)) return false;
        if (readinessFilter === 'BELOW_MW') {
          const mwRow = minWagesConfig.table[m.state] ?? DEFAULT_MIN_WAGES_TABLE[m.state];
          const req = mwRow?.[m.skillLevel] ?? 0;
          if (!(req > 0 && m.salaryStructure.basic < req)) return false;
        }
        if (readinessFilter === 'DNR' && !m.isDnr) return false;
      }
      if (!q) return true;
      return `${m.fullName} ${m.empCode} ${m.applicationRef || ''} ${m.mobileNumber || ''} ${m.panNumber} ${m.uanNumber} ${m.role} ${m.department || ''} ${m.location} ${m.state} ${m.joiningDate}`
        .toLowerCase()
        .includes(q);
    });
  }, [activePool, search, deptFilter, stateFilter, statusFilter, readinessFilter, workspaceTab, minWagesConfig.table]);

  const totalPages = Math.max(1, Math.ceil(filteredStaff.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedStaff = useMemo(
    () => filteredStaff.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredStaff, safePage, pageSize]
  );

  const openAdd = () => {
    setEditingMember(null);
    setModalInitialTab('personal');
    setModalOpen(true);
  };

  const openEdit = (m: Associate, defaultTab: CoreProfileTab = 'personal') => {
    setEditingMember(m);
    setModalInitialTab(defaultTab);
    setModalOpen(true);
  };

  const handleSaveMember = (
    saved: Associate,
    leavePolicy: CoreMemberLeavePolicy,
    insuranceConfig: CoreMemberInsuranceConfig
  ) => {
    const isEdit = Boolean(editingMember);
    const isPreJoin = saved.status === 'Pre-Joining';
    const needsCode = !isPreJoin && !saved.empCode.trim();
    const finalMember: Associate = {
      ...saved,
      empCode: isPreJoin
        ? ''
        : needsCode
        ? mintCoreTeamId(staff.map((s) => s.empCode))
        : saved.empCode.trim(),
      applicationRef:
        saved.applicationRef?.trim() || mintApplicationRef(saved.joiningDate),
    };
    updateBundle((prev) => {
      const exists = prev.staff.some((x) => x.id === finalMember.id);
      return {
        ...prev,
        staff:
          isEdit || exists
            ? prev.staff.map((x) => (x.id === finalMember.id ? finalMember : x))
            : [finalMember, ...prev.staff],
        memberLeavePolicies: {
          ...prev.memberLeavePolicies,
          [finalMember.id]: leavePolicy,
        },
        memberInsuranceMap: {
          ...prev.memberInsuranceMap,
          [finalMember.id]: insuranceConfig,
        },
      };
    });
    const displayRef = finalMember.empCode || finalMember.applicationRef || 'Pre-Join';
    logAudit(
      activeUser.fullName,
      `${isEdit ? 'Updated' : 'Onboarded'} Core Team member ${finalMember.fullName} (${displayRef})`
    );
    toast(
      isEdit
        ? 'Core Team Profile Updated'
        : isPreJoin
        ? 'Core Pre-Joiner Queued'
        : 'Core Team Member Onboarded',
      `${finalMember.fullName} (${displayRef}) saved to isolated Core Team store.`
    );
    setModalOpen(false);
    setEditingMember(null);
    if (!isEdit && isPreJoin) setWorkspaceTab('prejoining');
  };

  const confirmCoreDay1 = (m: Associate, actualDoj: string) => {
    if (m.status !== 'Pre-Joining') return;
    const newCode = mintCoreTeamId(staff.map((s) => s.empCode));
    updateBundle((prev) => ({
      ...prev,
      staff: prev.staff.map((x) =>
        x.id === m.id
          ? { ...x, empCode: newCode, status: 'Active' as const, joiningDate: actualDoj || x.joiningDate || getTodayIso() }
          : x
      ),
    }));
    logAudit(activeUser.fullName, `Confirmed Core Team Day-1 for ${m.fullName} (DOJ ${actualDoj}) → Allotted ${newCode}`);
    toast(`Core Team ID ${newCode} Allotted!`, `${m.fullName} is now Active in Core Team 360°.`);
  };

  const markCoreNoShow = (m: Associate) => {
    if (m.status !== 'Pre-Joining') return;
    updateBundle((prev) => ({
      ...prev,
      staff: prev.staff.filter((x) => x.id !== m.id),
    }));
    logAudit(activeUser.fullName, `Marked Core Pre-Joiner ${m.fullName} (${m.applicationRef || 'Draft'}) as Day-1 No-Show (0 APX IDs consumed)`);
    toast('Marked Day-1 No-Show', `${m.fullName} removed cleanly from Pre-Joining Queue.`, 'warning');
  };

  const deleteMember = (m: Associate) => {
    if (!canDeleteRecord(activeUser)) {
      toast('Super Admin Required', 'Only Super Admin can delete Core Team members.', 'warning');
      return;
    }
    updateBundle((prev) => ({
      ...prev,
      staff: prev.staff.filter((x) => x.id !== m.id),
    }));
    setSelIds((prev) => prev.filter((id) => id !== m.id));
    logAudit(`${activeUser.fullName} (${activeUser.role})`, `Removed Core Team member ${m.fullName} (${m.empCode || m.applicationRef})`);
    toast('Member Removed', `${m.fullName} removed from Core Team roster.`);
  };

  const handleBulkDelete = () => {
    if (!canDeleteRecord(activeUser)) {
      toast('Super Admin Required', 'Only Super Admin can delete Core Team members.', 'warning');
      return;
    }
    if (selIds.length === 0) return;
    const idSet = new Set(selIds);
    updateBundle((prev) => ({
      ...prev,
      staff: prev.staff.filter((x) => !idSet.has(x.id)),
    }));
    logAudit(activeUser.fullName, `Bulk deleted ${selIds.length} Core Team member(s)`);
    toast('Core Team Members Deleted', `Removed ${selIds.length} member(s).`, 'warning');
    setSelIds([]);
  };

  const exportRoster = () => {
    const pool = workspaceTab === 'prejoining' ? preJoinStaff : confirmedStaff;
    downloadFile(
      `Apxio_CoreTeam_Roster_${activeCycle.replace(/\s+/g, '_')}.csv`,
      buildCoreRosterCsv(pool),
      'text/csv;charset=utf-8;'
    );
    toast('Roster Exported', `${pool.length} Core Team profiles downloaded.`);
  };

  const nextPreviewCode = `APX${
    Math.max(
      idSequences.lastCoreTeamSeq && idSequences.lastCoreTeamSeq < 900_000
        ? idSequences.lastCoreTeamSeq
        : 100,
      ...staff.map((s) => {
        const m = /^APX(\d+)$/i.exec(String(s.empCode || '').trim());
        return m ? Number(m[1]) : 100;
      })
    ) + 1
  }`;

  const allPageSelected =
    pagedStaff.length > 0 && pagedStaff.every((s) => selIds.includes(s.id));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Core Team 360° Workspace</h1>
          <PageInfoPopover
            dark={dark}
            summary={`Internal employee lifecycle & documents • Next ID: ${nextPreviewCode}`}
            items={[
              'Pre-Joining Queue (APP Ref) → Day-1 Confirmation automatically allots APX101+ Employee ID',
              'Ops & Governance dropdown houses Maternity Tracker (26w), Assets & Kits Register & Approvals Inbox',
              'Salary Structures & Revisions (% CTC, VDA Snap & Detailed Component mode)',
              'Unified Core Team Payroll, Reimbursements & F&F live in Payroll & Finance (zero Client Billing leak)',
            ]}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <ActionMenu
            label={pendingApprovalCount > 0 ? `Ops & Governance (${pendingApprovalCount})` : 'Ops & Governance'}
            icon={<ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />}
            dark={dark}
            items={[
              {
                label: `Maternity Benefit Tracker (${maternityCases.length})`,
                subtitle: 'Statutory 26-week paid leave & return tracking',
                icon: <HeartPulse className="w-3.5 h-3.5 text-violet-400" />,
                onClick: () => setMaternityOpen(true),
              },
              {
                label: `Assets & Kits Register (${assets.length})`,
                subtitle: 'Laptops, SIMs, ID cards & F&F asset recovery',
                icon: <FileCheck className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () => setAssetsOpen(true),
              },
              {
                label: `Absconding Trail (${abscondingCases.length})`,
                subtitle: '3-Step legal abandonment notices (3-7-9) & F&F escalation',
                icon: <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />,
                onClick: () => setAbscondingOpen(true),
              },
              {
                label: `DNR Watchlist (${dnrList.length})`,
                subtitle: 'Agency-wide Do-Not-Rehire PAN & Mobile screening list',
                icon: <Ban className="w-3.5 h-3.5 text-rose-400" />,
                onClick: () => setDnrWatchlistOpen(true),
              },
              {
                label: `Approvals Inbox (${pendingApprovalCount} Pending)`,
                subtitle: 'Approve Core Team leaves, expenses, revisions & exits',
                icon: <CheckSquare className="w-3.5 h-3.5 text-amber-400" />,
                onClick: () => setApprovalsOpen(true),
              },
            ]}
          />

          <ActionMenu
            label={selIds.length > 0 ? `Batch Studio (${selIds.length})` : 'Batch Studio'}
            icon={<Layers className="w-3.5 h-3.5 text-cyan-400" />}
            dark={dark}
            items={[
              {
                label: 'Import / Export Core Team (.XLSX / .CSV)',
                subtitle: 'Multi-sheet Excel template with live Department/State dropdowns',
                icon: <Upload className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () => setBulkCoreOpen(true),
              },
              {
                label: `Export Roster Excel (.XLSX — ${activePool.length})`,
                subtitle: 'Download current view as Excel workbook',
                icon: <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => {
                  downloadExcelWorkbook(`Apxio_CoreTeam_Roster_${activeCycle.replace(/\s+/g, '_')}.xlsx`, {
                    schema: CORE_TEAM_BULK_SCHEMA,
                    mode: 'full',
                    isTemplate: false,
                    rows: activePool.map((s) => ({
                      FullName: s.fullName,
                      Mobile: s.mobileNumber ?? '',
                      Department: s.department ?? 'Core',
                      Role: s.role,
                      State: s.state,
                      Location: s.location,
                      Gender: s.gender,
                      Email: s.email ?? '',
                      JoiningDate: s.joiningDate,
                      MonthlyGross: s.monthlyGross,
                      SkillLevel: s.skillLevel,
                      ReportingManager: s.clientManager,
                      PAN: s.panNumber,
                      UAN: s.uanNumber,
                      BankAccountNumber: s.bankAccountNumber ?? '',
                      IFSC: s.ifscCode,
                      Status: s.status,
                    })),
                  });
                  toast('Core Team Exported (.xlsx)', `Downloaded ${activePool.length} profile(s).`);
                },
              },
              {
                label: `Export Roster CSV (${activePool.length})`,
                subtitle: `Download current ${workspaceTab === 'prejoining' ? 'Pre-Joining' : 'Confirmed'} view`,
                icon: <Download className="w-3.5 h-3.5 text-indigo-400" />,
                onClick: exportRoster,
              },
              ...(canDeleteRecord(activeUser)
                ? [
                    {
                      label: selIds.length > 0 ? `Delete Selected (${selIds.length})` : 'Delete Selected (Select rows first)',
                      icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                      disabled: selIds.length === 0,
                      onClick: () => setBulkDelOpen(true),
                    },
                  ]
                : []),
            ]}
          />

          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <UserPlus className="w-4 h-4" /> Onboard Core Member
          </button>
        </div>
      </div>

      <div
        className={`flex flex-wrap items-center gap-1.5 rounded-2xl border p-1.5 ${
          dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        {(
          [
            ['confirmed', `Confirmed Roster (${confirmedStaff.length})`, 'bg-indigo-600'],
            ['prejoining', `Pre-Joining (${preJoinStaff.length})`, 'bg-violet-600'],
            ['salaries', `Salary Structures & Revisions (${salaryRevisions.length})`, 'bg-emerald-600'],
            ['letters', 'HR Letter & Kit Studio', 'bg-indigo-600'],
          ] as const
        ).map(([k, lbl, activeBg]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setWorkspaceTab(k);
              setPage(1);
              setSelIds([]);
            }}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
              workspaceTab === k ? `${activeBg} text-white shadow` : `${muted} hover:text-indigo-400`
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {workspaceTab !== 'letters' && (
        <div className={`flex flex-wrap items-center gap-2.5 rounded-2xl border p-3.5 ${card}`}>
          <div className="relative flex-1 min-w-[220px]">
            <Search className={`w-4 h-4 absolute left-3 top-2.5 ${muted}`} />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search Mobile, APX ID, APP-YYMM-1, PAN, UAN, Name or DOJ..."
              className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs outline-none ${inp}`}
            />
          </div>

          <select
            value={deptFilter}
            onChange={(e) => {
              setDeptFilter(e.target.value);
              setPage(1);
            }}
            className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
          >
            <option value="ALL">All Departments ({CORE_DEPARTMENTS.length})</option>
            {CORE_DEPARTMENTS.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          <select
            value={stateFilter}
            onChange={(e) => {
              setStateFilter(e.target.value);
              setPage(1);
            }}
            className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
          >
            <option value="ALL">All States</option>
            {STATES.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>

          {workspaceTab !== 'prejoining' && (
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'ALL' | Associate['status']);
                setPage(1);
              }}
              className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
            >
              <option value="ALL">All Statuses</option>
              {CONFIRMED_STATUSES.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          )}

          {workspaceTab === 'confirmed' && (
            <select
              value={readinessFilter}
              onChange={(e) => {
                setReadinessFilter(e.target.value as ReadinessFilter);
                setPage(1);
              }}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold outline-none ${inp}`}
            >
              <option value="ALL">Filter: All Readiness</option>
              <option value="MISSING_KYC">⚠ Missing Bank / UAN / PAN</option>
              <option value="BELOW_MW">⚠ Basic &lt; Min Wage</option>
              <option value="DNR">🚫 DNR Flagged Only</option>
            </select>
          )}
        </div>
      )}

      {(workspaceTab === 'confirmed' || workspaceTab === 'prejoining') && (
        <div className="space-y-3">
          {workspaceTab === 'prejoining' && (
            <div className="rounded-xl bg-violet-500/10 border border-violet-500/30 px-3.5 py-2 text-xs font-semibold text-violet-300">
              Payroll Firewall Active: Core Team Pre-Joining candidates stay excluded from Core Payroll &amp; EPFO until Day-1 Confirmation mints their permanent <strong>{nextPreviewCode}</strong> ID.
            </div>
          )}

          {selIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs">
              <div className="font-bold text-rose-300">
                {selIds.length} Core Team entr{selIds.length === 1 ? 'y' : 'ies'} selected
                {filteredStaff.length > selIds.length && (
                  <button
                    type="button"
                    onClick={() => setSelIds(filteredStaff.map((s) => s.id))}
                    className="ml-2 text-indigo-400 hover:underline font-semibold cursor-pointer"
                  >
                    Select all {filteredStaff.length} filtered
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelIds([])}
                  className={`rounded-lg border px-2.5 py-1 font-bold cursor-pointer ${bdr}`}
                >
                  Clear
                </button>
                {workspaceTab === 'confirmed' && (
                  <button
                    type="button"
                    onClick={() => setWorkspaceTab('salaries')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                  >
                    <TrendingUp className="w-3.5 h-3.5" /> Revise Salaries ({selIds.length})
                  </button>
                )}
                {canDeleteRecord(activeUser) && (
                  <button
                    type="button"
                    onClick={() => setBulkDelOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete Selected ({selIds.length})
                  </button>
                )}
              </div>
            </div>
          )}

          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="pl-4 pr-2 py-3.5 w-10">
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        onChange={(e) =>
                          setSelIds(e.target.checked ? pagedStaff.map((s) => s.id) : [])
                        }
                        className="cursor-pointer"
                      />
                    </th>
                    <th className="px-3 py-3.5 font-bold">
                      {workspaceTab === 'prejoining' ? 'Applicant, Mobile & Ref' : 'Core Member, ID & Alerts'}
                    </th>
                    <th className="px-3 py-3.5 font-bold">Dept, Office &amp; Manager</th>
                    <th className="px-3 py-3.5 font-bold">Gross / Basic</th>
                    <th className="px-3 py-3.5 font-bold">
                      {workspaceTab === 'prejoining' ? 'Expected DOJ' : 'Date of Joining (DOJ)'}
                    </th>
                    <th className="px-3 py-3.5 font-bold">KYC / Kit</th>
                    <th className="px-3 py-3.5 font-bold">Status</th>
                    <th className="px-4 py-3.5 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {pagedStaff.length === 0 ? (
                    <tr>
                      <td colSpan={8} className={`px-4 py-10 text-center ${muted}`}>
                        {workspaceTab === 'prejoining'
                          ? 'No Core Team pre-joiners awaiting Day-1 confirmation.'
                          : 'No Core Team members match the current filters. Click "+ Onboard Core Member" to add one.'}
                      </td>
                    </tr>
                  ) : (
                    pagedStaff.map((m) => {
                      const kitCount = Object.values(m.joiningKitCollected || {}).filter(Boolean).length;
                      const docsCount = Object.values(m.docs || {}).filter(Boolean).length;
                      const kycMissing = isKycMissing(m);
                      const belowMw = isBelowMinWage(m);

                      return (
                        <tr key={m.id} className="hover:bg-indigo-500/5">
                          <td className="pl-4 pr-2 py-3.5">
                            <input
                              type="checkbox"
                              aria-label={`Select ${m.fullName}`}
                              checked={selIds.includes(m.id)}
                              onChange={(e) =>
                                setSelIds((p) =>
                                  e.target.checked ? [...p, m.id] : p.filter((x) => x !== m.id)
                                )
                              }
                              className="cursor-pointer"
                            />
                          </td>

                          <td className="px-3 py-3.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold">{m.fullName}</span>
                              {m.empCode ? (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-emerald-400">
                                  {m.empCode}
                                </span>
                              ) : (
                                <span className="rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-violet-300">
                                  {m.applicationRef || 'PENDING-REF'}
                                </span>
                              )}
                              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-bold text-indigo-400">
                                {m.department || 'Core'}
                              </span>
                              {workspaceTab === 'confirmed' && kycMissing && (
                                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-400">
                                  KYC Pending
                                </span>
                              )}
                              {m.isDnr && (
                                <span className="rounded bg-rose-600/25 px-1.5 py-0.5 text-[9px] font-extrabold text-rose-300" title={m.dnrReason}>
                                  DNR
                                </span>
                              )}
                              {belowMw && (
                                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-400">
                                  Basic &lt; MW
                                </span>
                              )}
                              {(m.vpfPercent ?? 0) > 0 && (
                                <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-bold text-indigo-300">
                                  VPF {m.vpfPercent}%
                                </span>
                              )}
                              {m.isInternationalWorker && (
                                <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 text-[9px] font-bold text-fuchsia-300">
                                  IW
                                </span>
                              )}
                              {m.status === 'Maternity Leave' && (
                                <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-bold text-violet-300">
                                  Mat. Leave
                                </span>
                              )}
                            </div>

                            <div className={`mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 ${muted}`}>
                              <span>{m.role} • Kit {kitCount}/5 • Bank</span>
                              <PiiValue
                                kind="bank"
                                value={m.bankAccountNumber}
                                fallbackLast4={m.bankAccountLast4}
                                onReveal={() =>
                                  logAudit(activeUser.fullName, `Revealed Bank A/C for Core Team ${m.fullName} (${m.empCode || m.applicationRef})`)
                                }
                              />
                              {m.panNumber && (
                                <span className="inline-flex items-center gap-0.5">
                                  • PAN{' '}
                                  <PiiValue
                                    kind="pan"
                                    value={m.panNumber}
                                    onReveal={() =>
                                      logAudit(activeUser.fullName, `Revealed PAN for Core Team ${m.fullName} (${m.empCode || m.applicationRef})`)
                                    }
                                  />
                                </span>
                              )}
                              {m.mobileNumber && (
                                <span className="inline-flex items-center gap-0.5 text-cyan-400">
                                  <Phone className="w-2.5 h-2.5" />
                                  <PiiValue
                                    kind="mobile"
                                    value={m.mobileNumber}
                                    onReveal={() =>
                                      logAudit(activeUser.fullName, `Revealed Mobile for Core Team ${m.fullName} (${m.empCode || m.applicationRef})`)
                                    }
                                  />
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-3 py-3.5">
                            <div className="font-semibold">{m.department || 'Core Team'}</div>
                            <div className={muted}>
                              {m.location} ({m.state})
                            </div>
                            <div className={`font-mono text-[10px] ${muted}`}>Mgr: {m.clientManager}</div>
                          </td>

                          <td className="px-3 py-3.5 font-mono">
                            <div className="font-bold">{inr(m.monthlyGross)}</div>
                            <div className="text-indigo-400">
                              Basic: {inr(m.salaryStructure.basic)}
                            </div>
                          </td>

                          <td className="px-3 py-3.5 font-mono">
                            <div className="font-bold text-emerald-400">{m.joiningDate}</div>
                            <div className={`font-sans text-[10px] ${muted}`}>
                              {workspaceTab === 'prejoining'
                                ? 'Target Day-1'
                                : formatTenureBadge(m.joiningDate)}
                            </div>
                          </td>

                          <td className="px-3 py-3.5">
                            <span className="font-bold">{docsCount}/5 Docs</span>
                            <div className={`text-[10px] ${muted}`}>Kit {kitCount}/5</div>
                          </td>

                          <td className="px-3 py-3.5">
                            <StatusPill status={m.status} />
                          </td>

                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {workspaceTab === 'prejoining' && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmModal({ member: m, actualDoj: m.joiningDate || getTodayIso() })}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer whitespace-nowrap"
                                >
                                  <BadgeCheck className="w-3.5 h-3.5" /> Confirm Day-1
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEdit(m, 'personal')}
                                className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1 text-[11px] font-extrabold text-white cursor-pointer"
                              >
                                360°
                              </button>
                              <ActionMenu
                                label="•••"
                                dark={dark}
                                items={
                                  workspaceTab === 'prejoining'
                                    ? [
                                        {
                                          label: 'Open Letters & Joining Kit',
                                          icon: <FileText className="w-3.5 h-3.5 text-indigo-400" />,
                                          onClick: () => setWorkspaceTab('letters'),
                                        },
                                        {
                                          label: 'Mark Day-1 No-Show',
                                          subtitle: '0 APX IDs burned',
                                          icon: <UserX className="w-3.5 h-3.5 text-rose-400" />,
                                          onClick: () => markCoreNoShow(m),
                                        },
                                      ]
                                    : [
                                        {
                                          label: 'Digital ID Card',
                                          subtitle: 'Preview & download printable ID',
                                          icon: <BadgeCheck className="w-3.5 h-3.5 text-indigo-400" />,
                                          onClick: () => setIdCardMember(m),
                                        },
                                        {
                                          label: 'Salary Structure',
                                          icon: <IndianRupee className="w-3.5 h-3.5 text-emerald-400" />,
                                          onClick: () => openEdit(m, 'salary'),
                                        },
                                        {
                                          label: 'KYC Vault, Kit & Letters',
                                          icon: <FileText className="w-3.5 h-3.5 text-cyan-400" />,
                                          onClick: () => setWorkspaceTab('letters'),
                                        },
                                        ...(!m.isDnr
                                          ? [
                                              {
                                                label: 'Flag Do-Not-Rehire (DNR)',
                                                icon: <Ban className="w-3.5 h-3.5 text-rose-400" />,
                                                onClick: () => setDnrFlagMember(m),
                                              },
                                            ]
                                          : []),
                                        ...(canDeleteRecord(activeUser)
                                          ? [
                                              {
                                                label: 'Delete Member (Super Admin)',
                                                icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                                                onClick: () => deleteMember(m),
                                              },
                                            ]
                                          : []),
                                      ]
                                }
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t text-xs ${bdr}`}>
              <div className={muted}>
                Showing{' '}
                <strong className="font-mono">
                  {filteredStaff.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
                  {Math.min(safePage * pageSize, filteredStaff.length)}
                </strong>{' '}
                of <strong className="font-mono">{filteredStaff.length}</strong> record
                {filteredStaff.length === 1 ? '' : 's'}
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className={`rounded-lg border px-2 py-1 text-xs ${inp}`}
                >
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                  <option value={100}>100 / page</option>
                </select>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className={`rounded-lg border p-1.5 ${safePage <= 1 ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'} ${bdr}`}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono font-bold">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className={`rounded-lg border p-1.5 ${safePage >= totalPages ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'} ${bdr}`}
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {workspaceTab === 'salaries' && (
        <CoreTeamSalaryRevisionsPanel
          dark={dark}
          canApprove={canApprove}
          initialSelectedIds={selIds}
          onOpenStructure={(m) => openEdit(m, 'salary')}
        />
      )}

      {workspaceTab === 'letters' && (
        <CoreTeamLettersVaultPanel dark={dark} canApprove={canApprove} />
      )}

      {maternityOpen && (
        <Modal
          title="Core Team Maternity Benefit Tracker (26 Weeks)"
          subtitle="Statutory 26-week paid leave & return-to-work register"
          onClose={() => setMaternityOpen(false)}
          dark={dark}
          maxW="max-w-3xl"
        >
          <CoreTeamMaternityPanel dark={dark} />
        </Modal>
      )}

      {assetsOpen && (
        <Modal
          title="Core Team Assets & Kits Register"
          subtitle="Track issued laptops, mobile devices, ID/access cards & F&F return clearances"
          onClose={() => setAssetsOpen(false)}
          dark={dark}
          maxW="max-w-3xl"
        >
          <CoreTeamAssetsPanel dark={dark} />
        </Modal>
      )}

      {abscondingOpen && (
        <Modal
          title="Core Team Absconding Trail (3-7-9 Notices)"
          subtitle="3-Step Legal Abandonment Trail • Official Branded PDF Notices • 1-Click Escalate to Core Team F&F"
          onClose={() => setAbscondingOpen(false)}
          dark={dark}
          maxW="max-w-4xl"
        >
          <CoreTeamAbscondingPanel dark={dark} />
        </Modal>
      )}

      {dnrWatchlistOpen && (
        <AssociateDnrWatchlistModal
          dark={dark}
          dnrList={dnrList}
          onClose={() => setDnrWatchlistOpen(false)}
          onRemove={removeDnr}
        />
      )}

      {dnrFlagMember && (
        <AssociateDnrFlagModal
          dark={dark}
          associate={dnrFlagMember}
          onClose={() => setDnrFlagMember(null)}
          onConfirm={(memberId, reason) => {
            const cleanReason = reason.trim() || 'Absconding / Integrity — Do Not Rehire';
            setDnrList((prev) => [
              {
                id: `dnr-core-${Date.now()}`,
                associateId: dnrFlagMember.id,
                empCode: dnrFlagMember.empCode,
                fullName: dnrFlagMember.fullName,
                panNumber: (dnrFlagMember.panNumber || '').toUpperCase(),
                mobileNumber: normalizeMobile(dnrFlagMember.mobileNumber || ''),
                reason: cleanReason,
                flaggedOn: getTodayIso(),
                flaggedBy: activeUser.fullName,
              },
              ...prev.filter((d) => d.associateId !== memberId),
            ]);
            updateBundle((prev) => ({
              ...prev,
              staff: prev.staff.map((s) => (s.id === memberId ? { ...s, isDnr: true, dnrReason: cleanReason } : s)),
            }));
            logAudit(activeUser.fullName, `Flagged Core Team ${dnrFlagMember.fullName} (${dnrFlagMember.empCode}) as DNR: ${cleanReason}`);
            toast('Flagged Do-Not-Rehire (DNR)', `${dnrFlagMember.fullName} added to agency-wide PAN/Mobile DNR watchlist.`, 'warning');
            setDnrFlagMember(null);
          }}
        />
      )}

      {approvalsOpen && (
        <Modal
          title="Core Team Approvals Inbox"
          subtitle="Single & bulk approve pending leaves, regularizations, expenses, revisions, advances & exits"
          onClose={() => setApprovalsOpen(false)}
          dark={dark}
          maxW="max-w-4xl"
        >
          <CoreTeamApprovalsPanel dark={dark} canApprove={canApprove} />
        </Modal>
      )}

      {modalOpen && (
        <CoreTeamProfileModal
          dark={dark}
          isEditing={Boolean(editingMember)}
          initialTab={modalInitialTab}
          initial={
            editingMember ??
            makeBlankCoreMember(
              agencyProfile.state,
              staff,
              nextPreviewCode,
              workspaceTab === 'prejoining' ? 'Pre-Joining' : 'Active'
            )
          }
          onClose={() => {
            setModalOpen(false);
            setEditingMember(null);
          }}
          onSave={handleSaveMember}
        />
      )}

      {/* DAY-1 CONFIRMATION MODAL (4-POINT READINESS GATE + NAME EXCEPTION GATE — EXACT ASSOCIATE 360° PARITY) */}
      {confirmModal && (() => {
        const m = confirmModal.member;
        const panOk = validatePan(m.panNumber, 'individual').valid;
        const bankOk = validateBankAccount(m.bankAccountNumber ?? '').valid && validateIfsc(m.ifscCode).valid;
        const offerRel = letterReleases.find((r) => r.staffId === m.id && r.letterKey === 'offer');
        const offerOk = Boolean(offerRel && (offerRel.status === 'Accepted' || offerRel.status === 'Issued'));
        const docsDone = Object.values(m.docs || {}).filter(Boolean).length;
        const missingCount = [panOk, bankOk, offerOk, docsDone >= 2].filter((x) => !x).length;
        const confirmNameParts = getPartsForAssociate(m.id, m.fullName);
        const nameBlocked = isOnboardingBlockedByName(m.id, m.fullName);
        const confirmNameRec = getNameApprovalRec(m.id);

        return (
          <Modal
            title="Confirm Core Team Day-1 Joining & Allot APX ID"
            subtitle={`${m.fullName} • Ref: ${m.applicationRef || 'Direct'}`}
            onClose={() => setConfirmModal(null)}
            dark={dark}
            maxW="max-w-md"
          >
            <div className="space-y-3 text-xs">
              <div className={`rounded-xl border p-3 space-y-2 ${missingCount > 0 ? 'border-amber-500/40 bg-amber-500/10' : 'border-emerald-500/40 bg-emerald-500/10'}`}>
                <div className={`font-extrabold flex items-center justify-between ${missingCount > 0 ? 'text-amber-300' : 'text-emerald-400'}`}>
                  <span>Day-1 Readiness Gate</span>
                  <span>{4 - missingCount}/4 Ready</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  <div className={offerOk ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                    {offerOk ? '✓' : '⚠'} Offer {offerRel?.status === 'Accepted' ? 'e-Signed' : offerRel ? 'Issued' : 'Not Issued'}
                  </div>
                  <div className={panOk ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                    {panOk ? '✓' : '⚠'} PAN {panOk ? 'Valid' : 'Pending'}
                  </div>
                  <div className={bankOk ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                    {bankOk ? '✓' : '⚠'} Bank + IFSC {bankOk ? 'Valid' : 'Missing'}
                  </div>
                  <div className={docsDone >= 2 ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                    {docsDone >= 2 ? '✓' : '⚠'} KYC Docs ({docsDone}/5)
                  </div>
                </div>
                {nameBlocked && (
                  <div className="rounded-lg border border-rose-500/50 bg-rose-500/15 p-2.5 text-[11px] text-rose-200 space-y-2 mt-1">
                    <div>
                      <strong>Onboarding Blocked — Missing Middle / Last Name:</strong>{' '}
                      {confirmNameRec?.linkedFlagTicketNo
                        ? `Escalation ${confirmNameRec.linkedFlagTicketNo} pending Super Admin approval.`
                        : 'Super Admin exception approval is mandatory before Day-1 confirmation.'}
                    </div>
                    {activeUser.role === 'Super Admin' ? (
                      <button
                        type="button"
                        onClick={() => {
                          approveNameException(m.id, confirmNameParts, activeUser.fullName, getTodayIso());
                          toast('Super Admin Exception Granted', `${m.fullName} unlocked for Day-1 onboarding.`);
                        }}
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1 text-[10px] font-bold text-white cursor-pointer"
                      >
                        Approve Name Exception (Super Admin)
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          const flg = raiseFlag({
                            channel: 'Internal Flag',
                            category: 'BGV / Document Discrepancy',
                            priority: 'High',
                            title: `[Core Team] Super Admin Name Approval Needed: ${m.fullName}`,
                            description: `Missing Middle Name (${confirmNameParts.middleName || 'Empty'}) or Last Name (${confirmNameParts.lastName || 'Empty'}).`,
                            assignedToRole: 'Super Admin',
                            linkedModule: 'coreTeam',
                            linkedEntityRef: m.applicationRef || m.empCode,
                            linkedEntityName: m.fullName,
                            clientName: 'Apxio Internal',
                          });
                          markNameExceptionRequested(m.id, confirmNameParts, flg.ticketNo, getTodayIso());
                          toast('Escalated to Super Admin', `Ticket ${flg.ticketNo} raised.`);
                        }}
                        className="rounded-lg bg-amber-600 hover:bg-amber-500 px-3 py-1 text-[10px] font-bold text-white cursor-pointer"
                      >
                        Request Super Admin Approval
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className={`rounded-xl border p-3.5 space-y-2 ${bdr}`}>
                <div className="flex justify-between">
                  <span className={muted}>Mobile Number:</span>
                  <span className="font-mono text-cyan-400">+91 {m.mobileNumber || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className={muted}>Application Ref:</span>
                  <span className="font-mono font-bold text-indigo-400">{m.applicationRef || '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className={muted}>Permanent Core Team ID to Allot:</span>
                  <span className="font-mono font-extrabold text-emerald-400">{nextPreviewCode}</span>
                </div>
              </div>

              <div>
                <label className={`block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>
                  Actual Date of Joining (Day-1 Verified) *
                </label>
                <DatePicker
                  value={confirmModal.actualDoj}
                  onChange={(iso) => setConfirmModal({ ...confirmModal, actualDoj: iso })}
                  dark={dark}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setConfirmModal(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={nameBlocked}
                  onClick={() => {
                    if (nameBlocked) return;
                    confirmCoreDay1(m, confirmModal.actualDoj);
                    setConfirmModal(null);
                    setWorkspaceTab('confirmed');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed px-4 py-2 font-bold text-white cursor-pointer"
                >
                  <BadgeCheck className="w-4 h-4" /> Confirm Day-1 &amp; Mint {nextPreviewCode}
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {/* CONFIRM BULK DELETE MODAL (EXACT ASSOCIATE 360° PARITY) */}
      {bulkDelOpen && (() => {
        const toDelete = staff.filter((s) => selIds.includes(s.id));
        return (
          <Modal
            title={`Confirm Bulk Delete (${toDelete.length} Core Team Member${toDelete.length === 1 ? '' : 's'})`}
            subtitle="Permanent removal from Core Team roster — logged to Audit Trail"
            onClose={() => setBulkDelOpen(false)}
            dark={dark}
            maxW="max-w-lg"
          >
            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-rose-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <strong>Are you sure?</strong> Selected Core Team members will be permanently removed from Core Team 360° and Core Payroll.
                </div>
              </div>
              <div className={`rounded-xl border p-2.5 max-h-44 overflow-auto space-y-1 font-mono text-[11px] ${bdr}`}>
                {toDelete.map((s) => (
                  <div key={s.id} className="flex justify-between gap-2">
                    <span className="font-sans font-bold truncate">{s.fullName}</span>
                    <span className={muted}>{s.empCode || s.applicationRef} • {s.department || 'Core'}</span>
                  </div>
                ))}
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setBulkDelOpen(false)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleBulkDelete();
                    setBulkDelOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 font-bold text-white cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Confirm Delete ({toDelete.length})
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {idCardMember && (
        <DigitalIdCardModal
          associate={{
            ...idCardMember,
            location: idCardMember.location?.startsWith('Apxio PeopleTech Private Limited')
              ? idCardMember.location
              : `Apxio PeopleTech Private Limited - ${idCardMember.location || idCardMember.state || 'HQ'}`,
          }}
          agencyProfile={agencyProfile}
          dark={dark}
          onClose={() => setIdCardMember(null)}
        />
      )}

      {bulkCoreOpen && (
        <SmartBulkUploadModal
          dark={dark}
          title="Bulk Import / Export Core Team (.XLSX / .CSV)"
          subtitle="Download multi-sheet Excel template with live Department/State/Gender dropdowns & 2 example rows"
          filePrefix="Apxio_CoreTeam"
          allowUpsertModes={false}
          schema={CORE_TEAM_BULK_SCHEMA}
          exportCurrentRows={staff.map((s) => ({
            FullName: s.fullName,
            Mobile: s.mobileNumber ?? '',
            Department: s.department ?? 'Core',
            Role: s.role,
            State: s.state,
            Location: s.location,
            Gender: s.gender,
            Email: s.email ?? '',
            JoiningDate: s.joiningDate,
            MonthlyGross: s.monthlyGross,
            SkillLevel: s.skillLevel,
            ReportingManager: s.clientManager,
            PAN: s.panNumber,
            UAN: s.uanNumber,
            BankAccountNumber: s.bankAccountNumber ?? '',
            IFSC: s.ifscCode,
            Status: s.status,
          }))}
          onEvaluateRow={(row) => {
            const v = row.values;
            const mob = normalizeMobile(v.Mobile || '');
            const pan = (v.PAN || '').trim().toUpperCase();
            const existing = staff.find(
              (s) =>
                (mob.length === 10 && normalizeMobile(s.mobileNumber || '') === mob) ||
                (pan.length === 10 && (s.panNumber || '').toUpperCase() === pan)
            );
            if (existing) {
              return {
                rowNumber: row.rowNumber,
                action: 'skip',
                status: 'blocked',
                primaryLabel: existing.fullName,
                secondaryLabel: `${existing.empCode || existing.applicationRef} • Already exists`,
                changedFields: [],
                notes: ['Blocked: Core Team member already exists'],
              };
            }
            const notes: string[] = [];
            let blocked = false;
            if (!v.FullName) { blocked = true; notes.push('Missing FullName'); }
            if (mob.length < 10) notes.push('Mobile < 10 digits');
            const gross = parseNumCell(v.MonthlyGross);
            if (!gross || gross <= 0) { blocked = true; notes.push('Missing/Invalid MonthlyGross'); }
            return {
              rowNumber: row.rowNumber,
              action: 'create',
              status: blocked ? 'blocked' : notes.length > 0 ? 'warning' : 'valid',
              primaryLabel: v.FullName || `Row ${row.rowNumber}`,
              secondaryLabel: `${v.Department || 'Core'} • ${v.Role || 'Staff'}`,
              changedFields: Object.keys(v),
              notes,
            };
          }}
          onCommit={(rows) => {
            const existingCodes = staff.map((s) => s.empCode);
            const createdList: Associate[] = [];
            rows.forEach((row) => {
              const v = row.values;
              const mob = normalizeMobile(v.Mobile || '');
              const pan = (v.PAN || '').trim().toUpperCase();
              const gross = parseNumCell(v.MonthlyGross) ?? 0;
              if (!v.FullName || gross <= 0) return;
              const dup = [...staff, ...createdList].some(
                (s) =>
                  (mob.length === 10 && normalizeMobile(s.mobileNumber || '') === mob) ||
                  (pan.length === 10 && (s.panNumber || '').toUpperCase() === pan)
              );
              if (dup) return;
              const effState = (v.State as IndianState) || agencyProfile.state;
              const rowStatus = (v.Status as Associate['status']) || 'Active';
              const isPreJoinRow = rowStatus === 'Pre-Joining';
              const newCode = isPreJoinRow
                ? ''
                : mintCoreTeamId([...existingCodes, ...createdList.map((c) => c.empCode)]);
              const base = makeBlankCoreMember(
                effState,
                [...staff, ...createdList],
                newCode,
                isPreJoinRow ? 'Pre-Joining' : 'Active'
              );
              const bankClean = (v.BankAccountNumber || '').replace(/\D/g, '').slice(0, 18);
              createdList.push({
                ...base,
                fullName: v.FullName.trim(),
                mobileNumber: mob,
                department: v.Department || 'HR Ops',
                role: v.Role || 'Executive',
                state: effState,
                location: v.Location || agencyProfile.city || effState,
                gender: (v.Gender as Associate['gender']) || 'Male',
                email: v.Email || '',
                joiningDate: parseDateCell(v.JoiningDate) || base.joiningDate,
                monthlyGross: Math.round(gross),
                salaryStructure: defaultStructure(Math.round(gross), effState),
                skillLevel: (v.SkillLevel as Associate['skillLevel']) || 'Highly Skilled',
                clientManager: v.ReportingManager || base.clientManager,
                panNumber: pan,
                uanNumber: (v.UAN || '').replace(/\D/g, '').slice(0, 12),
                bankAccountNumber: bankClean,
                bankAccountLast4: bankClean.slice(-4),
                ifscCode: (v.IFSC || '').trim().toUpperCase().slice(0, 11),
                status: rowStatus,
              });
            });
            if (createdList.length > 0) {
              updateBundle((prev) => ({ ...prev, staff: [...createdList, ...prev.staff] }));
              logAudit(activeUser.fullName, `Bulk imported ${createdList.length} Core Team member(s)`);
              toast('Core Team Imported', `Added ${createdList.length} Core Team member(s).`);
            }
            setBulkCoreOpen(false);
          }}
          onClose={() => setBulkCoreOpen(false)}
        />
      )}
    </div>
  );
};
