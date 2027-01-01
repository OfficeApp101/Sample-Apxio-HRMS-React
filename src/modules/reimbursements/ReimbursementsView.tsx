import React, { useState } from 'react';
import {
  Trash2,
  Layers,
  AlertTriangle,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Search,
  Upload,
} from 'lucide-react';
import type { ReimbursementClaim } from '../../types/hrms.types';
import { POLICY_CAPS, getTodayIso } from '../../config/statutory.config';
import { downloadFile, inr } from '../../engine/formatters';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { isClientCycleLocked } from '../../services/auxiliaryStore';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { KpiCard } from '../../components/ui/KpiCard';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { StatusPill } from '../../components/ui/StatusPill';
import { DatePicker } from '../../components/ui/DatePicker';
import { ClientCapsModal } from './ClientCapsModal';
import { resolveClientBillingMeta } from '../../engine/billing.engine';
import { buildReimbursementNetPaySheet } from '../../engine/netPaySheet.engine';
import { NetPaySheetReviewModal } from '../../components/ui/NetPaySheetReviewModal';
import { SelectedStreamInvoiceModal } from '../billing/SelectedStreamInvoiceModal';
import { NumberInput } from '../../components/ui/NumberInput';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { SmartBulkUploadModal } from '../../components/ui/SmartBulkUploadModal';
import { isCoreTeamApprover } from '../../config/rbac.config';
import { CoreTeamExpensesPanel } from '../coreTeam/CoreTeamOpsPanels';
import {
  REIMBURSEMENT_BULK_SCHEMA,
  parseBoolCell,
  parseDateCell,
  parseNumCell,
} from '../../engine/flexibleCsv.engine';

