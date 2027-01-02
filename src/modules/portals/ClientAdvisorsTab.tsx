import React, { useMemo, useState } from 'react';
import { Award, CheckCircle2, Download, FileText, MessageSquareWarning, Search, ShieldCheck } from 'lucide-react';
import type { ClientAccount } from '../../types/hrms.types';
import { canApproveEntity } from '../../config/rbac.config';
import { computeConsultantPayout } from '../../engine/internalAndConsultant.engine';
import { csvEsc, downloadFile, inr } from '../../engine/formatters';
import { getTodayIso } from '../../config/statutory.config';
import { useConsultants } from '../../services/consultants.store';
import { useProfileChangeRequests } from '../../services/approvals.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { StatusPill } from '../../components/ui/StatusPill';
export interface ClientAdvisorsTabProps {
  dark: boolean;
  activeClient: ClientAccount;
  logClientAction: (action: string) => void;
}
export const ClientAdvisorsTab: React.FC<ClientAdvisorsTabProps> = ({
  dark,
  activeClient,
  logClientAction,
}) => {
  const { activeCycle, activeUser, toast } = useWorkspace();
  const { advisors, invoices, reimbursements, updateBundle } = useConsultants();
  const { requests: profileReqs, decideRequests } = useProfileChangeRequests();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const [invSearch, setInvSearch] = useState('');
  const [invStatusFilter, setInvStatusFilter] = useState<string>('ALL');
  const [selInvIds, setSelInvIds] = useState<string[]>([]);
  const [selReimbIds, setSelReimbIds] = useState<string[]>([]);
  const [revisionTargetId, setRevisionTargetId] = useState<string | null>(null);
  const [revisionNote, setRevisionNote] = useState('');
  const canClientApproveAdvisor = canApproveEntity(activeUser, 'advisor', 'client');
  const clientAdvisors = useMemo(
    () =>
      advisors.filter(
        (a) =>
          a.clientId === activeClient.id ||
          (a.clientName ?? '').trim().toLowerCase() === activeClient.name.trim().toLowerCase()
      ),
    [advisors, activeClient]
  );
  const clientAdvisorIds = useMemo(
    () => new Set(clientAdvisors.map((a) => a.id)),
    [clientAdvisors]
  );
  const clientInvoices = useMemo(
    () => invoices.filter((inv) => clientAdvisorIds.has(inv.advisorId)),
    [invoices, clientAdvisorIds]
  );
  const filteredClientInvoices = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return clientInvoices.filter((inv) => {
      if (invStatusFilter !== 'ALL' && inv.status !== invStatusFilter) return false;
      if (!q) return true;
      return `${inv.invoiceNo} ${inv.advisorName} ${inv.cycle} ${inv.deliverableSummary}`.toLowerCase().includes(q);
    });
  }, [clientInvoices, invSearch, invStatusFilter]);
  const pendingInvoices = useMemo(
    () => clientInvoices.filter((inv) => inv.status === 'Submitted'),
    [clientInvoices]
  );
  const clientAdvisorProfileReqs = useMemo(
    () =>
      profileReqs.filter(
        (r) =>
          r.entityType === 'advisor' &&
          r.status === 'Pending' &&
          (r.clientId === activeClient.id || clientAdvisorIds.has(r.entityId))
      ),
    [profileReqs, activeClient.id, clientAdvisorIds]
  );
  const decideInvoices = (
    ids: string[],
    nextStatus: 'Approved' | 'Rejected' | 'Revision Requested',
    remarks?: string
  ): void => {
    if (!canClientApproveAdvisor || ids.length === 0) return;
    const idSet = new Set(ids);
    const approverName = activeClient.contactName || activeClient.name;
    const stampIso = new Date().toISOString();
    updateBundle((prev) => ({
      ...prev,
      invoices: prev.invoices.map((inv) => {
        if (!idSet.has(inv.id) || inv.status !== 'Submitted') return inv;
        if (nextStatus === 'Approved') {
          const certRef = `APX-ADV-CERT-${inv.invoiceNo.replace(/[^A-Z0-9]/gi, '').slice(-8)}-${stampIso.slice(0, 10).replace(/-/g, '')}`;
          return {
            ...inv,
            status: 'Approved',
            deliverableSignedOff: true,
            clientApprovedBy: approverName,
            clientApprovedAt: stampIso,
            approvalCertRef: certRef,
          };
        }
        return {
          ...inv,
          status: nextStatus,
          revisionRemarks: remarks?.trim() || inv.revisionRemarks,
        };
      }),
    }));
    setSelInvIds((prev) => prev.filter((id) => !idSet.has(id)));
    setRevisionTargetId(null);
    setRevisionNote('');
    logClientAction(`${nextStatus} ${ids.length} mapped advisor invoice(s)`);
    toast(
      ids.length === 1 ? `Advisor Invoice ${nextStatus}` : `Bulk ${nextStatus} (${ids.length})`,
      nextStatus === 'Approved'
        ? `Deliverable signed off & Approval Certificate stamped by ${approverName}.`
        : `Updated by ${approverName}.`
    );
  };
  const clientReimbursements = useMemo(
    () =>
      reimbursements.filter(
        (r) => r.clientId === activeClient.id || clientAdvisorIds.has(r.advisorId)
      ),
    [reimbursements, activeClient.id, clientAdvisorIds]
  );
  const pendingReimbursements = useMemo(
    () => clientReimbursements.filter((r) => r.status === 'Submitted'),
    [clientReimbursements]
  );
  const decideReimbursements = (ids: string[], nextStatus: 'Approved' | 'Rejected'): void => {
    if (!canClientApproveAdvisor || ids.length === 0) return;
    const idSet = new Set(ids);
    updateBundle((prev) => ({
      ...prev,
      reimbursements: (prev.reimbursements ?? []).map((r) =>
        idSet.has(r.id) && r.status === 'Submitted'
          ? { ...r, status: nextStatus, approvedBy: `${activeClient.contactName || activeClient.name} (Client)` }
          : r
      ),
    }));
    setSelReimbIds((prev) => prev.filter((id) => !idSet.has(id)));
    logClientAction(`${nextStatus} ${ids.length} mapped advisor reimbursement(s)`);
    toast(
      ids.length === 1 ? `Reimbursement ${nextStatus}` : `Bulk ${nextStatus} (${ids.length})`,
      `Stamped by ${activeClient.contactName || activeClient.name}.`
    );
  };
  return (
    <div className="space-y-4">
      {/* Mapped Advisors Roster */}
      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
          <div className="text-xs font-extrabold text-cyan-400 flex items-center gap-1.5">
            <Award className="w-4 h-4" /> Deployed Advisors &amp; Consultants ({clientAdvisors.length})
          </div>
          <span className={`text-[10px] ${muted}`}>
            Independent specialists mapped to {activeClient.name} (Retainer &amp; Deliverable Sign-Off)
          </span>
        </div>
        {clientAdvisors.length === 0 ? (
          <div className={`p-8 text-center text-xs ${muted}`}>
            No advisors or independent consultants are currently mapped to <strong>{activeClient.name}</strong>.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="px-4 py-2.5">Advisor &amp; ID</th>
                  <th className="px-3 py-2.5">Scope &amp; State</th>
                  <th className="px-3 py-2.5">Compliance &amp; TDS</th>
                  <th className="px-3 py-2.5 text-right">Retainer &amp; YTD Burn</th>
                  <th className="px-3 py-2.5">Contract End</th>
                  <th className="px-4 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {clientAdvisors.map((a) => {
                  const p = computeConsultantPayout(a, activeCycle, undefined, { client: activeClient });
                  const ytdBilled = clientInvoices
                    .filter((inv) => inv.advisorId === a.id && (inv.status === 'Approved' || inv.status === 'Paid'))
                    .reduce((sum, inv) => sum + inv.retainerFee, 0);
                  const annualCap = Math.max(1, p.retainerFee * 12);
                  const burnPct = Math.min(100, Math.round((ytdBilled / annualCap) * 100));
                  const tdsRate = a.tds194jRate ?? 10;
                  const tdsSection = tdsRate <= 2 ? '194J(a) 2%' : `194J(b) ${tdsRate}%`;
                  const daysLeft = a.contractEndDate
                    ? Math.floor((new Date(`${a.contractEndDate}T00:00:00`).getTime() - Date.now()) / 86_400_000)
                    : null;
                  return (
                    <tr key={a.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-bold">{a.fullName}</div>
                        <div className={`font-mono text-[10px] ${muted}`}>{p.empCode}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-cyan-400">{a.role}</div>
                        <div className={`text-[10px] ${muted}`}>{a.state}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
                          <span className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 ${a.panNumber ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>
                            <ShieldCheck className="w-2.5 h-2.5" /> {a.panNumber ? 'PAN OK' : 'No PAN'}
                          </span>
                          <span className="rounded bg-indigo-500/15 text-indigo-300 px-1.5 py-0.5 font-mono">
                            {tdsSection}
                          </span>
                          <span className={`rounded px-1.5 py-0.5 ${a.consultantGstRegistered ? 'bg-cyan-500/15 text-cyan-300' : 'bg-slate-500/15 text-slate-400'}`}>
                            {a.consultantGstRegistered ? 'GST Reg' : 'Unreg GST'}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        <div className="font-bold">{inr(p.retainerFee)}/mo</div>
                        <div className={`text-[10px] ${muted}`}>YTD: {inr(ytdBilled)} ({burnPct}%)</div>
                        <div className="mt-1 h-1.5 w-24 ml-auto rounded-full bg-slate-700/40 overflow-hidden">
                          <div className="h-full bg-indigo-500" style={{ width: `${burnPct}%` }} />
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        <div>{a.contractEndDate}</div>
                        {daysLeft !== null && daysLeft <= 30 && daysLeft >= 0 && (
                          <span className="rounded bg-amber-500/20 text-amber-300 px-1.5 py-0.5 text-[9px] font-sans font-bold">
                            Expires in {daysLeft}d
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right"><StatusPill status={a.status} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {/* Bulk & Selective Advisor Retainer / Deliverable Invoice Approvals */}
      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
          <div className="text-xs font-extrabold text-indigo-400 flex items-center gap-1.5">
            <FileText className="w-4 h-4" /> Advisor Deliverable &amp; Retainer Approvals ({pendingInvoices.length} Pending / {clientInvoices.length} Total)
          </div>
          {pendingInvoices.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={
                    pendingInvoices.length > 0 &&
                    pendingInvoices.every((inv) => selInvIds.includes(inv.id))
                  }
                  onChange={(e) =>
                    setSelInvIds(e.target.checked ? pendingInvoices.map((inv) => inv.id) : [])
                  }
                />
                <span>Select All Pending ({pendingInvoices.length})</span>
              </label>
              <button
                type="button"
                disabled={!canClientApproveAdvisor || selInvIds.length === 0}
                onClick={() => decideInvoices(selInvIds, 'Approved')}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                <CheckCircle2 className="w-3 h-3" /> Bulk Approve ({selInvIds.length})
              </button>
              <button
                type="button"
                disabled={!canClientApproveAdvisor || selInvIds.length === 0}
                onClick={() => decideInvoices(selInvIds, 'Rejected')}
                className="rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                Bulk Reject ({selInvIds.length})
              </button>
            </div>
          )}
        </div>
        <div className={`px-4 py-2 border-b flex flex-wrap items-center gap-2 text-xs ${bdr}`}>
          <div className="relative flex-1 min-w-[180px]">
            <Search className={`w-3.5 h-3.5 absolute left-2.5 top-2 ${muted}`} />
            <input
              value={invSearch}
              onChange={(e) => setInvSearch(e.target.value)}
              placeholder="Search invoice no, advisor, deliverables..."
              className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs outline-none ${inp}`}
            />
          </div>
          <select
            value={invStatusFilter}
            onChange={(e) => setInvStatusFilter(e.target.value)}
            className={`rounded-xl border px-2.5 py-1.5 text-xs ${inp}`}
          >
            <option value="ALL">All Statuses</option>
            <option value="Submitted">Submitted</option>
            <option value="Approved">Approved</option>
            <option value="Revision Requested">Revision Requested</option>
            <option value="Paid">Paid</option>
            <option value="Rejected">Rejected</option>
          </select>
          <button
            type="button"
            disabled={filteredClientInvoices.length === 0}
            onClick={() => {
              const hdr = 'InvoiceNo,AdvisorName,Cycle,RetainerFee,GstAmount,GrossValue,Tds194j,Status,ApprovalCertRef';
              const rows = filteredClientInvoices.map((inv) =>
                [csvEsc(inv.invoiceNo), csvEsc(inv.advisorName), csvEsc(inv.cycle), inv.retainerFee, inv.gstAmount, inv.grossInvoiceValue, inv.tdsAmount, csvEsc(inv.status), csvEsc(inv.approvalCertRef || '')].join(',')
              );
              downloadFile(`Client_Advisor_Approvals_${activeClient.clientCode || activeClient.id}_${getTodayIso()}.csv`, [hdr, ...rows].join('\r\n'), 'text/csv');
              toast('Advisor Approvals Exported', `Exported ${filteredClientInvoices.length} invoice(s) to CSV.`);
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold cursor-pointer disabled:opacity-40 ${bdr}`}
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" /> Export (.csv)
          </button>
        </div>
        {revisionTargetId && (
          <div className={`px-4 py-2.5 border-b bg-amber-500/10 flex flex-wrap items-center gap-2 text-xs ${bdr}`}>
            <span className="font-bold text-amber-300">Request Deliverable / Fee Revision:</span>
            <input
              value={revisionNote}
              onChange={(e) => setRevisionNote(e.target.value)}
              placeholder="Enter line-item query or revision note for advisor..."
              className="flex-1 min-w-[220px] rounded-lg border border-amber-500/40 bg-slate-900/60 px-2.5 py-1 text-xs outline-none"
            />
            <button
              type="button"
              disabled={!revisionNote.trim()}
              onClick={() => decideInvoices([revisionTargetId], 'Revision Requested', revisionNote)}
              className="rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 px-3 py-1 text-[11px] font-bold text-white cursor-pointer"
            >
              Send Query
            </button>
            <button
              type="button"
              onClick={() => setRevisionTargetId(null)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
            >
              Cancel
            </button>
          </div>
        )}
        {clientInvoices.length === 0 ? (
          <div className={`p-6 text-center text-xs ${muted}`}>
            No advisor deliverable invoices submitted for {activeClient.name} yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="pl-4 pr-2 py-2.5 w-8">Sel</th>
                  <th className="px-3 py-2.5">Invoice &amp; Advisor</th>
                  <th className="px-3 py-2.5">Cycle &amp; Deliverables</th>
                  <th className="px-3 py-2.5 text-right">Invoice Value</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {filteredClientInvoices.map((inv) => {
                  const isSubmitted = inv.status === 'Submitted';
                  return (
                    <tr key={inv.id} className={selInvIds.includes(inv.id) ? 'bg-indigo-500/5' : ''}>
                      <td className="pl-4 pr-2 py-2.5">
                        <input
                          type="checkbox"
                          disabled={!isSubmitted}
                          checked={selInvIds.includes(inv.id)}
                          onChange={(e) =>
                            setSelInvIds((prev) =>
                              e.target.checked ? [...prev, inv.id] : prev.filter((id) => id !== inv.id)
                            )
                          }
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono font-bold">{inv.invoiceNo}</div>
                        <div className={`text-[10px] ${muted}`}>{inv.advisorName}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold">{inv.cycle}</div>
                        <div className={`text-[10px] ${muted}`}>{inv.deliverableSummary}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-indigo-400">
                        {inr(inv.grossInvoiceValue)}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusPill status={inv.status} />
                        {inv.approvalCertRef && (
                          <div className="font-mono text-[9px] text-emerald-400 mt-0.5" title={`Approved by ${inv.clientApprovedBy || 'Client SPOC'}`}>
                            Cert: {inv.approvalCertRef}
                          </div>
                        )}
                        {inv.revisionRemarks && (
                          <div className="text-[10px] text-amber-300 mt-0.5">
                            Query: {inv.revisionRemarks}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                        {isSubmitted && (
                          <>
                            <button
                              type="button"
                              disabled={!canClientApproveAdvisor}
                              onClick={() => decideInvoices([inv.id], 'Approved')}
                              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Sign Off &amp; Approve
                            </button>
                            <button
                              type="button"
                              disabled={!canClientApproveAdvisor}
                              onClick={() => {
                                setRevisionTargetId(revisionTargetId === inv.id ? null : inv.id);
                                setRevisionNote('');
                              }}
                              className="inline-flex items-center gap-0.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              <MessageSquareWarning className="w-3 h-3" /> Query
                            </button>
                            <button
                              type="button"
                              disabled={!canClientApproveAdvisor}
                              onClick={() => decideInvoices([inv.id], 'Rejected')}
                              className="rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {/* Advisor Reimbursement Approvals */}
      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
          <div className="text-xs font-extrabold text-amber-400">
            Advisor Reimbursement Approvals ({pendingReimbursements.length} Pending / {clientReimbursements.length} Total)
          </div>
          {canClientApproveAdvisor && pendingReimbursements.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={selReimbIds.length === 0}
                onClick={() => decideReimbursements(selReimbIds, 'Approved')}
                className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
              >
                Bulk Approve ({selReimbIds.length})
              </button>
              <button
                type="button"
                disabled={selReimbIds.length === 0}
                onClick={() => decideReimbursements(selReimbIds, 'Rejected')}
                className="rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
              >
                Bulk Reject ({selReimbIds.length})
              </button>
            </div>
          )}
        </div>
        {clientReimbursements.length === 0 ? (
          <div className={`p-6 text-center text-xs ${muted}`}>
            No advisor reimbursement claims submitted for <strong>{activeClient.name}</strong> yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="pl-4 pr-2 py-2.5 w-8">Sel</th>
                  <th className="px-3 py-2.5">Advisor &amp; Date</th>
                  <th className="px-3 py-2.5">Category &amp; Details</th>
                  <th className="px-3 py-2.5 text-right">Claim Amt</th>
                  <th className="px-3 py-2.5 text-right">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {clientReimbursements.map((r) => (
                  <tr key={r.id}>
                    <td className="pl-4 pr-2 py-2.5">
                      {r.status === 'Submitted' && canClientApproveAdvisor && (
                        <input
                          type="checkbox"
                          checked={selReimbIds.includes(r.id)}
                          onChange={(e) =>
                            setSelReimbIds((prev) =>
                              e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id)
                            )
                          }
                        />
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-bold">{r.advisorName}</div>
                      <div className={`text-[10px] font-mono ${muted}`}>{r.expenseDate} • {r.cycle}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-cyan-400">{r.category}</div>
                      <div className={`text-[10px] ${muted}`}>{r.description}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-400">{inr(r.amount)}</td>
                    <td className="px-3 py-2.5 text-right"><StatusPill status={r.status} /></td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                      {r.status === 'Submitted' && canClientApproveAdvisor && (
                        <>
                          <button
                            type="button"
                            onClick={() => decideReimbursements([r.id], 'Approved')}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => decideReimbursements([r.id], 'Rejected')}
                            className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {/* Client-Mapped Advisor Profile Update Requests */}
      {clientAdvisorProfileReqs.length > 0 && (
        <div className={`rounded-2xl border p-4 space-y-2.5 ${card}`}>
          <div className="text-xs font-extrabold text-amber-400">
            Advisor Profile / Bank Change Requests ({clientAdvisorProfileReqs.length} Pending)
          </div>
          {clientAdvisorProfileReqs.map((req) => (
            <div key={req.id} className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${bdr}`}>
              <div>
                <strong>{req.entityName}</strong> ({req.empCode}) • {req.field}:{' '}
                <span className="font-mono text-cyan-300">{req.newValue}</span>
                <div className={`text-[10px] ${muted}`}>{req.reason}</div>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    decideRequests([req.id], 'Approved', `${activeClient.contactName || activeClient.name} (Client)`);
                    updateBundle((prev) => ({
                      ...prev,
                      advisors: prev.advisors.map((a) => {
                        if (a.id !== req.entityId) return a;
                        if (req.field === 'fullName') return { ...a, fullName: req.newValue };
                        if (req.field === 'mobileNumber') return { ...a, mobileNumber: req.newValue };
                        if (req.field === 'residentialAddress') return { ...a, residentialAddress: req.newValue };
                        if (req.field === 'bankAccount') {
                          return {
                            ...a,
                            bankAccountNumber: req.newValue,
                            bankAccountLast4: req.newValue.slice(-4),
                            ifscCode: req.newIfsc || a.ifscCode,
                          };
                        }
                        return a;
                      }),
                    }));
                    logClientAction(`Approved advisor profile update (${req.field}) for ${req.entityName}`);
                    toast('Advisor Update Approved', `${req.entityName}'s ${req.field} updated.`);
                  }}
                  className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => {
                    decideRequests([req.id], 'Rejected', `${activeClient.contactName || activeClient.name} (Client)`);
                    logClientAction(`Rejected advisor profile update (${req.field}) for ${req.entityName}`);
                    toast('Advisor Update Rejected', `Declined ${req.entityName}'s request.`, 'warning');
                  }}
                  className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};