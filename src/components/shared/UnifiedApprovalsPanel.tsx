import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Search, ShieldCheck } from 'lucide-react';
import { canApproveEntity, type ApprovalEntityDomain } from '../../config/rbac.config';
import { STATUTORY_2026, getActiveEsicLockExpiryIso, getTodayIso, parseCycle } from '../../config/statutory.config';
import { readMasterRules } from '../../services/masterRules.store';
import { inr } from '../../engine/formatters';
import type { DailyAttendanceEntry } from '../../engine/attendanceAndLeave.engine';
import { syncCoreLeavesMapFromEntries } from '../../modules/coreTeam/coreTeamHelpers';
import {
  recalculateMergedAttendanceSummary,
  useAttendanceRegularizations,
  useDailyAttendance,
} from '../../services/attendance.store';
import { isClientCycleLocked } from '../../services/auxiliaryStore';
import { useConsultants } from '../../services/consultants.store';
import { useInternalStaff } from '../../services/internalStaff.store';
import {
  useLeaveRequests,
  useProfileChangeRequests,
  useSalaryRevisionApprovals,
} from '../../services/approvals.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { ApprovalStageBadge } from '../ui/ApprovalStageBadge';
import { Modal } from '../ui/Modal';

type UnifiedApprovalKind =
  | 'core:leave'
  | 'core:reg'
  | 'core:claim'
  | 'core:revision'
  | 'core:profile'
  | 'core:advance'
  | 'core:resignation'
  | 'core:fnf'
  | 'asc:leave'
  | 'asc:reg'
  | 'asc:claim'
  | 'asc:revision'
  | 'asc:profile'
  | 'adv:invoice'
  | 'adv:profile';

interface UnifiedApprovalItem {
  key: string;
  id: string;
  domain: ApprovalEntityDomain;
  kind: UnifiedApprovalKind;
  badge: string;
  badgeCls: string;
  requesterId?: string;
  requesterName: string;
  title: string;
  subtitle: string;
  clientOrDept: string;
}

export interface UnifiedApprovalsPanelProps {
  dark: boolean;
}

