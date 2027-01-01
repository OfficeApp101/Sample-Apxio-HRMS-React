import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Edit3,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { getTodayIso } from '../../config/statutory.config';
import { inr } from '../../engine/formatters';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';
import {
  getRecruitersForReq,
  useRequisitions,
  type ClientRequisition,
  type RecruiterSeatSplit,
} from '../../services/requisitions.store';

export type { ClientRequisition };

export const RequisitionsPanel: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    clients,
    candidates,
    setCandidates,
    recruiters,
    users,
    activeUser,
    mintRequisitionCode,
    logAudit,
    toast,
  } = useWorkspace();
  const { requisitions: reqs, updateRequisitions } = useRequisitions();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const canAssignOwners =
    activeUser.role === 'Super Admin' || activeUser.role === 'Recruitment Lead';

  const activeClients = useMemo(
    () => clients.filter((c) => c.status !== 'Exited'),
    [clients]
  );

  const hrOpsOptions = useMemo(() => {
    const names = users
      .filter(
        (u) =>
          u.status === 'Active' &&
          (u.role === 'HR Ops' || u.role === 'Super Admin' || u.role === 'Payroll Maker')
      )
      .map((u) => u.fullName);
    return Array.from(new Set(names));
  }, [users]);

  const [expanded, setExpanded] = useState(() => reqs.some((r) => r.status === 'Open'));
  const [reqSearch, setReqSearch] = useState('');
  const [reqStatusFilter, setReqStatusFilter] = useState<'ALL' | 'Open' | 'Closed'>('Open');
  const [reqPage, setReqPage] = useState(1);
  const [showDraftCleanup, setShowDraftCleanup] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingReqId, setEditingReqId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Multi-Recruiter Pod / Seat Split Modal State
  const [podModalReq, setPodModalReq] = useState<ClientRequisition | null>(null);
  const [podSplits, setPodSplits] = useState<RecruiterSeatSplit[]>([]);

  const [form, setForm] = useState({
    clientId: activeClients[0]?.id ?? clients[0]?.id ?? '',
    roleTitle: '',
    location: activeClients[0]?.workLocations[0]?.label ?? '',
    openings: 5,
    budgetMonthlyCtc: 35_000,
    budgetNote: '',
    priority: 'High' as ClientRequisition['priority'],
    targetDate: getTodayIso(),
    assignedRecruiter: '',
    assignedHrOps: '',
  });

  const visibleReqs = useMemo(() => {
    if (activeUser.role === 'Recruiter' && activeUser.dataScope === 'own') {
      const me = activeUser.fullName.toLowerCase();
      return reqs.filter((r) => {
        const assigned = getRecruitersForReq(r);
        return assigned.length === 0 || assigned.some((n) => n.toLowerCase() === me);
      });
    }
    if (activeUser.role === 'HR Ops' && activeUser.dataScope === 'own') {
      return reqs.filter(
        (r) =>
          !r.assignedHrOps ||
          r.assignedHrOps.toLowerCase() === activeUser.fullName.toLowerCase()
      );
    }
    return reqs;
  }, [reqs, activeUser]);

  const enrichedReqs = useMemo(() => {
    return visibleReqs.map((r) => {
      const roleKey = r.roleTitle.trim().toLowerCase();
      const matched = candidates.filter(
        (c) =>
          c.requisitionId === r.id ||
          (c.requisitionCode && c.requisitionCode === r.reqCode) ||
          (!c.requisitionId &&
            c.clientId === r.clientId &&
            (c.role.toLowerCase().includes(roleKey) || roleKey.includes(c.role.toLowerCase())))
      );
      const screened = matched.filter((c) => c.stage === 'Screening').length;
      const interview = matched.filter((c) => c.stage === 'Client Interview').length;
      const offered = matched.filter((c) => c.stage === 'Offer Released').length;
      const joined = matched.filter((c) => c.stage === 'Joined').length;
      const remaining = Math.max(0, r.openings - joined);
      const fillPct = r.openings > 0 ? Math.min(100, Math.round((joined / r.openings) * 100)) : 0;
      return { ...r, screened, interview, offered, joined, remaining, fillPct };
    });
  }, [visibleReqs, candidates]);

  const filteredReqs = useMemo(() => {
    const q = reqSearch.trim().toLowerCase();
    return enrichedReqs.filter((r) => {
      if (reqStatusFilter !== 'ALL' && r.status !== reqStatusFilter) return false;
      if (!q) return true;
      const podStr = getRecruitersForReq(r).join(' ');
      return `${r.reqCode} ${r.roleTitle} ${r.clientName} ${r.location} ${podStr} ${r.priority}`
        .toLowerCase()
        .includes(q);
    });
  }, [enrichedReqs, reqSearch, reqStatusFilter]);

  const REQ_PAGE_SIZE = 10;
  const reqTotalPages = Math.max(1, Math.ceil(filteredReqs.length / REQ_PAGE_SIZE));
  const safeReqPage = Math.min(reqPage, reqTotalPages);
  const pagedReqs = filteredReqs.slice(
    (safeReqPage - 1) * REQ_PAGE_SIZE,
    safeReqPage * REQ_PAGE_SIZE
  );

  const openReqCount = enrichedReqs.filter((r) => r.status === 'Open').length;
  const totalOpenPositions = enrichedReqs
    .filter((r) => r.status === 'Open')
    .reduce((s, r) => s + r.remaining, 0);

  const deletableDrafts = useMemo(
    () => candidates.filter((c) => c.stage !== 'Joined' && !c.linkedAssociateId),
    [candidates]
  );

  const openPodModal = (r: ClientRequisition): void => {
    setPodModalReq(r);
    if (r.recruiterSplits && r.recruiterSplits.length > 0) {
      setPodSplits(r.recruiterSplits.map((s) => ({ ...s })));
    } else if (r.assignedRecruiter) {
      setPodSplits([{ recruiterName: r.assignedRecruiter, seats: r.openings }]);
    } else if (recruiters[0]) {
      setPodSplits([{ recruiterName: recruiters[0], seats: r.openings }]);
    } else {
      setPodSplits([]);
    }
  };

  const savePodSplits = (): void => {
    if (!podModalReq) return;
    const cleaned = podSplits
      .filter((s) => s.recruiterName.trim() && s.seats > 0)
      .map((s) => ({ recruiterName: s.recruiterName.trim(), seats: Math.max(1, Math.round(s.seats)) }));

    updateRequisitions((prev) =>
      prev.map((x) =>
        x.id === podModalReq.id
          ? {
              ...x,
              assignedRecruiter: cleaned[0]?.recruiterName || undefined,
              recruiterSplits: cleaned.length > 0 ? cleaned : undefined,
            }
          : x
      )
    );
    const summary = cleaned.map((s) => `${s.recruiterName} (${s.seats})`).join(', ') || 'Unassigned';
    logAudit(
      activeUser.fullName,
      `Updated Recruiter Pod on ${podModalReq.reqCode} (${podModalReq.openings} seats): ${summary}`
    );
    toast('Recruiter Pod Saved', `${podModalReq.reqCode} → ${summary}.`);
    setPodModalReq(null);
  };

  const handleQuickAssignSingle = (reqId: string, reqCode: string, openings: number, recName: string): void => {
    updateRequisitions((prev) =>
      prev.map((x) =>
        x.id === reqId
          ? {
              ...x,
              assignedRecruiter: recName || undefined,
              recruiterSplits: recName ? [{ recruiterName: recName, seats: openings }] : undefined,
            }
          : x
      )
    );
    logAudit(activeUser.fullName, `Assigned Recruiter "${recName || 'Unassigned'}" on ${reqCode}`);
    toast('Recruiter Assigned', `${reqCode} → ${recName || 'Unassigned'}.`);
  };

  const handleCreateReq = (e: React.FormEvent): void => {
    e.preventDefault();
    const cli = activeClients.find((c) => c.id === form.clientId) ?? activeClients[0] ?? clients[0];
    if (!cli) return;

    if (editingReqId) {
      updateRequisitions((prev) =>
        prev.map((x) =>
          x.id === editingReqId
            ? {
                ...x,
                clientId: cli.id,
                clientName: cli.name,
                roleTitle: form.roleTitle.trim(),
                location: form.location.trim() || cli.workLocations[0]?.label || 'Client Site',
                openings: Math.max(1, Number(form.openings) || 1),
                budgetMonthlyCtc: Math.max(0, Number(form.budgetMonthlyCtc) || 0),
                budgetNote: form.budgetNote.trim() || undefined,
                priority: form.priority,
                targetDate: form.targetDate || x.targetDate,
                ...(canAssignOwners
                  ? {
                      assignedRecruiter: form.assignedRecruiter || undefined,
                      assignedHrOps: form.assignedHrOps || undefined,
                    }
                  : {}),
              }
            : x
        )
      );
      setEditingReqId(null);
      setModalOpen(false);
      toast('Requisition Updated', `Saved changes for ${form.roleTitle.trim()}.`);
      return;
    }

    const reqCode = mintRequisitionCode(form.targetDate || getTodayIso());
    const seats = Math.max(1, Number(form.openings) || 1);
    const created: ClientRequisition = {
      id: `req-${Date.now()}`,
      reqCode,
      clientId: cli.id,
      clientName: cli.name,
      roleTitle: form.roleTitle.trim(),
      location: form.location.trim() || cli.workLocations[0]?.label || 'Client Site',
      openings: seats,
      budgetMonthlyCtc: Math.max(0, Number(form.budgetMonthlyCtc) || 0),
      budgetNote: form.budgetNote.trim() || undefined,
      priority: form.priority,
      targetDate: form.targetDate || getTodayIso(),
      status: 'Open',
      assignedRecruiter: canAssignOwners ? form.assignedRecruiter || undefined : undefined,
      recruiterSplits:
        canAssignOwners && form.assignedRecruiter
          ? [{ recruiterName: form.assignedRecruiter, seats }]
          : undefined,
      assignedHrOps: canAssignOwners ? form.assignedHrOps || undefined : undefined,
      createdOn: getTodayIso(),
    };
    updateRequisitions((prev) => [created, ...prev]);
    setModalOpen(false);
    setExpanded(true);
    logAudit(
      activeUser.fullName,
      `Created Requisition ${reqCode}: ${created.openings} × ${created.roleTitle} (${cli.name})`
    );
    toast(
      'Requisition Created',
      `${reqCode} opened for ${created.openings} ${created.roleTitle} position(s).`
    );
  };

  const deleteDraftCandidate = (candId: string, label: string): void => {
    setCandidates((prev) => prev.filter((c) => c.id !== candId));
    logAudit(activeUser.fullName, `Deleted draft ATS entry ${label}`);
    toast('Draft Entry Deleted', `Removed ${label} cleanly from ATS.`, 'warning');
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-2 text-xs font-extrabold text-indigo-400 cursor-pointer"
        >
          <Briefcase className="w-4 h-4" />
          <span>
            Client Hiring Requests &amp; Open JDs ({openReqCount} Active • {totalOpenPositions} Open Seats)
          </span>
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {deletableDrafts.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setExpanded(true);
                setShowDraftCleanup((v) => !v);
              }}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                showDraftCleanup ? 'border-rose-500/50 bg-rose-500/10 text-rose-300' : `${bdr} ${muted}`
              }`}
            >
              <Trash2 className="w-3 h-3" /> Safe Delete Drafts ({deletableDrafts.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (activeClients.length === 0) {
                toast('No Active Client Available', 'Onboard an Active Client in Client 360° first.', 'warning');
                return;
              }
              const defCli = activeClients.find((c) => c.id === form.clientId) ?? activeClients[0];
              setForm((f) => ({
                ...f,
                clientId: defCli.id,
                location: defCli.workLocations[0]?.label ?? '',
                roleTitle: '',
                budgetNote: '',
                assignedRecruiter: '',
                assignedHrOps: '',
              }));
              setEditingReqId(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
          >
            <Plus className="w-3 h-3" /> New Requisition
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-3 pt-1">
          {/* Compact Search & Status Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className={`w-3.5 h-3.5 absolute left-2.5 top-2 ${muted}`} />
              <input
                value={reqSearch}
                onChange={(e) => {
                  setReqSearch(e.target.value);
                  setReqPage(1);
                }}
                placeholder="Search REQ code, role, client or recruiter..."
                className={`w-full rounded-lg border pl-8 pr-2.5 py-1.5 text-xs outline-none ${inp}`}
              />
            </div>
            <div className={`inline-flex rounded-lg border p-0.5 text-[11px] ${bdr}`}>
              {(['Open', 'ALL', 'Closed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setReqStatusFilter(st);
                    setReqPage(1);
                  }}
                  className={`rounded-lg px-2.5 py-1 font-bold cursor-pointer ${
                    reqStatusFilter === st ? 'bg-indigo-600 text-white' : muted
                  }`}
                >
                  {st === 'ALL' ? `All (${enrichedReqs.length})` : st}
                </button>
              ))}
            </div>
          </div>

          {pagedReqs.length === 0 ? (
            <div className={`rounded-xl border border-dashed p-5 text-center text-xs ${bdr} ${muted}`}>
              No client hiring requests match this filter. Requests raised in <strong>Client Portal → Hiring</strong> or via <strong>+ New Requisition</strong> appear here immediately.
            </div>
          ) : (
            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-3 py-2.5">REQ &amp; Priority</th>
                      <th className="px-3 py-2.5">Role, Client &amp; Budget</th>
                      <th className="px-3 py-2.5">Recruiter / Pod Split</th>
                      <th className="px-3 py-2.5">Fill Progress</th>
                      <th className="px-3 py-2.5">Pipeline &amp; Target</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40">
                    {pagedReqs.map((r) => {
                      const splits =
                        r.recruiterSplits && r.recruiterSplits.length > 0
                          ? r.recruiterSplits
                          : r.assignedRecruiter
                          ? [{ recruiterName: r.assignedRecruiter, seats: r.openings }]
                          : [];

                      return (
                        <tr key={r.id} className="hover:bg-indigo-500/5">
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <div className="font-mono text-[11px] font-bold text-indigo-400">
                              {r.reqCode}
                            </div>
                            <div className="flex flex-wrap gap-1 mt-0.5">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                  r.status === 'Closed'
                                    ? 'bg-slate-500/20 text-slate-400'
                                    : r.priority === 'Urgent'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-emerald-500/15 text-emerald-400'
                                }`}
                              >
                                {r.status === 'Closed' ? 'Closed' : r.priority}
                              </span>
                              {r.requestedByClient && (
                                <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                                  Client
                                </span>
                              )}
                              {r.isFreeReplacement && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                                  Free Repl.
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-3 py-2.5 min-w-[200px]">
                            <div className="font-bold leading-snug">{r.roleTitle}</div>
                            <div className={`text-[10px] ${muted}`}>
                              {r.clientName} • {r.location}
                              {r.budgetMonthlyCtc > 0 ? ` • ${inr(r.budgetMonthlyCtc)}` : ''}
                            </div>
                            {r.budgetNote && (
                              <div className={`text-[10px] truncate max-w-[240px] ${muted}`} title={r.budgetNote}>
                                {r.budgetNote}
                              </div>
                            )}
                          </td>

                          <td className="px-3 py-2.5 min-w-[190px]">
                            {splits.length > 1 ? (
                              <div className="space-y-1">
                                <div className="flex flex-wrap gap-1">
                                  {splits.map((s) => (
                                    <span
                                      key={s.recruiterName}
                                      className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-bold text-indigo-300"
                                    >
                                      {s.recruiterName.split(' ')[0]} ({s.seats})
                                    </span>
                                  ))}
                                </div>
                                {canAssignOwners && (
                                  <button
                                    type="button"
                                    onClick={() => openPodModal(r)}
                                    className="text-[10px] font-bold text-cyan-400 hover:underline cursor-pointer"
                                  >
                                    Edit Pod ({splits.length} Recruiters)
                                  </button>
                                )}
                              </div>
                            ) : canAssignOwners ? (
                              <div className="flex items-center gap-1.5">
                                <select
                                  aria-label={`Assign Recruiter for ${r.reqCode}`}
                                  value={r.assignedRecruiter ?? ''}
                                  onChange={(e) =>
                                    handleQuickAssignSingle(r.id, r.reqCode, r.openings, e.target.value)
                                  }
                                  className={`rounded-lg border px-2 py-1 text-[11px] font-semibold max-w-[140px] ${inp}`}
                                >
                                  <option value="">Unassigned</option>
                                  {recruiters.map((rec) => (
                                    <option key={rec} value={rec}>
                                      {rec}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => openPodModal(r)}
                                  className={`rounded-lg border px-1.5 py-1 text-[10px] font-bold cursor-pointer whitespace-nowrap ${bdr} hover:border-indigo-500 text-indigo-400`}
                                  title="Split seats across multiple recruiters"
                                >
                                  + Pod
                                </button>
                              </div>
                            ) : (
                              <span className="font-semibold text-[11px]">
                                {r.assignedRecruiter || 'Unassigned'}
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-2.5 min-w-[130px] font-mono">
                            <div className="flex items-center justify-between text-[10px] mb-1">
                              <span>
                                <strong>{r.joined}</strong>/{r.openings} ({r.remaining} open)
                              </span>
                              <span className="text-emerald-400 font-bold">{r.fillPct}%</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400"
                                style={{ width: `${r.fillPct}%` }}
                              />
                            </div>
                          </td>

                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <div className="font-mono text-[10px]">
                              {r.screened} Scr • {r.interview} Intv • {r.offered} Off
                            </div>
                            <div className={`font-mono text-[10px] ${muted}`}>
                              Target: {r.targetDate}
                            </div>
                          </td>

                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingReqId(r.id);
                                  setForm({
                                    clientId: r.clientId,
                                    roleTitle: r.roleTitle,
                                    location: r.location,
                                    openings: r.openings,
                                    budgetMonthlyCtc: r.budgetMonthlyCtc,
                                    budgetNote: r.budgetNote ?? '',
                                    priority: r.priority,
                                    targetDate: r.targetDate,
                                    assignedRecruiter: r.assignedRecruiter ?? '',
                                    assignedHrOps: r.assignedHrOps ?? '',
                                  });
                                  setModalOpen(true);
                                }}
                                className="p-1 text-indigo-400 hover:bg-indigo-500/15 rounded cursor-pointer"
                                title="Edit Requisition"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  updateRequisitions((prev) =>
                                    prev.map((x) =>
                                      x.id === r.id
                                        ? { ...x, status: x.status === 'Open' ? 'Closed' : 'Open' }
                                        : x
                                    )
                                  )
                                }
                                className={`rounded border px-2 py-0.5 text-[10px] font-bold cursor-pointer ${bdr}`}
                              >
                                {r.status === 'Open' ? 'Close' : 'Reopen'}
                              </button>
                              {confirmDeleteId === r.id ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateRequisitions((prev) => prev.filter((x) => x.id !== r.id));
                                    setConfirmDeleteId(null);
                                    toast('Requisition Deleted', `Removed ${r.reqCode}.`, 'warning');
                                  }}
                                  onBlur={() => setConfirmDeleteId(null)}
                                  className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                                >
                                  Confirm?
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(r.id)}
                                  className="p-1 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                                  title="Delete Requisition"
                                  aria-label="Delete Requisition"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {reqTotalPages > 1 && (
                <div className={`px-3 py-2 border-t flex items-center justify-between text-[11px] ${bdr}`}>
                  <span className={muted}>
                    Page {safeReqPage} of {reqTotalPages} ({filteredReqs.length} requisitions)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeReqPage <= 1}
                      onClick={() => setReqPage((p) => Math.max(1, p - 1))}
                      className={`rounded-lg border p-1 disabled:opacity-40 cursor-pointer ${bdr}`}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={safeReqPage >= reqTotalPages}
                      onClick={() => setReqPage((p) => Math.min(reqTotalPages, p + 1))}
                      className={`rounded-lg border p-1 disabled:opacity-40 cursor-pointer ${bdr}`}
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {showDraftCleanup && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3 space-y-2 text-xs">
              <div className="font-extrabold text-rose-300">
                Safe Delete Mistaken / Duplicate ATS Drafts (Excludes Joined &amp; Pre-Joining Linked Records)
              </div>
              {deletableDrafts.length === 0 ? (
                <div className={muted}>No unlinked draft entries available to delete.</div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {deletableDrafts.map((c) => (
                    <div
                      key={c.id}
                      className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 ${card}`}
                    >
                      <span>
                        <strong className="font-mono text-indigo-300">{c.applicationRef}</strong> {c.fullName} ({c.stage})
                      </span>
                      <button
                        type="button"
                        onClick={() => deleteDraftCandidate(c.id, `${c.fullName} (${c.applicationRef})`)}
                        className="rounded bg-rose-600 hover:bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MULTI-RECRUITER POD / SEAT SPLIT MODAL */}
      {podModalReq && (() => {
        const allocated = podSplits.reduce((s, x) => s + (Number(x.seats) || 0), 0);
        const remainingSeats = podModalReq.openings - allocated;
        return (
          <Modal
            title={`Recruiter Pod & Seat Split — ${podModalReq.reqCode}`}
            subtitle={`${podModalReq.roleTitle} • ${podModalReq.clientName} • Total Openings: ${podModalReq.openings} Seats`}
            onClose={() => setPodModalReq(null)}
            dark={dark}
            maxW="max-w-lg"
          >
            <div className="space-y-3 text-xs">
              <div className={`rounded-xl border p-3 flex items-center justify-between font-mono ${bdr}`}>
                <span className="inline-flex items-center gap-1.5 font-sans font-bold">
                  <Users className="w-4 h-4 text-indigo-400" /> Allocated Seats
                </span>
                <span
                  className={
                    remainingSeats === 0
                      ? 'text-emerald-400 font-extrabold'
                      : remainingSeats < 0
                      ? 'text-rose-400 font-extrabold'
                      : 'text-amber-300 font-bold'
                  }
                >
                  {allocated} / {podModalReq.openings}{' '}
                  {remainingSeats === 0
                    ? '(Exact Match ✓)'
                    : remainingSeats > 0
                    ? `(${remainingSeats} unallocated)`
                    : `(${Math.abs(remainingSeats)} over)`}
                </span>
              </div>

              <div className="space-y-2">
                {podSplits.map((sp, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <select
                      value={sp.recruiterName}
                      onChange={(e) =>
                        setPodSplits((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, recruiterName: e.target.value } : x))
                        )
                      }
                      className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold ${inp}`}
                    >
                      {recruiters.map((rec) => (
                        <option key={rec} value={rec}>
                          {rec}
                        </option>
                      ))}
                    </select>
                    <NumberInput
                      min={1}
                      max={podModalReq.openings}
                      value={sp.seats}
                      onValueChange={(v) =>
                        setPodSplits((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, seats: Math.max(1, v || 1) } : x))
                        )
                      }
                      className={`w-24 rounded-xl border px-2.5 py-2 font-mono font-bold text-center ${inp}`}
                    />
                    <button
                      type="button"
                      onClick={() => setPodSplits((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer"
                      aria-label="Remove recruiter from pod"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const unusedRec =
                      recruiters.find((rec) => !podSplits.some((s) => s.recruiterName === rec)) ??
                      recruiters[0] ??
                      '';
                    setPodSplits((prev) => [
                      ...prev,
                      { recruiterName: unusedRec, seats: Math.max(1, remainingSeats) },
                    ]);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-3 py-1.5 font-bold text-indigo-400 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Recruiter to Pod
                </button>
                {podSplits.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const n = podSplits.length;
                      const base = Math.floor(podModalReq.openings / n);
                      const rem = podModalReq.openings - base * n;
                      setPodSplits((prev) =>
                        prev.map((s, i) => ({ ...s, seats: base + (i < rem ? 1 : 0) }))
                      );
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 font-bold cursor-pointer ${bdr}`}
                  >
                    Split Evenly
                  </button>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
                <button
                  type="button"
                  onClick={() => setPodModalReq(null)}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={savePodSplits}
                  className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
                >
                  Save Recruiter Pod
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {modalOpen && (
        <Modal
          title={editingReqId ? 'Edit Client Requisition (JD)' : 'Open New Client Requisition (JD)'}
          subtitle="Tracks hiring demand, recruiter pod & live ATS fill rate"
          onClose={() => {
            setModalOpen(false);
            setEditingReqId(null);
          }}
          dark={dark}
          maxW="max-w-md"
        >
          <form onSubmit={handleCreateReq} className="space-y-3 text-xs">
            <div>
              <label className={fieldLabelCls}>Client Account (Active Clients Only) *</label>
              <select
                value={form.clientId}
                onChange={(e) => {
                  const cli = activeClients.find((c) => c.id === e.target.value);
                  setForm({
                    ...form,
                    clientId: e.target.value,
                    location: cli?.workLocations[0]?.label ?? '',
                  });
                }}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {activeClients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.clientCode ? `${c.clientCode} — ` : ''}{c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Role / JD Title *</label>
                <input
                  required
                  placeholder="e.g. Relationship Officer"
                  value={form.roleTitle}
                  onChange={(e) => setForm({ ...form, roleTitle: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Work Location *</label>
                <input
                  required
                  placeholder="e.g. Thane / Mumbai"
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Openings Count *</label>
                <NumberInput
                  min={1}
                  value={form.openings}
                  onValueChange={(__num) => setForm({ ...form, openings: Math.max(1, __num || 1) })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Budget Monthly CTC (₹)</label>
                <NumberInput
                  min={0}
                  step={1000}
                  value={form.budgetMonthlyCtc}
                  onValueChange={(__num) =>
                    setForm({ ...form, budgetMonthlyCtc: Math.max(0, __num || 0) })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Priority</label>
                <select
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: e.target.value as ClientRequisition['priority'] })}
                  className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
                >
                  <option value="Normal">Normal</option>
                  <option value="High">High</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>Target Fill Date</label>
                <DatePicker
                  value={form.targetDate}
                  onChange={(iso) => setForm({ ...form, targetDate: iso })}
                  dark={dark}
                />
              </div>
            </div>
            {canAssignOwners && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={fieldLabelCls}>Primary Recruiter</label>
                  <select
                    value={form.assignedRecruiter}
                    onChange={(e) => setForm({ ...form, assignedRecruiter: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    <option value="">— Unassigned —</option>
                    {recruiters.map((rec) => (
                      <option key={rec} value={rec}>
                        {rec}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>HR Ops SPOC (Optional)</label>
                  <select
                    value={form.assignedHrOps}
                    onChange={(e) => setForm({ ...form, assignedHrOps: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    <option value="">— Client Default —</option>
                    {hrOpsOptions.map((hr) => (
                      <option key={hr} value={hr}>
                        {hr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingReqId(null);
                }}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
              >
                {editingReqId ? 'Save Requisition' : 'Create Requisition'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
