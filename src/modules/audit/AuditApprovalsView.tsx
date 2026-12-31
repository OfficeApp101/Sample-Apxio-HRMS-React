import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Download,
  Filter,
  Lock,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { getTodayIso } from '../../config/statutory.config';
import { downloadFile, inr } from '../../engine/formatters';
import { useAttendanceRegularizations } from '../../services/attendance.store';
import { useLeaveRequests, useNameApprovals, useSalaryRevisionApprovals } from '../../services/approvals.store';
import { useLetterWorkflow } from '../../services/letterWorkflow.store';
import { useResignations } from '../../services/ops.store';
import { getAllUnifiedApprovals } from '../../services/unifiedApprovals.service';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { PageShell } from '../../components/shared/PageShell';
import { UnifiedApprovalsPanel } from '../../components/shared/UnifiedApprovalsPanel';
import type { NextBestActionItem } from '../../components/ui/NextBestActionBanner';

type AuditCategory =
  | 'Approvals'
  | 'Payroll & Locks'
  | 'Billing & Payments'
  | 'Onboarding & HR'
  | 'Overrides & Edits'
  | 'Deletions';

type AuditViewTab = 'pending' | 'approvals' | 'all';

interface UnifiedAuditRow {
  id: string;
  timestamp: string;
  cycleOrMonth: string;
  actor: string;
  category: AuditCategory;
  source:
    | 'Audit Trail'
    | 'Leave Approvals'
    | 'Regularizations'
    | 'Salary Revisions'
    | 'Resignations'
    | 'Offer Reviews'
    | 'Name Gate'
    | 'Payment Advices';
  outcome: 'Approved' | 'Rejected' | 'Override' | 'Logged';
  summary: string;
  detail?: string;
}

const classifyAuditText = (
  action: string
): { category: AuditCategory; outcome: UnifiedAuditRow['outcome'] } => {
  const low = action.toLowerCase();
  if (low.includes('delete') || low.includes('removed') || low.includes('withdrew')) {
    return { category: 'Deletions', outcome: 'Logged' };
  }
  if (
    low.includes('override') ||
    low.includes('unlock') ||
    low.includes('1-time') ||
    low.includes('revised') ||
    low.includes('reopened')
  ) {
    return { category: 'Overrides & Edits', outcome: 'Override' };
  }
  if (low.includes('reject') || low.includes('declined')) {
    return { category: 'Approvals', outcome: 'Rejected' };
  }
  if (low.includes('approv') || low.includes('cleared') || low.includes('signed') || low.includes('noc')) {
    return { category: 'Approvals', outcome: 'Approved' };
  }
  if (
    low.includes('invoice') ||
    low.includes('payment advice') ||
    low.includes('credit note') ||
    low.includes('debit note') ||
    low.includes('irn')
  ) {
    return { category: 'Billing & Payments', outcome: 'Logged' };
  }
  if (low.includes('lock') || low.includes('payroll') || low.includes('emi') || low.includes('arrears')) {
    return { category: 'Payroll & Locks', outcome: 'Logged' };
  }
  return { category: 'Onboarding & HR', outcome: 'Logged' };
};

const isoToMonthLabel = (iso?: string, fallback = 'General'): string => {
  const m = /^(\d{4})-(\d{2})/.exec((iso ?? '').trim());
  if (!m) return fallback;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Number(m[2]) - 1;
  return idx >= 0 && idx < 12 ? `${months[idx]} ${m[1]}` : fallback;
};

