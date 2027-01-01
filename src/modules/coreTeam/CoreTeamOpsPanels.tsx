import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Baby,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Laptop,
  Layers,
  LogOut,
  Plus,
  Printer,
  RefreshCw,
  Search,
  IndianRupee,
  LayoutGrid,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
  Upload,
  Wallet,
  Wand2,
  XCircle,
} from 'lucide-react';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { SmartBulkUploadModal } from '../../components/ui/SmartBulkUploadModal';
import { FNF_BULK_SCHEMA, REIMBURSEMENT_BULK_SCHEMA, parseBoolCell, parseDateCell, parseNumCell } from '../../engine/flexibleCsv.engine';
import { listAllClaimReceiptMeta, openClaimReceiptPreview, type ClaimReceiptMeta } from '../../services/documentVault';
import type {
  FnfRecord,
  ReimbursementClaim,
} from '../../types/hrms.types';
import { STATUTORY_2026, addWorkingDaysIso, getActiveEsicLockExpiryIso, getTodayIso } from '../../config/statutory.config';
import { canDeleteRecord } from '../../config/rbac.config';
import {
  DEFAULT_HOLIDAY_CONFIG,
  buildDefaultDailyGrid,
  summarizeDailyAttendance,
  type AttendanceStatusCode,
} from '../../engine/attendanceAndLeave.engine';
import {
  buildAbscondingNoticeHtml,
  buildBrandedFnfHtml,
  openBrandedPrintWindow,
} from '../../engine/brandedPrint.engine';
import {
  calcMaternityReturnIso,
  getMaternityWeeks,
  type MaternityBenefitType,
  type AbscondingCase,
} from '../../services/ops.store';
import {
  autoFetchFnf,
  buildRecoveryDemandNoticeText,
  calcFnf,
  fnfStatementText,
} from '../../engine/fnf.engine';
import { csvQuote, downloadFile, inr } from '../../engine/formatters';
import { mintId } from '../../engine/idGenerator';
import {
  useInternalStaff,
  type InternalAsset,
  type InternalExpenseClaim,
  type InternalLeaveEntry,
  type InternalMaternityCase,
  type InternalSalaryRevision,
} from '../../services/internalStaff.store';
import { readMasterRules } from '../../services/masterRules.store';
import { emitApprovalDecisionEvent, evaluateMakerCheckerGuard } from '../../services/unifiedApprovals.service';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker, formatPrettyDate } from '../../components/ui/DatePicker';
import { KpiCard } from '../../components/ui/KpiCard';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { StatusPill } from '../../components/ui/StatusPill';
import { SuperAdminDeleteButton } from '../../components/shared/SuperAdminDeleteButton';
import { NumberInput } from '../../components/ui/NumberInput';
import {
  BulkSalaryRevisionModal,
  computePreviewRevision,
  type BulkRevisionMode,
  type BulkRevisionSubmission,
} from '../../components/shared/BulkSalaryRevisionModal';
import { useCoreTeamCycleContext } from './useCoreTeamCycleContext';
import {
  buildInternalEmployerClient,
  getCoreHolidaysFiltered,
  getCoreMemberInsuranceConfig,
  getCoreMemberLeavePolicy,
  getCoreUnifiedLeaveUsage,
  syncCoreLeavesMapFromEntries,
} from './coreTeamHelpers';

export { CoreTeamLetterStudioPanel as CoreTeamLettersVaultPanel } from './CoreTeamLetterStudioPanel';

interface PanelProps {
  dark: boolean;
  canApprove: boolean;
  headerSlot?: React.ReactNode;
}

const ApproverGateBanner: React.FC<{ canApprove: boolean; dark: boolean }> = ({ canApprove, dark }) =>
  canApprove ? null : (
    <div
      className={`rounded-xl border px-3 py-2 text-[11px] flex items-center gap-2 ${
        dark
          ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
          : 'bg-amber-50 border-amber-300 text-amber-800'
      }`}
    >
      <ShieldCheck className="w-4 h-4 shrink-0" />
      <span>
        <strong>View / Maker Mode:</strong> Core Team approvals are mapped exclusively to{' '}
        <strong>Super Admin</strong> and <strong>HR Head</strong>. Switch user from the top bar to approve.
      </span>
    </div>
  );

// ============================================================================
// 1. UNIFIED CORE TEAM APPROVALS INBOX (ALL 8 TYPES + BULK APPROVE / REJECT)
// ============================================================================
type ApprovalItemKind =
  | 'leave'
  | 'reg'
  | 'claim'
  | 'revision'
  | 'profile'
  | 'advance'
  | 'resignation'
  | 'fnf';

interface UnifiedApprovalItem {
  key: string;
  id: string;
  kind: ApprovalItemKind;
  requesterName: string;
  badge: string;
  badgeCls: string;
  title: string;
  subtitle: string;
}