export const UnifiedApprovalsPanel: React.FC<UnifiedApprovalsPanelProps> = ({ dark }) => {
  const {
    activeCycle,
    activeUser,
    associates,
    clients,
    fnfs,
    isCycleLocked,
    patchCycleOverride,
    claims,
    setClaims,
    setAssociates,
    logAudit,
    toast,
  } = useWorkspace();
  const { setDayEntry } = useDailyAttendance();
  const {
    staff: coreStaff,
    leaveEntries: coreLeaves,
    regularizations: coreRegs,
    claims: coreClaims,
    salaryRevisions: coreRevs,
    advances: coreAdvs,
    resignations: coreResigns,
    profileChangeRequests: coreProfiles,
    fnfs: coreFnfs,
    updateBundle: updateCoreBundle,
  } = useInternalStaff();
  const {
    invoices: advisorInvoices,
    updateBundle: updateConsultantsBundle,
  } = useConsultants();
  const { requests: ascLeaves, updateRequests: updateAscLeaves } = useLeaveRequests();
  const { regularizations: ascRegs, updateRegularizations: updateAscRegs } = useAttendanceRegularizations();
  const { revisions: ascRevs, decideSalaryRevision } = useSalaryRevisionApprovals();
  const { requests: extProfileReqs, decideRequests: decideExtProfiles } = useProfileChangeRequests();

  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [domainFilter, setDomainFilter] = useState<'all' | 'coreTeam' | 'associate' | 'advisor'>('all');
  const [search, setSearch] = useState('');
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
  const isSuperAdmin = activeUser.role === 'Super Admin';

  const canApproveCore = canApproveEntity(activeUser, 'coreTeam');
  const canApproveAsc = canApproveEntity(activeUser, 'associate');
  const canApproveAdv = canApproveEntity(activeUser, 'advisor');

  const allItems = useMemo<UnifiedApprovalItem[]>(() => {
    const list: UnifiedApprovalItem[] = [];

    coreLeaves
      .filter((l) => l.status === 'Pending')
      .forEach((l) =>
        list.push({
          key: `core:leave:${l.id}`,
          id: l.id,
          domain: 'coreTeam',
          kind: 'core:leave',
          badge: 'CORE LEAVE',
          badgeCls: 'bg-indigo-500/15 text-indigo-300',
          requesterId: l.staffId,
          requesterName: l.staffName,
          title: `${l.staffName} • ${l.leaveType} (${l.days}d: ${l.fromDate} → ${l.toDate})`,
          subtitle: l.reason || 'Personal',
          clientOrDept: 'Core Team',
        })
      );
    coreRegs
      .filter((r) => r.status === 'Pending')
      .forEach((r) =>
        list.push({
          key: `core:reg:${r.id}`,
          id: r.id,
          domain: 'coreTeam',
          kind: 'core:reg',
          badge: 'CORE ATT REG',
          badgeCls: 'bg-cyan-500/15 text-cyan-300',
          requesterId: r.staffId,
          requesterName: r.staffName,
          title: `${r.staffName} • ${r.dateIso} → ${r.requestedStatus}`,
          subtitle: r.reason || 'Regularization',
          clientOrDept: 'Core Team',
        })
      );
    coreClaims
      .filter((c) => c.status === 'Pending')
      .forEach((c) =>
        list.push({
          key: `core:claim:${c.id}`,
          id: c.id,
          domain: 'coreTeam',
          kind: 'core:claim',
          badge: 'CORE EXPENSE',
          badgeCls: 'bg-amber-500/15 text-amber-300',
          requesterId: c.staffId,
          requesterName: c.staffName,
          title: `${c.staffName} • ${c.category} • ${inr(c.amount)} (${c.billDate})`,
          subtitle: c.notes || c.receiptRef || 'Expense claim',
          clientOrDept: c.department || 'Core Team',
        })
      );
    coreRevs
      .filter((r) => r.status === 'Pending')
      .forEach((r) =>
        list.push({
          key: `core:revision:${r.id}`,
          id: r.id,
          domain: 'coreTeam',
          kind: 'core:revision',
          badge: 'CORE REVISION',
          badgeCls: 'bg-violet-500/15 text-violet-300',
          requesterId: r.staffId,
          requesterName: r.staffName,
          title: `${r.staffName} (${r.empCode}) • ${inr(r.previousGross)} → ${inr(r.revisedGross)} w.e.f ${r.effectiveDate}`,
          subtitle: r.reason || 'Salary revision',
          clientOrDept: r.department || 'Core Team',
        })
      );
    coreProfiles
      .filter((p) => p.status === 'Pending')
      .forEach((p) =>
        list.push({
          key: `core:profile:${p.id}`,
          id: p.id,
          domain: 'coreTeam',
          kind: 'core:profile',
          badge: 'CORE PROFILE',
          badgeCls: 'bg-fuchsia-500/15 text-fuchsia-300',
          requesterId: p.staffId,
          requesterName: p.staffName,
          title: `${p.staffName} • ${p.field}: ${p.oldValue || '—'} → ${p.newValue}`,
          subtitle: p.reason || 'Self-service update',
          clientOrDept: 'Core Team',
        })
      );
    coreAdvs
      .filter((a) => a.approvalStatus === 'Pending')
      .forEach((a) =>
        list.push({
          key: `core:advance:${a.id}`,
          id: a.id,
          domain: 'coreTeam',
          kind: 'core:advance',
          badge: 'CORE ADVANCE',
          badgeCls: 'bg-orange-500/15 text-orange-300',
          requesterId: a.associateId,
          requesterName: a.associateName,
          title: `${a.associateName} • ${a.type} ${inr(a.principalAmount)} (EMI ${inr(a.monthlyEmi)}/mo)`,
          subtitle: a.reason || 'Salary advance',
          clientOrDept: 'Core Team',
        })
      );
    coreResigns
      .filter((r) => r.status === 'Pending')
      .forEach((r) =>
        list.push({
          key: `core:resignation:${r.id}`,
          id: r.id,
          domain: 'coreTeam',
          kind: 'core:resignation',
          badge: 'CORE RESIGN',
          badgeCls: 'bg-rose-500/15 text-rose-300',
          requesterId: r.staffId,
          requesterName: r.staffName,
          title: `${r.staffName} (${r.empCode}) • Requested LWD ${r.requestedLwd}`,
          subtitle: r.reason,
          clientOrDept: r.department || 'Core Team',
        })
      );
    coreFnfs
      .filter((f) => f.status === 'In Progress')
      .forEach((f) =>
        list.push({
          key: `core:fnf:${f.id}`,
          id: f.id,
          domain: 'coreTeam',
          kind: 'core:fnf',
          badge: 'CORE F&F',
          badgeCls: 'bg-emerald-500/15 text-emerald-300',
          requesterId: f.associateId,
          requesterName: f.fullName,
          title: `${f.fullName} (${f.empCode}) • ${f.exitReason} • LWD ${f.lastWorkingDay}`,
          subtitle: `Worked ${f.workedDaysInExitMonth}d • EL ${f.unavailedLeaveDays}d`,
          clientOrDept: 'Core Team',
        })
      );

    ascLeaves
      .filter((l) => l.status === 'Pending')
      .forEach((l) =>
        list.push({
          key: `asc:leave:${l.id}`,
          id: l.id,
          domain: 'associate',
          kind: 'asc:leave',
          badge: 'ASC LEAVE',
          badgeCls: 'bg-blue-500/15 text-blue-300',
          requesterId: l.associateId,
          requesterName: l.associateName,
          title: `${l.associateName} (${l.empCode}) • ${l.leaveType} (${l.days}d: ${l.fromDate} → ${l.toDate})`,
          subtitle: l.reason || 'Leave request',
          clientOrDept: l.clientName,
        })
      );
    ascRegs
      .filter((r) => r.status === 'Pending')
      .forEach((r) =>
        list.push({
          key: `asc:reg:${r.id}`,
          id: r.id,
          domain: 'associate',
          kind: 'asc:reg',
          badge: 'ASC ATT REG',
          badgeCls: 'bg-sky-500/15 text-sky-300',
          requesterId: r.associateId,
          requesterName: r.associateName,
          title: `${r.associateName} (${r.empCode}) • ${r.dateIso} → ${r.requestedStatus}`,
          subtitle: r.reason || 'Attendance regularization',
          clientOrDept: r.clientName,
        })
      );
    claims
      .filter((c) => c.status === 'Pending')
      .forEach((c) =>
        list.push({
          key: `asc:claim:${c.id}`,
          id: c.id,
          domain: 'associate',
          kind: 'asc:claim',
          badge: 'ASC REIMB',
          badgeCls: 'bg-amber-500/15 text-amber-300',
          requesterId: c.associateId,
          requesterName: c.associateName,
          title: `${c.associateName} • ${c.category} • ${inr(c.amount + c.gstAmount)} (${c.billDate})`,
          subtitle: `${c.billableToClient ? 'Client-Billable' : 'Internal'} • ${c.receiptRef}`,
          clientOrDept: c.clientName,
        })
      );
    ascRevs
      .filter((r) => r.status === 'Pending Client Approval')
      .forEach((r) =>
        list.push({
          key: `asc:revision:${r.id}`,
          id: r.id,
          domain: 'associate',
          kind: 'asc:revision',
          badge: 'ASC REVISION',
          badgeCls: 'bg-purple-500/15 text-purple-300',
          requesterId: r.associateId,
          requesterName: r.associateName,
          title: `${r.associateName} (${r.empCode}) • Gross ${inr(r.oldGross)} → ${inr(r.newGross)} • Bill ${inr(r.oldBillRate)} → ${inr(r.newBillRate)}`,
          subtitle: `${r.effectiveCycle} • ${r.reason}`,
          clientOrDept: r.clientName,
        })
      );
    extProfileReqs
      .filter((p) => p.status === 'Pending' && p.entityType === 'associate')
      .forEach((p) =>
        list.push({
          key: `asc:profile:${p.id}`,
          id: p.id,
          domain: 'associate',
          kind: 'asc:profile',
          badge: 'ASC PROFILE',
          badgeCls: 'bg-pink-500/15 text-pink-300',
          requesterId: p.entityId,
          requesterName: p.entityName,
          title: `${p.entityName} (${p.empCode}) • ${p.field}: ${p.oldValue || '—'} → ${p.newValue}`,
          subtitle: p.reason,
          clientOrDept: p.clientName || 'Associate',
        })
      );

    advisorInvoices
      .filter((inv) => inv.status === 'Submitted')
      .forEach((inv) =>
        list.push({
          key: `adv:invoice:${inv.id}`,
          id: inv.id,
          domain: 'advisor',
          kind: 'adv:invoice',
          badge: 'ADVISOR INV',
          badgeCls: 'bg-teal-500/15 text-teal-300',
          requesterId: inv.advisorId,
          requesterName: inv.advisorName,
          title: `${inv.advisorName} • ${inv.invoiceNo} (${inv.cycle}) • Net ${inr(inv.netPayable)}`,
          subtitle: `Base ${inr(inv.retainerFee)} • TDS 194J -${inr(inv.tdsAmount)} • ${inv.deliverableSummary}`,
          clientOrDept: 'Advisors & Consultants',
        })
      );
    extProfileReqs
      .filter((p) => p.status === 'Pending' && p.entityType === 'advisor')
      .forEach((p) =>
        list.push({
          key: `adv:profile:${p.id}`,
          id: p.id,
          domain: 'advisor',
          kind: 'adv:profile',
          badge: 'ADV PROFILE',
          badgeCls: 'bg-cyan-500/15 text-cyan-300',
          requesterId: p.entityId,
          requesterName: p.entityName,
          title: `${p.entityName} (${p.empCode}) • ${p.field}: ${p.oldValue || '—'} → ${p.newValue}`,
          subtitle: p.reason,
          clientOrDept: p.clientName || 'Advisors',
        })
      );

    return list;
  }, [
    coreLeaves,
    coreRegs,
    coreClaims,
    coreRevs,
    coreProfiles,
    coreAdvs,
    coreResigns,
    coreFnfs,
    ascLeaves,
    ascRegs,
    claims,
    ascRevs,
    extProfileReqs,
    advisorInvoices,
  ]);

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter((it) => {
      if (domainFilter !== 'all' && it.domain !== domainFilter) return false;
      if (!q) return true;
      return `${it.badge} ${it.title} ${it.subtitle} ${it.clientOrDept}`.toLowerCase().includes(q);
    });
  }, [allItems, domainFilter, search]);

  const countByDomain = (d: ApprovalEntityDomain) => allItems.filter((i) => i.domain === d).length;
  const allVisibleSelected =
    visibleItems.length > 0 && visibleItems.every((it) => selectedKeys.includes(it.key));

  const executeDecisions = (
    keys: string[],
    decision: 'Approved' | 'Rejected',
    remark?: string,
    overrideSelfApproval = false
  ): void => {
    if (keys.length === 0) return;
    const targets = allItems.filter((it) => keys.includes(it.key));
    const allowedByRole = targets.filter((it) => canApproveEntity(activeUser, it.domain));
    if (allowedByRole.length === 0) {
      toast(
        'Approval Restricted',
        'Only Super Admin or HR Head can approve records from Agency Ops.',
        'warning'
      );
      return;
    }

    const actorEmail = activeUser.email.trim().toLowerCase();
    const actorIds = new Set<string>([activeUser.id]);
    coreStaff.forEach((s) => {
      if (s.email && s.email.trim().toLowerCase() === actorEmail) {
        actorIds.add(s.id);
      }
    });
    associates.forEach((a) => {
      if (a.email && a.email.trim().toLowerCase() === actorEmail) {
        actorIds.add(a.id);
      }
    });
    const normalizedActor = activeUser.fullName.trim().toLowerCase();
    const selfItems = allowedByRole.filter((it) =>
      it.requesterId
        ? actorIds.has(it.requesterId)
        : it.requesterName.trim().toLowerCase() === normalizedActor
    );
    if (selfItems.length > 0 && !overrideSelfApproval) {
      if (!isSuperAdmin) {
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
    const keySet = new Set(allowedByRole.map((a) => a.key));

    if (allowedByRole.some((a) => a.domain === 'coreTeam')) {
      updateCoreBundle((prev) => {
        let nextStaff = [...prev.staff];
        const nextAtt = { ...prev.attendanceMap };

        const nextLeaves = prev.leaveEntries.map((l) =>
          keySet.has(`core:leave:${l.id}`) && l.status === 'Pending'
            ? { ...l, status: decision, approvedBy: stamp, approvedOn: today }
            : l
        );
        const syncedLeavesMap = syncCoreLeavesMapFromEntries(nextLeaves, prev.leavesMap);

        const nextRegs = prev.regularizations.map((r) => {
          if (!keySet.has(`core:reg:${r.id}`) || r.status !== 'Pending') return r;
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
          keySet.has(`core:claim:${c.id}`) && c.status === 'Pending'
            ? { ...c, status: decision, approvedBy: stamp, approvedOn: today }
            : c
        );

        const basicRatio = Math.max(0.5, (readMasterRules().statutory.basicPctOfCtcFloor || 51) / 100);
        const nextRevs = prev.salaryRevisions.map((r) => {
          if (!keySet.has(`core:revision:${r.id}`) || r.status !== 'Pending') return r;
          const isEffectiveNow = !r.effectiveDate || r.effectiveDate <= today;
          if (decision === 'Approved' && isEffectiveNow) {
            nextStaff = nextStaff.map((s) => {
              if (s.id !== r.staffId) return s;
              const fallbackBasic = Math.round(r.revisedGross * basicRatio);
              const nextBasic = r.revisedBasic ?? fallbackBasic;
              const nextHra = r.revisedHra ?? Math.round(nextBasic * 0.4);
              const nextSpecial =
                r.revisedSpecial ?? Math.max(0, r.revisedGross - nextBasic - nextHra);
              const esicLimit = s.isPwd ? STATUTORY_2026.ESIC_PWD_CEILING : STATUTORY_2026.ESIC_GENERAL_CEILING;
              const isPeriodStart = today.endsWith('-04-01') || today.endsWith('-10-01');
              const wasEsic = Boolean(s.esicNumber || (s.esicLockedUntil && s.esicLockedUntil >= today) || (s.salaryStructure.basic > 0 && s.salaryStructure.basic <= esicLimit));
              const nextEsicLock =
                nextBasic > 0 && nextBasic <= esicLimit
                  ? getActiveEsicLockExpiryIso(today)
                  : wasEsic && !isPeriodStart
                  ? (s.esicLockedUntil && s.esicLockedUntil >= today ? s.esicLockedUntil : getActiveEsicLockExpiryIso(today))
                  : isPeriodStart
                  ? null
                  : s.esicLockedUntil;
              return {
                ...s,
                monthlyGross: r.revisedGross,
                esicLockedUntil: nextEsicLock,
                salaryStructure: {
                  basic: nextBasic,
                  hra: nextHra,
                  specialAllowance: nextSpecial,
                  customComponents: r.customComponents ?? s.salaryStructure.customComponents,
                },
              };
            });
          }
          return { ...r, status: decision, approvedBy: stamp, approvedOn: today };
        });

        const nextProfiles = prev.profileChangeRequests.map((p) => {
          if (!keySet.has(`core:profile:${p.id}`) || p.status !== 'Pending') return p;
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

        const nextAdvs = prev.advances.map((a) =>
          keySet.has(`core:advance:${a.id}`) && a.approvalStatus === 'Pending'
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
          if (!keySet.has(`core:resignation:${r.id}`) || r.status !== 'Pending') return r;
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
          keySet.has(`core:fnf:${f.id}`) && f.status === 'In Progress'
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
          leaveEntries: nextLeaves,
          regularizations: nextRegs,
          claims: nextClaims,
          salaryRevisions: nextRevs,
          profileChangeRequests: nextProfiles,
          advances: nextAdvs,
          resignations: nextResigns,
          fnfs: nextFnfs,
        };
      });
    }

    const ascLeaveIds = allowedByRole.filter((a) => a.kind === 'asc:leave').map((a) => a.id);
    if (ascLeaveIds.length > 0) {
      const idSet = new Set(ascLeaveIds);
      updateAscLeaves((prev) =>
        prev.map((l) =>
          idSet.has(l.id) && l.status === 'Pending'
            ? { ...l, status: decision, reviewedBy: stamp, reviewedOn: today }
            : l
        )
      );
    }

    const ascRegIds = allowedByRole.filter((a) => a.kind === 'asc:reg').map((a) => a.id);
    if (ascRegIds.length > 0) {
      const idSet = new Set(ascRegIds);
      const pendingTargets = ascRegs.filter((r) => idSet.has(r.id) && r.status === 'Pending');
      updateAscRegs((prev) =>
        prev.map((r) =>
          idSet.has(r.id) && r.status === 'Pending'
            ? { ...r, status: decision, reviewedBy: stamp, reviewedOn: today, reviewNote: cleanRemark }
            : r
        )
      );
      if (decision === 'Approved' && pendingTargets.length > 0) {
        const fnfLwdMap = new Map<string, string>();
        fnfs.forEach((f) => {
          if (f.lastWorkingDay) fnfLwdMap.set(f.associateId, f.lastWorkingDay);
        });
        pendingTargets.forEach((reg) => {
          const nextEntry: DailyAttendanceEntry = {
            status: reg.requestedStatus,
            otHours: reg.requestedOtHours,
            shiftType: reg.requestedShift,
            workedOnHoliday: reg.workedOnHoliday,
            compOffEarned: reg.compOffRequested,
            note: `Regularized (${stamp}): ${reg.reason}`,
          };
          setDayEntry(reg.cycle, reg.associateId, reg.dateIso, nextEntry);
          const targetAsc = associates.find((a) => a.id === reg.associateId);
          if (!targetAsc || reg.cycle !== activeCycle) return;
          const clientLocked = isCycleLocked || isClientCycleLocked(activeCycle, targetAsc.clientId);
          if (clientLocked) return;
          const mappedClient = clients.find((c) => c.id === targetAsc.clientId);
          const nextSum = recalculateMergedAttendanceSummary({
            associate: targetAsc,
            cycle: activeCycle,
            attendanceCycleStartDay: mappedClient?.attendanceCycleStartDay,
            fnfLwd: fnfLwdMap.get(targetAsc.id),
            extraEntryOverride: { dateIso: reg.dateIso, entry: nextEntry },
          });
          patchCycleOverride(targetAsc.id, {
            payableDays: nextSum.computedPayableDays,
            billableDays: nextSum.computedBillableDays,
            overtimeHours: nextSum.otHours,
          });
        });
      }
    }

    const ascClaimIds = allowedByRole.filter((a) => a.kind === 'asc:claim').map((a) => a.id);
    if (ascClaimIds.length > 0) {
      const idSet = new Set(ascClaimIds);
      setClaims((prev) =>
        prev.map((c) => (idSet.has(c.id) && c.status === 'Pending' ? { ...c, status: decision } : c))
      );
    }

    const ascRevItems = allowedByRole.filter((a) => a.kind === 'asc:revision');
    ascRevItems.forEach((it) => {
      const rev = ascRevs.find((r) => r.id === it.id);
      if (!rev) return;
      decideSalaryRevision(
        rev.id,
        decision === 'Approved' ? 'Client Approved' : 'Client Rejected',
        stamp,
        cleanRemark || `${decision} via Unified Approvals Center`
      );
      const activeOrd = (() => {
        const p = parseCycle(activeCycle);
        return p.year * 12 + p.monthIndex;
      })();
      const revOrd = (() => {
        const p = parseCycle(rev.effectiveCycle || activeCycle);
        return p.year * 12 + p.monthIndex;
      })();
      if (decision === 'Approved' && revOrd <= activeOrd) {
        setAssociates((prev) =>
          prev.map((a) =>
            a.id === rev.associateId
              ? (() => {
                  const esicLimit = a.isPwd ? STATUTORY_2026.ESIC_PWD_CEILING : STATUTORY_2026.ESIC_GENERAL_CEILING;
                  const isPeriodStart = today.endsWith('-04-01') || today.endsWith('-10-01');
                  const wasEsic = Boolean(a.esicNumber || (a.esicLockedUntil && a.esicLockedUntil >= today) || (a.salaryStructure.basic > 0 && a.salaryStructure.basic <= esicLimit));
                  const nextEsicLock =
                    rev.newBasic > 0 && rev.newBasic <= esicLimit
                      ? getActiveEsicLockExpiryIso(today)
                      : wasEsic && !isPeriodStart
                      ? (a.esicLockedUntil && a.esicLockedUntil >= today ? a.esicLockedUntil : getActiveEsicLockExpiryIso(today))
                      : isPeriodStart
                      ? null
                      : a.esicLockedUntil;
                  return {
                    ...a,
                    monthlyGross: rev.newGross,
                    monthlyBillRate: rev.newBillRate,
                    esicLockedUntil: nextEsicLock,
                    salaryStructure: {
                      ...a.salaryStructure,
                      basic: rev.newBasic,
                      hra: rev.newHra,
                      specialAllowance: rev.newSpecial,
                    },
                  };
                })()
              : a
          )
        );
      }
    });

    const extProfIds = allowedByRole
      .filter((a) => a.kind === 'asc:profile' || a.kind === 'adv:profile')
      .map((a) => a.id);
    if (extProfIds.length > 0) {
      const decided = decideExtProfiles(extProfIds, decision, stamp);
      if (decision === 'Approved') {
        const applyFieldChanges = <T extends {
          id: string;
          fullName: string;
          mobileNumber?: string;
          residentialAddress?: string;
          bankAccountNumber?: string;
          bankAccountLast4: string;
          ifscCode: string;
        }>(
          record: T,
          changesForEntity: typeof decided
        ): T => {
          if (changesForEntity.length === 0) return record;
          return changesForEntity.reduce<T>((acc, ch) => {
            if (ch.field === 'fullName') return { ...acc, fullName: ch.newValue };
            if (ch.field === 'mobileNumber') return { ...acc, mobileNumber: ch.newValue };
            if (ch.field === 'residentialAddress') return { ...acc, residentialAddress: ch.newValue };
            if (ch.field === 'bankAccount') {
              return {
                ...acc,
                bankAccountNumber: ch.newValue,
                bankAccountLast4: ch.newValue.slice(-4),
                ifscCode: ch.newIfsc || acc.ifscCode,
              };
            }
            return acc;
          }, record);
        };

        const ascChanges = decided.filter((d) => d.entityType === 'associate');
        if (ascChanges.length > 0) {
          setAssociates((prev) =>
            prev.map((a) =>
              applyFieldChanges(
                a,
                ascChanges.filter((x) => x.entityId === a.id)
              )
            )
          );
        }
        const advChanges = decided.filter((d) => d.entityType === 'advisor');
        if (advChanges.length > 0) {
          updateConsultantsBundle((prev) => ({
            ...prev,
            advisors: prev.advisors.map((a) =>
              applyFieldChanges(
                a,
                advChanges.filter((x) => x.entityId === a.id)
              )
            ),
          }));
        }
      }
    }

    const advInvIds = allowedByRole.filter((a) => a.kind === 'adv:invoice').map((a) => a.id);
    if (advInvIds.length > 0) {
      const idSet = new Set(advInvIds);
      updateConsultantsBundle((prev) => ({
        ...prev,
        invoices: prev.invoices.map((inv) =>
          idSet.has(inv.id) && inv.status === 'Submitted'
            ? { ...inv, status: decision === 'Approved' ? 'Approved' : 'Rejected' }
            : inv
        ),
      }));
    }

    setSelectedKeys((prev) => prev.filter((k) => !keySet.has(k)));
    logAudit(
      stamp,
      `${decision} ${allowedByRole.length} pending item(s) via Unified Approvals Center (${Array.from(
        new Set(allowedByRole.map((x) => x.domain))
      ).join(', ')})${overrideSelfApproval ? ' [Super Admin Self-Override]' : ''}${
        cleanRemark ? ` • Remark: ${cleanRemark}` : ''
      }`
    );
    toast(
      allowedByRole.length === 1
        ? `Item ${decision}`
        : `Bulk ${decision} (${allowedByRole.length} items)`,
      `Stamped by ${activeUser.fullName} (${activeUser.role}).`,
      decision === 'Approved' ? 'success' : 'warning'
    );
  };

  const triggerReject = (keys: string[]): void => {
    if (keys.length === 0) return;
    setRejectDialog({ keys, remark: '' });
  };

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const canAnyApprove = canApproveCore || canApproveAsc || canApproveAdv;

  return (
    <div className="space-y-4">
      {!canAnyApprove && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-300 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            <strong>View Only:</strong> Approvals across Core Team, Associates, Advisors &amp; Clients require{' '}
            <strong>Super Admin</strong> or <strong>HR Head</strong> (or Client Portal for client-mapped Associates/Advisors).
          </span>
        </div>
      )}

      <div className={`rounded-2xl border p-3.5 space-y-3 ${card}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', `All Pending (${allItems.length})`],
                ['coreTeam', `Core Team (${countByDomain('coreTeam')})`],
                ['associate', `Associates (${countByDomain('associate')})`],
                ['advisor', `Advisors (${countByDomain('advisor')})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setDomainFilter(k)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer transition ${
                  domainFilter === k
                    ? 'bg-indigo-600 text-white shadow'
                    : `border ${bdr} ${muted} hover:text-indigo-400`
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter pending approvals..."
              className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs ${inp}`}
            />
          </div>
        </div>

        {visibleItems.length > 0 && (
          <div className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-xs ${bdr}`}>
            <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={(e) =>
                  setSelectedKeys(
                    e.target.checked
                      ? Array.from(new Set([...selectedKeys, ...visibleItems.map((i) => i.key)]))
                      : selectedKeys.filter((k) => !visibleItems.some((i) => i.key === k))
                  )
                }
              />
              <span>Select All Visible ({visibleItems.length})</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!canAnyApprove || selectedKeys.length === 0}
                onClick={() => executeDecisions(selectedKeys, 'Approved')}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                Bulk Approve Selected ({selectedKeys.length})
              </button>
              <button
                type="button"
                disabled={!canAnyApprove || selectedKeys.length === 0}
                onClick={() => triggerReject(selectedKeys)}
                className="rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                Bulk Reject Selected ({selectedKeys.length})
              </button>
            </div>
          </div>
        )}
      </div>

      {visibleItems.length === 0 ? (
        <div className={`rounded-2xl border p-10 text-center space-y-1.5 ${card}`}>
          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
          <div className="font-bold text-sm">All Pending Approvals Clear</div>
          <div className={`text-xs ${muted}`}>
            Pending Core Team, Associate, and Advisor requests will appear here for single or bulk approval.
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {visibleItems.map((it) => {
            const checked = selectedKeys.includes(it.key);
            const rowAllowed = canApproveEntity(activeUser, it.domain);
            return (
              <div
                key={it.key}
                className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 text-xs ${card} ${
                  checked ? 'border-indigo-500/60 bg-indigo-500/5' : ''
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleKey(it.key)}
                    className="mt-1 cursor-pointer"
                  />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${it.badgeCls}`}>
                        {it.badge}
                      </span>
                      <span className="font-bold">{it.title}</span>
                    </div>
                    <div className={`text-[10px] ${muted}`}>
                      {it.clientOrDept} • {it.subtitle}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <ApprovalStageBadge lifecycle="Pending" />
                  <button
                    type="button"
                    disabled={!rowAllowed}
                    onClick={() => executeDecisions([it.key], 'Approved')}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={!rowAllowed}
                    onClick={() => triggerReject([it.key])}
                    className="rounded-lg bg-rose-600/85 hover:bg-rose-500 disabled:opacity-40 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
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
              executeDecisions(keys, 'Rejected', remark);
            }}
            className="space-y-3"
          >
            <div>
              <label className={`block text-[11px] font-bold mb-1 ${muted}`}>
                Rejection Reason / Remark *
              </label>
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
              <button
                type="button"
                onClick={() => setRejectDialog(null)}
                className={`rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!rejectDialog.remark.trim()}
                className="rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-4 py-2 font-bold text-white cursor-pointer"
              >
                Confirm Reject
              </button>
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
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>
                <strong>{overrideDialog.selfCount}</strong> item(s) in this action belong to{' '}
                <strong>{activeUser.fullName}</strong>. Proceeding will record a{' '}
                <strong>[Super Admin Self-Override]</strong> entry in the Audit Log.
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOverrideDialog(null)}
                className={`rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const { keys, decision, remark } = overrideDialog;
                  setOverrideDialog(null);
                  executeDecisions(keys, decision, remark, true);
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
