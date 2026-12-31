import React, { useMemo, useState } from 'react';
import { Award, CheckCircle2, FileText } from 'lucide-react';
import type { ClientAccount } from '../../types/hrms.types';
import { canApproveEntity } from '../../config/rbac.config';
import { computeConsultantPayout } from '../../engine/internalAndConsultant.engine';
import { inr } from '../../engine/formatters';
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
  const { card, bdr, muted } = getThemeClasses(dark);

  const [selInvIds, setSelInvIds] = useState<string[]>([]);
  const [selReimbIds, setSelReimbIds] = useState<string[]>([]);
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

  const decideInvoices = (ids: string[], nextStatus: 'Approved' | 'Rejected'): void => {
    if (!canClientApproveAdvisor || ids.length === 0) return;
    const idSet = new Set(ids);
    updateBundle((prev) => ({
      ...prev,
      invoices: prev.invoices.map((inv) =>
        idSet.has(inv.id) && inv.status === 'Submitted' ? { ...inv, status: nextStatus } : inv
      ),
    }));
    setSelInvIds((prev) => prev.filter((id) => !idSet.has(id)));
    logClientAction(`${nextStatus} ${ids.length} mapped advisor invoice(s)`);
    toast(
      ids.length === 1 ? `Advisor Invoice ${nextStatus}` : `Bulk ${nextStatus} (${ids.length})`,
      `Stamped by ${activeClient.contactName || activeClient.name}.`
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
                  <th className="px-3 py-2.5 text-right">Retainer / Client Billable</th>
                  <th className="px-3 py-2.5">Contract End</th>
                  <th className="px-4 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {clientAdvisors.map((a) => {
                  const p = computeConsultantPayout(a, activeCycle, undefined, { client: activeClient });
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
                      <td className="px-3 py-2.5 text-right font-mono font-bold">{inr(p.retainerFee)}</td>
                      <td className="px-3 py-2.5 font-mono">{a.contractEndDate}</td>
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
                {clientInvoices.map((inv) => {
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
                      <td className="px-3 py-2.5"><StatusPill status={inv.status} /></td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                        {isSubmitted && (
                          <>
                            <button
                              type="button"
                              disabled={!canClientApproveAdvisor}
                              onClick={() => decideInvoices([inv.id], 'Approved')}
                              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Approve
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
