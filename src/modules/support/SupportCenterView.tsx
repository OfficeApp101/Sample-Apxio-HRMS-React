import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Edit3,
  Filter,
  Flag,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  Send,
  Ticket,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type {
  FlagChannel,
  FlagPriority,
  FlagStatus,
  NavSection,
  SupportFlag,
  UserRole,
} from '../../types/hrms.types';
import {
  ASSOCIATE_TICKET_CATEGORIES,
  INTERNAL_FLAG_CATEGORIES,
  USER_ROLES,
} from '../../config/rbac.config';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { KpiCard } from '../../components/ui/KpiCard';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { StatusPill } from '../../components/ui/StatusPill';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';

type QueueView = 'active' | 'sla_breach' | 'all' | 'internal' | 'tickets' | 'closed';

const MODULE_LABELS: Record<NavSection, string> = {
  command: 'Command Center',
  mis: 'MIS & Reports',
  clients: 'Client 360°',
  associates: 'Associate 360°',
  coreTeam: 'Core Team',
  advisors: 'Advisors',
  payroll: 'Payroll Engine',
  all_attendance: 'All-Staff Attendance',
  bank_recon: 'Bank Reconciliation',
  reimbursements: 'Reimbursements',
  fnf: 'F&F Settlements',
  compliance: 'Compliance Hub',
  billing: 'Client Billing',
  ats: 'ATS Tracker',
  audit: 'Audit & Approvals',
  users: 'Users & RBAC',
  support: 'Support & Flags',
  integrations: 'API & Migration',
};

const PRIORITY_WEIGHT: Record<FlagPriority, number> = {
  Urgent: 0,
  High: 1,
  Normal: 2,
};

const isClosedStatus = (st: FlagStatus): boolean => st === 'Resolved' || st === 'Closed';
const inferRoleForCategory = (category: string): UserRole => {
  const c = category.toLowerCase();
  if (c.includes('payroll') || c.includes('payslip') || c.includes('pf') || c.includes('esic') || c.includes('tax') || c.includes('tds')) {
    return 'Payroll Maker';
  }
  if (c.includes('bill') || c.includes('invoice') || c.includes('rate') || c.includes('credit') || c.includes('reimb') || c.includes('recovery')) {
    return 'Finance Checker';
  }
  if (c.includes('hir') || c.includes('ats') || c.includes('offer') || c.includes('recruit')) {
    return 'Recruitment Lead';
  }
  return 'HR Ops';
};

const getSlaState = (f: SupportFlag): { level: 'ok' | 'l1' | 'l2'; hours: number; label: string } => {
  if (isClosedStatus(f.status)) return { level: 'ok', hours: 0, label: 'Closed' };
  const parsed = new Date(f.createdAt.replace(' ', 'T')).getTime();
  if (Number.isNaN(parsed)) return { level: 'ok', hours: 0, label: 'Within SLA' };
  const hours = Math.max(0, Math.floor((Date.now() - parsed) / 3_600_000));
  if (hours >= 48) return { level: 'l2', hours, label: `L2 Breach (${hours}h)` };
  if (hours >= 24) return { level: 'l1', hours, label: `L1 Breach (${hours}h)` };
  return { level: 'ok', hours, label: `${24 - hours}h left` };
};