export const CoreTeamApprovalsPanel: React.FC<PanelProps> = ({ dark, canApprove }) => {
  const { activeUser, logAudit, toast } = useWorkspace();
  const {
    leaveEntries,
    regularizations,
    claims,
    salaryRevisions,
    advances,
    resignations,
    profileChangeRequests,
    fnfs,
    updateBundle,
  } = useInternalStaff();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [kindFilter, setKindFilter] = useState<'all' | ApprovalItemKind>('all');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [rejectDialog, setRejectDialog] = useState<{ keys: string[]; remark: string } | null>(null);
  const [overrideDialog, setOverrideDialog] = useState<{
    keys: string[];
    decision: 'Approved' | 'Rejected';
    remark?: string;
    selfCount: number;
  } | null>(null);

  const stamp = `${activeUser.fullName} (${activeUser.role})`;
  const today = getTodayIso();

  const guard = (): boolean => {
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can approve Core Team requests.', 'warning');
      return false;
    }
    return true;
  };

  const pendingLeaves = leaveEntries.filter((l) => l.status === 'Pending');
  const pendingRegs = regularizations.filter((r) => r.status === 'Pending');
  const pendingClaims = claims.filter((c) => c.status === 'Pending');
  const pendingRevs = salaryRevisions.filter((r) => r.status === 'Pending');
  const pendingProfiles = profileChangeRequests.filter((p) => p.status === 'Pending');
  const pendingAdvs = advances.filter((a) => a.approvalStatus === 'Pending');
  const pendingResigns = resignations.filter((r) => r.status === 'Pending');
  const pendingFnfs = fnfs.filter((f) => f.status === 'In Progress');

  const allItems: UnifiedApprovalItem[] = [
    ...pendingLeaves.map((l) => ({
      key: `leave:${l.id}`,
      id: l.id,
      kind: 'leave' as const,
      requesterName: l.staffName,
      badge: 'LEAVE',
      badgeCls: 'bg-indigo-500/15 text-indigo-400',
      title: `${l.staffName} • ${l.leaveType} (${l.days}d: ${l.fromDate} → ${l.toDate})`,
      subtitle: l.reason || 'No remarks',
    })),
    ...pendingRegs.map((r) => ({
      key: `reg:${r.id}`,
      id: r.id,
      kind: 'reg' as const,
      requesterName: r.staffName,
      badge: 'ATTENDANCE REG',
      badgeCls: 'bg-cyan-500/15 text-cyan-400',
      title: `${r.staffName} • ${r.dateIso} → ${r.requestedStatus}`,
      subtitle: r.reason || 'Missed punch / outdoor visit',
    })),
    ...pendingClaims.map((c) => ({
      key: `claim:${c.id}`,
      id: c.id,
      kind: 'claim' as const,
      requesterName: c.staffName,
      badge: 'EXPENSE',
      badgeCls: 'bg-amber-500/15 text-amber-400',
      title: `${c.staffName} • ${c.category} • ${inr(c.amount)} (${c.billDate})`,
      subtitle: c.notes || c.receiptRef || 'Expense reimbursement claim',
    })),
    ...pendingRevs.map((r) => ({
      key: `revision:${r.id}`,
      id: r.id,
      kind: 'revision' as const,
      requesterName: r.staffName,
      badge: 'SALARY REVISION',
      badgeCls: 'bg-violet-500/15 text-violet-400',
      title: `${r.staffName} (${r.empCode}) • ${inr(r.previousGross)} → ${inr(r.revisedGross)} (${r.hikePercent >= 0 ? '+' : ''}${r.hikePercent}%) w.e.f ${r.effectiveDate}`,
      subtitle: `${r.modeLabel ? `${r.modeLabel} • ` : ''}${r.revisedBasic ? `Basic ${inr(r.revisedBasic)} / HRA ${inr(r.revisedHra ?? 0)} / Spl ${inr(r.revisedSpecial ?? 0)} • ` : ''}Req by ${r.requestedBy} • ${r.reason}`,
    })),
    ...pendingProfiles.map((p) => ({
      key: `profile:${p.id}`,
      id: p.id,
      kind: 'profile' as const,
      requesterName: p.staffName,
      badge: 'PROFILE UPDATE',
      badgeCls: 'bg-fuchsia-500/15 text-fuchsia-400',
      title: `${p.staffName} • ${p.field}: ${p.oldValue || '—'} → ${p.newValue}${p.newIfsc ? ` (${p.newIfsc})` : ''}`,
      subtitle: p.reason || 'Self-service update request',
    })),
    ...pendingAdvs.map((a) => ({
      key: `advance:${a.id}`,
      id: a.id,
      kind: 'advance' as const,
      requesterName: a.associateName,
      badge: 'SALARY ADVANCE',
      badgeCls: 'bg-orange-500/15 text-orange-400',
      title: `${a.associateName} (${a.empCode}) • ${a.type} • ${inr(a.principalAmount)} (EMI ${inr(a.monthlyEmi)}/mo)`,
      subtitle: `Req by ${a.requestedBy || a.associateName} • ${a.reason || 'Staff advance'}`,
    })),
    ...pendingResigns.map((r) => ({
      key: `resignation:${r.id}`,
      id: r.id,
      kind: 'resignation' as const,
      requesterName: r.staffName,
      badge: 'RESIGNATION',
      badgeCls: 'bg-rose-500/15 text-rose-400',
      title: `${r.staffName} (${r.empCode}) • Requested LWD: ${r.requestedLwd}`,
      subtitle: `Resigned ${r.resignDate} • ${r.reason}`,
    })),
    ...pendingFnfs.map((f) => ({
      key: `fnf:${f.id}`,
      id: f.id,
      kind: 'fnf' as const,
      requesterName: f.fullName,
      badge: 'F&F SETTLEMENT',
      badgeCls: 'bg-emerald-500/15 text-emerald-400',
      title: `${f.fullName} (${f.empCode}) • ${f.exitReason} • LWD ${f.lastWorkingDay}`,
      subtitle: `Worked ${f.workedDaysInExitMonth}d • EL ${f.unavailedLeaveDays}d • Due ${f.fnfDueDate}`,
    })),
  ];

  const visibleItems = kindFilter === 'all' ? allItems : allItems.filter((it) => it.kind === kindFilter);
  const allVisibleSelected =
    visibleItems.length > 0 && visibleItems.every((it) => selectedKeys.includes(it.key));

  const applyDecisions = (
    keys: string[],
    decision: 'Approved' | 'Rejected',
    remark?: string,
    overrideSelfApproval = false
  ) => {
    if (!guard() || keys.length === 0) return;
    const targets = allItems.filter((it) => keys.includes(it.key));
    const selfItems = targets.filter(
      (it) =>
        evaluateMakerCheckerGuard({
          actor: activeUser,
          requesterName: it.requesterName,
          decision,
        }).isSelfApproval
    );
    if (selfItems.length > 0 && !overrideSelfApproval) {
      if (activeUser.role !== 'Super Admin') {
        toast(
          'Maker–Checker Guard',
          `You cannot ${decision.toLowerCase()} your own request (${selfItems.length} item(s)). Route to another approver or Super Admin.`,
          'warning'
        );
        return;
      }
      setOverrideDialog({ keys, decision, remark, selfCount: selfItems.length });
      return;
    }
    const cleanRemark = remark?.trim();
    const keySet = new Set(keys);
    const basicRatio = Math.max(0.5, (readMasterRules().statutory.basicPctOfCtcFloor || 51) / 100);

    updateBundle((prev) => {
      const nextLeavesMap = { ...prev.leavesMap };
      const nextAtt = { ...prev.attendanceMap };
      let nextStaff = [...prev.staff];

      const nextLeaveEntries = prev.leaveEntries.map((l) =>
        keySet.has(`leave:${l.id}`) && l.status === 'Pending'
          ? { ...l, status: decision, approvedBy: stamp, approvedOn: today }
          : l
      );
      const syncedLeavesMap = syncCoreLeavesMapFromEntries(nextLeaveEntries, nextLeavesMap);

      const nextRegs = prev.regularizations.map((r) => {
        if (!keySet.has(`reg:${r.id}`) || r.status !== 'Pending') return r;
        if (decision === 'Approved') {
          const cycMap = { ...(nextAtt[r.cycle] ?? {}) };
          const stMap = { ...(cycMap[r.staffId] ?? {}) };
          stMap[r.dateIso] = {
            status: r.requestedStatus,
            otHours: r.otHours,
            note: `Regularized by ${stamp}`,
          };
          cycMap[r.staffId] = stMap;
          nextAtt[r.cycle] = cycMap;
        }
        return { ...r, status: decision, approvedBy: stamp, approvedOn: today };
      });

      const nextClaims = prev.claims.map((c) =>
        keySet.has(`claim:${c.id}`) && c.status === 'Pending'
          ? { ...c, status: decision, approvedBy: stamp, approvedOn: today }
          : c
      );

      const nextRevs = prev.salaryRevisions.map((r) => {
        if (!keySet.has(`revision:${r.id}`) || r.status !== 'Pending') return r;
        const isEffectiveNow = !r.effectiveDate || r.effectiveDate <= today;
        if (decision === 'Approved' && isEffectiveNow) {
          nextStaff = nextStaff.map((s) => {
            if (s.id !== r.staffId) return s;
            const basic = r.revisedBasic ?? Math.round(r.revisedGross * basicRatio);
            const hra = r.revisedHra ?? Math.round(basic * 0.4);
            const specialAllowance =
              r.revisedSpecial ?? Math.max(0, r.revisedGross - basic - hra);
            const customComponents = r.customComponents ?? s.salaryStructure.customComponents;
            const esicLimit = s.isPwd
              ? STATUTORY_2026.ESIC_PWD_CEILING
              : STATUTORY_2026.ESIC_GENERAL_CEILING;
            const isPeriodStart = today.endsWith('-04-01') || today.endsWith('-10-01');
            const wasEsic = Boolean(
              s.esicNumber ||
                (s.esicLockedUntil && s.esicLockedUntil >= today) ||
                (s.salaryStructure.basic > 0 && s.salaryStructure.basic <= esicLimit)
            );
            const nextEsicLock =
              basic > 0 && basic <= esicLimit
                ? getActiveEsicLockExpiryIso(today)
                : wasEsic && !isPeriodStart
                ? s.esicLockedUntil && s.esicLockedUntil >= today
                  ? s.esicLockedUntil
                  : getActiveEsicLockExpiryIso(today)
                : isPeriodStart
                ? null
                : s.esicLockedUntil;
            return {
              ...s,
              monthlyGross: r.revisedGross,
              esicLockedUntil: nextEsicLock,
              salaryStructure: {
                basic,
                hra,
                specialAllowance,
                customComponents,
              },
            };
          });
        }
        return { ...r, status: decision, approvedBy: stamp, approvedOn: today };
      });

      const nextProfiles = prev.profileChangeRequests.map((p) => {
        if (!keySet.has(`profile:${p.id}`) || p.status !== 'Pending') return p;
        if (decision === 'Approved') {
          nextStaff = nextStaff.map((s) => {
            if (s.id !== p.staffId) return s;
            if (p.field === 'fullName') return { ...s, fullName: p.newValue };
            if (p.field === 'mobileNumber') return { ...s, mobileNumber: p.newValue };
            if (p.field === 'residentialAddress') return { ...s, residentialAddress: p.newValue };
            if (p.field === 'bankAccount') {
              return {
                ...s,
                bankAccountNumber: p.newValue,
                bankAccountLast4: p.newValue.slice(-4),
                ifscCode: p.newIfsc || s.ifscCode,
              };
            }
            return s;
          });
        }
        return { ...p, status: decision, approvedBy: stamp, approvedOn: today };
      });

      const nextAdvances = prev.advances.map((a) =>
        keySet.has(`advance:${a.id}`) && a.approvalStatus === 'Pending'
          ? {
              ...a,
              approvalStatus: decision,
              status: decision === 'Rejected' ? ('Settled' as const) : ('Active' as const),
              approvedBy: stamp,
              approvedOn: today,
            }
          : a
      );

      const nextResigns = prev.resignations.map((r) => {
        if (!keySet.has(`resignation:${r.id}`) || r.status !== 'Pending') return r;
        if (decision === 'Approved') {
          nextStaff = nextStaff.map((s) =>
            s.id === r.staffId ? { ...s, status: 'Notice Period' as const } : s
          );
        }
        return {
          ...r,
          status: decision === 'Approved' ? ('Accepted' as const) : ('Rejected' as const),
          approvedBy: stamp,
          approvedOn: today,
          approvedLwd: r.requestedLwd,
        };
      });

      const nextFnfs = prev.fnfs.map((f) =>
        keySet.has(`fnf:${f.id}`) && f.status === 'In Progress'
          ? {
              ...f,
              status: decision === 'Approved' ? ('Approved' as const) : ('Needs Revision' as const),
            }
          : f
      );

      return {
        ...prev,
        staff: nextStaff,
        leavesMap: syncedLeavesMap,
        attendanceMap: nextAtt,
        leaveEntries: nextLeaveEntries,
        regularizations: nextRegs,
        claims: nextClaims,
        salaryRevisions: nextRevs,
        profileChangeRequests: nextProfiles,
        advances: nextAdvances,
        resignations: nextResigns,
        fnfs: nextFnfs,
      };
    });

    setSelectedKeys((prev) => prev.filter((k) => !keySet.has(k)));
    emitApprovalDecisionEvent({
      actor: stamp,
      domain: 'leave',
      entityIds: targets.map((t) => t.id),
      decision,
      remark: cleanRemark,
      superAdminOverride: overrideSelfApproval,
    });
    logAudit(
      stamp,
      `${decision} ${keys.length} Core Team approval item(s)${overrideSelfApproval ? ' [Super Admin Self-Override]' : ''}${cleanRemark ? ` • Remark: ${cleanRemark}` : ''}`
    );
    toast(
      keys.length === 1 ? `Request ${decision}` : `Bulk ${decision} (${keys.length} items)`,
      `Processed by ${activeUser.role}.`,
      decision === 'Approved' ? 'success' : 'warning'
    );
  };

  const triggerReject = (keys: string[]): void => {
    if (!guard() || keys.length === 0) return;
    setRejectDialog({ keys, remark: '' });
  };

  const toggleSelect = (key: string) => {
    setSelectedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  return (
    <div className="space-y-4">
      <ApproverGateBanner canApprove={canApprove} dark={dark} />

      <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${card}`}>
        <div>
          <h3 className="text-sm font-extrabold">Core Team Approval Queue ({allItems.length} Pending)</h3>
          <p className={`text-[11px] ${muted}`}>
            All 8 approval categories routed here: Leaves, Regularizations, Expenses, Salary Revisions, Profile/Bank, Advances, Resignations &amp; F&amp;F.
          </p>
        </div>
        <span className="rounded-full bg-indigo-500/15 px-3 py-1 text-[11px] font-bold text-indigo-400">
          Active Approver: {activeUser.fullName} ({activeUser.role})
        </span>
      </div>

      {allItems.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', `All (${allItems.length})`],
                ['leave', `Leaves (${pendingLeaves.length})`],
                ['reg', `Att. Reg (${pendingRegs.length})`],
                ['claim', `Expenses (${pendingClaims.length})`],
                ['revision', `Revisions (${pendingRevs.length})`],
                ['profile', `Profile (${pendingProfiles.length})`],
                ['advance', `Advances (${pendingAdvs.length})`],
                ['resignation', `Resignations (${pendingResigns.length})`],
                ['fnf', `F&F (${pendingFnfs.length})`],
              ] as const
            )
              .filter(([k]) => k === 'all' || allItems.some((it) => it.kind === k))
              .map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={`rounded-xl px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    kindFilter === k
                      ? 'bg-indigo-600 text-white'
                      : `border ${bdr} ${muted} hover:text-indigo-400`
                  }`}
                >
                  {lbl}
                </button>
              ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={(e) =>
                  setSelectedKeys(
                    e.target.checked
                      ? Array.from(new Set([...selectedKeys, ...visibleItems.map((it) => it.key)]))
                      : selectedKeys.filter((k) => !visibleItems.some((it) => it.key === k))
                  )
                }
              />
              <span>Select All ({visibleItems.length})</span>
            </label>
            <button
              type="button"
              disabled={!canApprove || selectedKeys.length === 0}
              onClick={() => applyDecisions(selectedKeys, 'Approved')}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              Bulk Approve ({selectedKeys.length})
            </button>
            <button
              type="button"
              disabled={!canApprove || selectedKeys.length === 0}
              onClick={() => triggerReject(selectedKeys)}
              className="rounded-xl bg-rose-600/85 hover:bg-rose-500 disabled:opacity-40 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              Bulk Reject ({selectedKeys.length})
            </button>
          </div>
        </div>
      )}

      {visibleItems.length === 0 ? (
        <div className={`rounded-2xl border p-10 text-center space-y-1.5 ${card}`}>
          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
          <div className="font-bold text-sm">All Core Team Approvals Clear</div>
          <div className={`text-xs ${muted}`}>
            Leaves, regularizations, expenses, salary revisions, advances, resignations, profile updates, and F&amp;F items will appear here when submitted.
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleItems.map((it) => {
            const checked = selectedKeys.includes(it.key);
            return (
              <div
                key={it.key}
                className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${card} ${
                  checked ? 'border-indigo-500/60 bg-indigo-500/5' : ''
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelect(it.key)}
                    className="mt-1 cursor-pointer"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${it.badgeCls}`}>
                        {it.badge}
                      </span>
                      <span className="font-bold text-xs">{it.title}</span>
                    </div>
                    <div className={`text-[11px] mt-0.5 ${muted}`}>{it.subtitle}</div>
                  </div>
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={!canApprove}
                    onClick={() => applyDecisions([it.key], 'Approved')}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={!canApprove}
                    onClick={() => triggerReject([it.key])}
                    className="rounded-lg bg-rose-600/80 hover:bg-rose-500 disabled:opacity-40 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {rejectDialog && (
        <Modal
          title={`Confirm Rejection (${rejectDialog.keys.length} item${rejectDialog.keys.length === 1 ? '' : 's'})`}
          subtitle="Rejection remarks are mandatory and stamped into the Audit Trail."
          onClose={() => setRejectDialog(null)}
          dark={dark}
          size="sm"
          isDirty={rejectDialog.remark.trim().length > 0}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!rejectDialog.remark.trim()) return;
              const { keys, remark } = rejectDialog;
              setRejectDialog(null);
              applyDecisions(keys, 'Rejected', remark);
            }}
            className="space-y-3"
          >
            <div>
              <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Rejection Reason / Remark *</label>
              <textarea
                required
                rows={3}
                value={rejectDialog.remark}
                onChange={(e) => setRejectDialog({ ...rejectDialog, remark: e.target.value })}
                placeholder="State the reason clearly for the requester and audit trail..."
                className={`w-full rounded-xl border p-2.5 text-xs outline-none ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectDialog(null)} className={`rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" disabled={!rejectDialog.remark.trim()} className="rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-4 py-2 font-bold text-white cursor-pointer">Confirm Reject</button>
            </div>
          </form>
        </Modal>
      )}

      {overrideDialog && (
        <Modal
          title="Maker–Checker Separation Override"
          subtitle="Self-approval detected in selection. Super Admin explicit confirmation is required."
          onClose={() => setOverrideDialog(null)}
          dark={dark}
          size="sm"
        >
          <div className="space-y-3 text-xs">
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>
                <strong>{overrideDialog.selfCount}</strong> item(s) belong to <strong>{activeUser.fullName}</strong>. Proceeding records a <strong>[Super Admin Self-Override]</strong> entry in the Audit Log.
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOverrideDialog(null)} className={`rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button
                type="button"
                onClick={() => {
                  const { keys, decision, remark } = overrideDialog;
                  setOverrideDialog(null);
                  applyDecisions(keys, decision, remark, true);
                }}
                className="rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                Confirm Super Admin Override
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

// ============================================================================
// 2. ATTENDANCE & LEAVES PANEL
// ============================================================================
export const CoreTeamAttendanceLeavesPanel: React.FC<
  PanelProps & { view?: 'all' | 'attendance' | 'leaves' }
> = ({ dark, canApprove, view = 'all' }) => {
  const { activeCycle, activeUser, logAudit, toast } = useWorkspace();
  const { staff, leavesMap, memberLeavePolicies, hqLeavePolicy, hqHolidays, leaveEntries, attendanceMap, regularizations, updateBundle } = useInternalStaff();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [selectedStaffId, setSelectedStaffId] = useState<string>(() => staff[0]?.id ?? '');
  const activeMember = staff.find((s) => s.id === selectedStaffId) ?? staff[0];

  const grid = useMemo(() => {
    if (!activeMember) return {};
    const existing = attendanceMap[activeCycle]?.[activeMember.id] ?? {};
    const built = buildDefaultDailyGrid(activeMember, activeCycle, DEFAULT_HOLIDAY_CONFIG, existing, undefined, 1);
    const yr = Number.parseInt(activeCycle.split(' ')[1] || '2026', 10) || 2026;
    const mandatoryMap = new Map(
      getCoreHolidaysFiltered(hqHolidays, yr, activeMember.location || 'ALL', activeMember.state)
        .filter((h) => h.type === 'Mandatory')
        .map((h) => [h.dateIso, h.name])
    );
    if (mandatoryMap.size === 0) return built;
    const next = { ...built };
    for (const [dateIso, holName] of mandatoryMap.entries()) {
      if (dateIso in next && !existing[dateIso]) {
        next[dateIso] = {
          ...next[dateIso],
          status: 'H',
          note: `Holiday: ${holName}`,
        };
      }
    }
    return next;
  }, [activeMember, activeCycle, attendanceMap, hqHolidays]);

  const summary = useMemo(() => {
    if (!activeMember) return null;
    return summarizeDailyAttendance(activeMember, activeCycle, grid, DEFAULT_HOLIDAY_CONFIG, undefined, 1);
  }, [activeMember, activeCycle, grid]);

  const cycleStatusOrder: AttendanceStatusCode[] = ['P', 'A', 'HD', 'L', 'WO', 'H', 'OT'];

  const toggleDay = (dateIso: string) => {
    if (!activeMember) return;
    const cur = grid[dateIso]?.status ?? 'P';
    const next = cycleStatusOrder[(cycleStatusOrder.indexOf(cur) + 1) % cycleStatusOrder.length];
    updateBundle((prev) => {
      const cyc = { ...(prev.attendanceMap[activeCycle] ?? {}) };
      const st = { ...(cyc[activeMember.id] ?? grid) };
      st[dateIso] = {
        ...st[dateIso],
        status: next,
        otHours: next === 'OT' ? 2 : 0,
      };
      cyc[activeMember.id] = st;
      return { ...prev, attendanceMap: { ...prev.attendanceMap, [activeCycle]: cyc } };
    });
  };

  const syncToPayroll = () => {
    if (!activeMember || !summary) return;
    updateBundle((prev) => ({
      ...prev,
      cycleOverrides: {
        ...prev.cycleOverrides,
        [activeCycle]: {
          ...(prev.cycleOverrides[activeCycle] ?? {}),
          [activeMember.id]: {
            ...(prev.cycleOverrides[activeCycle]?.[activeMember.id] ?? {}),
            payableDays: summary.computedPayableDays,
            overtimeHours: summary.otHours,
          },
        },
      },
    }));
    logAudit(activeUser.fullName, `Synced Core Team attendance (${summary.computedPayableDays}d, ${summary.otHours}h OT) for ${activeMember.fullName}`);
    toast('Synced to Core Payroll', `${activeMember.fullName}: ${summary.computedPayableDays} payable days pushed to ${activeCycle}.`);
  };

  const decideLeave = (entry: InternalLeaveEntry, status: 'Approved' | 'Rejected') => {
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can approve Core Team leaves.', 'warning');
      return;
    }
    const stamp = `${activeUser.fullName} (${activeUser.role})`;
    updateBundle((prev) => {
      const nextEntries = prev.leaveEntries.map((x) =>
        x.id === entry.id ? { ...x, status, approvedBy: stamp, approvedOn: getTodayIso() } : x
      );
      const nextLeavesMap = syncCoreLeavesMapFromEntries(nextEntries, prev.leavesMap);
      return { ...prev, leaveEntries: nextEntries, leavesMap: nextLeavesMap };
    });
    logAudit(stamp, `${status} Core Team leave for ${entry.staffName}`);
    toast(`Leave ${status}`, `${entry.staffName} updated.`);
  };

  const dates = Object.keys(grid).sort();

  return (
    <div className="space-y-4">
      <ApproverGateBanner canApprove={canApprove} dark={dark} />

      {(view === 'all' || view === 'attendance') && (
      <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-extrabold">Daily Attendance Register — {activeCycle}</h3>
            <p className={`text-[11px] ${muted}`}>Click any day cell to cycle P → A → HD → L → WO → H → OT, then sync payable days to payroll.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeMember?.id ?? ''}
              onChange={(e) => setSelectedStaffId(e.target.value)}
              className={`rounded-xl border px-3 py-1.5 text-xs ${inp}`}
            >
              {staff.map((s) => (
                <option key={s.id} value={s.id}>{s.fullName} ({s.empCode})</option>
              ))}
            </select>
            <button
              type="button"
              onClick={syncToPayroll}
              disabled={!activeMember}
              className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              Sync Payable Days to Payroll
            </button>
          </div>
        </div>

        {summary && (
          <div className="flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-bold text-emerald-400">Present: {summary.presentDays}</span>
            <span className="rounded-lg bg-rose-500/15 px-2.5 py-1 font-bold text-rose-400">Absent: {summary.absentDays}</span>
            <span className="rounded-lg bg-amber-500/15 px-2.5 py-1 font-bold text-amber-400">Half-Day: {summary.halfDays}</span>
            <span className="rounded-lg bg-cyan-500/15 px-2.5 py-1 font-bold text-cyan-400">Leaves: {summary.leaveDays}</span>
            <span className="rounded-lg bg-indigo-500/15 px-2.5 py-1 font-bold text-indigo-400">Computed Payable: {summary.computedPayableDays}/{summary.totalDays}</span>
          </div>
        )}

        <div className="grid grid-cols-7 sm:grid-cols-10 lg:grid-cols-11 gap-1.5">
          {dates.map((d) => {
            const st = grid[d]?.status ?? 'P';
            const cls =
              st === 'P'
                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                : st === 'A'
                ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                : st === 'HD' || st === 'OT'
                ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                : st === 'L'
                ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30'
                : 'bg-slate-500/15 text-slate-400 border-slate-500/30';
            return (
              <button
                key={d}
                type="button"
                title={grid[d]?.note || d}
                onClick={() => toggleDay(d)}
                className={`rounded-lg border p-1.5 text-center cursor-pointer transition hover:opacity-80 ${cls}`}
              >
                <div className="text-[9px] font-mono opacity-80">{d.slice(8)}</div>
                <div className="text-xs font-extrabold">{st}</div>
              </button>
            );
          })}
        </div>
      </div>

      )}

      {(view === 'all' || view === 'leaves') && (
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={`rounded-2xl border p-4 space-y-2 ${card}`}>
          <h4 className="text-xs font-extrabold">Core Team Leave Balances (Per-Member Configured Entitlements)</h4>
          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-left text-xs">
              <thead className={`border-b text-[10px] uppercase ${bdr} ${muted}`}>
                <tr>
                  <th className="p-2">Member</th>
                  <th className="p-2 text-right">CL Bal</th>
                  <th className="p-2 text-right">SL Bal</th>
                  <th className="p-2 text-right">EL Bal</th>
                  <th className="p-2 text-right">OPT Bal</th>
                  <th className="p-2 text-right">ML / PTL / CO / OPL</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {staff.map((s) => {
                  const used = getCoreUnifiedLeaveUsage(leaveEntries, leavesMap, s.id);
                  const pol = getCoreMemberLeavePolicy(memberLeavePolicies, s.id, s.gender, hqLeavePolicy, s.state);
                  const optQ = pol.optApplicable !== false ? pol.optionalLeaves ?? 2 : 0;
                  const extras = [
                    pol.mlApplicable ? `ML ${pol.maternityWeeks}w` : null,
                    pol.ptlApplicable ? `PTL ${pol.paternityLeaves}d` : null,
                    pol.coApplicable ? 'CO' : null,
                    pol.oplApplicable !== false ? `OPL(${used.OPL})` : null,
                  ].filter(Boolean);
                  return (
                    <tr key={s.id}>
                      <td className="p-2 font-bold">{s.fullName}</td>
                      <td className="p-2 text-right font-mono">
                        {pol.clApplicable ? `${Math.max(0, pol.casualLeaves - used.CL)}/${pol.casualLeaves}` : 'N/A'}
                      </td>
                      <td className="p-2 text-right font-mono">
                        {pol.slApplicable ? `${Math.max(0, pol.sickLeaves - used.SL)}/${pol.sickLeaves}` : 'N/A'}
                      </td>
                      <td className="p-2 text-right font-mono">
                        {pol.elApplicable ? `${Math.max(0, pol.earnedLeaves - used.EL)}/${pol.earnedLeaves}` : 'N/A'}
                      </td>
                      <td className="p-2 text-right font-mono text-amber-300">
                        {pol.optApplicable !== false ? `${Math.max(0, optQ - used.OPT)}/${optQ}` : 'N/A'}
                      </td>
                      <td className={`p-2 text-right font-mono text-[10px] ${muted}`}>
                        {extras.join(' • ') || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className={`rounded-2xl border p-4 space-y-2 ${card}`}>
          <h4 className="text-xs font-extrabold">Leave Applications ({leaveEntries.length}) & Regularizations ({regularizations.length})</h4>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {leaveEntries.map((l) => (
              <div key={l.id} className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 text-xs ${bdr}`}>
                <div>
                  <div className="font-bold">{l.staffName} • {l.leaveType} ({l.days}d)</div>
                  <div className={`text-[10px] ${muted}`}>{l.fromDate} → {l.toDate} • {l.reason}</div>
                  {l.approvedBy && <div className={`text-[9px] ${muted}`}>By: {l.approvedBy}</div>}
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusPill status={l.status} />
                  {l.status === 'Pending' && (
                    <>
                      <button type="button" disabled={!canApprove} onClick={() => decideLeave(l, 'Approved')} className="text-emerald-400 disabled:opacity-40 cursor-pointer"><CheckCircle2 className="w-4 h-4" /></button>
                      <button type="button" disabled={!canApprove} onClick={() => decideLeave(l, 'Rejected')} className="text-rose-400 disabled:opacity-40 cursor-pointer"><XCircle className="w-4 h-4" /></button>
                    </>
                  )}
                </div>
              </div>
            ))}
            {leaveEntries.length === 0 && <div className={`text-xs py-6 text-center ${muted}`}>No Core Team leave requests yet.</div>}
          </div>
        </div>
      </div>
      )}
    </div>
  );
};

// ============================================================================
// 3. EXPENSES & REIMBURSEMENTS PANEL (EXACT ASSOCIATE REIMBURSEMENTS PARITY)
// ============================================================================
const CORE_EXPENSE_CAPS: Record<InternalExpenseClaim['category'], number> = {
  Travel: 15_000,
  Meals: 3_000,
  'Software / Internet': 2_500,
  'Office Supplies': 5_000,
  Other: 5_000,
};

