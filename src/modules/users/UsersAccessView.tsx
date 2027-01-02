import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  KeyRound,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type { BaseLoginRole, DataScope, UserAccount, UserPermissions, UserRole } from '../../types/hrms.types';
import {
  EXTERNAL_AUDITOR_CAPABILITIES,
  PERMISSION_LABELS,
  ROLE_PERMISSION_PRESETS,
  USER_ROLES,
  getEffectivePermissions,
  isSuperAdmin,
  resolveBaseLoginRole,
} from '../../config/rbac.config';
import { normalizeMobile } from '../../engine/formatters';
import { useInternalStaff } from '../../services/internalStaff.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { KpiCard } from '../../components/ui/KpiCard';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { StatusPill } from '../../components/ui/StatusPill';
import { SavedFilterPresetsBar } from '../../components/shared/SavedFilterPresetsBar';
export const UsersAccessView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    users,
    activeUser,
    impersonatedByUserId,
    setActiveUserId,
    exitImpersonation,
    clients,
    candidates,
    flags,
    auditLogs,
    createUser,
    updateUser,
    toggleSuspendUser,
    deleteOrArchiveUser,
    restoreUser,
  } = useWorkspace();
  const { staff: coreTeamStaff } = useInternalStaff();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const canAddExternalUser = isSuperAdmin(activeUser);
  const canCreateCoreUser = canAddExternalUser || activeUser.role === 'HR Head';
  const canManageUser = (target: UserAccount): boolean => {
    if (isSuperAdmin(activeUser)) return true;
    if (activeUser.role === 'HR Head' && target.role !== 'Super Admin') return true;
    return false;
  };
  const activeCoreMembers = useMemo(
    () => coreTeamStaff.filter((m) => m.status !== 'Exited' && m.fullName.trim().length > 0),
    [coreTeamStaff]
  );
  const [userSource, setUserSource] = useState<'coreTeam' | 'external'>('coreTeam');
  const [selectedCoreId, setSelectedCoreId] = useState<string>('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | UserAccount['status']>('ALL');
  // Create / Edit User Modal
  const [userModal, setUserModal] = useState<{ open: boolean; editId: string | null }>({
    open: false,
    editId: null,
  });
  const [form, setForm] = useState<{
    fullName: string;
    email: string;
    mobile: string;
    role: UserRole;
    baseRole: BaseLoginRole;
    accessExpiresAt: string;
    dataScope: DataScope;
    assignedClientIds: string[];
    permissionOverrides: Partial<UserPermissions>;
  }>({
    fullName: '',
    email: '',
    mobile: '',
    role: 'Recruiter',
    baseRole: 'general_user',
    accessExpiresAt: '',
    dataScope: 'own',
    assignedClientIds: [],
    permissionOverrides: {},
  });
  // Safe Delete & Mandatory Handover Modal
  const [deleteModal, setDeleteModal] = useState<{
    user: UserAccount;
    handoverToUserId: string;
  } | null>(null);
  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
      if (!q) return true;
      return `${u.fullName} ${u.email} ${u.mobile} ${u.role}`.toLowerCase().includes(q);
    });
  }, [users, search, roleFilter, statusFilter]);
  const openCreateModal = (): void => {
    setUserSource('coreTeam');
    setSelectedCoreId('');
    setForm({
      fullName: '',
      email: '',
      mobile: '',
      role: 'Recruiter',
      baseRole: 'general_user',
      accessExpiresAt: '',
      dataScope: 'own',
      assignedClientIds: [],
      permissionOverrides: {},
    });
    setUserModal({ open: true, editId: null });
  };
  const openEditModal = (u: UserAccount): void => {
    setForm({
      fullName: u.fullName,
      email: u.email,
      mobile: u.mobile,
      role: u.role,
      baseRole: resolveBaseLoginRole(u),
      accessExpiresAt: u.accessExpiresAt ? u.accessExpiresAt.slice(0, 10) : '',
      dataScope: u.dataScope,
      assignedClientIds: [...u.assignedClientIds],
      permissionOverrides: { ...(u.permissionOverrides ?? {}) },
    });
    setUserModal({ open: true, editId: u.id });
  };
  const handleSaveUser = (e: React.FormEvent): void => {
    e.preventDefault();
    const payload = {
      ...form,
      accessExpiresAt: form.accessExpiresAt ? `${form.accessExpiresAt}T23:59:59.000Z` : null,
    };
    if (userModal.editId) {
      updateUser(userModal.editId, payload);
      setUserModal({ open: false, editId: null });
      return;
    }
    if (!canCreateCoreUser) return;
    if (userSource === 'external' && !canAddExternalUser) return;
    if (userSource === 'coreTeam' && !form.fullName.trim()) return;
    if (createUser(payload)) {
      setUserModal({ open: false, editId: null });
    }
  };
  const openDeleteDialog = (u: UserAccount): void => {
    const fallback = users.find((x) => x.id !== u.id && x.status === 'Active');
    setDeleteModal({
      user: u,
      handoverToUserId: fallback?.id ?? '',
    });
  };
  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  const activeCount = users.filter((u) => u.status === 'Active').length;
  const recruiterCount = users.filter(
    (u) => u.status === 'Active' && (u.role === 'Recruiter' || u.role === 'Recruitment Lead')
  ).length;
  const suspendedCount = users.filter((u) => u.status === 'Suspended').length;
  const archivedCount = users.filter((u) => u.status === 'Archived').length;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2">
            <KeyRound className="w-6 h-6 text-indigo-400" /> Users &amp; Permissions
          </h1>
          <PageInfoPopover
            dark={dark}
            summary="Role-Based Access Control, Data Scoping & Safe Handover"
            items={[
              'Role presets (Super Admin, Recruitment Lead, Recruiter, HR Ops, Payroll Maker/Checker, Finance, Compliance)',
              'Row-level Data Scope (Own Records, Assigned Clients, or All Organization) with commercial margin masking',
              'Granular per-user permission overrides & instant Suspend kill-switch',
              'Mandatory ownership handover scan before archiving users so ATS pipelines, flags & audit logs never break',
            ]}
          />
        </div>
        {canCreateCoreUser && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <UserPlus className="w-4 h-4" /> Create User
          </button>
        )}
      </div>
      {/* Active Audited Impersonation Banner (Phase F3) */}
      {impersonatedByUserId && (
        <div className="rounded-2xl border border-amber-500/45 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-amber-200">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>Audited View-As Session Active:</strong> Previewing as{' '}
              <strong>{activeUser.fullName}</strong> ({activeUser.role}). All actions record your Super Admin ID in the audit trail.
            </span>
          </div>
          <button
            type="button"
            onClick={exitImpersonation}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 px-3.5 py-1.5 font-bold text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Exit Preview
          </button>
        </div>
      )}
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Active Staff Accounts" value={`${activeCount}`} sub={`${users.length} total accounts`} accent="text-emerald-400" cardCls={card} mutedCls={muted} />
        <KpiCard label="Active Recruiters / Leads" value={`${recruiterCount}`} sub="Synced to ATS Directory" accent="text-amber-400" cardCls={card} mutedCls={muted} />
        <KpiCard label="Suspended (Frozen)" value={`${suspendedCount}`} sub="Instant access kill-switch" accent="text-rose-400" cardCls={card} mutedCls={muted} />
        <KpiCard label="Archived (Handed Over)" value={`${archivedCount}`} sub="Audit trail 100% preserved" cardCls={card} mutedCls={muted} />
      </div>
      <SavedFilterPresetsBar
        dark={dark}
        moduleKey="users_access"
        currentFilters={{ search, roleFilter, statusFilter }}
        defaultPresets={[
          { id: 'def-active', name: 'Active Staff', filters: { search: '', roleFilter: 'ALL', statusFilter: 'Active' } },
          { id: 'def-comp', name: 'Compliance & Auditors', filters: { search: '', roleFilter: 'Compliance Officer', statusFilter: 'Active' } },
          { id: 'def-susp', name: 'Suspended', filters: { search: '', roleFilter: 'ALL', statusFilter: 'Suspended' } },
        ]}
        onApplyPreset={(f) => {
          setSearch(f.search ?? '');
          setRoleFilter((f.roleFilter as 'ALL' | UserRole) ?? 'ALL');
          setStatusFilter((f.statusFilter as 'ALL' | UserAccount['status']) ?? 'ALL');
        }}
      />
      {/* Filters */}
      <div className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3.5 ${card}`}>
        <div className="relative flex-1 min-w-[220px]">
          <Search className={`w-4 h-4 absolute left-3 top-2.5 ${muted}`} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Name, Work Email, Mobile or Role..."
            className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs outline-none ${inp}`}
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'ALL' | UserRole)}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
        >
          <option value="ALL">All Roles</option>
          {USER_ROLES.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | UserAccount['status'])}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
        >
          <option value="ALL">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Suspended">Suspended</option>
          <option value="Archived">Archived</option>
        </select>
      </div>
      {/* Users Directory Table */}
      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className={`border-b ${bdr} ${muted}`}>
              <tr>
                <th className="px-4 py-3.5">User &amp; Contact</th>
                <th className="px-3 py-3.5">Role &amp; Data Scope</th>
                <th className="px-3 py-3.5">Commercial Privacy</th>
                <th className="px-3 py-3.5">Active Workload</th>
                <th className="px-3 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
              {filteredUsers.map((u) => {
                const eff = getEffectivePermissions(u);
                const atsOwned = candidates.filter(
                  (c) => c.recruiterUserId === u.id || (!c.recruiterUserId && c.recruiterName === u.fullName)
                ).length;
                const openFlags = flags.filter(
                  (f) =>
                    (f.raisedByUserId === u.id || f.assignedToUserId === u.id) &&
                    f.status !== 'Resolved' &&
                    f.status !== 'Closed'
                ).length;
                const isCurrent = activeUser.id === u.id;
                return (
                  <tr key={u.id} className="hover:bg-indigo-500/5">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold">{u.fullName}</span>
                        {isCurrent && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-400">
                            ACTIVE VIEW
                          </span>
                        )}
                      </div>
                      <div className={`text-[11px] font-mono ${muted}`}>
                        {u.email} {u.mobile ? `• +91 ${u.mobile}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="font-bold text-indigo-300">{u.role}</div>
                      <div className={`text-[10px] ${muted}`}>
                        Scope: <strong className="uppercase">{u.dataScope}</strong>
                        {u.assignedClientIds.length > 0
                          ? ` • ${u.assignedClientIds.length} Client(s)`
                          : ' • All Clients'}
                      </div>
                    </td>
                    <td className="px-3 py-3.5">
                      {eff.viewCommercialMargins ? (
                        <span className="rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-300">
                          Full Margin Access
                        </span>
                      ) : (
                        <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          Margin-Masked
                        </span>
                      )}
                      {eff.canBulkUploadAts && (
                        <span className="ml-1 rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                          Bulk CSV
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3.5 font-mono">
                      <div>{atsOwned} ATS Cand.</div>
                      <div className={`text-[10px] ${openFlags > 0 ? 'text-amber-400 font-bold' : muted}`}>
                        {openFlags} Open Flag{openFlags === 1 ? '' : 's'}
                      </div>
                    </td>
                    <td className="px-3 py-3.5">
                      <StatusPill status={u.status} />
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                        {isSuperAdmin(activeUser) && u.status === 'Active' && !isCurrent && (
                          <button
                            type="button"
                            onClick={() => setActiveUserId(u.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-1 text-[10px] font-bold text-emerald-400 cursor-pointer"
                            title="Super Admin: Preview app as this user"
                          >
                            <UserCheck className="w-3 h-3" /> Preview
                          </button>
                        )}
                        {canManageUser(u) ? (
                          u.status !== 'Archived' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(u)}
                                className="rounded-lg bg-indigo-600 hover:bg-indigo-500 p-1.5 text-white cursor-pointer"
                                title="Edit Role, Scope & Permission Overrides"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleSuspendUser(u.id)}
                                className={`rounded-lg p-1.5 cursor-pointer ${
                                  u.status === 'Active'
                                    ? 'bg-amber-500/15 text-amber-400 hover:bg-amber-500/25'
                                    : 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                                }`}
                                title={u.status === 'Active' ? 'Suspend User' : 'Reactivate User'}
                              >
                                {u.status === 'Active' ? (
                                  <PauseCircle className="w-3.5 h-3.5" />
                                ) : (
                                  <PlayCircle className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => openDeleteDialog(u)}
                                className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 p-1.5 text-rose-400 cursor-pointer"
                                title="Safe Delete / Handover & Archive"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => restoreUser(u.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[11px] font-bold text-indigo-400 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" /> Restore
                            </button>
                          )
                        ) : (
                          <span className={`text-[10px] ${muted}`}>View Only</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {/* CREATE / EDIT USER & PERMISSION OVERRIDES MODAL */}
      {userModal.open && (() => {
        const basePerms = ROLE_PERMISSION_PRESETS[form.role];
        const previewPerms: UserPermissions = {
          ...basePerms,
          ...form.permissionOverrides,
        };
        return (
          <Modal
            title={userModal.editId ? `Edit User & Access — ${form.fullName}` : 'Create New Internal User'}
            subtitle="Choose a staffing Role Preset, Data Scope, Client Mapping & granular per-user overrides"
            onClose={() => setUserModal({ open: false, editId: null })}
            dark={dark}
            maxW="max-w-2xl"
          >
            <form onSubmit={handleSaveUser} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {!userModal.editId && canAddExternalUser && (
                  <div className="sm:col-span-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setUserSource('coreTeam');
                        setSelectedCoreId('');
                        setForm({ ...form, fullName: '', email: '', mobile: '' });
                      }}
                      className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${
                        userSource === 'coreTeam'
                          ? 'border-indigo-500 bg-indigo-500/15 text-indigo-300'
                          : `${bdr} ${muted}`
                      }`}
                    >
                      Core Team Member ({activeCoreMembers.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserSource('external');
                        setSelectedCoreId('');
                        setForm({ ...form, fullName: '', email: '', mobile: '' });
                      }}
                      className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${
                        userSource === 'external'
                          ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                          : `${bdr} ${muted}`
                      }`}
                    >
                      External User (Super Admin Only)
                    </button>
                  </div>
                )}
                <div>
                  <label className={fieldLabelCls}>
                    {!userModal.editId && userSource === 'coreTeam'
                      ? 'Select Core Team Member *'
                      : 'Full Name *'}
                  </label>
                  {!userModal.editId && userSource === 'coreTeam' ? (
                    <select
                      required
                      value={selectedCoreId}
                      onChange={(e) => {
                        const cid = e.target.value;
                        setSelectedCoreId(cid);
                        const member = activeCoreMembers.find((m) => m.id === cid);
                        if (member) {
                          setForm({
                            ...form,
                            fullName: member.fullName,
                            email: member.email || form.email,
                            mobile: member.mobileNumber ? normalizeMobile(member.mobileNumber) : form.mobile,
                          });
                        } else {
                          setForm({ ...form, fullName: '' });
                        }
                      }}
                      className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
                    >
                      <option value="">-- Choose Core Team Member --</option>
                      {activeCoreMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.fullName} {m.empCode ? `(${m.empCode})` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      required
                      placeholder="e.g. Neha Sharma"
                      value={form.fullName}
                      onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    />
                  )}
                </div>
                <div>
                  <label className={fieldLabelCls}>Work Email *</label>
                  <input
                    type="email"
                    required
                    placeholder="e.g. neha.sharma@apxio.in"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Mobile Number (10-Digit)</label>
                  <input
                    placeholder="e.g. 9820155443"
                    value={form.mobile}
                    onChange={(e) => setForm({ ...form, mobile: normalizeMobile(e.target.value) })}
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Staffing Role Preset *</label>
                  <select
                    value={form.role}
                    onChange={(e) => {
                      const nextRole = e.target.value as UserRole;
                      setForm({
                        ...form,
                        role: nextRole,
                        dataScope:
                          nextRole === 'Recruiter'
                            ? 'own'
                            : nextRole === 'Recruitment Lead'
                            ? 'clients'
                            : 'all',
                        permissionOverrides: {},
                      });
                    }}
                    className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
                  >
                    {USER_ROLES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>Auth Login Role (Strict 2-Role)</label>
                  <select
                    value={form.baseRole}
                    onChange={(e) => setForm({ ...form, baseRole: e.target.value as BaseLoginRole })}
                    className={`w-full rounded-xl border px-3 py-2 font-mono text-xs font-bold ${inp}`}
                  >
                    <option value="general_user">general_user (Capability Scoped)</option>
                    <option value="super_admin">super_admin (Full Org Admin)</option>
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold">Access Expiry (Optional — Auditors)</label>
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10);
                        setForm({
                          ...form,
                          role: 'Compliance Officer',
                          baseRole: 'general_user',
                          dataScope: 'all',
                          accessExpiresAt: d,
                          permissionOverrides: { ...EXTERNAL_AUDITOR_CAPABILITIES },
                        });
                      }}
                      className="text-[10px] font-bold text-cyan-400 hover:underline cursor-pointer"
                    >
                      Apply 15d CA/Legal Auditor Preset
                    </button>
                  </div>
                  <input
                    type="date"
                    value={form.accessExpiresAt}
                    onChange={(e) => setForm({ ...form, accessExpiresAt: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 font-mono text-xs ${inp}`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={fieldLabelCls}>Row-Level Data Scope</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['own', 'Own Records Only', 'Ideal for individual Recruiters'],
                        ['clients', 'Assigned Clients Only', 'Ideal for Leads / Account Mgrs'],
                        ['all', 'All Organization', 'Admin / Ops / Finance / Compliance'],
                      ] as const
                    ).map(([sc, lbl, sub]) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => setForm({ ...form, dataScope: sc })}
                        className={`rounded-xl border p-2 text-left cursor-pointer ${
                          form.dataScope === sc
                            ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                            : `${bdr} ${muted}`
                        }`}
                      >
                        <div className="font-bold text-[11px]">{lbl}</div>
                        <div className="text-[9px] opacity-80">{sub}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {/* Optional Client Assignment (Multi-Select Checkboxes) */}
              {clients.length > 0 && form.dataScope !== 'all' && (
                <div className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
                  <div className="text-[11px] font-bold text-cyan-400">
                    Mapped Client Accounts (Leave all unchecked = All Clients)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {clients.map((c) => {
                      const checked = form.assignedClientIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer ${
                            checked ? 'border-cyan-500 bg-cyan-500/15 text-cyan-200' : bdr
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                assignedClientIds: e.target.checked
                                  ? [...form.assignedClientIds, c.id]
                                  : form.assignedClientIds.filter((id) => id !== c.id),
                              })
                            }
                          />
                          {c.name}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              {/* Granular Per-User Permission Overrides */}
              <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" /> Granular Permissions (Preset: {form.role})
                  </span>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, permissionOverrides: {} })}
                    className="text-[10px] font-bold text-cyan-400 hover:underline cursor-pointer"
                  >
                    Reset to Role Preset
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PERMISSION_LABELS.map((item) => (
                    <label
                      key={item.key}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] cursor-pointer ${bdr}`}
                    >
                      <span>{item.label}</span>
                      <input
                        type="checkbox"
                        checked={previewPerms[item.key]}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            permissionOverrides: {
                              ...form.permissionOverrides,
                              [item.key]: e.target.checked,
                            },
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
                <button
                  type="button"
                  onClick={() => setUserModal({ open: false, editId: null })}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {userModal.editId ? 'Save Access Changes' : 'Create User Account'}
                </button>
              </div>
            </form>
          </Modal>
        );
      })()}
      {/* SAFE DELETE & MANDATORY HANDOVER MODAL */}
      {deleteModal && (() => {
        const u = deleteModal.user;
        const ownedCands = candidates.filter(
          (c) => c.recruiterUserId === u.id || (!c.recruiterUserId && c.recruiterName === u.fullName)
        ).length;
        const ownedFlags = flags.filter(
          (f) => f.raisedByUserId === u.id || f.assignedToUserId === u.id
        ).length;
        const hasAudit = auditLogs.some(
          (a) => a.actorUserId === u.id || (!a.actorUserId && a.actor === u.fullName)
        );
        const needsHandover = ownedCands > 0 || ownedFlags > 0 || hasAudit;
        const eligibleTargets = users.filter((x) => x.id !== u.id && x.status === 'Active');
        return (
          <Modal
            title={`Delete / Archive User — ${u.fullName}`}
            subtitle="Dependency scan protects past audit logs, ATS offers & open flags from breaking"
            onClose={() => setDeleteModal(null)}
            dark={dark}
            maxW="max-w-md"
          >
            <div className="space-y-3.5">
              {needsHandover ? (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-1.5">
                  <div className="font-extrabold text-amber-300 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" /> Active Dependencies Detected (Safe Archive)
                  </div>
                  <p>
                    <strong>{u.fullName}</strong> owns <strong>{ownedCands}</strong> ATS candidate(s) and{' '}
                    <strong>{ownedFlags}</strong> flag(s). Select a teammate below for instant ownership handover—the account will be <strong>Soft-Archived</strong> so historical audit trails remain intact.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                  Zero active ATS candidates, flags, or audit logs found. This account can be <strong>permanently deleted</strong> cleanly.
                </div>
              )}
              {needsHandover && (
                <div>
                  <label className={fieldLabelCls}>Transfer Active Pipeline &amp; Flags To *</label>
                  <select
                    value={deleteModal.handoverToUserId}
                    onChange={(e) =>
                      setDeleteModal({ ...deleteModal, handoverToUserId: e.target.value })
                    }
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    {eligibleTargets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName} ({t.role})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteModal(null)}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteOrArchiveUser(u.id, deleteModal.handoverToUserId);
                    setDeleteModal(null);
                  }}
                  className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 font-bold text-white cursor-pointer"
                >
                  {needsHandover ? 'Handover & Archive User' : 'Permanently Delete User'}
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}
    </>
  );
};