export const SupportCenterView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    flags,
    activeUser,
    effectivePermissions,
    clients,
    raiseFlag,
    updateFlagStatus,
    addFlagReply,
    setFlags,
    logAudit,
    toast,
  } = useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [queueView, setQueueView] = useState<QueueView>('active');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | FlagPriority>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | FlagStatus>('ALL');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [moduleFilter, setModuleFilter] = useState<'ALL' | NavSection>('ALL');
  const [clientFilter, setClientFilter] = useState<string>('ALL');
  const [onlyMyRole, setOnlyMyRole] = useState(false);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 180);

  const [raiseOpen, setRaiseOpen] = useState(false);
  const [editingFlagId, setEditingFlagId] = useState<string | null>(null);
  const [selectedFlagId, setSelectedFlagId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');

  const [form, setForm] = useState<{
    channel: FlagChannel;
    category: string;
    priority: FlagPriority;
    title: string;
    description: string;
    assignedToRole: UserRole;
    linkedModule: NavSection;
    linkedEntityRef: string;
    clientId: string;
    clientName: string;
  }>({
    channel: 'Internal Flag',
    category: INTERNAL_FLAG_CATEGORIES[0],
    priority: 'High',
    title: '',
    description: '',
    assignedToRole: 'HR Ops',
    linkedModule: 'ats',
    linkedEntityRef: '',
    clientId: clients[0]?.id ?? '',
    clientName: clients[0]?.name ?? '',
  });

  // Base visibility scope: individual Recruiters see their own raised flags; Resolvers / All-scope see all
  const visibleFlags = useMemo(() => {
    const canSeeAll = effectivePermissions.canResolveFlags || activeUser.dataScope === 'all';
    return flags.filter((f) => canSeeAll || f.raisedByUserId === activeUser.id);
  }, [flags, effectivePermissions.canResolveFlags, activeUser]);

  // Queue-level counts (stable regardless of active filters)
  const counts = useMemo(() => {
    const active = visibleFlags.filter((f) => !isClosedStatus(f.status));
    const closed = visibleFlags.filter((f) => isClosedStatus(f.status));
    return {
      all: visibleFlags.length,
      active: active.length,
      urgentActive: active.filter((f) => f.priority === 'Urgent').length,
      inProgress: active.filter((f) => f.status === 'In Progress').length,
      internal: visibleFlags.filter((f) => f.channel === 'Internal Flag').length,
      internalOpen: active.filter((f) => f.channel === 'Internal Flag').length,
      tickets: visibleFlags.filter((f) => f.channel === 'Associate Ticket').length,
      ticketsOpen: active.filter((f) => f.channel === 'Associate Ticket').length,
      closed: closed.length,
      myRoleOpen: active.filter((f) => f.assignedToRole === activeUser.role).length,
      slaBreached: active.filter((f) => getSlaState(f).level !== 'ok').length,
    };
  }, [visibleFlags, activeUser.role]);

  const filteredFlags = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return visibleFlags
      .filter((f) => {
        if (queueView === 'active' && isClosedStatus(f.status)) return false;
        if (queueView === 'sla_breach' && getSlaState(f).level === 'ok') return false;
        if (queueView === 'closed' && !isClosedStatus(f.status)) return false;
        if (queueView === 'internal' && f.channel !== 'Internal Flag') return false;
        if (queueView === 'tickets' && f.channel !== 'Associate Ticket') return false;
        if (priorityFilter !== 'ALL' && f.priority !== priorityFilter) return false;
        if (statusFilter !== 'ALL' && f.status !== statusFilter) return false;
        if (roleFilter !== 'ALL' && f.assignedToRole !== roleFilter) return false;
        if (moduleFilter !== 'ALL' && f.linkedModule !== moduleFilter) return false;
        if (clientFilter !== 'ALL') {
          const flagCliId =
            f.clientId ?? clients.find((c) => c.name === f.clientName)?.id ?? f.clientName ?? '';
          if (flagCliId !== clientFilter) return false;
        }
        if (onlyMyRole && f.assignedToRole !== activeUser.role) return false;
        if (!q) return true;
        return `${f.ticketNo} ${f.title} ${f.description} ${f.category} ${f.raisedByName} ${f.assignedToRole} ${f.linkedEntityRef ?? ''} ${f.clientName ?? ''}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        // Open/active items first, then Urgent -> High -> Normal, then newest first
        const aClosed = isClosedStatus(a.status) ? 1 : 0;
        const bClosed = isClosedStatus(b.status) ? 1 : 0;
        if (aClosed !== bClosed) return aClosed - bClosed;
        const pDiff = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
        if (pDiff !== 0) return pDiff;
        return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt);
      });
  }, [
    visibleFlags,
    queueView,
    priorityFilter,
    statusFilter,
    roleFilter,
    moduleFilter,
    clientFilter,
    onlyMyRole,
    activeUser.role,
    debouncedSearch,
  ]);

  const hasActiveFilters =
    priorityFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    roleFilter !== 'ALL' ||
    moduleFilter !== 'ALL' ||
    clientFilter !== 'ALL' ||
    onlyMyRole ||
    search.trim().length > 0;

  const resetFilters = (): void => {
    setPriorityFilter('ALL');
    setStatusFilter('ALL');
    setRoleFilter('ALL');
    setModuleFilter('ALL');
    setClientFilter('ALL');
    setOnlyMyRole(false);
    setSearch('');
  };

  const selectedFlag: SupportFlag | null =
    flags.find((f) => f.id === selectedFlagId) ?? null;

  const clientFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    clients.forEach((c) => map.set(c.id, c.name));
    visibleFlags.forEach((f) => {
      if (f.clientId && !map.has(f.clientId)) {
        map.set(f.clientId, f.clientName || f.clientId);
      } else if (!f.clientId && f.clientName) {
        const matched = clients.find((c) => c.name === f.clientName);
        if (!matched) map.set(f.clientName, f.clientName);
      }
    });
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [clients, visibleFlags]);

  const reassignFlagRole = (flagId: string, ticketNo: string, nextRole: UserRole): void => {
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    setFlags((prev) =>
      prev.map((x) =>
        x.id === flagId ? { ...x, assignedToRole: nextRole, updatedAt: nowStr } : x
      )
    );
    logAudit(activeUser.fullName, `Reassigned Support Ticket ${ticketNo} to ${nextRole}`);
    toast('Ticket Reassigned', `${ticketNo} routed to ${nextRole}.`);
  };

  const canDeleteFlag = (f: SupportFlag): boolean =>
    activeUser.role === 'Super Admin' ||
    effectivePermissions.canResolveFlags ||
    f.raisedByUserId === activeUser.id;

  const deleteFlag = (f: SupportFlag): void => {
    setFlags((prev) => prev.filter((x) => x.id !== f.id));
    setConfirmDeleteId(null);
    if (selectedFlagId === f.id) {
      setSelectedFlagId(null);
      setReplyText('');
    }
    logAudit(activeUser.fullName, `Deleted Support Flag / Ticket ${f.ticketNo}: ${f.title}`);
    toast('Ticket Deleted', `Removed ${f.ticketNo} permanently from Support & Flags.`, 'warning');
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2">
            <Flag className="w-6 h-6 text-amber-400" /> Support &amp; Escalations Center
          </h1>
          <PageInfoPopover
            dark={dark}
            summary="Organized triage queue for Internal Staff Flags & Associate ESS Tickets"
            items={[
              'Sorted automatically by Active Status → Urgent Priority → Latest Activity',
              'Use "Action Needed" for daily triage and "Assigned to My Role" for your team queue',
              'Reassign roles, reply in thread, or 1-click Resolve directly from the queue',
            ]}
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingFlagId(null);
            setForm({
              channel: 'Internal Flag',
              category: INTERNAL_FLAG_CATEGORIES[0],
              priority: 'High',
              title: '',
              description: '',
              assignedToRole: 'HR Ops',
              linkedModule: 'ats',
              linkedEntityRef: '',
              clientId: clients[0]?.id ?? '',
              clientName: clients[0]?.name ?? '',
            });
            setRaiseOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Raise Flag / Ticket
        </button>
      </div>

      {/* KPI Triage Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Action Needed (Open)"
          value={`${counts.active}`}
          sub={`${counts.inProgress} in progress • ${counts.closed} resolved`}
          accent="text-amber-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Urgent Escalations"
          value={`${counts.urgentActive}`}
          sub={counts.urgentActive > 0 ? 'Immediate SLA attention required' : 'Zero urgent blockers'}
          accent={counts.urgentActive > 0 ? 'text-rose-400' : 'text-emerald-400'}
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Internal Staff Flags"
          value={`${counts.internalOpen} Open`}
          sub={`${counts.internal} total across Ops, ATS & Finance`}
          accent="text-indigo-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Associate ESS Tickets"
          value={`${counts.ticketsOpen} Open`}
          sub={`${counts.tickets} total (Payslip, PF, Letters & KYC)`}
          accent="text-cyan-400"
          cardCls={card}
          mutedCls={muted}
        />
      </div>

      {/* Queue Tabs + Multi-Filter Bar */}
      <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={`inline-flex flex-wrap gap-1 rounded-xl border p-1 ${bdr}`}>
            {(
              [
                ['active', `Action Needed (${counts.active})`],
                ['sla_breach', `SLA Breached (${counts.slaBreached})`],
                ['internal', `Internal Flags (${counts.internal})`],
                ['tickets', `Associate Tickets (${counts.tickets})`],
                ['closed', `Resolved / Closed (${counts.closed})`],
                ['all', `All (${counts.all})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setQueueView(k)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer transition ${
                  queueView === k
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : `${muted} hover:text-indigo-300`
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setOnlyMyRole((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${
                onlyMyRole
                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                  : `${bdr} ${muted} hover:text-indigo-300`
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" /> My Role ({counts.myRoleOpen})
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr} text-rose-400 hover:bg-rose-500/10`}
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ticket #, title, ref, client or person..."
              className={`w-full rounded-xl border pl-8 pr-3 py-2 text-xs outline-none ${inp}`}
            />
          </div>

          <select
            aria-label="Filter by Priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'ALL' | FlagPriority)}
            className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
          >
            <option value="ALL">All Priorities</option>
            <option value="Urgent">Urgent Only</option>
            <option value="High">High</option>
            <option value="Normal">Normal</option>
          </select>

          <select
            aria-label="Filter by Assigned Role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'ALL' | UserRole)}
            className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
          >
            <option value="ALL">All Routed Roles</option>
            {USER_ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Module"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value as 'ALL' | NavSection)}
            className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
          >
            <option value="ALL">All Modules</option>
            {(Object.keys(MODULE_LABELS) as NavSection[]).map((m) => (
              <option key={m} value={m}>
                {MODULE_LABELS[m]}
              </option>
            ))}
          </select>

          <div className="flex gap-2">
            <select
              aria-label="Filter by Client"
              value={clientFilter}
              onChange={(e) => setClientFilter(e.target.value)}
              className={`w-full rounded-xl border px-2.5 py-2 text-xs outline-none ${inp}`}
            >
              <option value="ALL">All Clients</option>
              {clientFilterOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | FlagStatus)}
              className={`w-full rounded-xl border px-2.5 py-2 text-xs outline-none ${inp}`}
            >
              <option value="ALL">Status</option>
              <option value="Open">Open</option>
              <option value="Acknowledged">Acknowledged</option>
              <option value="In Progress">In Progress</option>
              <option value="Resolved">Resolved</option>
              <option value="Closed">Closed</option>
            </select>
          </div>
        </div>
      </div>

      {/* Organized Queue Table */}
      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className={`px-4 py-2.5 border-b flex items-center justify-between text-[11px] ${bdr}`}>
          <span className="font-bold text-indigo-300 inline-flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5" /> Showing {filteredFlags.length} of {visibleFlags.length} record(s)
          </span>
          <span className={muted}>Sorted: Active → Urgent → Most Recent</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className={`border-b ${bdr} ${muted}`}>
              <tr>
                <th className="px-4 py-3">Ticket &amp; Priority</th>
                <th className="px-3 py-3">Issue, Module &amp; Context</th>
                <th className="px-3 py-3">Routing (From → To)</th>
                <th className="px-3 py-3">Status &amp; Activity</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/40">
              {filteredFlags.length === 0 ? (
                <tr>
                  <td colSpan={5} className={`px-4 py-12 text-center ${muted}`}>
                    No matching flags or tickets in this view. Try switching tabs or click <strong>+ Raise Flag / Ticket</strong>.
                  </td>
                </tr>
              ) : (
                filteredFlags.map((f) => {
                  const closed = isClosedStatus(f.status);
                  const isUrgentOpen = !closed && f.priority === 'Urgent';
                  return (
                    <tr
                      key={f.id}
                      className={`hover:bg-indigo-500/5 transition ${
                        isUrgentOpen
                          ? 'bg-rose-500/[0.04]'
                          : closed
                          ? 'opacity-70'
                          : ''
                      }`}
                    >
                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-mono font-extrabold text-amber-300">
                          {f.channel === 'Associate Ticket' ? (
                            <Ticket className="w-3.5 h-3.5 text-cyan-400" />
                          ) : (
                            <Flag className="w-3.5 h-3.5 text-amber-400" />
                          )}
                          <span>{f.ticketNo}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          <span
                            className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                              f.priority === 'Urgent'
                                ? 'bg-rose-500/20 text-rose-400'
                                : f.priority === 'High'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-slate-500/20 text-slate-300'
                            }`}
                          >
                            {f.priority === 'Urgent' && <AlertTriangle className="w-2.5 h-2.5" />}
                            {f.priority}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                              f.channel === 'Associate Ticket'
                                ? 'bg-cyan-500/15 text-cyan-300'
                                : 'bg-indigo-500/15 text-indigo-300'
                            }`}
                          >
                            {f.channel === 'Associate Ticket' ? 'ESS Ticket' : 'Internal'}
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-top max-w-md">
                        <div className="font-bold leading-snug">{f.title}</div>
                        {f.description && (
                          <div className={`text-[11px] line-clamp-1 mt-0.5 ${muted}`}>
                            {f.description}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[10px]">
                          <span className={`rounded border px-1.5 py-0.5 font-semibold ${bdr} text-indigo-300`}>
                            {MODULE_LABELS[f.linkedModule] ?? f.linkedModule}
                          </span>
                          <span className={muted}>{f.category}</span>
                          {f.linkedEntityRef && (
                            <span className="rounded bg-slate-500/15 px-1.5 py-0.5 font-mono font-bold text-cyan-300">
                              Ref: {f.linkedEntityRef}
                            </span>
                          )}
                          {f.clientName && (
                            <span className={`rounded bg-slate-500/10 px-1.5 py-0.5 ${muted}`}>
                              {f.clientName}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-top whitespace-nowrap">
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <span className="font-semibold">{f.raisedByName}</span>
                          <ArrowRight className={`w-3 h-3 ${muted}`} />
                          <span className="font-extrabold text-indigo-300">{f.assignedToRole}</span>
                        </div>
                        <div className={`text-[10px] mt-0.5 ${muted}`}>
                          Raised by {f.raisedByRole} • {f.createdAt}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-top whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1">
                          <StatusPill status={f.status} />
                          {!closed && (() => {
                            const sla = getSlaState(f);
                            return (
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                                  sla.level === 'l2'
                                    ? 'bg-rose-600/25 text-rose-300'
                                    : sla.level === 'l1'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-emerald-500/15 text-emerald-400'
                                }`}
                              >
                                {sla.label}
                              </span>
                            );
                          })()}
                        </div>
                        <div className={`text-[10px] font-mono mt-1 ${muted}`}>
                          {f.comments.length} {f.comments.length === 1 ? 'reply' : 'replies'} • {f.updatedAt || f.createdAt}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {effectivePermissions.canResolveFlags && !closed && f.assignedToRole !== 'Super Admin' && (
                            <button
                              type="button"
                              onClick={() => {
                                const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
                                setFlags((prev) =>
                                  prev.map((x) =>
                                    x.id === f.id
                                      ? { ...x, priority: 'Urgent', assignedToRole: 'Super Admin', updatedAt: nowStr }
                                      : x
                                  )
                                );
                                addFlagReply(f.id, `Escalated to L2 / Super Admin by ${activeUser.fullName} (SLA escalation).`);
                                logAudit(activeUser.fullName, `Escalated ticket ${f.ticketNo} to Super Admin (Urgent)`);
                                toast('Escalated to L2 / Ops Head', `${f.ticketNo} marked Urgent & routed to Super Admin.`, 'warning');
                              }}
                              className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2 py-1 text-[10px] font-bold text-rose-300 cursor-pointer"
                              title="Escalate to L2 / Super Admin (Urgent)"
                            >
                              Escalate
                            </button>
                          )}
                          {effectivePermissions.canResolveFlags && !closed && (
                            <button
                              type="button"
                              onClick={() => updateFlagStatus(f.id, 'Resolved', 'Quick-resolved from Support Queue')}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 px-2 py-1 text-[10px] font-bold text-emerald-300 cursor-pointer"
                              title="Mark Resolved"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Resolve
                            </button>
                          )}
                          {(!closed || activeUser.role === 'Super Admin') && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingFlagId(f.id);
                                setForm({
                                  channel: f.channel,
                                  category: f.category,
                                  priority: f.priority,
                                  title: f.title,
                                  description: f.description,
                                  assignedToRole: f.assignedToRole,
                                  linkedModule: f.linkedModule,
                                  linkedEntityRef: f.linkedEntityRef ?? '',
                                  clientId:
                                    f.clientId ??
                                    clients.find((c) => c.name === f.clientName)?.id ??
                                    '',
                                  clientName: f.clientName ?? '',
                                });
                                setRaiseOpen(true);
                              }}
                              className={`rounded-lg border p-1.5 cursor-pointer hover:bg-indigo-500/15 ${bdr}`}
                              title="Edit Flag / Ticket"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                            </button>
                          )}
                          {canDeleteFlag(f) &&
                            (confirmDeleteId === f.id ? (
                              <button
                                type="button"
                                onClick={() => deleteFlag(f)}
                                onBlur={() => setConfirmDeleteId(null)}
                                className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                              >
                                Confirm?
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(f.id)}
                                className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 p-1.5 text-rose-400 cursor-pointer"
                                title="Delete Ticket / Flag"
                                aria-label="Delete Ticket / Flag"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ))}
                          <button
                            type="button"
                            onClick={() => setSelectedFlagId(f.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                          >
                            <MessageSquare className="w-3 h-3" /> Open
                          </button>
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

      {/* RAISE / EDIT FLAG / TICKET MODAL */}
      {raiseOpen && (
        <Modal
          title={editingFlagId ? 'Edit Flag / Support Ticket' : 'Raise Internal Flag / Support Ticket'}
          subtitle="Routed immediately to the target role with module, client & reference context"
          onClose={() => {
            setRaiseOpen(false);
            setEditingFlagId(null);
          }}
          dark={dark}
          maxW="max-w-lg"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!form.title.trim()) return;
              if (editingFlagId) {
                const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
                setFlags((prev) =>
                  prev.map((x) =>
                    x.id === editingFlagId
                      ? {
                          ...x,
                          channel: form.channel,
                          category: form.category,
                          priority: form.priority,
                          title: form.title.trim(),
                          description: form.description.trim(),
                          assignedToRole: form.assignedToRole,
                          linkedModule: form.linkedModule,
                          linkedEntityRef: form.linkedEntityRef.trim() || undefined,
                          clientId: form.clientId || undefined,
                          clientName: form.clientName || undefined,
                          updatedAt: nowStr,
                        }
                      : x
                  )
                );
                logAudit(activeUser.fullName, `Edited Support Flag / Ticket: ${form.title.trim()} (Routed: ${form.assignedToRole}, Priority: ${form.priority})`);
                toast('Ticket Updated', 'Saved changes to flag / ticket.');
                setEditingFlagId(null);
                setRaiseOpen(false);
                return;
              }
              raiseFlag({
                channel: form.channel,
                category: form.category,
                priority: form.priority,
                title: form.title.trim(),
                description: form.description.trim(),
                assignedToRole: form.assignedToRole,
                linkedModule: form.linkedModule,
                linkedEntityRef: form.linkedEntityRef.trim() || undefined,
                clientId: form.clientId || undefined,
                clientName: form.clientName || undefined,
              });
              setForm((f) => ({ ...f, title: '', description: '', linkedEntityRef: '' }));
              setRaiseOpen(false);
            }}
            className="space-y-3 text-xs"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Channel *</label>
                <select
                  value={form.channel}
                  onChange={(e) => {
                    const ch = e.target.value as FlagChannel;
                    setForm({
                      ...form,
                      channel: ch,
                      category:
                        ch === 'Internal Flag'
                          ? INTERNAL_FLAG_CATEGORIES[0]
                          : ASSOCIATE_TICKET_CATEGORIES[0],
                    });
                  }}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  <option value="Internal Flag">Internal Staff Flag</option>
                  <option value="Associate Ticket">Associate Support Ticket</option>
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>Priority *</label>
                <select
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: e.target.value as FlagPriority })}
                  className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
                >
                  <option value="Normal">Normal</option>
                  <option value="High">High</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>

              <div className="col-span-2">
                <label className={fieldLabelCls}>Category *</label>
                <select
                  value={form.category}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      category: e.target.value,
                      assignedToRole: inferRoleForCategory(e.target.value),
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  {(form.channel === 'Internal Flag'
                    ? INTERNAL_FLAG_CATEGORIES
                    : ASSOCIATE_TICKET_CATEGORIES
                  ).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={fieldLabelCls}>Route To Role *</label>
                <select
                  value={form.assignedToRole}
                  onChange={(e) => setForm({ ...form, assignedToRole: e.target.value as UserRole })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  {USER_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={fieldLabelCls}>Linked Module</label>
                <select
                  value={form.linkedModule}
                  onChange={(e) => setForm({ ...form, linkedModule: e.target.value as NavSection })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  {(Object.keys(MODULE_LABELS) as NavSection[]).map((m) => (
                    <option key={m} value={m}>
                      {MODULE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={fieldLabelCls}>Client Account</label>
                <select
                  value={form.clientId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const cli = clients.find((c) => c.id === nextId);
                    setForm({ ...form, clientId: nextId, clientName: cli?.name ?? '' });
                  }}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  <option value="">— General / Agency-Wide —</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={fieldLabelCls}>Linked Ref (APP / ID / PO / REQ)</label>
                <input
                  placeholder="e.g. APP-2612-1 or 1000001"
                  value={form.linkedEntityRef}
                  onChange={(e) => setForm({ ...form, linkedEntityRef: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>

              <div className="col-span-2">
                <label className={fieldLabelCls}>Subject / Title *</label>
                <input
                  required
                  placeholder="e.g. Budget approval needed (+₹3k CTC) for Senior React Dev"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>

              <div className="col-span-2">
                <label className={fieldLabelCls}>Details &amp; Context</label>
                <textarea
                  rows={3}
                  placeholder="Explain the blocker, discrepancy, or manual action needed..."
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className={`w-full rounded-xl border p-3 ${inp}`}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
              <button
                type="button"
                onClick={() => {
                  setRaiseOpen(false);
                  setEditingFlagId(null);
                }}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-amber-600 hover:bg-amber-500 px-5 py-2 font-bold text-white cursor-pointer"
              >
                {editingFlagId ? 'Save Changes' : 'Submit Ticket'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* FLAG THREAD & RESOLUTION MODAL */}
      {selectedFlag && (
        <Modal
          title={`${selectedFlag.ticketNo} — ${selectedFlag.title}`}
          subtitle={`${selectedFlag.channel} • ${selectedFlag.category} • Raised by ${selectedFlag.raisedByName} (${selectedFlag.raisedByRole})`}
          onClose={() => {
            setSelectedFlagId(null);
            setReplyText('');
          }}
          dark={dark}
          maxW="max-w-2xl"
        >
          <div className="space-y-4 text-xs">
            {/* Structured Metadata Strip */}
            <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusPill status={selectedFlag.status} />
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                      selectedFlag.priority === 'Urgent'
                        ? 'bg-rose-500/20 text-rose-400'
                        : selectedFlag.priority === 'High'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-slate-500/20 text-slate-300'
                    }`}
                  >
                    {selectedFlag.priority} Priority
                  </span>
                  <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${bdr} text-indigo-300`}>
                    {MODULE_LABELS[selectedFlag.linkedModule] ?? selectedFlag.linkedModule}
                  </span>
                </div>
                <span className={`font-mono text-[10px] ${muted}`}>
                  Ref: {selectedFlag.linkedEntityRef || 'General'}
                  {selectedFlag.clientName ? ` • ${selectedFlag.clientName}` : ''}
                </span>
              </div>

              <p className="leading-relaxed">{selectedFlag.description || 'No additional description provided.'}</p>

              {effectivePermissions.canResolveFlags && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-inherit">
                  <span className={`text-[11px] font-bold ${muted}`}>Assigned Team:</span>
                  <select
                    aria-label="Reassign Role"
                    value={selectedFlag.assignedToRole}
                    onChange={(e) =>
                      reassignFlagRole(
                        selectedFlag.id,
                        selectedFlag.ticketNo,
                        e.target.value as UserRole
                      )
                    }
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold outline-none ${inp}`}
                  >
                    {USER_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Thread */}
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {selectedFlag.comments.length === 0 ? (
                <div className={`rounded-xl border border-dashed text-center py-5 ${bdr} ${muted}`}>
                  No replies yet. Add an update or resolution note below.
                </div>
              ) : (
                selectedFlag.comments.map((c) => (
                  <div key={c.id} className={`rounded-xl border p-3 ${bdr}`}>
                    <div className="flex justify-between text-[10px] mb-1">
                      <strong className="text-indigo-400">
                        {c.authorName} ({c.authorRole})
                      </strong>
                      <span className={`font-mono ${muted}`}>{c.timestamp}</span>
                    </div>
                    <div className="leading-relaxed">{c.message}</div>
                  </div>
                ))
              )}
            </div>

            {/* Reply Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!replyText.trim()) return;
                addFlagReply(selectedFlag.id, replyText.trim());
                setReplyText('');
              }}
              className="flex gap-2"
            >
              <input
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Type an update or resolution note..."
                className={`flex-1 rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> Reply
              </button>
            </form>

            {/* Status Update & Delete Bar */}
            {(effectivePermissions.canResolveFlags || canDeleteFlag(selectedFlag)) && (
              <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-inherit">
                {canDeleteFlag(selectedFlag) && (
                  confirmDeleteId === selectedFlag.id ? (
                    <button
                      type="button"
                      onClick={() => deleteFlag(selectedFlag)}
                      onBlur={() => setConfirmDeleteId(null)}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                    >
                      Confirm Delete?
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedFlag.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1.5 text-[11px] font-bold text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Delete Ticket
                    </button>
                  )
                )}
                {effectivePermissions.canResolveFlags && (
                  <div className="flex flex-wrap items-center gap-2 ml-auto">
                <span className={`text-[11px] font-bold ${muted}`}>Update Status:</span>
                <div className="flex flex-wrap gap-1.5">
                  {(['Acknowledged', 'In Progress', 'Resolved', 'Closed'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        updateFlagStatus(selectedFlag.id, st, replyText.trim() || undefined);
                        setReplyText('');
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold cursor-pointer ${
                        st === 'Resolved'
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          : selectedFlag.status === st
                          ? 'bg-indigo-600/25 border border-indigo-500/50 text-indigo-300'
                          : `border ${bdr} hover:bg-indigo-500/15`
                      }`}
                    >
                      {st === 'Resolved' && <CheckCircle2 className="w-3 h-3" />} {st}
                    </button>
                  ))}
                </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};