export const CoreTeamExpensesPanel: React.FC<PanelProps> = ({ dark, canApprove, headerSlot }) => {
  const { activeCycle, activeUser, logAudit, toast } = useWorkspace();
  const { staff, claims, updateBundle } = useInternalStaff();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [subTab, setSubTab] = useState<'all' | 'pending' | 'payout'>('all');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'ALL' | InternalExpenseClaim['category']>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | InternalExpenseClaim['status']>('ALL');
  const [selIds, setSelIds] = useState<string[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [smartBulkClaimsOpen, setSmartBulkClaimsOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [receiptMetaMap, setReceiptMetaMap] = useState<Record<string, ClaimReceiptMeta>>({});

  useEffect(() => {
    void listAllClaimReceiptMeta().then(setReceiptMetaMap);
  }, [claims.length]);

  const [form, setForm] = useState({
    staffId: staff[0]?.id ?? '',
    category: 'Travel' as InternalExpenseClaim['category'],
    billDate: getTodayIso(),
    amount: 1_500,
    receiptRef: 'CORE-EXP-2026',
    notes: '',
  });

  const receiptFreq = useMemo(() => {
    return claims.reduce<Record<string, number>>((acc, c) => {
      const k = (c.receiptRef || '').trim().toUpperCase();
      if (k) acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {});
  }, [claims]);

  const visibleClaims = useMemo(() => {
    const q = search.trim().toLowerCase();
    return claims.filter((c) => {
      if (subTab === 'pending' && c.status !== 'Pending') return false;
      if (subTab === 'payout' && c.status !== 'Approved' && c.status !== 'Paid') return false;
      if (catFilter !== 'ALL' && c.category !== catFilter) return false;
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (!q) return true;
      return `${c.staffName} ${c.department} ${c.id} ${c.category} ${c.receiptRef || ''} ${c.notes}`
        .toLowerCase()
        .includes(q);
    });
  }, [claims, subTab, catFilter, statusFilter, search]);

  const allSelected = visibleClaims.length > 0 && visibleClaims.every((c) => selIds.includes(c.id));

  const openSubmitModal = () => {
    setEditingId(null);
    setForm({
      staffId: staff[0]?.id ?? '',
      category: 'Travel',
      billDate: getTodayIso(),
      amount: 1_500,
      receiptRef: `CORE-${Date.now().toString().slice(-4)}`,
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (c: InternalExpenseClaim) => {
    setEditingId(c.id);
    setForm({
      staffId: c.staffId,
      category: c.category,
      billDate: c.billDate,
      amount: c.amount,
      receiptRef: c.receiptRef || '',
      notes: c.notes || '',
    });
    setModalOpen(true);
  };

  const saveClaim = (e: React.FormEvent) => {
    e.preventDefault();
    const member = staff.find((s) => s.id === form.staffId);
    if (!member || form.amount <= 0 || !form.receiptRef.trim()) {
      toast('Invalid Claim', 'Select a member, enter amount > ₹0 and a valid Receipt Ref.', 'warning');
      return;
    }
    if (editingId) {
      updateBundle((prev) => ({
        ...prev,
        claims: prev.claims.map((c) =>
          c.id === editingId
            ? {
                ...c,
                staffId: member.id,
                staffName: member.fullName,
                department: member.department || 'Core Team',
                category: form.category,
                billDate: form.billDate || getTodayIso(),
                amount: Math.round(form.amount),
                receiptRef: form.receiptRef.trim().toUpperCase(),
                notes: form.notes.trim(),
              }
            : c
        ),
      }));
      logAudit(activeUser.fullName, `Edited Core Team expense claim ${editingId} (${inr(form.amount)})`);
      toast('Claim Updated', `Updated expense claim for ${member.fullName}.`);
    } else {
      const item: InternalExpenseClaim = {
        id: mintId('cexp'),
        staffId: member.id,
        staffName: member.fullName,
        department: member.department || 'Core Team',
        category: form.category,
        billDate: form.billDate || getTodayIso(),
        amount: Math.round(form.amount),
        receiptRef: form.receiptRef.trim().toUpperCase(),
        notes: form.notes.trim(),
        status: 'Pending',
      };
      updateBundle((prev) => ({ ...prev, claims: [item, ...prev.claims] }));
      logAudit(activeUser.fullName, `Logged Core Team expense claim (${inr(item.amount)}) for ${member.fullName}`);
      toast('Claim Submitted', 'Queued for Super Admin / HR Head approval.');
    }
    setModalOpen(false);
    setEditingId(null);
  };

  const applyBulkStatus = (ids: string[], status: InternalExpenseClaim['status']) => {
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can approve/pay Core Team expenses.', 'warning');
      return;
    }
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const stamp = `${activeUser.fullName} (${activeUser.role})`;
    const today = getTodayIso();
    updateBundle((prev) => ({
      ...prev,
      claims: prev.claims.map((c) =>
        idSet.has(c.id)
          ? {
              ...c,
              status,
              approvedBy: status === 'Approved' || status === 'Rejected' ? stamp : c.approvedBy ?? stamp,
              approvedOn: status === 'Approved' || status === 'Rejected' ? today : c.approvedOn,
              paidOn: status === 'Paid' ? today : c.paidOn,
            }
          : c
      ),
    }));
    logAudit(stamp, `Marked ${ids.length} Core Team expense claim(s) as ${status}`);
    toast(`Updated (${ids.length} Claim${ids.length === 1 ? '' : 's'})`, `Status set to ${status}.`);
    setSelIds([]);
  };

  const handleBulkDelete = () => {
    if (!canDeleteRecord(activeUser)) {
      toast('Super Admin Required', 'Only Super Admin can delete Core Team expense claims.', 'warning');
      return;
    }
    if (selIds.length === 0) return;
    const idSet = new Set(selIds);
    updateBundle((prev) => ({
      ...prev,
      claims: prev.claims.filter((c) => !idSet.has(c.id)),
    }));
    logAudit(activeUser.fullName, `Bulk deleted ${selIds.length} Core Team expense claim(s)`);
    toast('Claims Deleted', `Removed ${selIds.length} Core Team claim(s).`, 'warning');
    setSelIds([]);
  };

  const exportCsv = () => {
    if (visibleClaims.length === 0) {
      toast('No Claims to Export', 'Submit at least one claim first.', 'warning');
      return;
    }
    const headers = ['ClaimId', 'EmpCode', 'Member', 'Department', 'Category', 'BillDate', 'ReceiptRef', 'AmountINR', 'PolicyStatus', 'Status', 'ApprovedBy', 'Notes'];
    const rows = visibleClaims.map((c) => {
      const m = staff.find((s) => s.id === c.staffId);
      const overCap = c.amount > CORE_EXPENSE_CAPS[c.category];
      return [c.id, m?.empCode || 'CORE', c.staffName, c.department, c.category, c.billDate, c.receiptRef || '', c.amount, overCap ? 'Over Policy Cap' : 'Within Policy', c.status, c.approvedBy || '', c.notes];
    });
    const csv = [headers.join(','), ...rows.map((r) => r.map((x) => csvQuote(x)).join(','))].join('\n');
    downloadFile(`Apxio_CoreTeam_Reimbursements_${subTab}_${activeCycle.replace(/\s+/g, '_')}.csv`, csv, 'text/csv;charset=utf-8;');
    toast('Core Team Claims Exported', `${visibleClaims.length} rows downloaded.`);
  };

  const exportNeftBatch = () => {
    const approved = claims.filter((c) => c.status === 'Approved');
    if (approved.length === 0) {
      toast('No Approved Claims', 'Approve at least one Core Team claim to generate NEFT payout.', 'warning');
      return;
    }
    const rows = approved.map((c) => {
      const m = staff.find((s) => s.id === c.staffId);
      const acc = (m?.bankAccountNumber ?? '').replace(/\D/g, '').length >= 9 ? m!.bankAccountNumber : `XXXX${m?.bankAccountLast4 ?? '0000'}`;
      return `${c.id},${m?.empCode ?? 'CORE'},"${c.staffName}",${acc},${m?.ifscCode ?? ''},${c.amount},"${c.receiptRef || ''}"`;
    });
    downloadFile(
      `Apxio_CoreTeam_Reimb_NEFT_${activeCycle.replace(/\s+/g, '_')}.csv`,
      ['ClaimId,EmpCode,CoreMember,BankAccount,IFSC,NetClaimINR,ReceiptRef', ...rows].join('\n'),
      'text/csv'
    );
    toast('NEFT Batch Downloaded', `${approved.length} approved Core Team claims ready for bank upload.`);
  };

  const totalAmt = claims.reduce((s, c) => s + c.amount, 0);
  const pendingAmt = claims.filter((c) => c.status === 'Pending').reduce((s, c) => s + c.amount, 0);
  const approvedPaidAmt = claims.filter((c) => c.status === 'Approved' || c.status === 'Paid').reduce((s, c) => s + c.amount, 0);
  const overCapCount = claims.filter((c) => c.amount > CORE_EXPENSE_CAPS[c.category]).length;

  return (
    <div className="space-y-4">
      {/* Clean Page Header — Exact Parity with External Associates Reimbursements */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Reimbursements &amp; Claims — Core Team</h1>
          <PageInfoPopover
            dark={dark}
            summary="Internal staff expense approvals, policy caps & NEFT payout batches (zero Client Billing)"
            items={[
              'Automatically flags Over-Policy-Cap claims and Duplicate Receipt Ref numbers before payout',
              'Approvals restricted to Super Admin / HR Head — never leaked to Client Portal or Client Billing',
              'Exports Approved NEFT Payout Batches and filtered CSV registers',
            ]}
          />
        </div>
      </div>

      {/* Balanced Scope & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>{headerSlot}</div>
        <div className="flex flex-wrap items-center gap-2">
          <ActionMenu
            label={selIds.length > 0 ? `Batch Studio (${selIds.length})` : 'Batch Studio'}
            icon={<Layers className="w-3.5 h-3.5 text-cyan-400" />}
            dark={dark}
            items={[
              {
                label: 'Bulk Upload / Update Claims (CSV / Excel)',
                subtitle: 'Create or batch-edit Core Team expense claims via Smart Bulk Upload',
                icon: <Upload className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () => setSmartBulkClaimsOpen(true),
              },
              {
                label: 'Export Current Tab (.csv)',
                subtitle: `${visibleClaims.length} filtered claim row(s)`,
                icon: <Download className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: exportCsv,
              },
              {
                label: 'Approved NEFT Payout Batch (.csv)',
                subtitle: 'Bank upload sheet for all Approved Core Team claims',
                icon: <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-400" />,
                onClick: exportNeftBatch,
              },
              ...(canDeleteRecord(activeUser)
                ? [
                    {
                      label: selIds.length > 0 ? `Delete Selected (${selIds.length})` : 'Delete Selected (Select rows first)',
                      icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                      disabled: selIds.length === 0,
                      onClick: handleBulkDelete,
                    },
                  ]
                : []),
            ]}
          />
          <button
            type="button"
            onClick={openSubmitModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Submit Claim
          </button>
        </div>
      </div>

      <ApproverGateBanner canApprove={canApprove} dark={dark} />

      {/* 4 KPI Cards (Matches Associate Reimbursements Position) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Total Claims Logged" value={inr(totalAmt)} sub={`${claims.length} internal claims`} cardCls={card} mutedCls={muted} />
        <KpiCard label="Pending Approval" value={inr(pendingAmt)} sub={`${claims.filter((c) => c.status === 'Pending').length} awaiting Super Admin / HR Head`} accent="text-amber-400" cardCls={card} mutedCls={muted} />
        <KpiCard label="Approved & Paid Pool" value={inr(approvedPaidAmt)} sub="Internal operating expense (zero client billing)" accent="text-emerald-400" cardCls={card} mutedCls={muted} />
        <KpiCard label="Over-Cap Policy Alerts" value={`${overCapCount}`} sub="Checked against category caps" accent={overCapCount > 0 ? 'text-rose-400' : 'text-emerald-400'} cardCls={card} mutedCls={muted} />
      </div>

      {/* Unified Segmented Sub-Tabs (Below KPIs — Matches Associate Reimbursements) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className={`inline-flex flex-wrap items-center gap-1 rounded-xl border p-1 ${dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'}`}>
          {(
            [
              ['all', `All Claims (${claims.length})`],
              ['pending', `Pending Approval (${claims.filter((c) => c.status === 'Pending').length})`],
              ['payout', `Approved & Paid (${claims.filter((c) => c.status === 'Approved' || c.status === 'Paid').length})`],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setSubTab(k);
                setSelIds([]);
              }}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                subTab === k ? 'bg-indigo-600 text-white shadow-sm' : `${muted} hover:text-indigo-400`
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <div className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3.5 ${card}`}>
        <div className="relative flex-1 min-w-[200px]">
          <Search className={`w-4 h-4 absolute left-3 top-2.5 ${muted}`} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Claim ID, Core Member, Dept, Category or Receipt Ref..."
            className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs outline-none ${inp}`}
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value as 'ALL' | InternalExpenseClaim['category'])}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
        >
          <option value="ALL">All Categories</option>
          {(Object.keys(CORE_EXPENSE_CAPS) as InternalExpenseClaim['category'][]).map((k) => (
            <option key={k} value={k}>{k}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | InternalExpenseClaim['status'])}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
        >
          <option value="ALL">All Statuses</option>
          <option value="Pending">Pending</option>
          <option value="Approved">Approved</option>
          <option value="Paid">Paid</option>
          <option value="Rejected">Rejected</option>
        </select>
      </div>

      {selIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/40 bg-indigo-600/10 px-4 py-3 text-xs">
          <div className="font-bold text-blue-400">{selIds.length} claim{selIds.length > 1 ? 's' : ''} selected</div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={!canApprove} onClick={() => applyBulkStatus(selIds, 'Approved')} className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer">Approve</button>
            <button type="button" disabled={!canApprove} onClick={() => applyBulkStatus(selIds, 'Paid')} className="rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer">Mark Paid</button>
            <button type="button" disabled={!canApprove} onClick={() => applyBulkStatus(selIds, 'Rejected')} className="rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-3 py-1.5 font-bold text-white cursor-pointer">Reject</button>
            {canDeleteRecord(activeUser) && (
              <button type="button" onClick={handleBulkDelete} className="inline-flex items-center gap-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 px-3 py-1.5 font-bold text-rose-300 cursor-pointer">
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
            )}
          </div>
        </div>
      )}

      <div className={`rounded-2xl border overflow-x-auto ${card}`}>
        <table className="w-full text-left text-xs">
          <thead className={`border-b text-[10px] uppercase ${bdr} ${muted}`}>
            <tr>
              <th className="pl-4 pr-2 py-3.5 w-10">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={(e) => setSelIds(e.target.checked ? visibleClaims.map((c) => c.id) : [])}
                />
              </th>
              <th className="px-3 py-3.5">Core Member &amp; Claim ID</th>
              <th className="px-3 py-3.5">Category, Receipt &amp; Policy</th>
              <th className="px-3 py-3.5 text-right">Amount</th>
              <th className="px-3 py-3.5">Status</th>
              <th className="px-4 py-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
            {visibleClaims.map((c) => {
              const cap = CORE_EXPENSE_CAPS[c.category];
              const overCap = c.amount > cap;
              const isDup = Boolean(c.receiptRef && (receiptFreq[c.receiptRef.trim().toUpperCase()] ?? 0) > 1);
              return (
                <tr key={c.id} className="hover:bg-indigo-500/5">
                  <td className="pl-4 pr-2 py-3.5">
                    <input
                      type="checkbox"
                      checked={selIds.includes(c.id)}
                      onChange={(e) => setSelIds((p) => (e.target.checked ? [...p, c.id] : p.filter((x) => x !== c.id)))}
                    />
                  </td>
                  <td className="px-3 py-3.5">
                    <div className="font-bold">{c.staffName}</div>
                    <div className={`text-[11px] ${muted}`}>{c.department} • <span className="font-mono">{c.id}</span></div>
                  </td>
                  <td className="px-3 py-3.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold">{c.category}</span>
                      {overCap && (
                        <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold bg-amber-500/15 text-amber-400">
                          <AlertTriangle className="w-2.5 h-2.5" /> Over Cap (+{inr(c.amount - cap)})
                        </span>
                      )}
                      {isDup && (
                        <span className="rounded px-1.5 py-0.5 text-[9px] font-bold bg-rose-500/15 text-rose-400">
                          Duplicate Receipt
                        </span>
                      )}
                    </div>
                    <div className={`font-mono text-[11px] mt-0.5 ${muted}`}>
                      {c.billDate} • {c.receiptRef || 'NO-REF'}{c.notes ? ` • ${c.notes}` : ''}
                    </div>
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono font-bold">
                    <div>{inr(c.amount)}</div>
                    {receiptMetaMap[c.id] && (
                      <button
                        type="button"
                        onClick={() => void openClaimReceiptPreview(c.id)}
                        className="font-sans text-[10px] font-bold text-cyan-400 hover:underline cursor-pointer"
                      >
                        View Receipt
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-3.5">
                    <StatusPill status={c.status} />
                    {c.approvedBy && <div className={`text-[9px] mt-0.5 ${muted}`}>{c.approvedBy}</div>}
                  </td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap space-x-1">
                    {(c.status === 'Pending' || c.status === 'Rejected') && (
                      <button type="button" onClick={() => openEditModal(c)} className={`rounded-lg border p-1 cursor-pointer hover:bg-indigo-500/15 ${bdr}`} title="Edit Claim">
                        <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                      </button>
                    )}
                    {c.status === 'Pending' && (
                      <>
                        <button type="button" disabled={!canApprove} onClick={() => applyBulkStatus([c.id], 'Approved')} className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-400 disabled:opacity-40 cursor-pointer">Approve</button>
                        <button type="button" disabled={!canApprove} onClick={() => applyBulkStatus([c.id], 'Rejected')} className="rounded-lg bg-rose-500/15 px-2.5 py-1 text-[11px] font-bold text-rose-400 disabled:opacity-40 cursor-pointer">Reject</button>
                      </>
                    )}
                    {c.status === 'Approved' && (
                      <button type="button" disabled={!canApprove} onClick={() => applyBulkStatus([c.id], 'Paid')} className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-40 cursor-pointer">Mark Paid</button>
                    )}
                    <SuperAdminDeleteButton
                      title="Delete expense entry (Super Admin only)"
                      onConfirmDelete={() => {
                        if (!canDeleteRecord(activeUser)) return;
                        updateBundle((prev) => ({ ...prev, claims: prev.claims.filter((x) => x.id !== c.id) }));
                        logAudit(`${activeUser.fullName} (${activeUser.role})`, `Deleted Core Team expense claim ${c.id}`);
                        toast('Expense Deleted', `Removed ${c.category} claim for ${c.staffName}.`, 'warning');
                      }}
                    />
                  </td>
                </tr>
              );
            })}
            {visibleClaims.length === 0 && (
              <tr><td colSpan={6} className={`p-8 text-center ${muted}`}>No Core Team expense claims match the current filter. Click <strong>+ Submit Claim</strong> to add one.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {smartBulkClaimsOpen && (
        <SmartBulkUploadModal
          dark={dark}
          title="Smart Bulk Core Team Claims Upload & Update (CSV / Excel)"
          subtitle="Match by EmpCode (APX101+) or FullName; include ClaimId to update existing claims"
          filePrefix="Apxio_CoreTeam_Reimbursements"
          schema={REIMBURSEMENT_BULK_SCHEMA}
          exportCurrentRows={visibleClaims.map((r) => ({
            ClaimId: r.id,
            EmpCode: staff.find((s) => s.id === r.staffId)?.empCode ?? r.staffName,
            Category: r.category,
            BillDate: r.billDate,
            Amount: r.amount,
            GSTAmount: 0,
            BillableToClient: 'No',
            PayoutMode: 'With Payroll',
            Status: r.status,
            ReceiptRef: r.receiptRef ?? '',
            Notes: r.notes ?? '',
          }))}
          onEvaluateRow={(row, mode) => {
            const v = row.values;
            const existing = v.ClaimId ? claims.find((c) => c.id === v.ClaimId) : undefined;
            const ref = (v.EmpCode || '').trim().toLowerCase();
            const member = existing
              ? staff.find((s) => s.id === existing.staffId)
              : staff.find((s) => s.empCode.toLowerCase() === ref || s.fullName.toLowerCase() === ref);
            const amt = parseNumCell(v.Amount);
            const notes: string[] = [];
            let blocked = false;
            if (existing) {
              if (mode === 'create') {
                return { rowNumber: row.rowNumber, action: 'skip', status: 'warning', primaryLabel: existing.staffName, secondaryLabel: existing.id, changedFields: [], notes: ['Skipped (Create-Only)'] };
              }
              return { rowNumber: row.rowNumber, action: 'update', status: 'valid', primaryLabel: existing.staffName, secondaryLabel: existing.id, changedFields: Object.keys(v), notes };
            }
            if (!member) { blocked = true; notes.push(`Core member "${v.EmpCode || ''}" not found`); }
            if (!amt || amt <= 0) { blocked = true; notes.push('Amount > 0 required'); }
            return {
              rowNumber: row.rowNumber,
              action: mode === 'update' ? 'skip' : 'create',
              status: blocked ? 'blocked' : 'valid',
              primaryLabel: member?.fullName || v.EmpCode || `Row ${row.rowNumber}`,
              secondaryLabel: `${v.Category || 'Other'} • ${v.ReceiptRef || '—'}`,
              changedFields: Object.keys(v),
              notes,
            };
          }}
          onCommit={(rows, mode) => {
            let created = 0;
            let updated = 0;
            updateBundle((prev) => {
              const nextClaims = [...prev.claims];
              rows.forEach((row, idx) => {
                const v = row.values;
                const exIdx = v.ClaimId ? nextClaims.findIndex((c) => c.id === v.ClaimId) : -1;
                if (exIdx >= 0 && mode !== 'create') {
                  const cur = nextClaims[exIdx];
                  const amt = parseNumCell(v.Amount);
                  nextClaims[exIdx] = {
                    ...cur,
                    ...(amt !== undefined ? { amount: Math.max(0, Math.round(amt)) } : {}),
                    ...(parseDateCell(v.BillDate) ? { billDate: parseDateCell(v.BillDate)! } : {}),
                    ...(v.ReceiptRef ? { receiptRef: v.ReceiptRef.trim().toUpperCase() } : {}),
                    ...(v.Status ? { status: v.Status as InternalExpenseClaim['status'] } : {}),
                    ...(v.Notes !== undefined ? { notes: v.Notes } : {}),
                  };
                  updated += 1;
                } else if (exIdx < 0 && mode !== 'update') {
                  const ref = (v.EmpCode || '').trim().toLowerCase();
                  const member = prev.staff.find((s) => s.empCode.toLowerCase() === ref || s.fullName.toLowerCase() === ref);
                  const amt = parseNumCell(v.Amount) ?? 0;
                  if (!member || amt <= 0) return;
                  const validCats: InternalExpenseClaim['category'][] = ['Travel', 'Meals', 'Software / Internet', 'Office Supplies', 'Other'];
                  const cat = validCats.includes(v.Category as InternalExpenseClaim['category'])
                    ? (v.Category as InternalExpenseClaim['category'])
                    : 'Other';
                  nextClaims.unshift({
                    id: mintId(`cexp-b${idx}`),
                    staffId: member.id,
                    staffName: member.fullName,
                    department: member.department || 'Core Team',
                    category: cat,
                    billDate: parseDateCell(v.BillDate) || getTodayIso(),
                    amount: Math.round(amt),
                    receiptRef: (v.ReceiptRef || `CORE-BULK-${idx + 1}`).toUpperCase(),
                    notes: v.Notes ?? '',
                    status: (v.Status as InternalExpenseClaim['status']) || 'Pending',
                  });
                  created += 1;
                }
              });
              return { ...prev, claims: nextClaims };
            });
            setSmartBulkClaimsOpen(false);
            toast('Bulk Core Team Claims Applied', `${created} created • ${updated} updated.`);
          }}
          onClose={() => setSmartBulkClaimsOpen(false)}
        />
      )}

      {modalOpen && (
        <Modal
          title={editingId ? 'Edit Core Team Expense Claim' : 'Submit Core Team Expense Claim'}
          subtitle={`Internal Policy Cap (${form.category}): ${inr(CORE_EXPENSE_CAPS[form.category])}`}
          onClose={() => { setModalOpen(false); setEditingId(null); }}
          dark={dark}
          maxW="max-w-lg"
        >
          <form onSubmit={saveClaim} className="space-y-3.5 text-xs">
            <div>
              <label className={`block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>Core Team Member *</label>
              <select value={form.staffId} onChange={(e) => setForm({ ...form, staffId: e.target.value })} className={`w-full rounded-xl border px-3 py-2 ${inp}`}>
                <option value="">-- Select Member --</option>
                {staff.map((s) => <option key={s.id} value={s.id}>{s.fullName} ({s.empCode || s.applicationRef || 'Pre-Join'}) — {s.department || 'Core'}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>Category *</label>
                <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as InternalExpenseClaim['category'] })} className={`w-full rounded-xl border px-3 py-2 ${inp}`}>
                  {(Object.keys(CORE_EXPENSE_CAPS) as InternalExpenseClaim['category'][]).map((k) => (
                    <option key={k} value={k}>{k} (Cap {inr(CORE_EXPENSE_CAPS[k])})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>Bill Date *</label>
                <DatePicker value={form.billDate} onChange={(iso) => setForm({ ...form, billDate: iso })} dark={dark} />
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>Expense Amount (₹) *</label>
                <NumberInput min={1} allowDecimal={false} value={form.amount} onValueChange={(v) => setForm({ ...form, amount: Math.max(0, v || 0) })} className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`} />
              </div>
              <div>
                <label className={`block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>Receipt / Invoice Ref *</label>
                <input required value={form.receiptRef} onChange={(e) => setForm({ ...form, receiptRef: e.target.value })} placeholder="e.g. UBER-99102" className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`} />
              </div>
            </div>
            <div>
              <label className={`block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>Business Purpose / Notes</label>
              <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="e.g. Client visit cab / team lunch" className={`w-full rounded-xl border px-3 py-2 ${inp}`} />
            </div>
            {form.amount > CORE_EXPENSE_CAPS[form.category] && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-400 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Amount exceeds {form.category} cap ({inr(CORE_EXPENSE_CAPS[form.category])}) by {inr(form.amount - CORE_EXPENSE_CAPS[form.category])}.
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => { setModalOpen(false); setEditingId(null); }} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer">
                {editingId ? `Save Changes (${inr(form.amount)})` : `Submit Claim (${inr(form.amount)})`}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

// ============================================================================
// 5A. CORE TEAM SALARY REVISIONS PANEL (EXACT ASSOCIATE 360° TAB 3 PARITY)
//     Basic+DA (% of CTC) | Monthly Gross | Est. NTH | Employer CTC | Compliance | Structure & Revise
// ============================================================================
export const CoreTeamSalaryRevisionsPanel: React.FC<
  PanelProps & {
    initialSelectedIds?: string[];
    onOpenStructure?: (member: import('../../types/hrms.types').Associate) => void;
  }
> = ({ dark, canApprove, initialSelectedIds, onOpenStructure }) => {
  const { minWagesConfig, activeUser, logAudit, toast } = useWorkspace();
  const { staff, salaryRevisions, updateBundle } = useInternalStaff();
  const { payrollByStaffId } = useCoreTeamCycleContext();
  const { card, bdr, muted } = getThemeClasses(dark);

  const activeStaff = useMemo(
    () => staff.filter((s) => s.status !== 'Exited' && s.status !== 'Pre-Joining'),
    [staff]
  );
  const [selRevIds, setSelRevIds] = useState<string[]>(() => initialSelectedIds ?? []);
  const [bulkRevOpen, setBulkRevOpen] = useState(false);
  const [revMode, setRevMode] = useState<BulkRevisionMode>('percent');
  const [revReason, setRevReason] = useState<string>('Annual Appraisal / Increment');

  const allSelected =
    activeStaff.length > 0 && activeStaff.every((s) => selRevIds.includes(s.id));

  const handleBulkRevSubmit = (payload: BulkRevisionSubmission) => {
    const targets = activeStaff.filter((s) => payload.selectedIds.includes(s.id));
    if (targets.length === 0) {
      toast('Select Members', 'Select at least one Core Team member for salary revision.', 'warning');
      return;
    }
    const modeLabel =
      payload.mode === 'percent'
        ? `${payload.hikePercent >= 0 ? '+' : ''}${payload.hikePercent}% CTC Increment`
        : payload.mode === 'vda_snap'
        ? 'State VDA / Min-Wage Snap'
        : 'Detailed Components';

    const items: InternalSalaryRevision[] = targets.map((member) => {
      const calc = computePreviewRevision(
        member,
        payload.mode,
        payload.hikePercent,
        payload.basicPctOfCtc,
        payload.componentAdjustments,
        minWagesConfig.table
      );
      const nextCustom =
        calc.addCustom > 0
          ? [
              ...(member.salaryStructure.customComponents ?? []),
              {
                id: mintId('cc-rev'),
                name: payload.componentAdjustments.customName.trim(),
                amount: calc.addCustom,
              },
            ]
          : member.salaryStructure.customComponents ?? [];

      return {
        id: mintId('crev'),
        staffId: member.id,
        empCode: member.empCode,
        staffName: member.fullName,
        department: member.department || 'Core',
        effectiveDate: payload.effectiveDate,
        modeLabel,
        previousGross: calc.curGross,
        revisedGross: calc.newGross,
        previousBasic: calc.curBasic,
        revisedBasic: calc.newBasic,
        previousHra: calc.curHra,
        revisedHra: calc.newHra,
        previousSpecial: calc.curSpecial,
        revisedSpecial: calc.newSpecial,
        basicPctOfCtc: payload.mode === 'percent' ? payload.basicPctOfCtc : undefined,
        customComponents: nextCustom,
        hikePercent: calc.hikePct,
        reason: payload.reason.trim() || 'Appraisal',
        status: 'Pending',
        requestedBy: activeUser.fullName,
        requestedOn: getTodayIso(),
      };
    });

    updateBundle((prev) => ({
      ...prev,
      salaryRevisions: [...items, ...prev.salaryRevisions],
    }));
    logAudit(
      activeUser.fullName,
      `Submitted ${items.length} Core Team salary revision(s) (${modeLabel}) to Approvals Inbox`
    );
    toast(
      'Routed to Approvals Inbox',
      `${items.length} salary revision(s) queued for Super Admin / HR Head approval (single or bulk).`
    );
    setBulkRevOpen(false);
    setSelRevIds([]);
  };

  return (
    <div className="space-y-4">
      <ApproverGateBanner canApprove={canApprove} dark={dark} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-extrabold flex items-center gap-1.5 text-emerald-400">
            <IndianRupee className="w-4 h-4" /> Salary Structures &amp; Bulk Appraisal / VDA Revision Desk
          </h2>
          <p className={`text-xs ${muted}`}>
            Select Core Team members below to apply Bulk % Increments or Snap Basic+DA to State Minimum Wages at ≥51% CTC
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={activeStaff.length === 0}
            onClick={() => {
              if (selRevIds.length === 0) setSelRevIds(activeStaff.map((s) => s.id));
              setRevMode('vda_snap');
              setRevReason('State VDA / Minimum Wage Revision');
              setBulkRevOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 disabled:opacity-40 px-3.5 py-2 text-xs font-bold text-amber-300 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" /> Bulk VDA / Min-Wage Snap{' '}
            {selRevIds.length > 0 ? `(${selRevIds.length})` : ''}
          </button>
          <button
            type="button"
            disabled={activeStaff.length === 0}
            onClick={() => {
              if (selRevIds.length === 0) setSelRevIds(activeStaff.map((s) => s.id));
              setRevMode('percent');
              setRevReason('Annual Appraisal / Increment');
              setBulkRevOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3.5 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5" /> Bulk Salary Revision{' '}
            {selRevIds.length > 0 ? `(${selRevIds.length})` : ''}
          </button>
        </div>
      </div>

      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className={`border-b ${bdr} ${muted}`}>
              <tr>
                <th className="pl-4 py-3 w-8">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={(e) => setSelRevIds(e.target.checked ? activeStaff.map((s) => s.id) : [])}
                  />
                </th>
                <th className="px-3 py-3">Core Member &amp; State</th>
                <th className="px-3 py-3 text-right">Basic + DA</th>
                <th className="px-3 py-3 text-right">Monthly Gross</th>
                <th className="px-3 py-3 text-right">Est. NTH</th>
                <th className="px-3 py-3 text-right">Employer CTC</th>
                <th className="px-3 py-3">Compliance</th>
                <th className="px-4 py-3 text-right">Edit</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'} font-mono`}>
              {activeStaff.length === 0 ? (
                <tr>
                  <td colSpan={8} className={`px-4 py-10 text-center font-sans ${muted}`}>
                    No confirmed Core Team members available for salary revision.
                  </td>
                </tr>
              ) : (
                activeStaff.map((m) => {
                  const pr = payrollByStaffId.get(m.id);
                  const ctc = pr?.totalEmployerCTC ?? 0;
                  const pctCtc = ctc > 0 ? Math.round((m.salaryStructure.basic / ctc) * 100) : 0;
                  return (
                    <tr key={m.id} className="hover:bg-indigo-500/5">
                      <td className="pl-4 py-3">
                        <input
                          type="checkbox"
                          checked={selRevIds.includes(m.id)}
                          onChange={(e) =>
                            setSelRevIds((p) => (e.target.checked ? [...p, m.id] : p.filter((x) => x !== m.id)))
                          }
                        />
                      </td>
                      <td className="px-3 py-3 font-sans">
                        <div className="font-bold">
                          {m.fullName}{' '}
                          <span className="font-mono font-normal text-indigo-400">({m.empCode})</span>
                        </div>
                        <div className={`text-[11px] ${muted}`}>
                          {m.department || 'Core'} • {m.state} ({m.skillLevel})
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="font-bold">{inr(m.salaryStructure.basic)}</div>
                        <div className={`text-[10px] ${pctCtc < 51 ? 'text-amber-400' : muted}`}>
                          {pctCtc}% of CTC
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-bold">{inr(m.monthlyGross)}</td>
                      <td className="px-3 py-3 text-right text-emerald-400 font-bold">
                        {inr(pr?.netTakeHome ?? 0)}
                      </td>
                      <td className="px-3 py-3 text-right text-cyan-400 font-extrabold">
                        {inr(ctc)}
                      </td>
                      <td className="px-3 py-3 font-sans">
                        <div className="flex flex-wrap gap-1">
                          {pr?.belowMinWage ? (
                            <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-400">
                              Basic &lt; MW
                            </span>
                          ) : (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                              MW OK
                            </span>
                          )}
                          {pr?.belowMandatoryHra && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-400">
                              HRA Low
                            </span>
                          )}
                          {pr?.below50PctBasic && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-400">
                              &lt;51% CTC
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-sans">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelRevIds([m.id]);
                              setRevMode('percent');
                              setRevReason('Appraisal / Increment');
                              setBulkRevOpen(true);
                            }}
                            className="rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-1 text-[10px] font-bold text-emerald-400 cursor-pointer"
                          >
                            Revise
                          </button>
                          {onOpenStructure && (
                            <button
                              type="button"
                              onClick={() => onOpenStructure(m)}
                              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                            >
                              Structure
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className={`rounded-2xl border p-4 space-y-2 ${card}`}>
        <div className="text-xs font-extrabold flex items-center gap-1.5 text-emerald-400">
          <RefreshCw className="w-3.5 h-3.5" /> Immutable Salary Revision History ({salaryRevisions.length})
        </div>
        {salaryRevisions.length === 0 ? (
          <div className={`text-xs ${muted}`}>
            No bulk salary revisions logged yet. Select Core Team members above and click &ldquo;Bulk Salary Revision&rdquo;.
          </div>
        ) : (
          <div className="space-y-1.5 text-xs">
            {salaryRevisions.map((r) => (
              <div key={r.id} className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                <div>
                  <strong>{r.staffName}</strong>{' '}
                  <span className="font-mono text-indigo-400">({r.empCode})</span> • {r.reason} • Eff.{' '}
                  <span className="font-mono">{r.effectiveDate}</span>
                  <div className={`text-[10px] ${muted}`}>
                    {r.modeLabel ? `${r.modeLabel} • ` : ''}
                    Req by {r.requestedBy}{r.approvedBy ? ` • Approved by ${r.approvedBy}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 font-mono">
                  <span>
                    Gross {inr(r.previousGross)} →{' '}
                    <strong className="text-emerald-400">
                      {inr(r.revisedGross)} ({r.hikePercent >= 0 ? '+' : ''}{r.hikePercent}%)
                    </strong>
                  </span>
                  <StatusPill status={r.status} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {bulkRevOpen && (
        <BulkSalaryRevisionModal
          dark={dark}
          members={activeStaff}
          initialSelectedIds={selRevIds.length > 0 ? selRevIds : activeStaff.map((s) => s.id)}
          minWagesTable={minWagesConfig.table}
          allowMemberSelection
          showClientBillingOptions={false}
          initialMode={revMode}
          initialReason={revReason}
          entityNoun="Core Team Member"
          onClose={() => setBulkRevOpen(false)}
          onSubmit={handleBulkRevSubmit}
        />
      )}
    </div>
  );
};

// ============================================================================
// 5B. CORE TEAM ASSETS & KITS REGISTER (EXACT AssetRegisterModal.tsx PARITY)
// ============================================================================
export const CoreTeamAssetsPanel: React.FC<{ dark: boolean }> = ({ dark }) => {
  const { activeUser, logAudit, toast } = useWorkspace();
  const { staff, assets, updateBundle } = useInternalStaff();
  const { bdr, muted, inp } = getThemeClasses(dark);

  const confirmedStaff = useMemo(
    () => staff.filter((s) => s.status !== 'Pre-Joining'),
    [staff]
  );

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | InternalAsset['status']>('ALL');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [assetForm, setAssetForm] = useState({
    staffId: confirmedStaff[0]?.id ?? '',
    assetType: 'Laptop' as InternalAsset['assetType'],
    serialNumber: '',
    issuedOn: getTodayIso(),
    conditionNote: '',
  });

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (!q) return true;
      return `${a.staffName} ${a.empCode} ${a.assetType} ${a.serialNumber} ${a.conditionNote || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [assets, search, statusFilter]);

  const resetForm = () => {
    setEditingId(null);
    setAssetForm({
      staffId: confirmedStaff[0]?.id ?? '',
      assetType: 'Laptop',
      serialNumber: '',
      issuedOn: getTodayIso(),
      conditionNote: '',
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const member = confirmedStaff.find((s) => s.id === assetForm.staffId) ?? confirmedStaff[0];
    if (!member) {
      toast('No Confirmed Staff', 'Confirm a Core Team member first.', 'warning');
      return;
    }
    if (!assetForm.serialNumber.trim()) {
      toast('Missing Serial / Tag #', 'Enter an asset serial number or tag ID.', 'warning');
      return;
    }

    if (editingId) {
      updateBundle((prev) => ({
        ...prev,
        assets: prev.assets.map((a) =>
          a.id === editingId
            ? {
                ...a,
                assetType: assetForm.assetType,
                serialNumber: assetForm.serialNumber.trim().toUpperCase(),
                issuedOn: assetForm.issuedOn || a.issuedOn,
                conditionNote: assetForm.conditionNote.trim() || undefined,
              }
            : a
        ),
      }));
      toast('Asset Updated', `Saved changes for ${assetForm.assetType} (${assetForm.serialNumber.trim().toUpperCase()}).`);
      resetForm();
      return;
    }

    const item: InternalAsset = {
      id: mintId('cast'),
      staffId: member.id,
      empCode: member.empCode || member.applicationRef || 'CORE',
      staffName: member.fullName,
      assetType: assetForm.assetType,
      serialNumber: assetForm.serialNumber.trim().toUpperCase(),
      issuedOn: assetForm.issuedOn || getTodayIso(),
      conditionNote: assetForm.conditionNote.trim() || undefined,
      status: 'Issued',
    };
    updateBundle((prev) => ({ ...prev, assets: [item, ...prev.assets] }));
    logAudit(activeUser.fullName, `Issued ${item.assetType} (${item.serialNumber}) to Core Team member ${member.fullName}`);
    toast('Asset Issued', `${item.assetType} (${item.serialNumber}) assigned to ${member.fullName}.`);
    resetForm();
  };

  const setStatus = (asset: InternalAsset, nextStatus: InternalAsset['status']) => {
    updateBundle((prev) => ({
      ...prev,
      assets: prev.assets.map((a) =>
        a.id === asset.id
          ? { ...a, status: nextStatus, returnedOn: nextStatus === 'Returned' ? getTodayIso() : undefined }
          : a
      ),
    }));
    logAudit(activeUser.fullName, `Marked Core Team asset ${asset.assetType} (${asset.serialNumber}) as ${nextStatus}`);
    toast(
      `Asset Marked ${nextStatus}`,
      `${asset.assetType} (${asset.staffName}) updated.`,
      nextStatus === 'Damaged / Lost' ? 'warning' : 'success'
    );
  };

  const exportCsv = () => {
    if (filteredAssets.length === 0) {
      toast('No Assets', 'Issue at least one asset to export.', 'warning');
      return;
    }
    const header = 'EmpCode,CoreMember,AssetType,SerialOrTagNo,IssueDate,ReturnDate,Status,Notes';
    const rows = filteredAssets.map((a) =>
      [csvQuote(a.empCode), csvQuote(a.staffName), csvQuote(a.assetType), csvQuote(a.serialNumber), csvQuote(a.issuedOn), csvQuote(a.returnedOn ?? ''), csvQuote(a.status), csvQuote(a.conditionNote ?? '')].join(',')
    );
    downloadFile(`Apxio_CoreTeam_Assets_${getTodayIso()}.csv`, [header, ...rows].join('\n'), 'text/csv');
    toast('Core Asset Register Exported', `Downloaded ${filteredAssets.length} asset row(s).`);
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <div className="space-y-4 text-xs">
      {confirmedStaff.length === 0 ? (
        <div className={`rounded-xl border border-dashed p-5 text-center ${bdr} ${muted}`}>
          Confirm at least one Core Team member before issuing company hardware or ID cards.
        </div>
      ) : (
        <form onSubmit={handleSave} className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
          <div className="flex items-center justify-between">
            <span className="font-extrabold text-cyan-400 flex items-center gap-1.5">
              <Laptop className="w-4 h-4" />
              {editingId ? 'Edit Issued Core Asset' : 'Issue Asset / Hardware / ID Card'}
            </span>
            {editingId && (
              <button type="button" onClick={resetForm} className="text-[11px] font-bold text-amber-400 hover:underline cursor-pointer">
                Cancel Edit
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className={fieldLabelCls}>Core Team Member *</label>
              <select
                disabled={Boolean(editingId)}
                value={assetForm.staffId}
                onChange={(e) => setAssetForm({ ...assetForm, staffId: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {confirmedStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.empCode}) — {s.department || 'Core'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={fieldLabelCls}>Asset Type *</label>
              <select
                value={assetForm.assetType}
                onChange={(e) => setAssetForm({ ...assetForm, assetType: e.target.value as InternalAsset['assetType'] })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {(['Laptop', 'Mobile', 'ID Card', 'Access Card', 'Monitor', 'Headset', 'Other'] as const).map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={fieldLabelCls}>Serial No. / Tag ID *</label>
              <input
                required
                placeholder="e.g. DL-9921-IND / BADGE-101"
                value={assetForm.serialNumber}
                onChange={(e) => setAssetForm({ ...assetForm, serialNumber: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Issue Date *</label>
              <DatePicker value={assetForm.issuedOn} onChange={(iso) => setAssetForm({ ...assetForm, issuedOn: iso })} dark={dark} />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input

              placeholder="Model / Condition / Handover Notes (Optional)"
              value={assetForm.conditionNote}
              onChange={(e) => setAssetForm({ ...assetForm, conditionNote: e.target.value })}
              className={`flex-1 min-w-[200px] rounded-xl border px-3 py-2 ${inp}`}
            />
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer">
              <Plus className="w-4 h-4" /> {editingId ? 'Save Changes' : 'Issue Asset'}
            </button>
          </div>
        </form>
      )}

      {/* Filter & Export Bar (Exact AssetRegisterModal Parity) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[180px]">
            <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search member, APX code, serial no. or type..."
              className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs ${inp}`}
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | InternalAsset['status'])}
            className={`rounded-xl border px-3 py-1.5 text-xs ${inp}`}
          >
            <option value="ALL">All Statuses ({assets.length})</option>
            <option value="Issued">Issued (Active)</option>
            <option value="Returned">Returned</option>
            <option value="Damaged / Lost">Damaged / Lost</option>
          </select>
        </div>
        <button type="button" onClick={exportCsv} className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}>
          <Download className="w-3.5 h-3.5 text-emerald-400" /> Export (.csv)
        </button>
      </div>

      {/* Assets Table */}
      <div className={`rounded-xl border overflow-hidden ${bdr}`}>
        <div className="overflow-x-auto max-h-[38vh]">
          <table className="w-full text-left text-xs">
            <thead className={`border-b ${bdr} ${muted}`}>
              <tr>
                <th className="px-3.5 py-2.5">Core Member</th>
                <th className="px-3 py-2.5">Asset &amp; Serial No.</th>
                <th className="px-3 py-2.5">Issued / Returned</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3.5 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
              {filteredAssets.length === 0 ? (
                <tr><td colSpan={5} className={`px-4 py-8 text-center ${muted}`}>No company assets logged yet.</td></tr>
              ) : (
                filteredAssets.map((a) => (
                  <tr key={a.id} className="hover:bg-indigo-500/5">
                    <td className="px-3.5 py-2.5 font-bold">
                      {a.staffName} <span className="font-mono font-normal text-indigo-400">({a.empCode})</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold">{a.assetType}</div>
                      <div className={`font-mono text-[10px] ${muted}`}>
                        {a.serialNumber}{a.conditionNote ? ` • ${a.conditionNote}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">
                      <div>{formatPrettyDate(a.issuedOn)}</div>
                      {a.returnedOn && <div className="text-[10px] text-emerald-400">Ret: {formatPrettyDate(a.returnedOn)}</div>}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        a.status === 'Returned'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : a.status === 'Damaged / Lost'
                          ? 'bg-rose-500/15 text-rose-400'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}>
                        {a.status}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(a.id);
                            setAssetForm({
                              staffId: a.staffId,
                              assetType: a.assetType,
                              serialNumber: a.serialNumber,
                              issuedOn: a.issuedOn,
                              conditionNote: a.conditionNote ?? '',
                            });
                          }}
                          className={`rounded-lg border p-1 cursor-pointer ${bdr}`}
                          title="Edit Asset"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                        </button>
                        {a.status !== 'Returned' && (
                          <button type="button" onClick={() => setStatus(a, 'Returned')} className="inline-flex items-center gap-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer">
                            <CheckCircle2 className="w-3 h-3" /> Return
                          </button>
                        )}
                        {a.status === 'Issued' && (
                          <button type="button" onClick={() => setStatus(a, 'Damaged / Lost')} className="inline-flex items-center gap-0.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2 py-1 text-[10px] font-bold text-rose-400 cursor-pointer">
                            <AlertTriangle className="w-3 h-3" /> Lost
                          </button>
                        )}
                        <SuperAdminDeleteButton
                          title="Delete asset entry (Super Admin only)"
                          onConfirmDelete={() => {
                            if (!canDeleteRecord(activeUser)) return;
                            updateBundle((prev) => ({ ...prev, assets: prev.assets.filter((x) => x.id !== a.id) }));
                            logAudit(`${activeUser.fullName} (${activeUser.role})`, `Deleted Core Team asset ${a.assetType} (${a.serialNumber})`);
                            toast('Asset Deleted', `Removed ${a.assetType} (${a.serialNumber}).`, 'warning');
                          }}
                        />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 5C. CORE TEAM MATERNITY BENEFIT TRACKER (EXACT MaternityTrackerModal.tsx PARITY)
// ============================================================================
const CORE_MATERNITY_TYPES: MaternityBenefitType[] = [
  '26 Weeks (1st / 2nd Child)',
  '12 Weeks (3rd+ Child / Adoption)',
  '6 Weeks (Miscarriage / Medical)',
];

const getCoreTenureDays = (dojIso?: string): number => {
  if (!dojIso) return 0;
  const start = new Date(`${dojIso}T00:00:00`).getTime();
  if (Number.isNaN(start)) return 0;
  return Math.max(0, Math.floor((Date.now() - start) / 86_400_000));
};

export const CoreTeamMaternityPanel: React.FC<{ dark: boolean }> = ({ dark }) => {
  const { activeUser, logAudit, toast } = useWorkspace();
  const { staff, maternityCases, updateBundle } = useInternalStaff();
  const { bdr, muted, inp } = getThemeClasses(dark);

  const eligibleStaff = useMemo(
    () =>
      staff.filter(
        (s) =>
          s.status !== 'Pre-Joining' &&
          s.status !== 'Exited' &&
          (s.gender === 'Female' || s.status === 'Maternity Leave')
      ),
    [staff]
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(() => {
    const today = getTodayIso();
    return {
      staffId: eligibleStaff[0]?.id ?? '',
      benefitType: '26 Weeks (1st / 2nd Child)' as MaternityBenefitType,
      leaveStartDate: today,
      leaveEndDate: calcMaternityReturnIso(today, 26),
      notes: '',
    };
  });

  const selectedMember = eligibleStaff.find((s) => s.id === form.staffId) ?? eligibleStaff[0];
  const tenureDays = getCoreTenureDays(selectedMember?.continuityDoj || selectedMember?.joiningDate);
  const meets80Days = tenureDays >= 80;
  const esicLimitForMember = selectedMember?.isPwd
    ? readMasterRules().statutory.esicPwdCeiling || STATUTORY_2026.ESIC_PWD_CEILING
    : readMasterRules().statutory.esicGeneralCeiling || STATUTORY_2026.ESIC_GENERAL_CEILING;
  const isEsicCovered = Boolean(
    selectedMember?.esicNumber ||
      (selectedMember?.monthlyGross ?? 0) <= esicLimitForMember
  );

  const resetForm = () => {
    const today = getTodayIso();
    setEditingId(null);
    setForm({
      staffId: eligibleStaff[0]?.id ?? '',
      benefitType: '26 Weeks (1st / 2nd Child)',
      leaveStartDate: today,
      leaveEndDate: calcMaternityReturnIso(today, 26),
      notes: '',
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember) {
      toast('No Eligible Member', 'No active Female Core Team members found.', 'warning');
      return;
    }
    const weeks = getMaternityWeeks(form.benefitType);
    if (editingId) {
      updateBundle((prev) => ({
        ...prev,
        maternityCases: prev.maternityCases.map((m) =>
          m.id === editingId
            ? {
                ...m,
                leaveStartDate: form.leaveStartDate,
                leaveEndDate: form.leaveEndDate,
                weeksGranted: weeks,
                notes: form.notes.trim() || undefined,
              }
            : m
        ),
      }));
      toast('Maternity Case Updated', `Updated schedule for ${selectedMember.fullName}.`);
      resetForm();
      return;
    }

    const rec: InternalMaternityCase = {
      id: mintId('cmat'),
      staffId: selectedMember.id,
      empCode: selectedMember.empCode || selectedMember.applicationRef || 'CORE',
      staffName: selectedMember.fullName,
      expectedDeliveryDate: form.leaveStartDate,
      leaveStartDate: form.leaveStartDate,
      leaveEndDate: form.leaveEndDate,
      weeksGranted: weeks,
      status: 'Active',
      notes: form.notes.trim() || form.benefitType,
    };
    updateBundle((prev) => ({
      ...prev,
      maternityCases: [rec, ...prev.maternityCases],
      staff: prev.staff.map((s) => (s.id === selectedMember.id ? { ...s, status: 'Maternity Leave' as const } : s)),
    }));
    logAudit(activeUser.fullName, `Logged ${weeks}-week Maternity Leave for Core Team ${selectedMember.fullName} (${form.leaveStartDate} → ${form.leaveEndDate})`);
    toast('Maternity Leave Activated', `${selectedMember.fullName} moved to Maternity Leave (${weeks} weeks).`);
    resetForm();
  };

  const markCompleted = (m: InternalMaternityCase) => {
    updateBundle((prev) => ({
      ...prev,
      maternityCases: prev.maternityCases.map((x) => (x.id === m.id ? { ...x, status: 'Completed' } : x)),
      staff: prev.staff.map((s) => (s.id === m.staffId ? { ...s, status: 'Active' as const } : s)),
    }));
    logAudit(activeUser.fullName, `Completed Maternity Leave & reactivated Core Team ${m.staffName}`);
    toast('Returned to Active Duty', `${m.staffName} restored to Active status.`);
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <div className="space-y-4 text-xs">
      {eligibleStaff.length === 0 ? (
        <div className={`rounded-xl border border-dashed p-6 text-center ${bdr} ${muted}`}>
          No active Female Core Team members found. Onboard a confirmed Female staff member to track Maternity Benefits.
        </div>
      ) : (
        <form onSubmit={handleSave} className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
          <div className="flex items-center justify-between">
            <span className="font-extrabold text-violet-400 flex items-center gap-1.5">
              <Baby className="w-4 h-4" />
              {editingId ? 'Edit Maternity Leave Case' : 'Log New Maternity Leave'}
            </span>
            {editingId && (
              <button type="button" onClick={resetForm} className="text-[11px] font-bold text-amber-400 hover:underline cursor-pointer">
                Cancel Edit
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={fieldLabelCls}>Female Core Team Member *</label>
              <select
                disabled={Boolean(editingId)}
                value={selectedMember?.id ?? ''}
                onChange={(e) => setForm({ ...form, staffId: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {eligibleStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.empCode}) — {s.department || 'Core'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={fieldLabelCls}>Statutory Benefit Category *</label>
              <select
                value={form.benefitType}
                onChange={(e) => {
                  const bt = e.target.value as MaternityBenefitType;
                  const wks = getMaternityWeeks(bt);
                  setForm((f) => ({ ...f, benefitType: bt, leaveEndDate: calcMaternityReturnIso(f.leaveStartDate, wks) }));
                }}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {CORE_MATERNITY_TYPES.map((bt) => <option key={bt} value={bt}>{bt}</option>)}
              </select>
            </div>
            <div>
              <label className={fieldLabelCls}>Maternity Start Date *</label>
              <DatePicker
                value={form.leaveStartDate}
                onChange={(iso) => {
                  const wks = getMaternityWeeks(form.benefitType);
                  setForm((f) => ({ ...f, leaveStartDate: iso, leaveEndDate: calcMaternityReturnIso(iso, wks) }));
                }}
                dark={dark}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Expected Return Date (Auto-Calc)</label>
              <DatePicker value={form.leaveEndDate} min={form.leaveStartDate} onChange={(iso) => setForm({ ...form, leaveEndDate: iso })} dark={dark} />
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px]">
            <span className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold ${meets80Days ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-300'}`}>
              {meets80Days ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
              Tenure: {tenureDays}d ({meets80Days ? 'Meets 80-Day Law' : '< 80 Days Statutory Min'})
            </span>
            {isEsicCovered && (
              <span className="rounded-lg bg-cyan-500/15 px-2.5 py-1 font-bold text-cyan-300">
                ℹ ESIC-Covered: Maternity Benefit paid directly by ESIC
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              placeholder="Medical / Handover Notes (Optional)"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={`flex-1 min-w-[200px] rounded-xl border px-3 py-2 ${inp}`}
            />
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer">
              <Plus className="w-4 h-4" /> {editingId ? 'Save Changes' : 'Activate Maternity Leave'}
            </button>
          </div>
        </form>
      )}

      <div className={`rounded-xl border overflow-hidden ${bdr}`}>
        <table className="w-full text-left text-xs">
          <thead className={`border-b ${bdr} ${muted}`}>
            <tr>
              <th className="px-3.5 py-2.5">Core Member</th>
              <th className="px-3 py-2.5">Period &amp; Duration</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3.5 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
            {maternityCases.length === 0 ? (
              <tr><td colSpan={4} className={`px-4 py-8 text-center ${muted}`}>No maternity leave cases logged yet.</td></tr>
            ) : (
              maternityCases.map((m) => (
                <tr key={m.id} className="hover:bg-indigo-500/5">
                  <td className="px-3.5 py-2.5 font-bold">
                    {m.staffName} <span className="font-mono font-normal text-indigo-400">({m.empCode})</span>
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    <div>{formatPrettyDate(m.leaveStartDate)} → {formatPrettyDate(m.leaveEndDate)}</div>
                    <div className={`font-sans text-[10px] ${muted}`}>{m.weeksGranted} Weeks{m.notes ? ` • ${m.notes}` : ''}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusPill status={m.status === 'Active' ? 'Maternity Leave' : 'Active'} />
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(m.id);
                          setForm({
                            staffId: m.staffId,
                            benefitType: m.weeksGranted <= 6 ? '6 Weeks (Miscarriage / Medical)' : m.weeksGranted <= 12 ? '12 Weeks (3rd+ Child / Adoption)' : '26 Weeks (1st / 2nd Child)',
                            leaveStartDate: m.leaveStartDate,
                            leaveEndDate: m.leaveEndDate,
                            notes: m.notes ?? '',
                          });
                        }}
                        className={`rounded-lg border p-1 cursor-pointer ${bdr}`}
                        title="Edit Maternity Case"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                      </button>
                      {m.status === 'Active' && (
                        <button type="button" onClick={() => markCompleted(m)} className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer">
                          Return
                        </button>
                      )}
                      <SuperAdminDeleteButton
                        title="Delete maternity record (Super Admin only)"
                        onConfirmDelete={() => {
                          if (!canDeleteRecord(activeUser)) return;
                          updateBundle((prev) => ({ ...prev, maternityCases: prev.maternityCases.filter((x) => x.id !== m.id) }));
                          logAudit(`${activeUser.fullName} (${activeUser.role})`, `Deleted Core Team maternity case for ${m.staffName}`);
                          toast('Maternity Case Deleted', `Removed record for ${m.staffName}.`, 'warning');
                        }}
                      />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ============================================================================
// 5D. CORE TEAM ABSCONDING TRAIL (3-7-9 NOTICES — EXACT OpsGovernanceModal PARITY)
// ============================================================================
export const CoreTeamAbscondingPanel: React.FC<{ dark: boolean }> = ({ dark }) => {
  const { agencyProfile, activeUser, logAudit, toast } = useWorkspace();
  const { staff, abscondingCases, updateBundle } = useInternalStaff();
  const { bdr, muted, inp } = getThemeClasses(dark);

  const today = getTodayIso();
  const activeStaff = useMemo(
    () => staff.filter((s) => s.status !== 'Pre-Joining' && s.status !== 'Exited'),
    [staff]
  );
  const [absForm, setAbsForm] = useState({
    staffId: activeStaff[0]?.id ?? '',
    absentSince: today,
    remarks: '',
  });

  const escalateToCoreFnf = (c: AbscondingCase) => {
    const member = staff.find((s) => s.id === c.associateId);
    if (!member) return;
    const newFnfId = mintId('cfnf-abs');
    updateBundle((prev) => ({
      ...prev,
      abscondingCases: prev.abscondingCases.map((x) =>
        x.id === c.id ? { ...x, status: 'Escalated to F&F' } : x
      ),
      fnfs: [
        {
          id: newFnfId,
          associateId: member.id,
          empCode: member.empCode,
          fullName: member.fullName,
          clientName: agencyProfile.legalName,
          exitReason: 'Contract Completion',
          exitMode: 'Absconding',
          lastWorkingDay: c.absentSince,
          workedDaysInExitMonth: Math.max(0, Math.min(31, Number(c.absentSince.slice(8, 10)) || 0)),
          unavailedLeaveDays: 0,
          leaveAutoFetched: false,
          noticeShortfallDays: 30,
          noticeRecoveryWaived: false,
          additionalRecovery: 0,
          additionalRecoveryReason: 'Absconding — verify unreturned laptop/assets',
          bonusApplicable: false,
          bonusAmount: 0,
          gratuityApplicable: false,
          yearsOfService: 0,
          pendingReimbursements: 0,
          fnfDueDate: today,
          earnedWagesDueDate: addWorkingDaysIso(c.absentSince, 2),
          earnedWagesSettled: false,
          assetCleared: false,
          clientNocCleared: false,
          idCardReturned: false,
          opsCleared: true,
          financeCleared: false,
          hrCleared: true,
          status: 'In Progress',
        },
        ...prev.fnfs,
      ],
    }));
    logAudit(activeUser.fullName, `Escalated Core Team Absconding ${c.empCode} to F&F (${newFnfId})`);
    toast('Escalated to Core Team F&F', `Created Absconding F&F case for ${c.associateName}.`);
  };

  return (
    <div className="space-y-3 text-xs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const member = activeStaff.find((s) => s.id === absForm.staffId);
          if (!member) return;
          const created: AbscondingCase = {
            id: mintId('cabs'),
            associateId: member.id,
            empCode: member.empCode,
            associateName: member.fullName,
            clientId: 'INTERNAL',
            clientName: agencyProfile.legalName,
            absentSince: absForm.absentSince || today,
            stage: 1,
            notice1Date: today,
            status: 'Active Escalation',
            remarks: absForm.remarks.trim() || undefined,
          };
          updateBundle((prev) => ({
            ...prev,
            abscondingCases: [created, ...prev.abscondingCases],
            staff: prev.staff.map((s) =>
              s.id === member.id ? { ...s, status: 'Absconding' as const, salaryHold: true, salaryHoldReason: 'Absconding Notice 1' } : s
            ),
          }));
          setAbsForm((f) => ({ ...f, remarks: '' }));
          toast('Notice 1 Logged', `Opened 3-step absconding trail for ${member.fullName} (Salary placed on Hold).`);
        }}
        className={`rounded-xl border p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end ${bdr}`}
      >
        <div>
          <label className="block text-[10px] font-bold mb-1">Core Team Member *</label>
          <select value={absForm.staffId} onChange={(e) => setAbsForm({ ...absForm, staffId: e.target.value })} className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}>
            {activeStaff.map((s) => <option key={s.id} value={s.id}>{s.fullName} ({s.empCode})</option>)}
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-bold mb-1">Absent Since *</label>
          <DatePicker value={absForm.absentSince} onChange={(iso) => setAbsForm({ ...absForm, absentSince: iso })} dark={dark} />
        </div>
        <div>
          <label className="block text-[10px] font-bold mb-1">Initial Remarks</label>
          <input placeholder="Unreachable since shift start" value={absForm.remarks} onChange={(e) => setAbsForm({ ...absForm, remarks: e.target.value })} className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`} />
        </div>
        <button type="submit" className="inline-flex items-center justify-center gap-1 rounded-xl bg-rose-600 hover:bg-rose-500 px-3 py-1.5 font-bold text-white cursor-pointer">
          <Plus className="w-3.5 h-3.5" /> Log Notice 1 (3d)
        </button>
      </form>

      {abscondingCases.length === 0 ? (
        <div className={`rounded-xl border border-dashed p-6 text-center ${bdr} ${muted}`}>
          No active Core Team absconding notice escalations.
        </div>
      ) : (
        <div className="space-y-2">
          {abscondingCases.map((c) => {
            const member = staff.find((s) => s.id === c.associateId);
            return (
              <div key={c.id} className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                <div>
                  <div className="font-bold">
                    {c.associateName} <span className="font-mono text-indigo-400">({c.empCode})</span>
                    <span className="ml-2 rounded-full bg-rose-500/20 px-2 py-0.5 text-[9px] font-bold text-rose-300">
                      Stage {c.stage}/3 • {c.status}
                    </span>
                  </div>
                  <div className={`font-mono text-[10px] mt-0.5 ${muted}`}>
                    Absent Since: {c.absentSince}
                    {c.notice1Date ? ` • N1: ${c.notice1Date}` : ''}
                    {c.notice2Date ? ` • N2: ${c.notice2Date}` : ''}
                    {c.finalNoticeDate ? ` • Final: ${c.finalNoticeDate}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openBrandedPrintWindow(buildAbscondingNoticeHtml({ absCase: c, stage: c.stage, associate: member, agency: agencyProfile }))}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                  >
                    <Printer className="w-3 h-3 text-cyan-400" /> Official PDF (N{c.stage})
                  </button>
                  {c.status === 'Active Escalation' && c.stage < 3 && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextStage = (c.stage + 1) as 2 | 3;
                        updateBundle((prev) => ({
                          ...prev,
                          abscondingCases: prev.abscondingCases.map((x) =>
                            x.id === c.id
                              ? { ...x, stage: nextStage, ...(nextStage === 2 ? { notice2Date: today } : { finalNoticeDate: today }) }
                              : x
                          ),
                        }));
                        toast(`Advanced to Notice ${nextStage}`, `Print & dispatch Notice ${nextStage} for ${c.associateName}.`);
                      }}
                      className="rounded-lg bg-amber-600 hover:bg-amber-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                    >
                      Advance → N{c.stage + 1}
                    </button>
                  )}
                  {c.status === 'Active Escalation' && c.stage === 3 && (
                    <button type="button" onClick={() => escalateToCoreFnf(c)} className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer">
                      Escalate to F&amp;F
                    </button>
                  )}
                  {c.status === 'Active Escalation' && (
                    <button
                      type="button"
                      onClick={() => {
                        updateBundle((prev) => ({
                          ...prev,
                          abscondingCases: prev.abscondingCases.map((x) => (x.id === c.id ? { ...x, status: 'Resumed Duty' } : x)),
                          staff: prev.staff.map((s) => (s.id === c.associateId ? { ...s, status: 'Active' as const, salaryHold: false, salaryHoldReason: '' } : s)),
                        }));
                        toast('Closed — Resumed Duty', `${c.associateName} restored to Active status.`);
                      }}
                      className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                    >
                      Resumed
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 6. CORE TEAM FULL & FINAL (F&F) SETTLEMENT DESK (ASSOCIATE-PARITY + DELETE)
//    Two-Track Exit Settlement (2-Day Wages + Terminal), 5-Dept Internal NOC,
//    Update Detailed F&F Modal, Bulk F&F CSV, Recovery Demand Notice & Delete
// ============================================================================
export const CoreTeamFnfPanel: React.FC<PanelProps> = ({ dark, canApprove, headerSlot }) => {
  const { minWagesConfig, agencyProfile, activeUser, logAudit, toast } = useWorkspace();
  const {
    staff,
    resignations,
    fnfs,
    advances,
    leavesMap,
    memberLeavePolicies,
    memberInsuranceMap,
    hqInsurancePolicy,
    hqLeavePolicy,
    claims,
    updateBundle,
  } = useInternalStaff();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [filterTab, setFilterTab] = useState<'all' | 'track1' | 'resignations' | 'noc' | 'settled'>('all');
  const [search, setSearch] = useState('');
  const [initModalOpen, setInitModalOpen] = useState(false);
  const [initStaffId, setInitStaffId] = useState<string>(() => staff[0]?.id ?? '');
  const [initLwd, setInitLwd] = useState<string>(getTodayIso());
  const [initReason, setInitReason] = useState<FnfRecord['exitReason']>('Resignation');

  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [selFnfIds, setSelFnfIds] = useState<string[]>([]);
  const [smartBulkOpen, setSmartBulkOpen] = useState(false);
  const [editFnfId, setEditFnfId] = useState<string | null>(null);
  const [nocModalId, setNocModalId] = useState<string | null>(null);

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  const getMemberClient = useCallback(
    (memberId: string) => {
      const member = staff.find((s) => s.id === memberId);
      return buildInternalEmployerClient(
        agencyProfile,
        getCoreMemberInsuranceConfig(memberInsuranceMap, member, hqInsurancePolicy),
        getCoreMemberLeavePolicy(memberLeavePolicies, memberId, member?.gender ?? 'Male', hqLeavePolicy, member?.state)
      );
    },
    [staff, agencyProfile, memberInsuranceMap, hqInsurancePolicy, memberLeavePolicies, hqLeavePolicy]
  );

  const countNocDone = (r: FnfRecord): number =>
    [r.assetCleared, r.idCardReturned, r.opsCleared, r.financeCleared, r.hrCleared].filter(Boolean).length;

  const isFiveDeptNocDone = (r: FnfRecord): boolean => countNocDone(r) === 5;

  const mapApprovedClaims = (memberId: string): ReimbursementClaim[] =>
    claims
      .filter((c) => c.staffId === memberId && c.status === 'Approved')
      .map((c) => ({
        id: c.id,
        associateId: c.staffId,
        associateName: c.staffName,
        clientName: c.department,
        category: 'Other',
        billDate: c.billDate,
        amount: c.amount,
        gstAmount: 0,
        billableToClient: false,
        payoutMode: 'Off-Cycle NEFT',
        status: 'Approved',
        receiptRef: c.receiptRef || '',
      }));

  // KPI Metrics (exact parity with Associate F&F Settlement Desk)
  const kpis = useMemo(() => {
    let track1DueAmt = 0;
    let track1DueCount = 0;
    let totalNetPayable = 0;
    let recoverableAmt = 0;
    let recoverableCount = 0;
    let pendingNocCount = 0;

    for (const r of fnfs) {
      const c = calcFnf(r, staff, [getMemberClient(r.associateId)]);
      if (!r.earnedWagesSettled && r.status !== 'Settled') {
        track1DueAmt += c.track1NetWages;
        track1DueCount += 1;
      }
      if (c.net >= 0) {
        totalNetPayable += c.net;
      } else {
        recoverableAmt += Math.abs(c.net);
        recoverableCount += 1;
      }
      if (!isFiveDeptNocDone(r) && r.status !== 'Settled') {
        pendingNocCount += 1;
      }
    }
    return {
      track1DueAmt,
      track1DueCount,
      totalNetPayable,
      recoverableAmt,
      recoverableCount,
      pendingNocCount,
    };
  }, [fnfs, staff, getMemberClient]);

  const filteredFnfs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return fnfs.filter((r) => {
      if (filterTab === 'track1' && (r.earnedWagesSettled || r.status === 'Settled')) return false;
      if (filterTab === 'noc' && (isFiveDeptNocDone(r) || r.status === 'Settled')) return false;
      if (filterTab === 'settled' && r.status !== 'Settled') return false;
      if (!q) return true;
      return `${r.fullName} ${r.empCode} ${r.clientName} ${r.exitReason} ${r.lastWorkingDay}`
        .toLowerCase()
        .includes(q);
    });
  }, [fnfs, filterTab, search]);

  const patchFnfRecord = (id: string, patch: Partial<FnfRecord>) => {
    updateBundle((prev) => ({
      ...prev,
      fnfs: prev.fnfs.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    }));
  };

  const decideResignation = (id: string, status: 'Accepted' | 'Retained' | 'Rejected') => {
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can decide Core Team resignations.', 'warning');
      return;
    }
    const stamp = `${activeUser.fullName} (${activeUser.role})`;
    updateBundle((prev) => {
      const target = prev.resignations.find((r) => r.id === id);
      const nextResigns = prev.resignations.map((r) =>
        r.id === id ? { ...r, status, approvedBy: stamp, approvedOn: getTodayIso(), approvedLwd: r.requestedLwd } : r
      );
      const nextStaff =
        target && status === 'Accepted'
          ? prev.staff.map((s) => (s.id === target.staffId ? { ...s, status: 'Notice Period' as const } : s))
          : prev.staff;
      return { ...prev, resignations: nextResigns, staff: nextStaff };
    });
    logAudit(stamp, `${status} Core Team resignation ${id}`);
    toast(`Resignation ${status}`, `Decision stamped by ${activeUser.role}.`);
  };

  const initiateFnf = () => {
    const member = staff.find((s) => s.id === initStaffId);
    if (!member) {
      toast('Select Member', 'Choose a Core Team member first.', 'warning');
      return;
    }
    if (fnfs.some((f) => f.associateId === member.id)) {
      toast('F&F Exists', `An F&F settlement already exists for ${member.fullName}.`, 'warning');
      return;
    }
    const memberClient = getMemberClient(member.id);
    const auto = autoFetchFnf(
      member.id,
      initLwd,
      staff,
      [memberClient],
      mapApprovedClaims(member.id),
      minWagesConfig.table,
      advances,
      leavesMap
    );

    const rec: FnfRecord = {
      id: mintId('cfnf'),
      associateId: member.id,
      empCode: member.empCode,
      fullName: member.fullName,
      clientName: `${member.department || 'Core Team'} (Internal)`,
      exitReason: initReason,
      lastWorkingDay: initLwd,
      workedDaysInExitMonth: auto.worked,
      unavailedLeaveDays: auto.accruedEL,
      leaveAutoFetched: true,
      noticeShortfallDays: 0,
      noticeRecoveryWaived: false,
      additionalRecovery: 0,
      additionalRecoveryReason: '',
      bonusApplicable: auto.bonusApp,
      bonusAmount: auto.bonusAmt,
      gratuityApplicable: auto.gratApp,
      yearsOfService: auto.years,
      pendingReimbursements: auto.linkedReimb,
      fnfDueDate: auto.dueStr,
      earnedWagesDueDate: auto.earnedWagesDueStr,
      earnedWagesSettled: false,
      unpaidAdvanceRecovery: auto.unpaidAdvances,
      assetCleared: false,
      clientNocCleared: true,
      idCardReturned: false,
      opsCleared: false,
      financeCleared: false,
      hrCleared: false,
      exitMode: 'Clean Exit',
      status: 'In Progress',
    };

    updateBundle((prev) => ({ ...prev, fnfs: [rec, ...prev.fnfs] }));
    logAudit(activeUser.fullName, `Initiated Core Team F&F for ${member.fullName} (LWD ${initLwd})`);
    toast('Core Team F&F Initiated', `Track 1 wages due within 2 working days (${rec.earnedWagesDueDate}).`);
    setInitModalOpen(false);
  };

  const markTrack1Paid = (rec: FnfRecord) => {
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can mark Track-1 wages paid.', 'warning');
      return;
    }
    patchFnfRecord(rec.id, { earnedWagesSettled: !rec.earnedWagesSettled });
    logAudit(
      `${activeUser.fullName} (${activeUser.role})`,
      `${!rec.earnedWagesSettled ? 'Marked' : 'Unmarked'} Core Team F&F Track-1 (2-Day Wages) paid for ${rec.fullName}`
    );
    toast(
      !rec.earnedWagesSettled ? 'Track 1 Marked Paid' : 'Track 1 Reopened',
      `${rec.fullName} exit-month wages status updated.`
    );
  };

  const setFnfStatus = (rec: FnfRecord, status: 'Approved' | 'Settled') => {
    if (!canApprove) {
      toast('Approval Restricted', 'Only Super Admin or HR Head can approve or settle Core Team F&F.', 'warning');
      return;
    }
    const stamp = `${activeUser.fullName} (${activeUser.role})`;
    updateBundle((prev) => ({
      ...prev,
      fnfs: prev.fnfs.map((f) =>
        f.id === rec.id
          ? { ...f, status, earnedWagesSettled: status === 'Settled' ? true : f.earnedWagesSettled }
          : f
      ),
      staff:
        status === 'Settled'
          ? prev.staff.map((s) =>
              s.id === rec.associateId ? { ...s, status: 'Exited' as const, payableDays: 0 } : s
            )
          : prev.staff,
    }));
    logAudit(stamp, `Marked Core Team F&F for ${rec.fullName} as ${status}`);
    toast(
      `F&F ${status}`,
      status === 'Settled' ? `${rec.fullName} transitioned to Exited.` : `Approved by ${activeUser.role}.`
    );
  };

  const deleteFnfEntry = (rec: FnfRecord) => {
    if (!canDeleteRecord(activeUser)) {
      toast('Super Admin Required', 'Only Super Admin can delete Core Team F&F entries.', 'warning');
      return;
    }
    updateBundle((prev) => ({
      ...prev,
      fnfs: prev.fnfs.filter((f) => f.id !== rec.id),
      staff: prev.staff.map((s) =>
        s.id === rec.associateId && s.status === 'Exited'
          ? { ...s, status: 'Active' as const }
          : s
      ),
    }));
    if (editFnfId === rec.id) setEditFnfId(null);
    if (nocModalId === rec.id) setNocModalId(null);
    logAudit(
      `${activeUser.fullName} (${activeUser.role})`,
      `Deleted Core Team F&F entry ${rec.id} (${rec.fullName} • LWD ${rec.lastWorkingDay})`
    );
    toast('F&F Entry Deleted', `Removed F&F settlement record for ${rec.fullName}.`, 'warning');
  };

  const exportBulkFnfCsv = () => {
    const headers = [
      'Emp Code',
      'Full Name',
      'Department',
      'Exit Reason',
      'LWD',
      'Worked Days',
      'EL Days',
      'Track 1 (2d Wages)',
      'Track 1 Status',
      'Track 2 Terminal',
      'Net F&F',
      '5-Dept NOC',
      'Status',
    ];
    const rows = fnfs.map((r) => {
      const c = calcFnf(r, staff, [getMemberClient(r.associateId)]);
      return [
        r.empCode,
        r.fullName,
        r.clientName,
        r.exitReason,
        r.lastWorkingDay,
        r.workedDaysInExitMonth,
        r.unavailedLeaveDays,
        c.track1NetWages,
        r.earnedWagesSettled ? 'Paid' : 'Due',
        c.track2TerminalNet,
        c.net,
        `${countNocDone(r)}/5`,
        r.status,
      ];
    });
    const csv = [
      headers.join(','),
      ...rows.map((r) => r.map((x) => csvQuote(x)).join(',')),
    ].join('\n');
    downloadFile(`Apxio_CoreTeam_FnF_${getTodayIso()}.csv`, csv, 'text/csv;charset=utf-8;');
    toast('Bulk F&F CSV Exported', `${fnfs.length} Core Team exit cases downloaded.`);
  };

  const editingRec = editFnfId ? fnfs.find((f) => f.id === editFnfId) : undefined;
  const nocRec = nocModalId ? fnfs.find((f) => f.id === nocModalId) : undefined;

  return (
    <div className="space-y-4">
      {/* Clean Page Header — Exact Parity with External Associates F&F */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Full &amp; Final (F&amp;F) Settlement — Core Team</h1>
          <PageInfoPopover
            dark={dark}
            summary="Two-Track internal exit settlement, 5-Dept NOC & detailed recovery desk (zero Client Billing)"
            items={[
              'Track 1 (Sec. 17(2) 2-working-day earned wages) separated cleanly from Track 2 terminal dues & recoveries',
              '5-Department Internal NOC gate (IT Assets, ID/Access Badge, Manager KT, Finance Advances, HR Notice)',
              'Batch Studio exports Master Register CSV, Bulk F&F Statements Bundle (.txt) & F&F Bank NEFT Batch (.csv)',
            ]}
          />
        </div>
      </div>

      {/* Balanced Scope & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>{headerSlot}</div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Table | Cards View Toggle (Matches Associate F&F) */}
          <div className={`inline-flex rounded-xl border p-0.5 ${bdr}`}>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                viewMode === 'table' ? 'bg-indigo-600 text-white' : muted
              }`}
            >
              <Table2 className="w-3.5 h-3.5" /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                viewMode === 'cards' ? 'bg-indigo-600 text-white' : muted
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Cards
            </button>
          </div>

          <ActionMenu
            label={selFnfIds.length > 0 ? `Batch Studio (${selFnfIds.length})` : 'Batch Studio'}
            icon={<Layers className="w-3.5 h-3.5 text-cyan-400" />}
            dark={dark}
            items={[
              {
                label: 'Import New F&F Cases (CSV)',
                subtitle: 'Create or upsert Core Team exit settlements via Smart Bulk Upload',
                icon: <Upload className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () => setSmartBulkOpen(true),
              },
              {
                label: 'Bulk Update F&F (CSV)',
                subtitle: 'Batch-edit LWD, EL days, recoveries & status',
                icon: <Upload className="w-3.5 h-3.5 text-indigo-400" />,
                onClick: () => setSmartBulkOpen(true),
              },
              {
                label: 'Export Master Register (.csv)',
                subtitle: `${filteredFnfs.length} visible settlement case(s)`,
                icon: <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: exportBulkFnfCsv,
              },
              {
                label: 'Bulk Statements Bundle (.txt)',
                subtitle: 'Download selected or all visible Core Team F&F statements',
                icon: <Download className="w-3.5 h-3.5 text-indigo-400" />,
                onClick: () => {
                  const target = selFnfIds.length > 0 ? fnfs.filter((f) => selFnfIds.includes(f.id)) : filteredFnfs;
                  if (target.length === 0) {
                    toast('No F&F Records', 'No statements available to download.', 'warning');
                    return;
                  }
                  downloadFile(
                    `Apxio_CoreTeam_Bulk_FnF_${target.length}_Staff.txt`,
                    target.map((r) => fnfStatementText(r, staff, agencyProfile)).join('\n\n'),
                    'text/plain'
                  );
                  toast('Bulk Statements Downloaded', `Packaged ${target.length} Core Team F&F statements.`);
                },
              },
              {
                label: 'F&F Bank NEFT Batch (.csv)',
                subtitle: 'Full Bank A/C upload sheet for positive Approved/Settled exits',
                icon: <Wallet className="w-3.5 h-3.5 text-amber-400" />,
                onClick: () => {
                  const ready = fnfs.filter(
                    (r) =>
                      (r.status === 'Approved' || r.status === 'Settled') &&
                      calcFnf(r, staff, [getMemberClient(r.associateId)]).net > 0
                  );
                  if (ready.length === 0) {
                    toast('No Payable F&F Payouts', 'Approve at least one positive Core Team F&F first.', 'warning');
                    return;
                  }
                  const rows = ready.map((rec) => {
                    const m = staff.find((s) => s.id === rec.associateId);
                    const c = calcFnf(rec, staff, [getMemberClient(rec.associateId)]);
                    const acc = (m?.bankAccountNumber ?? '').replace(/\D/g, '').length >= 9 ? m!.bankAccountNumber : `XXXX${m?.bankAccountLast4 ?? '0000'}`;
                    return `${rec.id},${rec.empCode},"${rec.fullName}",${acc},${m?.ifscCode ?? ''},${c.net},${rec.status}`;
                  });
                  downloadFile(
                    `Apxio_CoreTeam_FnF_NEFT_${getTodayIso()}.csv`,
                    ['FnfId,EmpCode,CoreMember,BankAccount,IFSC,NetFnfPayableINR,Status', ...rows].join('\n'),
                    'text/csv'
                  );
                  toast('F&F NEFT Batch Exported', `${ready.length} settlements ready for bank disbursement.`);
                },
              },
              ...(canDeleteRecord(activeUser)
                ? [
                    {
                      label: selFnfIds.length > 0 ? `Delete Selected (${selFnfIds.length})` : 'Delete Selected (Select rows first)',
                      subtitle: 'Removes unsettled F&F drafts safely',
                      icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                      disabled: selFnfIds.length === 0,
                      onClick: () => {
                        const idSet = new Set(selFnfIds);
                        const deletable = fnfs.filter((f) => idSet.has(f.id) && f.status !== 'Settled');
                        if (deletable.length === 0) {
                          toast('Cannot Delete Settled F&F', 'Only unsettled F&F drafts can be bulk-deleted.', 'warning');
                          return;
                        }
                        const delSet = new Set(deletable.map((d) => d.id));
                        updateBundle((prev) => ({ ...prev, fnfs: prev.fnfs.filter((f) => !delSet.has(f.id)) }));
                        logAudit(activeUser.fullName, `Bulk deleted ${deletable.length} Core Team F&F draft(s)`);
                        toast('F&F Drafts Deleted', `Removed ${deletable.length} unsettled Core Team exit(s).`, 'warning');
                        setSelFnfIds([]);
                      },
                    },
                  ]
                : []),
            ]}
          />

          <button
            type="button"
            onClick={() => setSmartBulkOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr}`}
          >
            <Upload className="w-3.5 h-3.5 text-cyan-400" /> Bulk F&amp;F CSV
          </button>

          <button
            type="button"
            onClick={() => setInitModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 px-3.5 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Initiate Exit
          </button>
        </div>
      </div>

      <ApproverGateBanner canApprove={canApprove} dark={dark} />

      {/* 4 Executive KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Track 1: 2-Day Wages Due"
          value={inr(kpis.track1DueAmt)}
          sub={`${kpis.track1DueCount} exit(s) pending 2-working-day payout`}
          accent="text-cyan-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Total Net F&F Payable"
          value={inr(kpis.totalNetPayable)}
          sub={`${fnfs.length} total exit case(s)`}
          accent="text-emerald-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Recoverable (Negative F&F)"
          value={inr(kpis.recoverableAmt)}
          sub={kpis.recoverableCount > 0 ? `${kpis.recoverableCount} buyout / recovery notice(s)` : 'No negative buyout dues'}
          accent={kpis.recoverableAmt > 0 ? 'text-rose-400' : 'text-emerald-400'}
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Pending 5-Dept NOC"
          value={`${kpis.pendingNocCount} Cases`}
          sub="IT, ID Card, Mgr, Finance & HR Head"
          accent={kpis.pendingNocCount > 0 ? 'text-amber-400' : 'text-emerald-400'}
          cardCls={card}
          mutedCls={muted}
        />
      </div>

      {/* Filter Pills + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', `All Cases (${fnfs.length})`],
              ['track1', `Track-1 Due (2d) (${kpis.track1DueCount})`],
              ['resignations', `Resignations (${resignations.length})`],
              ['noc', `Pending 5-Dept NOC (${kpis.pendingNocCount})`],
              ['settled', `Settled (${fnfs.filter((f) => f.status === 'Settled').length})`],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilterTab(k)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer transition ${
                filterTab === k
                  ? 'bg-indigo-600 text-white shadow'
                  : dark
                  ? 'bg-slate-900/70 text-slate-300 border border-slate-800 hover:bg-slate-800'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {filterTab !== 'resignations' && (
          <div className="relative min-w-[240px] flex-1 sm:max-w-xs">
            <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Name, EmpCode, Dept, Reason or LWD..."
              className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs ${inp}`}
            />
          </div>
        )}
      </div>

      {/* Resignations Sub-View */}
      {filterTab === 'resignations' ? (
        <div className={`rounded-2xl border p-4 space-y-2.5 ${card}`}>
          <h4 className="text-xs font-extrabold flex items-center gap-1.5">
            <LogOut className="w-4 h-4 text-rose-400" /> Core Team Resignation Requests ({resignations.length})
          </h4>
          {resignations.length === 0 ? (
            <div className={`text-xs py-6 text-center ${muted}`}>No Core Team resignations submitted from ESS yet.</div>
          ) : (
            <div className="space-y-2">
              {resignations.map((r) => (
                <div key={r.id} className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${bdr}`}>
                  <div>
                    <strong>{r.staffName}</strong> ({r.empCode}) • Resigned {r.resignDate} • Requested LWD: <strong className="font-mono">{r.requestedLwd}</strong>
                    <div className={`text-[10px] ${muted}`}>{r.reason}{r.approvedBy ? ` • Decided by ${r.approvedBy}` : ''}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusPill status={r.status === 'Accepted' ? 'Notice Period' : r.status === 'Retained' ? 'Active' : r.status} />
                    {r.status === 'Pending' && (
                      <>
                        <button type="button" disabled={!canApprove} onClick={() => decideResignation(r.id, 'Accepted')} className="rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer">Accept</button>
                        <button type="button" disabled={!canApprove} onClick={() => decideResignation(r.id, 'Retained')} className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer">Retain</button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          {filteredFnfs.length === 0 ? (
            <div className={`md:col-span-2 rounded-2xl border p-8 text-center text-xs ${card} ${muted}`}>
              No Core Team F&amp;F exit cases match this view. Click <strong>+ Initiate Exit</strong> to log an exit settlement.
            </div>
          ) : (
            filteredFnfs.map((rec) => {
              const memberClient = getMemberClient(rec.associateId);
              const c = calcFnf(rec, staff, [memberClient]);
              const earnedDue = rec.earnedWagesDueDate ?? addWorkingDaysIso(rec.lastWorkingDay, 2);
              const nocDoneCount = countNocDone(rec);
              return (
                <div key={rec.id} className={`rounded-2xl border p-4 space-y-3 text-xs ${card}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-sm">{rec.fullName} <span className="font-mono text-indigo-400">({rec.empCode})</span></div>
                      <div className={`text-[11px] ${muted}`}>{rec.exitReason} • LWD {rec.lastWorkingDay} • {rec.workedDaysInExitMonth}d worked</div>
                    </div>
                    <StatusPill status={rec.status} />
                  </div>
                  <div className={`grid grid-cols-3 gap-2 rounded-xl border p-2.5 font-mono text-[11px] ${bdr}`}>
                    <div><span className={`block font-sans text-[10px] ${muted}`}>Track 1 ({earnedDue})</span><strong className="text-cyan-400">{inr(c.track1NetWages)}</strong></div>
                    <div><span className={`block font-sans text-[10px] ${muted}`}>Track 2 Terminal</span><strong className={c.track2TerminalNet >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{inr(c.track2TerminalNet)}</strong></div>
                    <div><span className={`block font-sans text-[10px] ${muted}`}>Net F&amp;F</span><strong className={c.net >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{inr(c.net)}</strong></div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button type="button" onClick={() => setNocModalId(rec.id)} className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold cursor-pointer ${bdr}`}>
                      {nocDoneCount}/5 Internal NOC
                    </button>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => openBrandedPrintWindow(buildBrandedFnfHtml({ record: rec, associates: staff, agency: agencyProfile }))} className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}>PDF</button>
                      <button type="button" onClick={() => setEditFnfId(rec.id)} className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer">Edit F&amp;F</button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* Main Associate-Parity F&F Cases Table */
        <div className={`rounded-2xl border overflow-x-auto ${card}`}>
          <table className="w-full text-left text-xs">
            <thead className={`border-b text-[10px] uppercase ${bdr} ${muted}`}>
              <tr>
                <th className="pl-3 pr-1 py-3 w-8">
                  <input
                    type="checkbox"
                    checked={filteredFnfs.length > 0 && filteredFnfs.every((f) => selFnfIds.includes(f.id))}
                    onChange={(e) => setSelFnfIds(e.target.checked ? filteredFnfs.map((f) => f.id) : [])}
                  />
                </th>
                <th className="p-3">Core Member &amp; Dept</th>
                <th className="p-3">Exit &amp; LWD</th>
                <th className="p-3">Track 1: 2-Day Wages</th>
                <th className="p-3 text-right">Track 2: Terminal / Rec.</th>
                <th className="p-3 text-right">Net F&amp;F</th>
                <th className="p-3">5-Dept NOC</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
              {filteredFnfs.map((rec) => {
                const mClient = getMemberClient(rec.associateId);
                const c = calcFnf(rec, staff, [mClient]);
                const nocDoneCount = countNocDone(rec);
                const nocAllDone = nocDoneCount === 5;
                const earnedDue = rec.earnedWagesDueDate ?? addWorkingDaysIso(rec.lastWorkingDay, 2);
                const member = staff.find((s) => s.id === rec.associateId);
                const isFte = member?.isFixedTerm === true;
                return (
                  <tr key={rec.id} className="hover:bg-indigo-500/5">
                    <td className="pl-3 pr-1 py-3">
                      <input
                        type="checkbox"
                        checked={selFnfIds.includes(rec.id)}
                        onChange={(e) =>
                          setSelFnfIds((p) => (e.target.checked ? [...p, rec.id] : p.filter((x) => x !== rec.id)))
                        }
                      />
                    </td>
                    <td className="p-3">
                      <div className="font-bold">
                        {rec.fullName} <span className="font-mono text-indigo-400">({rec.empCode})</span>
                      </div>
                      <div className={`text-[10px] ${muted}`}>{rec.clientName}</div>
                    </td>
                    <td className="p-3">
                      <div className="font-mono font-bold">{rec.lastWorkingDay}</div>
                      <div className={`text-[10px] ${muted}`}>
                        {rec.exitReason} • {rec.yearsOfService}y ({isFte ? 'FTE 1y' : 'Perm 5y'})
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-cyan-400">{inr(c.track1NetWages)}</span>
                        <button
                          type="button"
                          disabled={!canApprove}
                          onClick={() => markTrack1Paid(rec)}
                          className={`rounded-lg px-1.5 py-0.5 text-[9px] font-bold cursor-pointer disabled:opacity-40 ${
                            rec.earnedWagesSettled
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                          }`}
                        >
                          {rec.earnedWagesSettled ? 'Paid ✓' : 'Mark Paid'}
                        </button>
                      </div>
                      <div className={`text-[10px] font-mono ${muted}`}>2-Day Due: {earnedDue}</div>
                    </td>
                    <td className="p-3 text-right font-mono">
                      <div className={c.track2TerminalNet >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                        {c.track2TerminalNet >= 0 ? `+${inr(c.track2TerminalNet)}` : `-${inr(Math.abs(c.track2TerminalNet))}`}
                      </div>
                      <div className="text-[10px] text-rose-400">
                        -{inr(c.notice + c.addl + c.advanceRecovery)} Rec.
                      </div>
                    </td>
                    <td className={`p-3 text-right font-mono font-extrabold ${c.net >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {c.net >= 0 ? inr(c.net) : `-${inr(Math.abs(c.net))}`}
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={() => setNocModalId(rec.id)}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold cursor-pointer ${
                          nocAllDone
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                            : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {nocDoneCount}/5 NOC
                      </button>
                    </td>
                    <td className="p-3">
                      <StatusPill status={rec.status} />
                    </td>
                    <td className="p-3 text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() =>
                          openBrandedPrintWindow(
                            buildBrandedFnfHtml({ record: rec, associates: staff, agency: agencyProfile })
                          )
                        }
                        title="Print Official Branded F&F PDF"
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                      >
                        <Printer className="w-3 h-3" /> PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const content =
                            c.net < 0
                              ? buildRecoveryDemandNoticeText(rec, staff, agencyProfile)
                              : fnfStatementText(rec, staff, agencyProfile);
                          downloadFile(
                            `CoreTeam_FnF_${rec.empCode}_${c.net < 0 ? 'DemandNotice' : 'Statement'}.txt`,
                            content,
                            'text/plain'
                          );
                          toast('F&F Document Downloaded', c.net < 0 ? 'Negative F&F Recovery Demand Notice saved.' : 'F&F Statement saved.');
                        }}
                        title={c.net < 0 ? 'Download Negative F&F Demand Notice' : 'Download F&F Statement (.txt)'}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                      >
                        <FileText className="w-3 h-3" /> {c.net < 0 ? 'Demand' : 'Txt'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditFnfId(rec.id)}
                        title="Update Detailed F&F"
                        className="inline-flex items-center rounded-lg bg-indigo-600 hover:bg-indigo-500 p-1.5 text-white cursor-pointer align-middle"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {rec.status !== 'Settled' && (
                        <button
                          type="button"
                          disabled={!canApprove || !nocAllDone}
                          onClick={() => setFnfStatus(rec, rec.status === 'In Progress' || rec.status === 'Needs Revision' ? 'Approved' : 'Settled')}
                          title={!nocAllDone ? 'Complete 5-Dept NOC first' : rec.status === 'In Progress' || rec.status === 'Needs Revision' ? 'Approve F&F' : 'Settle & Mark Exited'}
                          className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                        >
                          {rec.status === 'In Progress' || rec.status === 'Needs Revision' ? 'Approve' : 'Settle'}
                        </button>
                      )}
                      <SuperAdminDeleteButton
                        title="Delete F&F entry (Super Admin only)"
                        onConfirmDelete={() => deleteFnfEntry(rec)}
                      />
                    </td>
                  </tr>
                );
              })}
              {filteredFnfs.length === 0 && (
                <tr>
                  <td colSpan={9} className={`p-8 text-center ${muted}`}>
                    No Core Team F&amp;F exit cases match this view. Click <strong>+ Initiate Exit</strong> to log an exit settlement.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* INITIATE EXIT MODAL */}
      {initModalOpen && (
        <Modal
          title="Initiate Core Team Exit & F&F Settlement"
          subtitle="Auto-fetches worked days, live Leave Tracker EL balance, approved claims, unpaid advances, bonus & gratuity"
          onClose={() => setInitModalOpen(false)}
          dark={dark}
          maxW="max-w-lg"
        >
          <div className="space-y-3 text-xs">
            <div>
              <label className={fieldLabelCls}>Core Team Member *</label>
              <select
                value={initStaffId}
                onChange={(e) => setInitStaffId(e.target.value)}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                <option value="">-- Select Member --</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.empCode}) — {s.department || 'Core'} [{s.status}]
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Last Working Day (LWD) *</label>
                <DatePicker value={initLwd} onChange={setInitLwd} dark={dark} />
              </div>
              <div>
                <label className={fieldLabelCls}>Exit Reason</label>
                <select
                  value={initReason}
                  onChange={(e) => setInitReason(e.target.value as FnfRecord['exitReason'])}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  <option value="Resignation">Resignation</option>
                  <option value="Contract Completion">Contract Completion</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setInitModalOpen(false)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={initiateFnf}
                className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                Initiate Core Team F&amp;F
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* 5-DEPT INTERNAL NOC CLEARANCE MODAL */}
      {smartBulkOpen && (
        <SmartBulkUploadModal
          dark={dark}
          title="Smart Bulk Core Team F&F Upload & Update (CSV / Excel)"
          subtitle="Match by EmpCode (APX101+) or FullName to create or update Core Team exit settlements"
          filePrefix="Apxio_CoreTeam_FnF"
          schema={FNF_BULK_SCHEMA}
          exportCurrentRows={fnfs.map((f) => ({
            FnfId: f.id,
            EmpCode: f.empCode,
            ExitReason: f.exitReason,
            LastWorkingDay: f.lastWorkingDay,
            WorkedDaysInExitMonth: f.workedDaysInExitMonth,
            UnavailedLeaveDays: f.unavailedLeaveDays,
            NoticeShortfallDays: f.noticeShortfallDays,
            NoticeRecoveryWaived: f.noticeRecoveryWaived ? 'Yes' : 'No',
            AdditionalRecovery: f.additionalRecovery,
            AdditionalRecoveryReason: f.additionalRecoveryReason,
            BonusApplicable: f.bonusApplicable ? 'Yes' : 'No',
            GratuityApplicable: f.gratuityApplicable ? 'Yes' : 'No',
            Status: f.status,
          }))}
          onEvaluateRow={(row, mode) => {
            const v = row.values;
            const existing = v.FnfId ? fnfs.find((f) => f.id === v.FnfId) : undefined;
            const ref = (v.EmpCode || '').trim().toLowerCase();
            const member = existing
              ? staff.find((s) => s.id === existing.associateId)
              : staff.find((s) => s.empCode.toLowerCase() === ref || s.fullName.toLowerCase() === ref);
            const notes: string[] = [];
            let blocked = false;
            if (existing) {
              if (mode === 'create') {
                return { rowNumber: row.rowNumber, action: 'skip', status: 'warning', primaryLabel: existing.fullName, secondaryLabel: existing.id, changedFields: [], notes: ['Skipped (Create-Only)'] };
              }
              return { rowNumber: row.rowNumber, action: 'update', status: 'valid', primaryLabel: existing.fullName, secondaryLabel: existing.empCode, changedFields: Object.keys(v), notes };
            }
            if (!member) { blocked = true; notes.push(`Core member "${v.EmpCode || ''}" not found`); }
            return {
              rowNumber: row.rowNumber,
              action: mode === 'update' ? 'skip' : 'create',
              status: blocked ? 'blocked' : 'valid',
              primaryLabel: member?.fullName || v.EmpCode || `Row ${row.rowNumber}`,
              secondaryLabel: v.LastWorkingDay || getTodayIso(),
              changedFields: Object.keys(v),
              notes,
            };
          }}
          onCommit={(rows, mode) => {
            let created = 0;
            let updated = 0;
            updateBundle((prev) => {
              const nextFnfs = [...prev.fnfs];
              rows.forEach((row) => {
                const v = row.values;
                const exIdx = v.FnfId ? nextFnfs.findIndex((f) => f.id === v.FnfId) : -1;
                if (exIdx >= 0 && mode !== 'create') {
                  const cur = nextFnfs[exIdx];
                  const lwd = parseDateCell(v.LastWorkingDay) || cur.lastWorkingDay;
                  nextFnfs[exIdx] = {
                    ...cur,
                    lastWorkingDay: lwd,
                    workedDaysInExitMonth: parseNumCell(v.WorkedDaysInExitMonth) ?? cur.workedDaysInExitMonth,
                    unavailedLeaveDays: parseNumCell(v.UnavailedLeaveDays) ?? cur.unavailedLeaveDays,
                    noticeShortfallDays: parseNumCell(v.NoticeShortfallDays) ?? cur.noticeShortfallDays,
                    noticeRecoveryWaived: parseBoolCell(v.NoticeRecoveryWaived) ?? cur.noticeRecoveryWaived,
                    additionalRecovery: parseNumCell(v.AdditionalRecovery) ?? cur.additionalRecovery,
                    additionalRecoveryReason: v.AdditionalRecoveryReason ?? cur.additionalRecoveryReason,
                    bonusApplicable: parseBoolCell(v.BonusApplicable) ?? cur.bonusApplicable,
                    gratuityApplicable: parseBoolCell(v.GratuityApplicable) ?? cur.gratuityApplicable,
                    status: (v.Status as FnfRecord['status']) || cur.status,
                  };
                  updated += 1;
                } else if (exIdx < 0 && mode !== 'update') {
                  const ref = (v.EmpCode || '').trim().toLowerCase();
                  const member = prev.staff.find((s) => s.empCode.toLowerCase() === ref || s.fullName.toLowerCase() === ref);
                  if (!member) return;
                  const lwd = parseDateCell(v.LastWorkingDay) || getTodayIso();
                  nextFnfs.unshift({
                    id: mintId('cfnf'),
                    associateId: member.id,
                    empCode: member.empCode,
                    fullName: member.fullName,
                    clientName: agencyProfile.legalName,
                    exitReason: (v.ExitReason as FnfRecord['exitReason']) || 'Resignation',
                    lastWorkingDay: lwd,
                    workedDaysInExitMonth: parseNumCell(v.WorkedDaysInExitMonth) ?? 15,
                    unavailedLeaveDays: parseNumCell(v.UnavailedLeaveDays) ?? 0,
                    leaveAutoFetched: false,
                    noticeShortfallDays: parseNumCell(v.NoticeShortfallDays) ?? 0,
                    noticeRecoveryWaived: parseBoolCell(v.NoticeRecoveryWaived) ?? false,
                    additionalRecovery: parseNumCell(v.AdditionalRecovery) ?? 0,
                    additionalRecoveryReason: v.AdditionalRecoveryReason || '',
                    bonusApplicable: parseBoolCell(v.BonusApplicable) ?? true,
                    bonusAmount: 0,
                    gratuityApplicable: parseBoolCell(v.GratuityApplicable) ?? false,
                    yearsOfService: 1,
                    pendingReimbursements: 0,
                    fnfDueDate: addWorkingDaysIso(lwd, 30),
                    earnedWagesDueDate: addWorkingDaysIso(lwd, 2),
                    earnedWagesSettled: false,
                    unpaidAdvanceRecovery: 0,
                    assetCleared: false,
                    clientNocCleared: false,
                    idCardReturned: false,
                    opsCleared: true,
                    financeCleared: false,
                    hrCleared: false,
                    exitMode: 'Clean Exit',
                    status: (v.Status as FnfRecord['status']) || 'In Progress',
                  });
                  created += 1;
                }
              });
              return { ...prev, fnfs: nextFnfs };
            });
            setSmartBulkOpen(false);
            toast('Bulk Core Team F&F Applied', `${created} created • ${updated} updated.`);
          }}
          onClose={() => setSmartBulkOpen(false)}
        />
      )}

      {nocRec && (
        <Modal
          title={`5-Department Internal No-Dues Clearance — ${nocRec.fullName}`}

          subtitle={`${nocRec.empCode} • Complete all 5 internal clearances before settling Track 2 terminal dues`}
          onClose={() => setNocModalId(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <div className="space-y-2.5 text-xs">
            {(
              [
                ['assetCleared', '1. IT / Laptop & Hardware Returned'],
                ['idCardReturned', '2. Admin / ID & Access Card Returned'],
                ['opsCleared', '3. Reporting Manager Handover NOC'],
                ['financeCleared', '4. Finance / Advances & Imprest NOC'],
                ['hrCleared', '5. HR Head Final Clearance'],
              ] as const
            ).map(([k, label]) => (
              <label
                key={k}
                className={`rounded-xl border p-3 flex items-center justify-between gap-2 cursor-pointer ${
                  nocRec[k] ? 'border-emerald-500/40 bg-emerald-500/10' : bdr
                }`}
              >
                <span className="font-bold">{label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(nocRec[k])}
                  onChange={() => patchFnfRecord(nocRec.id, { [k]: !nocRec[k] })}
                />
              </label>
            ))}
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setNocModalId(null)}
                className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* UPDATE DETAILED F&F MODAL (EXACT PARITY WITH ASSOCIATE F&F SCREENSHOT) */}
      {editingRec && (() => {
        const mClient = getMemberClient(editingRec.associateId);
        const member = staff.find((s) => s.id === editingRec.associateId);
        const c = calcFnf(editingRec, staff, [mClient]);
        const isFte = member?.isFixedTerm === true;

        const syncLiveLeaveAndAdvances = () => {
          const auto = autoFetchFnf(
            editingRec.associateId,
            editingRec.lastWorkingDay,
            staff,
            [mClient],
            mapApprovedClaims(editingRec.associateId),
            minWagesConfig.table,
            advances,
            leavesMap
          );
          patchFnfRecord(editingRec.id, {
            unavailedLeaveDays: auto.accruedEL,
            workedDaysInExitMonth: auto.worked,
            unpaidAdvanceRecovery: auto.unpaidAdvances,
            pendingReimbursements: auto.linkedReimb,
            yearsOfService: auto.years,
            bonusApplicable: auto.bonusApp,
            bonusAmount: auto.bonusAmt,
            gratuityApplicable: auto.gratApp,
            earnedWagesDueDate: auto.earnedWagesDueStr,
            leaveAutoFetched: true,
          });
          toast('Synced Live', `Pulled EL (${auto.accruedEL}d), Advances (${inr(auto.unpaidAdvances)}) & Claims (${inr(auto.linkedReimb)}).`);
        };

        return (
          <Modal
            title={`Update Detailed F&F — ${editingRec.fullName} (${editingRec.empCode})`}
            subtitle={`${editingRec.clientName} • Live Two-Track recalculation + Leave Tracker & Advance Auto-Fetch`}
            onClose={() => setEditFnfId(null)}
            dark={dark}
            maxW="max-w-2xl"
          >
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className={fieldLabelCls}>Last Working Day (LWD)</label>
                  <DatePicker
                    value={editingRec.lastWorkingDay}
                    onChange={(iso) =>
                      patchFnfRecord(editingRec.id, {
                        lastWorkingDay: iso,
                        earnedWagesDueDate: addWorkingDaysIso(iso, 2),
                      })
                    }
                    dark={dark}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Worked Days (Exit Month)</label>
                  <NumberInput
                    min={0}
                    max={31}
                    allowDecimal={false}
                    value={editingRec.workedDaysInExitMonth}
                    onValueChange={(v) =>
                      patchFnfRecord(editingRec.id, { workedDaysInExitMonth: Math.max(0, Math.min(31, v || 0)) })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className={`text-[11px] font-bold ${dark ? 'text-slate-300' : 'text-slate-700'}`}>
                      Leave Balance (EL)
                    </label>
                    <button
                      type="button"
                      onClick={syncLiveLeaveAndAdvances}
                      className="inline-flex items-center gap-0.5 text-[10px] font-bold text-cyan-400 hover:underline cursor-pointer"
                    >
                      <RefreshCw className="w-2.5 h-2.5" /> Sync Live
                    </button>
                  </div>
                  <NumberInput
                    min={0}
                    max={120}
                    value={editingRec.unavailedLeaveDays}
                    onValueChange={(v) =>
                      patchFnfRecord(editingRec.id, { unavailedLeaveDays: Math.max(0, v || 0) })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>

                <div>
                  <label className={fieldLabelCls}>Notice Shortfall Days</label>
                  <NumberInput
                    min={0}
                    max={90}
                    allowDecimal={false}
                    value={editingRec.noticeShortfallDays}
                    onValueChange={(v) =>
                      patchFnfRecord(editingRec.id, { noticeShortfallDays: Math.max(0, v || 0) })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                  <label className="mt-1.5 inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
                    <input
                      type="checkbox"
                      checked={editingRec.noticeRecoveryWaived}
                      onChange={(e) =>
                        patchFnfRecord(editingRec.id, { noticeRecoveryWaived: e.target.checked })
                      }
                    />
                    <span>Waive Notice Recovery</span>
                  </label>
                </div>
                <div>
                  <label className={fieldLabelCls}>Unpaid Advance / Imprest (₹)</label>
                  <NumberInput
                    min={0}
                    allowDecimal={false}
                    value={editingRec.unpaidAdvanceRecovery ?? 0}
                    onValueChange={(v) =>
                      patchFnfRecord(editingRec.id, { unpaidAdvanceRecovery: Math.max(0, v || 0) })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Additional Recovery (₹)</label>
                  <NumberInput
                    min={0}
                    allowDecimal={false}
                    value={editingRec.additionalRecovery}
                    onValueChange={(v) =>
                      patchFnfRecord(editingRec.id, { additionalRecovery: Math.max(0, v || 0) })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
              </div>

              <div>
                <label className={fieldLabelCls}>Recovery Remarks</label>
                <input
                  value={editingRec.additionalRecoveryReason}
                  onChange={(e) =>
                    patchFnfRecord(editingRec.id, { additionalRecoveryReason: e.target.value })
                  }
                  placeholder="e.g. Asset Damage / Badge Replacement"
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
                  <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingRec.bonusApplicable}
                      onChange={(e) =>
                        patchFnfRecord(editingRec.id, { bonusApplicable: e.target.checked })
                      }
                    />
                    <span>Bonus Applicable</span>
                  </label>
                  <NumberInput
                    min={0}
                    allowDecimal={false}
                    disabled={!editingRec.bonusApplicable}
                    value={editingRec.bonusAmount}
                    onValueChange={(v) =>
                      patchFnfRecord(editingRec.id, { bonusAmount: Math.max(0, v || 0) })
                    }
                    className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-40 ${inp}`}
                  />
                </div>

                <div className={`rounded-xl border p-3 space-y-1.5 ${bdr}`}>
                  <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingRec.gratuityApplicable}
                      onChange={(e) =>
                        patchFnfRecord(editingRec.id, { gratuityApplicable: e.target.checked })
                      }
                    />
                    <span>Gratuity ({isFte ? 'FTE 1-Yr' : 'Perm 5-Yr'})</span>
                  </label>
                  <div className={`font-mono text-[11px] ${muted}`}>
                    Tenure: {editingRec.yearsOfService} yrs • <strong className="text-cyan-400">{inr(c.gratuity)}</strong>
                  </div>
                </div>

                <div className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
                  <label className="block font-bold">Linked Reimbursements (₹)</label>
                  <NumberInput
                    min={0}
                    allowDecimal={false}
                    value={editingRec.pendingReimbursements}
                    onValueChange={(v) =>
                      patchFnfRecord(editingRec.id, { pendingReimbursements: Math.max(0, v || 0) })
                    }
                    className={`w-full rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 flex flex-wrap items-center justify-between gap-2 font-mono">
                <span>Track 1 (2d Wages): <strong className="text-cyan-400">{inr(c.track1NetWages)}</strong></span>
                <span>Track 2 Terminal: <strong>{inr(c.track2TerminalNet)}</strong></span>
                <span className={`text-sm font-extrabold ${c.net >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {c.net >= 0 ? `Net Payable: ${inr(c.net)}` : `Recoverable: ${inr(Math.abs(c.net))}`}
                </span>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    logAudit(activeUser.fullName, `Updated Detailed Core Team F&F for ${editingRec.fullName} (Net ${inr(c.net)})`);
                    toast('F&F Changes Saved', `${editingRec.fullName} recalculated (Net: ${inr(c.net)}).`);
                    setEditFnfId(null);
                  }}
                  className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 px-5 py-2 font-bold text-white shadow cursor-pointer"

                >
                  Save F&amp;F Changes
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
};