export const AuditApprovalsView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const { auditLogs, claims, invoices, toast } = useWorkspace();
  const { requests: leaveRequests } = useLeaveRequests();
  const { regularizations } = useAttendanceRegularizations();
  const { revisions: salaryRevs } = useSalaryRevisionApprovals();
  const { resignations } = useResignations();
  const { records: letterRecords } = useLetterWorkflow();
  const { nameApprovals } = useNameApprovals();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [viewMode, setViewMode] = useState<AuditViewTab>('pending');
  const [catFilter, setCatFilter] = useState<'ALL' | AuditCategory>('ALL');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const pendingQueueCount = useMemo(() => {
    void leaveRequests;
    void regularizations;
    void salaryRevs;
    void resignations;
    return getAllUnifiedApprovals({
      claims,
      invoices,
      onlyPending: true,
      includeCoreAndAdvisors: true,
    }).length;
  }, [claims, invoices, leaveRequests, regularizations, salaryRevs, resignations]);

  const unifiedRows = useMemo<UnifiedAuditRow[]>(() => {
    const out: UnifiedAuditRow[] = [];

    auditLogs.forEach((a) => {
      const cls = classifyAuditText(a.action);
      out.push({
        id: `aud-${a.id}`,
        timestamp: a.timestamp,
        cycleOrMonth: a.cycle || isoToMonthLabel(a.timestamp),
        actor: a.actor,
        category: cls.category,
        source: 'Audit Trail',
        outcome: cls.outcome,
        summary: a.action,
      });
    });

    leaveRequests
      .filter((r) => r.status !== 'Pending')
      .forEach((r) => {
        const ts = r.reviewedOn || r.appliedOn;
        out.push({
          id: `lv-${r.id}`,
          timestamp: ts,
          cycleOrMonth: isoToMonthLabel(ts),
          actor: r.reviewedBy || `${r.clientName} (Client)`,
          category: 'Approvals',
          source: 'Leave Approvals',
          outcome: r.status === 'Approved' ? 'Approved' : 'Rejected',
          summary: `${r.status} ${r.leaveType} Leave (${r.days}d • ${r.fromDate} → ${r.toDate}) for ${r.associateName} (${r.empCode})`,
          detail: r.reviewRemark || r.reason,
        });
      });

    regularizations
      .filter((r) => r.status !== 'Pending')
      .forEach((r) => {
        const ts = r.reviewedOn || r.submittedOn;
        out.push({
          id: `reg-${r.id}`,
          timestamp: ts,
          cycleOrMonth: r.cycle || isoToMonthLabel(ts),
          actor: r.reviewedBy || `${r.clientName} (Client)`,
          category: 'Approvals',
          source: 'Regularizations',
          outcome: r.status === 'Approved' ? 'Approved' : 'Rejected',
          summary: `${r.status} Attendance Regularization (${r.dateIso} → ${r.requestedStatus}) for ${r.associateName} (${r.empCode})`,
          detail: r.reviewNote || r.reason,
        });
      });

    salaryRevs
      .filter((r) => r.status !== 'Pending Client Approval')
      .forEach((r) => {
        const ts = r.reviewedAt || r.requestedAt;
        out.push({
          id: `rev-${r.id}`,
          timestamp: ts,
          cycleOrMonth: isoToMonthLabel(ts, r.effectiveCycle),
          actor: r.reviewedBy || `${r.clientName} (Client)`,
          category: 'Approvals',
          source: 'Salary Revisions',
          outcome: r.status === 'Client Approved' ? 'Approved' : 'Rejected',
          summary: `${r.status} Salary Revision for ${r.associateName} (${r.empCode}) — Bill ${inr(r.oldBillRate)} → ${inr(r.newBillRate)}`,
          detail: r.clientRemarks || r.reason,
        });
      });

    resignations
      .filter((r) => r.status !== 'Pending Client Review')
      .forEach((r) => {
        const ts = r.clientClearance?.approvedOn || r.submittedOn;
        out.push({
          id: `res-${r.id}`,
          timestamp: ts,
          cycleOrMonth: isoToMonthLabel(ts),
          actor: r.clientClearance?.approvedBy || `${r.clientName} (Client)`,
          category: 'Approvals',
          source: 'Resignations',
          outcome: r.status === 'Client Rejected' ? 'Rejected' : 'Approved',
          summary: `${r.status} Exit for ${r.associateName} (${r.empCode}) • LWD ${r.clientClearance?.confirmedLwd || r.proposedLwd}`,
          detail: r.clientClearance?.managerRemarks || r.clientRejectionReason || r.revokeReason,
        });
      });

    letterRecords
      .filter((l) => l.status === 'Client Approved Offer' || l.status === 'Revision Requested')
      .forEach((l) => {
        const ts = l.clientApprovedOn || l.issuedOn || l.requestedOn || getTodayIso();
        out.push({
          id: `ltr-${l.id}`,
          timestamp: ts,
          cycleOrMonth: isoToMonthLabel(ts),
          actor: l.clientApprovedBy || `${l.clientName} (Client)`,
          category: 'Approvals',
          source: 'Offer Reviews',
          outcome: l.status === 'Client Approved Offer' ? 'Approved' : 'Rejected',
          summary: `${l.status}: ${l.letterTitle} for ${l.associateName}`,
          detail: l.clientReviewNote,
        });
      });

    Object.values(nameApprovals)
      .filter((n) => n.superAdminApproved)
      .forEach((n) => {
        const ts = n.approvedOn || getTodayIso();
        out.push({
          id: `nm-${n.associateId}`,
          timestamp: ts,
          cycleOrMonth: isoToMonthLabel(ts),
          actor: n.approvedBy || 'Super Admin',
          category: 'Overrides & Edits',
          source: 'Name Gate',
          outcome: 'Approved',
          summary: `Super Admin Name Exception Approved for ${n.firstName} ${n.middleName} ${n.lastName}`.trim(),
          detail: n.note,
        });
      });

    invoices.forEach((inv) => {
      inv.payments.forEach((p, idx) => {
        out.push({
          id: `pay-${inv.id}-${p.id}`,
          timestamp: p.editedAt || p.date,
          cycleOrMonth: isoToMonthLabel(p.date, inv.billingMonth),
          actor: `${inv.clientName} (Client AP)`,
          category: (p.revisionCount ?? 0) >= 1 ? 'Overrides & Edits' : 'Billing & Payments',
          source: 'Payment Advices',
          outcome: (p.revisionCount ?? 0) >= 1 ? 'Override' : 'Approved',
          summary: `Payment Advice #${idx + 1}${p.isPartial ? ' (Partial)' : ''} on ${inv.invoiceNo}: ${inr(p.amount + p.tdsDeducted)} • UTR ${p.utrRef}`,
          detail: p.remark,
        });
      });
    });

    return out.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [auditLogs, leaveRequests, regularizations, salaryRevs, resignations, letterRecords, nameApprovals, invoices]);

  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    unifiedRows.forEach((r) => {
      if (r.cycleOrMonth) set.add(r.cycleOrMonth);
    });
    return Array.from(set);
  }, [unifiedRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unifiedRows.filter((r) => {
      if (viewMode === 'approvals' && r.outcome !== 'Approved' && r.outcome !== 'Rejected' && r.outcome !== 'Override') {
        return false;
      }
      if (catFilter !== 'ALL' && r.category !== catFilter) return false;
      if (monthFilter !== 'ALL' && r.cycleOrMonth !== monthFilter) return false;
      if (
        q &&
        !`${r.actor} ${r.summary} ${r.detail ?? ''} ${r.source} ${r.cycleOrMonth}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [unifiedRows, viewMode, catFilter, monthFilter, search]);

  const approvalCount = unifiedRows.filter((r) => r.outcome === 'Approved').length;
  const rejectionCount = unifiedRows.filter((r) => r.outcome === 'Rejected').length;
  const overrideCount = unifiedRows.filter((r) => r.outcome === 'Override').length;

  const exportCsv = (): void => {
    if (filteredRows.length === 0) {
      toast('Nothing to Export', 'No audit entries match your current filter.', 'warning');
      return;
    }
    const esc = (v: string | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = filteredRows.map((r) =>
      [esc(r.timestamp), esc(r.cycleOrMonth), esc(r.source), esc(r.category), esc(r.outcome), esc(r.actor), esc(r.summary), esc(r.detail)].join(',')
    );
    downloadFile(
      `Apxio_Audit_Approvals_${getTodayIso()}.csv`,
      ['Timestamp,MonthOrCycle,Source,Category,Outcome,Actor,ActionSummary,DetailRemark', ...lines].join('\n'),
      'text/csv'
    );
    toast('Audit Ledger Exported', `Downloaded ${filteredRows.length} audit record(s).`);
  };

  const nbaItems = useMemo<NextBestActionItem[]>(() => {
    if (pendingQueueCount > 0 && viewMode !== 'pending') {
      return [
        {
          id: 'nba-pending-approvals',
          severity: 'warning',
          title: `${pendingQueueCount} Pending Approval${pendingQueueCount === 1 ? '' : 's'} Waiting`,
          description: 'Review Core Team, Associate, Advisor & Client Proforma requests in the unified queue.',
          ctaLabel: 'Open Pending Queue',
          onAction: () => setViewMode('pending'),
        },
      ];
    }
    return [];
  }, [pendingQueueCount, viewMode]);

  return (
    <PageShell<AuditViewTab>
      dark={dark}
      title="Approvals & Audit Center"
      subtitle="Centralized Maker–Checker governance queue & immutable audit trail across Agency, Client & ESS portals"
      highlights={[
        'Unifies all 15 approval queues across Core Team, Associates, Advisors & Client Proformas with mandatory rejection remarks',
        'Enforces Maker–Checker self-approval guards and Super Admin override stamping',
        'Filter by Month/Cycle, Category, or Actor and export auditor-ready CSV logs anytime',
      ]}
      metaBadge={`${unifiedRows.length} Events`}
      primaryAction={
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" /> Export Audit CSV ({filteredRows.length})
        </button>
      }
      nextBestActions={nbaItems}
      kpis={[
        {
          label: 'Total Recorded Events',
          value: String(unifiedRows.length),
          sub: 'Across Agency, Client & ESS',
          accent: 'text-indigo-400',
        },
        {
          label: 'Approvals Signed',
          value: String(approvalCount),
          sub: 'Leaves, Regs, Revisions, Offers, NOC',
          accent: 'text-emerald-400',
        },
        {
          label: 'Rejections / Returned',
          value: String(rejectionCount),
          sub: 'Declined requests with remarks',
          accent: 'text-rose-400',
        },
        {
          label: 'Overrides & Corrections',
          value: String(overrideCount),
          sub: '1-Time edits & Super Admin overrides',
          accent: 'text-amber-400',
        },
      ]}
      tabs={[
        {
          key: 'pending',
          label: 'Pending Approvals',
          icon: <ClipboardList className="w-3.5 h-3.5" />,
          badge: pendingQueueCount,
        },
        {
          key: 'approvals',
          label: 'Approvals & Overrides',
          icon: <CheckCircle2 className="w-3.5 h-3.5" />,
        },
        {
          key: 'all',
          label: 'Full Audit Stream',
          icon: <ShieldCheck className="w-3.5 h-3.5" />,
          badge: unifiedRows.length,
        },
      ]}
      activeTab={viewMode}
      onTabChange={setViewMode}
    >
      {viewMode === 'pending' ? (
        <UnifiedApprovalsPanel dark={dark} />
      ) : (
        <div className="space-y-3">
          <div className={`rounded-2xl border p-3.5 flex flex-wrap items-center gap-2.5 text-xs ${card}`}>
            <div className="relative flex-1 min-w-[200px]">
              <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search actor, invoice, associate, UTR, or remark..."
                className={`w-full rounded-xl border pl-8 pr-3 py-1.5 outline-none ${inp}`}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Filter className={`w-3.5 h-3.5 ${muted}`} />
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value as 'ALL' | AuditCategory)}
                className={`rounded-xl border px-3 py-1.5 outline-none ${inp}`}
              >
                <option value="ALL">All Categories</option>
                <option value="Approvals">Approvals</option>
                <option value="Overrides & Edits">Overrides &amp; Edits</option>
                <option value="Billing & Payments">Billing &amp; Payments</option>
                <option value="Payroll & Locks">Payroll &amp; Locks</option>
                <option value="Onboarding & HR">Onboarding &amp; HR</option>
                <option value="Deletions">Deletions</option>
              </select>
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className={`rounded-xl border px-3 py-1.5 outline-none ${inp}`}
              >
                <option value="ALL">All Months</option>
                {monthOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className="overflow-x-auto max-h-[62vh]">
              <table className="w-full text-left text-xs">
                <thead
                  className={`sticky top-0 z-10 border-b text-[11px] font-bold uppercase tracking-wider ${bdr} ${
                    dark ? 'bg-slate-900/95 text-slate-400' : 'bg-slate-100/95 text-slate-600'
                  }`}
                >
                  <tr>
                    <th className="px-4 py-3">Timestamp &amp; Month</th>
                    <th className="px-3 py-3">Source &amp; Category</th>
                    <th className="px-3 py-3">Actor</th>
                    <th className="px-3 py-3">Decision / Event Summary</th>
                    <th className="px-4 py-3 text-center">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className={`px-4 py-10 text-center ${muted}`}>
                        No audit or approval events match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.slice(0, 250).map((row) => (
                      <tr key={row.id} className="hover:bg-indigo-500/5">
                        <td className="px-4 py-3 font-mono whitespace-nowrap">
                          <div className="font-bold">{row.timestamp}</div>
                          <div className={`text-[10px] ${muted}`}>{row.cycleOrMonth}</div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-bold text-cyan-400">{row.source}</div>
                          <div className={`text-[10px] ${muted}`}>{row.category}</div>
                        </td>
                        <td className="px-3 py-3 font-semibold">{row.actor}</td>
                        <td className="px-3 py-3 max-w-md">
                          <div>{row.summary}</div>
                          {row.detail && (
                            <div className="text-[10px] text-amber-300 mt-0.5">
                              Note: {row.detail}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center whitespace-nowrap">
                          {row.outcome === 'Approved' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400">
                              <CheckCircle2 className="w-3 h-3" /> Approved
                            </span>
                          ) : row.outcome === 'Rejected' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-bold text-rose-400">
                              <XCircle className="w-3 h-3" /> Rejected
                            </span>
                          ) : row.outcome === 'Override' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
                              <Lock className="w-3 h-3" /> Override / Revised
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-500/15 px-2.5 py-0.5 text-[10px] font-bold text-slate-300">
                              <ShieldCheck className="w-3 h-3" /> Logged
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
};
