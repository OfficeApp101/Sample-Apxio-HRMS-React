import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Lock, Receipt, Unlock, XCircle } from 'lucide-react';
import type { ClientAccount } from '../../types/hrms.types';
import { inr } from '../../engine/formatters';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { matchesClientScope } from '../../store/workspaceHelpers';
import { StatusPill } from '../../components/ui/StatusPill';
import { listAllClaimReceiptMeta, openClaimReceiptPreview } from '../../services/documentVault';
import { isClientCycleLocked } from '../../services/auxiliaryStore';

export const ClientReimbApprovalPanel: React.FC<{
  dark: boolean;
  client: ClientAccount;
}> = ({ dark, client }) => {
  const { activeCycle, isCycleLocked, claims, setClaims, activeUser, logAudit, toast } = useWorkspace();
  const { card, bdr, muted } = getThemeClasses(dark);

  const isSuperAdmin = activeUser.role === 'Super Admin';
  const payrollLocked = isCycleLocked || isClientCycleLocked(activeCycle, client.id);
  const [receipts, setReceipts] = useState<Record<string, { fileName: string }>>({});

  useEffect(() => {
    void listAllClaimReceiptMeta().then(setReceipts);
  }, [claims.length]);

  const billableClaims = useMemo(
    () =>
      claims
        .filter((c) => matchesClientScope(c, client) && c.billableToClient)
        .sort((a, b) =>
          a.status === 'Pending' && b.status !== 'Pending'
            ? -1
            : b.billDate.localeCompare(a.billDate)
        ),
    [claims, client]
  );

  const pendingCount = billableClaims.filter((c) => c.status === 'Pending').length;

  const approveClaim = (id: string, name: string, total: number, payoutMode: string): void => {
    if (payrollLocked && payoutMode === 'With Payroll' && !isSuperAdmin) {
      toast(
        'Payroll Locked — Super Admin Only',
        `${activeCycle} payroll is locked. Only Super Admin can approve 'With Payroll' claims during a locked cycle.`,
        'warning'
      );
      return;
    }
    setClaims((prev) =>
      prev.map((c) =>
        c.id === id
          ? { ...c, status: 'Approved', lockedByClientApproval: true }
          : c
      )
    );
    logAudit(
      `${client.contactName || client.name} (Client)`,
      `Approved billable claim ${inr(total)} for ${name} — Locked (Super Admin override only)`
    );
    toast(
      'Claim Approved & Locked',
      `${name}: ${inr(total)} queued for payout & locked (Super Admin override only).`
    );
  };

  const rejectClaim = (id: string, name: string, payoutMode: string): void => {
    if (payrollLocked && payoutMode === 'With Payroll' && !isSuperAdmin) {
      toast(
        'Payroll Locked — Super Admin Only',
        `${activeCycle} payroll is locked. Only Super Admin can modify 'With Payroll' claims during a locked cycle.`,
        'warning'
      );
      return;
    }
    setClaims((prev) =>
      prev.map((c) =>
        c.id === id
          ? { ...c, status: 'Rejected', lockedByClientApproval: false }
          : c
      )
    );
    logAudit(
      `${client.contactName || client.name} (Client)`,
      `Rejected billable claim for ${name}`
    );
    toast('Claim Rejected', `${name} notified in Associate ESS.`, 'warning');
  };

  const clientReviseOnce = (id: string, name: string): void => {
    setClaims((prev) =>
      prev.map((c) =>
        c.id === id
          ? {
              ...c,
              status: 'Pending',
              lockedByClientApproval: false,
              revisionCount: (c.revisionCount ?? 0) + 1,
            }
          : c
      )
    );
    logAudit(
      `${client.contactName || client.name} (Client)`,
      `Used 1-time correction to reopen claim decision for ${name}`
    );
    toast(
      'Reopened for 1-Time Correction',
      `${name}'s claim reopened. After re-submitting, only Super Admin can edit.`,
      'warning'
    );
  };

  const superAdminUnlock = (id: string, name: string): void => {
    if (!isSuperAdmin) return;
    setClaims((prev) =>
      prev.map((c) =>
        c.id === id
          ? { ...c, status: 'Pending', lockedByClientApproval: false }
          : c
      )
    );
    logAudit(activeUser.fullName, `Super Admin unlocked approved claim for ${name}`);
    toast('Super Admin Override', `Unlocked ${name}'s claim back to Pending.`, 'warning');
  };

  return (
    <div className={`rounded-2xl border overflow-hidden ${card}`}>
      <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
        <div className="text-xs font-extrabold text-cyan-400 flex items-center gap-1.5">
          <Receipt className="w-4 h-4" />
          Client-Billable Expense Claims ({pendingCount} Pending Approval)
        </div>
        <span className={`text-[10px] ${muted}`}>
          Once approved, claims lock (Super Admin edit only)
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className={`border-b ${bdr} ${muted}`}>
            <tr>
              <th className="px-4 py-2.5">Associate</th>
              <th className="px-3 py-2.5">Category &amp; Receipt</th>
              <th className="px-3 py-2.5">Bill Date</th>
              <th className="px-3 py-2.5 text-right">Total (Incl. GST)</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-4 py-2.5 text-right">Client Decision</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/40">
            {billableClaims.length === 0 ? (
              <tr>
                <td colSpan={6} className={`px-4 py-8 text-center ${muted}`}>
                  No client-billable expense claims submitted for {client.name} yet.
                </td>
              </tr>
            ) : (
              billableClaims.map((c) => {
                const total = c.amount + c.gstAmount;
                const catDisplay =
                  c.category === 'Other' && c.customCategory
                    ? `Other — ${c.customCategory}`
                    : c.category;
                return (
                  <tr key={c.id} className="hover:bg-indigo-500/5">
                    <td className="px-4 py-3 font-bold">{c.associateName}</td>
                    <td className="px-3 py-3">
                      <div className="font-semibold">{catDisplay}</div>
                      <div className={`font-mono text-[10px] flex flex-wrap items-center gap-2 ${muted}`}>
                        <span>
                          {c.receiptRef} {c.notes ? `• ${c.notes}` : ''}
                        </span>
                        {receipts[c.id] && (
                          <button
                            type="button"
                            onClick={() => void openClaimReceiptPreview(c.id)}
                            className="font-sans text-[10px] font-bold text-cyan-400 hover:underline cursor-pointer"
                            title={receipts[c.id].fileName}
                          >
                            View Receipt
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-mono">{c.billDate}</td>
                    <td className="px-3 py-3 text-right font-mono font-bold text-indigo-400">
                      {inr(total)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="inline-flex items-center gap-1">
                        <StatusPill status={c.status} />
                        {c.lockedByClientApproval && (
                          <span title="Locked after Client approval">
                            <Lock className="w-3 h-3 text-emerald-400" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {c.status === 'Pending' ? (
                        <div className="inline-flex items-center gap-1.5">
                          {payrollLocked && c.payoutMode === 'With Payroll' && !isSuperAdmin ? (
                            <span className="text-[10px] font-bold text-rose-300">
                              🔒 Payroll Locked
                            </span>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => approveClaim(c.id, c.associateName, total, c.payoutMode)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => rejectClaim(c.id, c.associateName, c.payoutMode)}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[10px] font-bold text-rose-400 cursor-pointer"
                              >
                                <XCircle className="w-3 h-3" /> Reject
                              </button>
                            </>
                          )}
                        </div>
                      ) : isSuperAdmin && (c.status === 'Approved' || c.status === 'Rejected') ? (
                        <button
                          type="button"
                          onClick={() => superAdminUnlock(c.id, c.associateName)}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                        >
                          <Unlock className="w-3 h-3" /> Admin Unlock
                        </button>
                      ) : (c.status === 'Approved' || c.status === 'Rejected') &&
                        !c.billedInvoiceNo &&
                        (c.revisionCount ?? 0) < 1 &&
                        !(payrollLocked && c.payoutMode === 'With Payroll') ? (
                        <button
                          type="button"
                          onClick={() => clientReviseOnce(c.id, c.associateName)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                          title="Genuine mistake? Revise once before Super Admin lock"
                        >
                          <Unlock className="w-3 h-3" /> Revise Once (1 Left)
                        </button>
                      ) : (
                        <span className={`text-[10px] ${muted}`}>
                          {(c.revisionCount ?? 0) >= 1
                            ? '🔒 Locked (1/1 Used • Super Admin)'
                            : c.lockedByClientApproval
                            ? '🔒 Locked'
                            : c.status}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