export const ReimbursementsView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const { activeCycle, isCycleLocked, clients, associates, claims, setClaims, getClientBillingOffice, activeUser, effectivePermissions, toast } = useWorkspace();
  const isSuperAdmin = activeUser.role === 'Super Admin';
  const resolveClaimClient = (claim: Pick<ReimbursementClaim, 'clientId' | 'clientName'>) =>
    (claim.clientId ? clients.find((c) => c.id === claim.clientId) : undefined) ??
    clients.find((c) => c.name === claim.clientName);

  const isClaimPayrollLocked = (claim: ReimbursementClaim): boolean => {
    if (isSuperAdmin || claim.payoutMode !== 'With Payroll') return false;
    if (isCycleLocked) return true;
    const cli = resolveClaimClient(claim);
    return cli ? isClientCycleLocked(activeCycle, cli.id) : false;
  };
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const activeAssociates = associates.filter((a) => a.status !== 'Pre-Joining');
  const claimableAssociates = activeAssociates.length > 0 ? activeAssociates : associates;

  const [reimbScope, setReimbScope] = useState<'associates' | 'coreTeam'>('associates');
  const [reimbTab, setReimbTab] = useState<'all' | 'billable' | 'payout'>('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 180);
  const [clientFilter, setClientFilter] = useState('ALL');
  const [reimbStatus, setReimbStatus] = useState<'ALL' | ReimbursementClaim['status']>('ALL');
  const [selClaimIds, setSelClaimIds] = useState<string[]>([]);

  const [claimModalOpen, setClaimModalOpen] = useState(false);
  const [editingClaimId, setEditingClaimId] = useState<string | null>(null);
  const [capsModalOpen, setCapsModalOpen] = useState(false);
  const [reimbSheetOpen, setReimbSheetOpen] = useState(false);
  const [selInvModalOpen, setSelInvModalOpen] = useState(false);

  const handleBulkDeleteClaims = (): void => {
    if (selClaimIds.length === 0) return;
    const selected = claims.filter((c) => selClaimIds.includes(c.id));
    const deletable = selected.filter(
      (c) => !c.billedInvoiceNo && (!c.lockedByClientApproval || isSuperAdmin) && !isClaimPayrollLocked(c)
    );
    const skipped = selected.length - deletable.length;
    if (deletable.length === 0) {
      toast(
        'Cannot Delete Protected Claims',
        'Selected claims are billed, client-locked, or inside a locked payroll cycle.',
        'warning'
      );
      return;
    }
    const delSet = new Set(deletable.map((c) => c.id));
    setClaims((prev) => prev.filter((c) => !delSet.has(c.id)));
    toast(
      'Claims Deleted',
      skipped > 0
        ? `Deleted ${deletable.length} claim(s); protected ${skipped} billed/locked claim(s).`
        : `Deleted ${deletable.length} claim(s).`,
      'warning'
    );
    setSelClaimIds([]);
  };

  const [claimForm, setClaimForm] = useState({
    associateId: claimableAssociates[0]?.id ?? '',
    category: 'Client Travel' as ReimbursementClaim['category'],
    customCategory: '',
    billDate: getTodayIso(),
    amount: 3_500,
    gstRate: 5,
    gstAmount: 175,
    billableToClient: true,
    payoutMode: 'With Payroll' as ReimbursementClaim['payoutMode'],
    receiptRef: 'INV-EXP-2026',
    notes: '',
  });

  const [smartBulkOpen, setSmartBulkOpen] = useState(false);

  const getCapForClaim = (
    clientIdOrName: string,
    category: ReimbursementClaim['category'],
    fallbackClientName?: string
  ): number => {
    const cli =
      clients.find((c) => c.id === clientIdOrName) ??
      clients.find((c) => c.name === (fallbackClientName ?? clientIdOrName));
    return cli?.customPolicyCaps?.[category] ?? POLICY_CAPS[category];
  };

  const openNewClaimModal = (): void => {
    if (claimableAssociates.length === 0) {
      toast(
        'No Associates Yet',
        'Onboard at least one Associate in Associate 360° before submitting expense claims.',
        'warning'
      );
      return;
    }
    const validAscId = claimableAssociates.some((a) => a.id === claimForm.associateId)
      ? claimForm.associateId
      : claimableAssociates[0].id;
    setEditingClaimId(null);
    setClaimForm({
      associateId: validAscId,
      category: 'Client Travel',
      customCategory: '',
      billDate: getTodayIso(),
      amount: 3_500,
      gstRate: 5,
      gstAmount: 175,
      billableToClient: true,
      payoutMode: 'With Payroll',
      receiptRef: '',
      notes: '',
    });
    setClaimModalOpen(true);
  };

  const visibleClaims = claims.filter((r) => {
    if (reimbTab === 'billable' && !r.billableToClient) return false;
    if (reimbTab === 'payout' && r.status !== 'Approved' && r.status !== 'Paid') return false;
    if (reimbStatus !== 'ALL' && r.status !== reimbStatus) return false;
    if (clientFilter !== 'ALL') {
      const claimCliId = r.clientId ?? clients.find((c) => c.name === r.clientName)?.id;
      if (claimCliId !== clientFilter) return false;
    }
    return (
      !debouncedSearch.trim() ||
      `${r.associateName} ${r.id} ${r.category} ${r.receiptRef}`
        .toLowerCase()
        .includes(debouncedSearch.toLowerCase())
    );
  });

  const receiptFreq = claims.reduce<Record<string, number>>((acc, c) => {
    const k = c.receiptRef.trim().toUpperCase();
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});

  const allTabSelected =
    visibleClaims.length > 0 && visibleClaims.every((r) => selClaimIds.includes(r.id));

  const clientBillableBreakdown = clients.map((c) => {
    const cClaims = claims.filter(
      (r) =>
        (r.clientId ? r.clientId === c.id : r.clientName === c.name) &&
        r.billableToClient &&
        r.status !== 'Rejected'
    );
    return {
      clientId: c.id,
      clientName: c.name,
      count: cClaims.length,
      base: cClaims.reduce((s, r) => s + r.amount, 0),
      gst: cClaims.reduce((s, r) => s + r.gstAmount, 0),
      total: cClaims.reduce((s, r) => s + r.amount + r.gstAmount, 0),
    };
  });

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  const renderScopeSwitch = () => (
    <div
      className={`inline-flex items-center gap-1 rounded-2xl border p-1 mb-2 ${
        dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
      }`}
    >
      <button
        type="button"
        onClick={() => setReimbScope('associates')}
        className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
          reimbScope === 'associates'
            ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow'
            : `${muted} hover:text-indigo-400`
        }`}
      >
        External Associates ({claims.length})
      </button>
      <button
        type="button"
        onClick={() => setReimbScope('coreTeam')}
        className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
          reimbScope === 'coreTeam'
            ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow'
            : `${muted} hover:text-indigo-400`
        }`}
      >
        Core Team Expenses (Internal)
      </button>
    </div>
  );

  if (reimbScope === 'coreTeam') {
    return (
      <CoreTeamExpensesPanel
        dark={dark}
        canApprove={isCoreTeamApprover(activeUser)}
        headerSlot={renderScopeSwitch()}
      />
    );
  }

  return (
    <>
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Reimbursements &amp; Claims</h1>
          <PageInfoPopover
            dark={dark}
            summary="Expense approvals, policy caps & client billing pass-through"
            items={[
              'Automatically flags Over-Policy-Cap claims and Duplicate Receipt Ref numbers before payout',
              'Separates Client-Billable pass-through claims (SAC 998513) from Internal Costs and tracks GSTR-2B ITC',
              'Exports Approved NEFT Payout Batches and Client Reimbursement NetPay Review Sheets',
            ]}
          />
        </div>
      </div>

      {/* Balanced Scope & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {renderScopeSwitch()}
        <div className="flex flex-wrap items-center gap-2">
          <ActionMenu
            label={selClaimIds.length > 0 ? `Batch Studio (${selClaimIds.length})` : 'Batch Studio'}
            icon={<Layers className="w-3.5 h-3.5 text-cyan-400" />}
            dark={dark}
            items={[
              {
                label: 'Bulk Upload New Claims (CSV)',
                subtitle: 'Paste rows to create multiple expense claims',
                icon: <Upload className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () => {
                  if (claimableAssociates.length === 0) {
                    toast(
                      'No Associates Yet',
                      'Onboard at least one Associate before uploading bulk claims.',
                      'warning'
                    );
                    return;
                  }
                  setSmartBulkOpen(true);
                },
              },
              {
                label: 'Bulk Update Visible Tab (CSV)',
                subtitle: 'Batch-edit amounts, billing tags & status',
                icon: <Edit3 className="w-3.5 h-3.5 text-blue-400" />,
                onClick: () => setSmartBulkOpen(true),
              },
              {
                label: 'Export Current Tab (.csv)',
                subtitle: `${visibleClaims.length} filtered claim row(s)`,
                icon: <Download className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => {
                  if (visibleClaims.length === 0) {
                    toast('No Claims to Export', 'Submit at least one claim first.', 'warning');
                    return;
                  }
                  const rows = visibleClaims.map((r) => {
                    const asc = associates.find((a) => a.id === r.associateId);
                    const cap = getCapForClaim(r.clientName, r.category);
                    const overCap = r.amount > cap;
                    return `${r.id},${asc?.empCode ?? 'NA'},"${r.associateName}","${r.clientName}","${r.category}",${r.billDate},${r.amount},${r.gstAmount},${r.amount + r.gstAmount},${r.billableToClient ? 'Yes' : 'No'},"${r.payoutMode}",${r.status},"${r.receiptRef}",${overCap ? 'Over Policy Cap' : 'Within Policy'}`;
                  });
                  downloadFile(
                    `Apxio_Reimbursements_${reimbTab}_${activeCycle.replace(' ', '_')}.csv`,
                    [
                      'ClaimId,EmpCode,AssociateName,Client,Category,BillDate,BaseAmountINR,GstAmountINR,TotalINR,BillableToClient,PayoutMode,Status,ReceiptRef,PolicyStatus',
                      ...rows,
                    ].join('\n')
                  );
                  toast('Reimbursements Exported', `Downloaded ${visibleClaims.length} rows (${reimbTab}).`);
                },
              },
              {
                label: 'Approved NEFT Payout Batch (.csv)',
                subtitle: 'Bank upload sheet for all Approved claims',
                icon: <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-400" />,
                onClick: () => {
                  const approvedRows = claims.filter((r) => r.status === 'Approved');
                  if (approvedRows.length === 0) {
                    toast('No Approved Claims', 'Approve at least one claim to generate NEFT payout.', 'warning');
                    return;
                  }
                  const rows = approvedRows.map((r) => {
                    const asc = associates.find((a) => a.id === r.associateId);
                    const fullAcc = (asc?.bankAccountNumber ?? '').replace(/\D/g, '');
                    const accCell = fullAcc.length >= 9 ? fullAcc : `XXXX${asc?.bankAccountLast4 ?? '0000'}`;
                    return `${r.id},${asc?.empCode ?? 'NA'},"${r.associateName}",${accCell},${asc?.ifscCode ?? ''},"${r.payoutMode}",${r.amount + r.gstAmount},"${r.receiptRef}"`;
                  });
                  downloadFile(
                    `Apxio_Reimbursement_NEFT_Batch_${activeCycle.replace(' ', '_')}.csv`,
                    ['ClaimId,EmpCode,AssociateName,BankAccount,IFSC,PayoutMode,NetClaimINR,ReceiptRef', ...rows].join('\n')
                  );
                  toast('NEFT Batch Downloaded', `${approvedRows.length} approved claims ready for bank upload.`);
                },
              },
              {
                label: selClaimIds.length > 0 ? `Delete Selected (${selClaimIds.length})` : 'Delete Selected (Select rows first)',
                subtitle: 'Removes unbilled & unlocked expense claims safely',
                icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                disabled: selClaimIds.length === 0,
                onClick: handleBulkDeleteClaims,
              },
            ]}
          />

          <button
            type="button"
            disabled={visibleClaims.length === 0 || clients.length === 0}
            onClick={() => setReimbSheetOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
              visibleClaims.length === 0 || clients.length === 0 ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
            } ${bdr}`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-cyan-400" /> Reimb NetPay Sheet
          </button>
          <button
            type="button"
            onClick={() => setCapsModalOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr}`}
          >
            Client Caps
          </button>

          <button
            type="button"
            onClick={openNewClaimModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Submit Claim
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Claims Logged"
          value={inr(claims.reduce((s, c) => s + c.amount + c.gstAmount, 0))}
          sub={`${claims.length} claims`}
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Pending Approval"
          value={inr(
            claims
              .filter((c) => c.status === 'Pending')
              .reduce((s, c) => s + c.amount + c.gstAmount, 0)
          )}
          sub={`${claims.filter((c) => c.status === 'Pending').length} awaiting action`}
          accent="text-amber-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Client-Billable Pool"
          value={inr(
            claims.filter((c) => c.billableToClient).reduce((s, c) => s + c.amount + c.gstAmount, 0)
          )}
          sub="Recoverable via SAC 998513"
          accent="text-indigo-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="GST Input Tax Credit"
          value={inr(claims.reduce((s, c) => s + c.gstAmount, 0))}
          sub="Eligible GSTR-2B ITC"
          accent="text-emerald-400"
          cardCls={card}
          mutedCls={muted}
        />
      </div>

      {/* Unified Segmented Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className={`inline-flex flex-wrap items-center gap-1 rounded-xl border p-1 ${
            dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          {(
            [
              ['all', `All Claims (${claims.length})`],
              ['billable', `Client-Billable (${claims.filter((r) => r.billableToClient).length})`],
              [
                'payout',
                `Payout & GST ITC (${
                  claims.filter((r) => r.status === 'Approved' || r.status === 'Paid').length
                })`,
              ],
            ] as const
          ).map(([tabKey, label]) => (
            <button
              key={tabKey}
              type="button"
              onClick={() => {
                setReimbTab(tabKey);
                setSelClaimIds([]);
              }}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                reimbTab === tabKey ? 'bg-indigo-600 text-white shadow-sm' : `${muted} hover:text-indigo-400`
              }`}
            >
              {label}
            </button>
          ))}
        </div>


      </div>

      {/* Compact Client-Wise Billable Summary Ledger */}
      {reimbTab === 'billable' && (() => {
        const activeBillable = clientBillableBreakdown.filter((item) => item.count > 0);
        if (activeBillable.length === 0) return null;
        return (
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${bdr}`}>
              <div className="font-extrabold text-indigo-400">
                Client-Wise Billable Summary ({activeBillable.length} Client{activeBillable.length === 1 ? '' : 's'} with Claims)
              </div>
              <span className={`text-[10px] ${muted}`}>
                Click a client row to filter • Raise Invoice directly per client
              </span>
            </div>
            <div className="max-h-56 overflow-y-auto overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`sticky top-0 z-10 border-b ${bdr} ${dark ? 'bg-slate-900' : 'bg-slate-100'} ${muted}`}>
                  <tr>
                    <th className="px-4 py-2">Client Account</th>
                    <th className="px-3 py-2 text-center">Claims</th>
                    <th className="px-3 py-2 text-right">Pass-Through Base</th>
                    <th className="px-3 py-2 text-right">Vendor GST</th>
                    <th className="px-3 py-2 text-right">Total Billable</th>
                    <th className="px-4 py-2 text-right">Quick Action</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {activeBillable.map((item) => {
                    const cliObj = clients.find((c) => c.id === item.clientId);
                    const unbilledIds = claims
                      .filter(
                        (c) =>
                          (c.clientId ? c.clientId === item.clientId : c.clientName === item.clientName) &&
                          c.billableToClient &&
                          c.status !== 'Rejected' &&
                          !c.billedInvoiceNo
                      )
                      .map((c) => c.id);
                    const isFiltered = cliObj && clientFilter === cliObj.id;
                    return (
                      <tr
                        key={item.clientName}
                        onClick={() => cliObj && setClientFilter(isFiltered ? 'ALL' : cliObj.id)}
                        className={`cursor-pointer transition ${
                          isFiltered ? 'bg-indigo-500/15' : 'hover:bg-indigo-500/5'
                        }`}
                      >
                        <td className="px-4 py-2 font-bold">
                          {item.clientName}
                          {isFiltered && (
                            <span className="ml-2 rounded-full bg-indigo-500/20 px-1.5 py-0.5 text-[9px] text-indigo-300">
                              Filtered
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center font-mono">{item.count}</td>
                        <td className="px-3 py-2 text-right font-mono">{inr(item.base)}</td>
                        <td className="px-3 py-2 text-right font-mono text-cyan-400">{inr(item.gst)}</td>
                        <td className="px-3 py-2 text-right font-mono font-extrabold text-indigo-400">
                          {inr(item.total)}
                        </td>
                        <td className="px-4 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                          {unbilledIds.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSelClaimIds(unbilledIds);
                                setSelInvModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Raise Invoice ({unbilledIds.length})
                            </button>
                          ) : (
                            <span className="text-[10px] font-bold text-emerald-400">All Billed</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* Search & Filters */}
      <div className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3.5 ${card}`}>
        <div className="relative flex-1 min-w-[200px]">
          <Search className={`w-4 h-4 absolute left-3 top-2.5 ${muted}`} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Claim ID, Associate, Category or Receipt Ref..."
            className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs outline-none ${inp}`}
          />
        </div>
        <select
          value={clientFilter}
          onChange={(e) => setClientFilter(e.target.value)}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
        >
          <option value="ALL">All Clients</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={reimbStatus}
          onChange={(e) => setReimbStatus(e.target.value as 'ALL' | ReimbursementClaim['status'])}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
        >
          <option value="ALL">All Statuses</option>
          <option value="Pending">Pending</option>
          <option value="Approved">Approved</option>
          <option value="Paid">Paid</option>
          <option value="Rejected">Rejected</option>
        </select>
      </div>

      {/* Bulk Action Bar */}
      {selClaimIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-500/40 bg-indigo-600/10 px-4 py-3 text-xs">
          <div className="font-bold text-blue-400">
            {selClaimIds.length} claim{selClaimIds.length > 1 ? 's' : ''} selected
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelInvModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-1.5 font-bold text-white shadow cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Raise Draft Invoice + NetPay Sheet ({selClaimIds.length})
            </button>
            {(
              [
                ['Approved', 'Approve', 'bg-emerald-600 hover:bg-emerald-500 text-white'],
                ['Paid', 'Mark Paid', 'bg-indigo-600 hover:bg-indigo-500 text-white'],
                ['Rejected', 'Reject', 'bg-rose-600 hover:bg-rose-500 text-white'],
              ] as const
            ).map(([st, lbl, cls]) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  let skippedLocked = 0;
                  let updatedCount = 0;
                  setClaims((p) =>
                    p.map((r) => {
                      if (!selClaimIds.includes(r.id)) return r;
                      if ((r.lockedByClientApproval && st !== 'Paid' && !isSuperAdmin) || isClaimPayrollLocked(r)) {
                        skippedLocked += 1;
                        return r;
                      }
                      updatedCount += 1;
                      return { ...r, status: st };
                    })
                  );
                  toast(
                    `Bulk Action: ${st}`,
                    skippedLocked > 0
                      ? `Updated ${updatedCount} claim(s); skipped ${skippedLocked} client-locked claim(s) (Super Admin override only).`
                      : `Updated ${updatedCount} claim(s).`,
                    st === 'Rejected' || skippedLocked > 0 ? 'warning' : 'success'
                  );
                  setSelClaimIds([]);
                }}
                className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${cls}`}
              >
                {lbl}
              </button>
            ))}

            <ActionMenu
              label="More Actions"
              dark={dark}
              items={[
                {
                  label: 'Tag as Client Billable',
                  onClick: () => {
                    let skipped = 0;
                    setClaims((p) => p.map((r) => {
                      if (!selClaimIds.includes(r.id)) return r;
                      if ((r.lockedByClientApproval && !isSuperAdmin) || isClaimPayrollLocked(r)) { skipped += 1; return r; }
                      return { ...r, billableToClient: true };
                    }));
                    toast('Billing Tag Updated', skipped > 0 ? `Updated selection (skipped ${skipped} client-locked claim(s)).` : `Marked ${selClaimIds.length} claims Client Billable.`, skipped > 0 ? 'warning' : 'success');
                    setSelClaimIds([]);
                  },
                },
                {
                  label: 'Tag as Internal Cost',
                  onClick: () => {
                    let skipped = 0;
                    setClaims((p) => p.map((r) => {
                      if (!selClaimIds.includes(r.id)) return r;
                      if ((r.lockedByClientApproval && !isSuperAdmin) || isClaimPayrollLocked(r)) { skipped += 1; return r; }
                      return { ...r, billableToClient: false };
                    }));
                    toast('Billing Tag Updated', skipped > 0 ? `Updated selection (skipped ${skipped} client-locked claim(s)).` : `Marked ${selClaimIds.length} claims Internal Cost.`, skipped > 0 ? 'warning' : 'success');
                    setSelClaimIds([]);
                  },
                },
                {
                  label: 'Switch Payout → Off-Cycle NEFT',
                  onClick: () => {
                    let skipped = 0;
                    setClaims((p) => p.map((r) => {
                      if (!selClaimIds.includes(r.id)) return r;
                      if ((r.lockedByClientApproval && !isSuperAdmin) || isClaimPayrollLocked(r)) { skipped += 1; return r; }
                      return { ...r, payoutMode: 'Off-Cycle NEFT' };
                    }));
                    toast('Payout Mode Updated', skipped > 0 ? `Updated selection (skipped ${skipped} client-locked claim(s)).` : `Switched ${selClaimIds.length} claims to Off-Cycle NEFT.`, skipped > 0 ? 'warning' : 'success');
                    setSelClaimIds([]);
                  },
                },
                {
                  label: 'Switch Payout → With Payroll',
                  onClick: () => {
                    let skipped = 0;
                    setClaims((p) => p.map((r) => {
                      if (!selClaimIds.includes(r.id)) return r;
                      if ((r.lockedByClientApproval && !isSuperAdmin) || isClaimPayrollLocked(r)) { skipped += 1; return r; }
                      return { ...r, payoutMode: 'With Payroll' };
                    }));
                    toast('Payout Mode Updated', skipped > 0 ? `Updated selection (skipped ${skipped} client-locked claim(s)).` : `Switched ${selClaimIds.length} claims to With Payroll.`, skipped > 0 ? 'warning' : 'success');
                    setSelClaimIds([]);
                  },
                },
                {
                  label: `Delete Selected (${selClaimIds.length})`,
                  icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                  onClick: handleBulkDeleteClaims,
                },
              ]}
            />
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
                    checked={allTabSelected}
                    onChange={(e) => setSelClaimIds(e.target.checked ? visibleClaims.map((r) => r.id) : [])}
                    className="cursor-pointer"
                  />
                </th>
                <th className="px-3 py-3.5 font-bold">Associate &amp; Claim ID</th>
                <th className="px-3 py-3.5 font-bold">Category, Receipt &amp; Policy</th>
                <th className="px-3 py-3.5 font-bold">Billing &amp; Payout</th>
                <th className="px-3 py-3.5 font-bold text-right">Amount + GST</th>
                <th className="px-3 py-3.5 font-bold">Status</th>
                <th className="px-4 py-3.5 font-bold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
              {visibleClaims.length === 0 ? (
                <tr>
                  <td colSpan={7} className={`px-4 py-10 text-center ${muted}`}>
                    {claims.length === 0
                      ? 'No reimbursement claims logged yet. Click "+ Submit Claim" to create your first claim.'
                      : 'No reimbursement claims match the current tab & filters.'}
                  </td>
                </tr>
              ) : (
                visibleClaims.map((claim) => {
                  const cap = getCapForClaim(claim.clientName, claim.category);
                  const overCap = claim.amount > cap;
                  const isDuplicateReceipt = (receiptFreq[claim.receiptRef.trim().toUpperCase()] ?? 0) > 1;
                  return (
                    <tr key={claim.id} className="hover:bg-indigo-500/5">
                      <td className="pl-4 pr-2 py-3.5">
                        <input
                          type="checkbox"
                          checked={selClaimIds.includes(claim.id)}
                          onChange={(e) =>
                            setSelClaimIds((p) =>
                              e.target.checked ? [...p, claim.id] : p.filter((id) => id !== claim.id)
                            )
                          }
                          className="cursor-pointer"
                        />
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="font-bold">{claim.associateName}</div>
                        <div className={`text-[11px] ${muted}`}>
                          {claim.clientName} • <span className="font-mono">{claim.id}</span>
                          {claim.billedInvoiceNo && (
                            <span className="ml-1.5 font-mono text-emerald-400">
                              • Billed: {claim.billedInvoiceNo}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold">
                            {claim.category === 'Other' && claim.customCategory
                              ? `Other — ${claim.customCategory}`
                              : claim.category}
                          </span>
                          {overCap && (
                            <span
                              title={`Policy limit for ${claim.category} (${claim.clientName}) is ${inr(cap)}`}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold bg-amber-500/15 text-amber-400"
                            >
                              <AlertTriangle className="w-2.5 h-2.5" /> Over Cap (+{inr(claim.amount - cap)})
                            </span>
                          )}
                          {isDuplicateReceipt && (
                            <span className="rounded px-1.5 py-0.5 text-[9px] font-bold bg-rose-500/15 text-rose-400">
                              Duplicate Receipt
                            </span>
                          )}
                        </div>
                        <div className={`font-mono text-[11px] mt-0.5 ${muted}`}>
                          {claim.billDate} • {claim.receiptRef}
                          {claim.notes ? ` • ${claim.notes}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 space-y-1">
                        <div>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                              claim.billableToClient
                                ? 'bg-indigo-500/15 text-indigo-400'
                                : 'bg-slate-500/15 text-slate-400'
                            }`}
                          >
                            {claim.billableToClient ? 'Client Billable' : 'Internal Cost'}
                          </span>
                        </div>
                        <div className={`text-[10px] font-semibold ${muted}`}>{claim.payoutMode}</div>
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono">
                        <div className="font-bold">{inr(claim.amount + claim.gstAmount)}</div>
                        <div className={`text-[10px] ${muted}`}>
                          Base {inr(claim.amount)} • GST {inr(claim.gstAmount)}
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        <StatusPill status={claim.status} />
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {(claim.status === 'Pending' || claim.status === 'Rejected') && !isClaimPayrollLocked(claim) && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingClaimId(claim.id);
                                setClaimForm({
                                  associateId: claim.associateId,
                                  category: claim.category,
                                  customCategory: claim.customCategory ?? '',
                                  billDate: claim.billDate,
                                  amount: claim.amount,
                                  gstRate:
                                    claim.amount > 0
                                      ? Math.round((claim.gstAmount / claim.amount) * 100)
                                      : 0,
                                  gstAmount: claim.gstAmount,
                                  billableToClient: claim.billableToClient,
                                  payoutMode: claim.payoutMode,
                                  receiptRef: claim.receiptRef,
                                  notes: claim.notes ?? '',
                                });
                                setClaimModalOpen(true);
                              }}
                              className={`rounded-lg border p-1 cursor-pointer hover:bg-indigo-500/15 ${bdr}`}
                              title="Edit Claim"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                            </button>
                          )}
                          {claim.status === 'Pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  if (isClaimPayrollLocked(claim)) {
                                    toast('Payroll Locked — Super Admin Only', `${activeCycle} payroll is locked for With-Payroll claims.`, 'warning');
                                    return;
                                  }
                                  setClaims((p) => p.map((r) => (r.id === claim.id ? { ...r, status: 'Approved' } : r)));
                                  toast('Claim Approved', `${claim.associateName} claim approved.`);
                                }}
                                className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-400 hover:bg-emerald-500/25 cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (isClaimPayrollLocked(claim)) {
                                    toast('Payroll Locked — Super Admin Only', `${activeCycle} payroll is locked for With-Payroll claims.`, 'warning');
                                    return;
                                  }
                                  setClaims((p) => p.map((r) => (r.id === claim.id ? { ...r, status: 'Rejected' } : r)));
                                  toast('Claim Rejected', `${claim.associateName} claim rejected.`, 'warning');
                                }}
                                className="rounded-lg bg-rose-500/15 px-2.5 py-1 text-[11px] font-bold text-rose-400 hover:bg-rose-500/25 cursor-pointer"
                              >
                                Reject
                              </button>
                            </>
                          )}
                          {claim.status === 'Approved' && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isClaimPayrollLocked(claim)) {
                                  toast('Payroll Locked — Super Admin Only', `${activeCycle} payroll is locked for With-Payroll claims.`, 'warning');
                                  return;
                                }
                                setClaims((p) => p.map((r) => (r.id === claim.id ? { ...r, status: 'Paid' } : r)));
                                toast('Claim Marked Paid', `Payout settled for ${claim.associateName}.`);
                              }}
                              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                            >
                              Mark Paid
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
      {/* SUBMIT / EDIT EXPENSE CLAIM MODAL */}
      {claimModalOpen && (() => {
        const selectedAscId = claimableAssociates.some((a) => a.id === claimForm.associateId)
          ? claimForm.associateId
          : claimableAssociates[0]?.id ?? '';
        const selectedAsc =
          claimableAssociates.find((a) => a.id === selectedAscId) ?? claimableAssociates[0];
        const cap = selectedAsc
          ? getCapForClaim(selectedAsc.clientName, claimForm.category)
          : POLICY_CAPS[claimForm.category];
        const overCap = claimForm.amount > cap;

        return (
          <Modal
            title={editingClaimId ? 'Edit Expense Claim' : 'Submit Expense Claim'}
            subtitle={`Active Policy Cap (${selectedAsc?.clientName ?? 'Global'}): ${inr(cap)}`}
            onClose={() => {
              setClaimModalOpen(false);
              setEditingClaimId(null);
            }}
            dark={dark}
            maxW="max-w-lg"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const asc =
                  claimableAssociates.find((a) => a.id === selectedAscId) ?? claimableAssociates[0];
                if (!asc) {
                  toast(
                    'No Associate Selected',
                    'Onboard an associate in Associate 360° first.',
                    'warning'
                  );
                  return;
                }
                if (!claimForm.receiptRef.trim() || claimForm.amount <= 0) {
                  toast('Invalid Claim', 'Amount (> ₹0) and Receipt Ref are required.', 'warning');
                  return;
                }

                if (editingClaimId) {
                  const targetClaim = claims.find((c) => c.id === editingClaimId);
                  if (
                    targetClaim &&
                    (targetClaim.billedInvoiceNo ||
                      (targetClaim.lockedByClientApproval && !isSuperAdmin) ||
                      isClaimPayrollLocked(targetClaim))
                  ) {
                    toast(
                      'Cannot Edit Protected Claim',
                      'This claim is already billed, client-locked, or inside a locked payroll cycle.',
                      'warning'
                    );
                    return;
                  }
                  setClaims((p) =>
                    p.map((r) =>
                      r.id === editingClaimId
                        ? {
                            ...r,
                            associateId: asc.id,
                            associateName: asc.fullName,
                            clientId: asc.clientId,
                            clientName: asc.clientName,
                            category: claimForm.category,
                            billDate: claimForm.billDate || getTodayIso(),
                            amount: claimForm.amount,
                            gstAmount: claimForm.gstAmount,
                            billableToClient: claimForm.billableToClient,
                            payoutMode: claimForm.payoutMode,
                            receiptRef: claimForm.receiptRef.trim().toUpperCase(),
                            customCategory: claimForm.category === 'Other' ? claimForm.customCategory.trim() : undefined,
                            notes: claimForm.notes.trim(),
                          }
                        : r
                    )
                  );
                  setEditingClaimId(null);
                  setClaimModalOpen(false);
                  toast('Claim Updated', `Saved edits for ${asc.fullName}.`);
                  return;
                }

                setClaims((p) => [
                  {
                    id: `rmb-${Date.now()}`,
                    associateId: asc.id,
                    associateName: asc.fullName,
                    clientId: asc.clientId,
                    clientName: asc.clientName,
                    category: claimForm.category,
                    billDate: claimForm.billDate || getTodayIso(),
                    amount: claimForm.amount,
                    gstAmount: claimForm.gstAmount,
                    billableToClient: claimForm.billableToClient,
                    payoutMode: claimForm.payoutMode,
                    status: 'Pending',
                    receiptRef: claimForm.receiptRef.trim().toUpperCase(),
                    customCategory: claimForm.category === 'Other' ? claimForm.customCategory.trim() : undefined,
                    notes: claimForm.notes.trim(),
                  },
                  ...p,
                ]);
                setReimbTab('all');
                setReimbStatus('ALL');
                setClaimModalOpen(false);
                toast(
                  'Claim Submitted',
                  `${asc.fullName} — ${inr(claimForm.amount + claimForm.gstAmount)} logged.`
                );
              }}
              className="space-y-3.5"
            >
              <div>
                <label className={fieldLabelCls}>Associate *</label>
                <select
                  value={selectedAscId}
                  onChange={(e) => setClaimForm({ ...claimForm, associateId: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  {claimableAssociates.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fullName} ({a.empCode || a.applicationRef}) — {a.clientName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={fieldLabelCls}>Expense Category *</label>
                  <select
                    value={claimForm.category}
                    onChange={(e) =>
                      setClaimForm({ ...claimForm, category: e.target.value as ReimbursementClaim['category'] })
                    }
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    {Object.keys(POLICY_CAPS).map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </div>
                {claimForm.category === 'Other' && (
                  <div className="sm:col-span-2">
                    <label className={fieldLabelCls}>Specify Expense Type *</label>
                    <input
                      required
                      placeholder="e.g. Client Event Printing / Site Safety Boots"
                      value={claimForm.customCategory}
                      onChange={(e) => setClaimForm({ ...claimForm, customCategory: e.target.value })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    />
                  </div>
                )}
                <div>
                  <label className={fieldLabelCls}>Bill / Receipt Date *</label>
                  <DatePicker
                    value={claimForm.billDate}
                    onChange={(iso) => setClaimForm({ ...claimForm, billDate: iso })}
                    dark={dark}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Base Expense Amount (₹) *</label>
                  <NumberInput
                    min={1}
                    value={claimForm.amount}
                    onValueChange={(__num) => {
                      const amt = Math.max(0, __num || 0);
                      setClaimForm({
                        ...claimForm,
                        amount: amt,
                        gstAmount: Math.round((amt * claimForm.gstRate) / 100),
                      });
                    }}
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>GST Amount (₹ — ITC Eligible)</label>
                  <NumberInput
                    min={0}
                    value={claimForm.gstAmount}
                    onValueChange={(__num) => setClaimForm({ ...claimForm, gstAmount: Math.max(0, __num || 0) })}
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <span className={`text-[11px] font-semibold ${muted}`}>Quick GST %:</span>
                {[0, 5, 12, 18].map((rate) => (
                  <button
                    type="button"
                    key={rate}
                    onClick={() =>
                      setClaimForm((f) => ({
                        ...f,
                        gstRate: rate,
                        gstAmount: Math.round((f.amount * rate) / 100),
                      }))
                    }
                    className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold cursor-pointer ${
                      claimForm.gstRate === rate ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                    }`}
                  >
                    {rate}%
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={fieldLabelCls}>Invoice / Receipt Reference *</label>
                  <input
                    required
                    placeholder="e.g. INDIGO-6E-9102"
                    value={claimForm.receiptRef}
                    onChange={(e) => setClaimForm({ ...claimForm, receiptRef: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Payout Mode</label>
                  <select
                    value={claimForm.payoutMode}
                    onChange={(e) =>
                      setClaimForm({ ...claimForm, payoutMode: e.target.value as ReimbursementClaim['payoutMode'] })
                    }
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    <option>With Payroll</option>
                    <option>Off-Cycle NEFT</option>
                  </select>
                </div>
              </div>

              <div>
                <label className={fieldLabelCls}>Notes / Business Justification (Optional)</label>
                <input
                  placeholder="e.g. Client site audit visit"
                  value={claimForm.notes}
                  onChange={(e) => setClaimForm({ ...claimForm, notes: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>

              {overCap && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-400 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Amount exceeds {claimForm.category} policy cap ({inr(cap)}) by {inr(claimForm.amount - cap)}.
                </div>
              )}

              <label className={`flex items-center gap-2 rounded-xl border p-3 cursor-pointer ${bdr}`}>
                <input
                  type="checkbox"
                  checked={claimForm.billableToClient}
                  onChange={(e) => setClaimForm({ ...claimForm, billableToClient: e.target.checked })}
                />
                <span>Client Billable Pass-Through (Attach to Client Reimbursement Invoice)</span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setClaimModalOpen(false);
                    setEditingClaimId(null);
                  }}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
                >
                  {editingClaimId
                    ? `Save Changes (${inr(claimForm.amount + claimForm.gstAmount)})`
                    : `Submit Claim (${inr(claimForm.amount + claimForm.gstAmount)})`}
                </button>
              </div>
            </form>
          </Modal>
        );
      })()}

      {smartBulkOpen && (
        <SmartBulkUploadModal
          dark={dark}
          title="Smart Bulk Claims Upload & Update (CSV / Excel TSV)"
          subtitle="Required: EmpCode, Category, Amount, ReceiptRef • Include ClaimId to update existing claims (only non-blank columns change)"
          filePrefix="Apxio_Reimbursements"
          schema={REIMBURSEMENT_BULK_SCHEMA}
          exportCurrentRows={visibleClaims.map((r) => ({
            ClaimId: r.id,
            EmpCode: associates.find((a) => a.id === r.associateId)?.empCode ?? r.associateName,
            Category: r.category,
            CustomCategory: r.customCategory ?? '',
            BillDate: r.billDate,
            Amount: r.amount,
            GSTAmount: r.gstAmount,
            BillableToClient: r.billableToClient ? 'Yes' : 'No',
            PayoutMode: r.payoutMode,
            Status: r.status,
            ReceiptRef: r.receiptRef,
            Notes: r.notes ?? '',
          }))}
          onEvaluateRow={(row, mode) => {
            const v = row.values;
            const claimId = v.ClaimId?.trim();
            const existing = claimId ? claims.find((c) => c.id === claimId) : undefined;
            const empRef = (v.EmpCode ?? '').toLowerCase();
            const asc = existing
              ? associates.find((a) => a.id === existing.associateId)
              : associates.find(
                  (a) =>
                    (a.empCode && a.empCode.toLowerCase() === empRef) ||
                    a.fullName.toLowerCase() === empRef
                );
            const notes: string[] = [];
            let blocked = false;

            if (existing) {
              if (mode === 'create') {
                return {
                  rowNumber: row.rowNumber,
                  action: 'skip',
                  status: 'warning',
                  primaryLabel: existing.associateName,
                  secondaryLabel: existing.id,
                  changedFields: [],
                  notes: ['Skipped (Create-Only mode)'],
                };
              }
              if (existing.billedInvoiceNo) {
                blocked = true;
                notes.push(`Already billed on ${existing.billedInvoiceNo}`);
              }
              if (existing.lockedByClientApproval && !isSuperAdmin) {
                blocked = true;
                notes.push('Locked by Client Approval (Super Admin only)');
              }
              if (isClaimPayrollLocked(existing)) {
                blocked = true;
                notes.push('With-Payroll claim inside locked payroll cycle');
              }
              return {
                rowNumber: row.rowNumber,
                action: 'update',
                status: blocked ? 'blocked' : notes.length > 0 ? 'warning' : 'valid',
                primaryLabel: existing.associateName,
                secondaryLabel: `${existing.id} • ${existing.category}`,
                changedFields: Object.keys(v).filter((k) => k !== 'ClaimId'),
                notes,
              };
            }

            if (mode === 'update') {
              return {
                rowNumber: row.rowNumber,
                action: 'skip',
                status: 'warning',
                primaryLabel: v.EmpCode || `Row ${row.rowNumber}`,
                secondaryLabel: claimId || 'No ClaimId',
                changedFields: [],
                notes: ['Skipped (Update-Only mode; ClaimId not found)'],
              };
            }

            if (!asc) {
              blocked = true;
              notes.push(`Associate "${v.EmpCode || ''}" not found`);
            }
            const amt = parseNumCell(v.Amount);
            if (!v.Amount || amt === undefined || amt <= 0) {
              blocked = true;
              notes.push('Valid Amount > 0 required');
            }
            if (!v.ReceiptRef) {
              blocked = true;
              notes.push('ReceiptRef required');
            }
            if (!v.Category) {
              blocked = true;
              notes.push('Category required');
            }

            return {
              rowNumber: row.rowNumber,
              action: 'create',
              status: blocked ? 'blocked' : notes.length > 0 ? 'warning' : 'valid',
              primaryLabel: asc?.fullName || v.EmpCode || `Row ${row.rowNumber}`,
              secondaryLabel: `${v.Category || '—'} • ${v.ReceiptRef || '—'}`,
              changedFields: Object.keys(v),
              notes,
            };
          }}
          onCommit={(rows, mode) => {
            let created = 0;
            let updated = 0;
            const nextClaims = [...claims];

            rows.forEach((row, idx) => {
              const v = row.values;
              const existingIdx = v.ClaimId ? nextClaims.findIndex((c) => c.id === v.ClaimId) : -1;
              if (existingIdx >= 0 && mode !== 'create') {
                const cur = nextClaims[existingIdx];
                if (
                  cur.billedInvoiceNo ||
                  (cur.lockedByClientApproval && !isSuperAdmin) ||
                  isClaimPayrollLocked(cur)
                ) {
                  return;
                }
                const amt = parseNumCell(v.Amount);
                const gst = parseNumCell(v.GSTAmount);
                const billable = parseBoolCell(v.BillableToClient);
                const bDate = parseDateCell(v.BillDate);
                nextClaims[existingIdx] = {
                  ...cur,
                  ...(v.Category ? { category: v.Category as ReimbursementClaim['category'] } : {}),
                  ...(v.CustomCategory !== undefined ? { customCategory: v.CustomCategory } : {}),
                  ...(bDate ? { billDate: bDate } : {}),
                  ...(amt !== undefined ? { amount: Math.max(0, amt) } : {}),
                  ...(gst !== undefined ? { gstAmount: Math.max(0, gst) } : {}),
                  ...(billable !== undefined ? { billableToClient: billable } : {}),
                  ...(v.PayoutMode ? { payoutMode: v.PayoutMode as ReimbursementClaim['payoutMode'] } : {}),
                  ...(v.Status ? { status: v.Status as ReimbursementClaim['status'] } : {}),
                  ...(v.ReceiptRef ? { receiptRef: v.ReceiptRef.toUpperCase() } : {}),
                  ...(v.Notes !== undefined ? { notes: v.Notes } : {}),
                };
                updated += 1;
              } else if (existingIdx < 0 && mode !== 'update') {
                const empRef = (v.EmpCode ?? '').toLowerCase();
                const asc = associates.find(
                  (a) =>
                    (a.empCode && a.empCode.toLowerCase() === empRef) ||
                    a.fullName.toLowerCase() === empRef
                );
                const amt = parseNumCell(v.Amount) ?? 0;
                if (!asc || amt <= 0) return;
                const gst = parseNumCell(v.GSTAmount) ?? 0;
                nextClaims.unshift({
                  id: `rmb-b-${Date.now()}-${idx}`,
                  associateId: asc.id,
                  associateName: asc.fullName,
                  clientId: asc.clientId,
                  clientName: asc.clientName,
                  category: (v.Category as ReimbursementClaim['category']) || 'Field Conveyance',
                  customCategory: v.CustomCategory,
                  billDate: parseDateCell(v.BillDate) || getTodayIso(),
                  amount: Math.max(0, amt),
                  gstAmount: Math.max(0, gst),
                  billableToClient: parseBoolCell(v.BillableToClient) ?? true,
                  payoutMode: (v.PayoutMode as ReimbursementClaim['payoutMode']) || 'With Payroll',
                  status: (v.Status as ReimbursementClaim['status']) || 'Pending',
                  receiptRef: (v.ReceiptRef || `BULK-${idx + 1}`).toUpperCase(),
                  notes: v.Notes ?? '',
                });
                created += 1;
              }
            });

            setClaims(nextClaims);
            setSmartBulkOpen(false);
            toast('Bulk Claims Applied', `${created} created • ${updated} updated.`);
          }}
          onClose={() => setSmartBulkOpen(false)}
        />
      )}

      {capsModalOpen && <ClientCapsModal dark={dark} onClose={() => setCapsModalOpen(false)} />}
      {reimbSheetOpen && (() => {
        const targetCli =
          (clientFilter !== 'ALL' ? clients.find((c) => c.id === clientFilter) : undefined) ??
          (visibleClaims[0] ? resolveClaimClient(visibleClaims[0]) : undefined) ??
          clients[0];
        if (!targetCli) return null;
        const scopedRows = clientFilter !== 'ALL'
          ? visibleClaims
          : visibleClaims.filter((c) =>
              c.clientId ? c.clientId === targetCli.id : c.clientName === targetCli.name
            );
        const office = getClientBillingOffice(targetCli.id);
        const billMeta = resolveClientBillingMeta(targetCli, office);
        const sheet = buildReimbursementNetPaySheet({
          invoiceId: 'preview-rmb',
          invoiceNo: `PREVIEW-${activeCycle.replace(/\s+/g, '')}`,
          client: targetCli,
          cycle: activeCycle,
          claims: scopedRows.length > 0 ? scopedRows : visibleClaims,
          associates,
          gstType: billMeta.gstType,
          gstRate: billMeta.gstRate,
          generatedBy: activeUser.fullName,
          agency: office,
        });
        return (
          <NetPaySheetReviewModal
            sheet={sheet}
            agencyProfile={getClientBillingOffice(targetCli.id)}
            viewerMode="agency"
            isSuperAdmin={isSuperAdmin}
            canViewMargins={effectivePermissions.viewCommercialMargins}
            dark={dark}
            onClose={() => setReimbSheetOpen(false)}
          />
        );
      })()}

      {selInvModalOpen && (
        <SelectedStreamInvoiceModal
          dark={dark}
          stream="Reimbursement"
          selectedClaims={claims.filter((c) => selClaimIds.includes(c.id))}
          onClose={() => setSelInvModalOpen(false)}
          onSuccess={() => {
            setSelInvModalOpen(false);
            setSelClaimIds([]);
          }}
        />
      )}
    </>
  );
};