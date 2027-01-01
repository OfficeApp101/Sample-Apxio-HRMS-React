// ============================================================================
// Apxio HRMS — Unified Approval Queue & Governance Service (Backend-Ready)
// Aggregates all approval streams (External Associates, Core Team, Advisors,
// Client Proforma Invoices) into one normalized DTO with:
//   • Canonical Lifecycle: Draft -> Pending -> Approved / Rejected -> Locked
//   • Workflow Policy & SLA Resolution from `workflowAndFlags.store.ts`
//   • Explicit Maker–Checker Guard & Super Admin Override Policy
//   • Typed Domain Event Emission (`approval.decided`)
// ============================================================================
import type { ClientInvoice, ReimbursementClaim, UserAccount, UserRole } from '../types/hrms.types';
import {
  loadLeaveRequests,
  readProfileChangeRequests,
  readSalaryRevisionApprovals,
} from './approvals.store';
import { loadRegularizations } from './attendance.store';
import { readConsultantsBundle } from './consultants.store';
import { emitDomainEvent } from './eventBus';
import { readInternalStaffBundle } from './internalStaff.store';
import { loadResignations } from './ops.store';
import { resolveApprovalChain, type WorkflowStepDef } from './workflowAndFlags.store';
export type ApprovalDomain =
  | 'leave'
  | 'attendance_reg'
  | 'salary_revision'
  | 'profile_change'
  | 'resignation'
  | 'expense_claim'
  | 'proforma_invoice'
  | 'advisor_invoice'
  | 'core_advance'
  | 'core_fnf';
export type ApprovalWorkforceScope = 'associate' | 'coreTeam' | 'advisor' | 'client';
export type NormalizedApprovalStatus = 'Pending' | 'Approved' | 'Rejected';
export type CanonicalApprovalLifecycle = 'Draft' | 'Pending' | 'Approved' | 'Rejected' | 'Locked';
export interface UnifiedApprovalItem {
  id: string;
  domain: ApprovalDomain;
  workforceScope: ApprovalWorkforceScope;
  entityId: string;
  requesterId?: string;
  subjectName: string;
  clientId?: string;
  clientName?: string;
  title: string;
  subtitle: string;
  status: NormalizedApprovalStatus;
  lifecycle: CanonicalApprovalLifecycle;
  requestedOn: string;
  assignedToRole: UserRole | 'Client SPOC';
  revisionCount: number;
  locked: boolean;
  amountInr?: number;
  slaHours?: number;
  workflowSteps?: WorkflowStepDef[];
}
export interface MakerCheckerResult {
  allowed: boolean;
  isSelfApproval: boolean;
  requiresSuperAdminOverride: boolean;
  message?: string;
}
/**
 * Explicit Maker–Checker Separation Guard (zero silent fallbacks).
 * Blocks non-Super-Admin users from approving/rejecting their own submitted records,
 * and flags Super Admin self-approvals so UI can require explicit audit-stamped confirmation.
 */
export const evaluateMakerCheckerGuard = (params: {
  actor: Pick<UserAccount, 'fullName' | 'role'> & { id?: string };
  requesterName: string;
  requesterId?: string;
  decision: 'Approved' | 'Rejected';
}): MakerCheckerResult => {
  const hasIds = Boolean(params.actor.id?.trim() && params.requesterId?.trim());
  const actorNorm = params.actor.fullName.trim().toLowerCase();
  const reqNorm = params.requesterName.trim().toLowerCase();
  const isSelf = hasIds
    ? params.actor.id!.trim() === params.requesterId!.trim()
    : Boolean(actorNorm && reqNorm && actorNorm === reqNorm);
  if (!isSelf) {
    return { allowed: true, isSelfApproval: false, requiresSuperAdminOverride: false };
  }
  if (params.actor.role === 'Super Admin') {
    return {
      allowed: true,
      isSelfApproval: true,
      requiresSuperAdminOverride: true,
      message: `Super Admin override required to self-${params.decision.toLowerCase()} "${params.requesterName}".`,
    };
  }
  return {
    allowed: false,
    isSelfApproval: true,
    requiresSuperAdminOverride: false,
    message: `Maker–Checker violation: ${params.actor.fullName} cannot ${params.decision.toLowerCase()} their own request.`,
  };
};
export const emitApprovalDecisionEvent = (params: {
  actor: string;
  domain: ApprovalDomain;
  entityIds: string[];
  decision: 'Approved' | 'Rejected';
  remark?: string;
  tenantClientId?: string;
  superAdminOverride?: boolean;
}): void => {
  emitDomainEvent({
    type: 'approval.decided',
    actor: params.actor,
    tenantClientId: params.tenantClientId,
    payload: {
      domain: params.domain,
      entityIds: params.entityIds,
      count: params.entityIds.length,
      decision: params.decision,
      remark: params.remark?.trim() || undefined,
      superAdminOverride: Boolean(params.superAdminOverride),
    },
  });
};
const normalizeStatus = (raw: string): NormalizedApprovalStatus => {
  const s = raw.toLowerCase();
  if (s.includes('reject') || s.includes('revok') || s.includes('cancel') || s.includes('revision')) {
    return 'Rejected';
  }
  if (
    s.includes('approv') ||
    s.includes('paid') ||
    s.includes('final') ||
    s.includes('created') ||
    s.includes('accept') ||
    s.includes('settled')
  ) {
    return 'Approved';
  }
  return 'Pending';
};
const toLifecycle = (
  status: NormalizedApprovalStatus,
  locked: boolean,
  isDraft = false
): CanonicalApprovalLifecycle => {
  if (isDraft) return 'Draft';
  if (status === 'Rejected') return 'Rejected';
  if (locked && status === 'Approved') return 'Locked';
  return status;
};
const attachWorkflowMeta = (
  item: Omit<UnifiedApprovalItem, 'slaHours' | 'workflowSteps'>
): UnifiedApprovalItem => {
  const steps = resolveApprovalChain(item.domain, item.clientId, item.amountInr ?? 0);
  return {
    ...item,
    workflowSteps: steps,
    slaHours: steps[0]?.slaHours,
  };
};
export const getAllUnifiedApprovals = (params?: {
  claims?: ReimbursementClaim[];
  invoices?: ClientInvoice[];
  onlyPending?: boolean;
  clientId?: string;
  domain?: ApprovalDomain;
  workforceScope?: ApprovalWorkforceScope;
  includeCoreAndAdvisors?: boolean;
}): UnifiedApprovalItem[] => {
  const out: UnifiedApprovalItem[] = [];
  const includeInternalAndAdv = params?.includeCoreAndAdvisors ?? true;
  // 1. Associate Leaves
  loadLeaveRequests().forEach((r) => {
    const status = normalizeStatus(r.status);
    const locked = Boolean(r.lockedByClientApproval);
    out.push(
      attachWorkflowMeta({
        id: `appr-lv-${r.id}`,
        domain: 'leave',
        workforceScope: 'associate',
        entityId: r.id,
        requesterId: r.associateId,
        subjectName: r.associateName,
        clientId: r.clientId,
        clientName: r.clientName,
        title: `${r.leaveType} (${r.days}d) — ${r.associateName}`,
        subtitle: `${r.fromDate} → ${r.toDate} • ${r.reason}`,
        status,
        lifecycle: toLifecycle(status, locked),
        requestedOn: r.appliedOn,
        assignedToRole: 'Client SPOC',
        revisionCount: r.revisionCount ?? 0,
        locked,
      })
    );
  });
  // 2. Associate Attendance Regularizations
  loadRegularizations().forEach((r) => {
    const status = normalizeStatus(r.status);
    const locked = r.status !== 'Pending';
    out.push(
      attachWorkflowMeta({
        id: `appr-reg-${r.id}`,
        domain: 'attendance_reg',
        workforceScope: 'associate',
        entityId: r.id,
        requesterId: r.associateId,
        subjectName: r.associateName,
        clientId: r.clientId,
        clientName: r.clientName,
        title: `Attendance Reg (${r.dateIso} → ${r.requestedStatus}) — ${r.associateName}`,
        subtitle: `${r.cycle} • ${r.reason}`,
        status,
        lifecycle: toLifecycle(status, locked),
        requestedOn: r.submittedOn,
        assignedToRole: 'Client SPOC',
        revisionCount: r.revisionCount ?? 0,
        locked,
      })
    );
  });
  // 3. Associate Salary Revisions
  readSalaryRevisionApprovals().forEach((r) => {
    const status = normalizeStatus(r.status);
    const locked = r.status !== 'Pending Client Approval';
    out.push(
      attachWorkflowMeta({
        id: `appr-sal-${r.id}`,
        domain: 'salary_revision',
        workforceScope: 'associate',
        entityId: r.id,
        requesterId: r.associateId,
        subjectName: r.associateName,
        clientId: r.clientId,
        clientName: r.clientName,
        title: `Salary & Bill Revision — ${r.associateName} (${r.effectiveCycle})`,
        subtitle: `${r.modeLabel} • Bill Δ +₹${r.billRateDelta.toLocaleString('en-IN')}`,
        status,
        lifecycle: toLifecycle(status, locked),
        requestedOn: r.requestedAt,
        assignedToRole: 'Client SPOC',
        revisionCount: 0,
        locked,
        amountInr: r.billRateDelta,
      })
    );
  });
  // 4. External Profile & Bank Change Requests (Associate + Advisor)
  readProfileChangeRequests().forEach((r) => {
    const status = normalizeStatus(r.status);
    const locked = r.status !== 'Pending';
    out.push(
      attachWorkflowMeta({
        id: `appr-pcr-${r.id}`,
        domain: 'profile_change',
        workforceScope: r.entityType === 'advisor' ? 'advisor' : 'associate',
        entityId: r.id,
        requesterId: r.entityId,
        subjectName: r.entityName,
        clientId: r.clientId,
        clientName: r.clientName,
        title: `Profile Change (${r.field}) — ${r.entityName}`,
        subtitle: `${r.oldValue || '—'} → ${r.newValue}`,
        status,
        lifecycle: toLifecycle(status, locked),
        requestedOn: r.requestedOn,
        assignedToRole: r.assignedToRole,
        revisionCount: 0,
        locked,
      })
    );
  });
  // 5. Associate Resignations
  loadResignations().forEach((r) => {
    const status = normalizeStatus(r.status);
    const locked = r.status === 'F&F Created';
    out.push(
      attachWorkflowMeta({
        id: `appr-res-${r.id}`,
        domain: 'resignation',
        workforceScope: 'associate',
        entityId: r.id,
        requesterId: r.associateId,
        subjectName: r.associateName,
        clientId: r.clientId,
        clientName: r.clientName,
        title: `Resignation (${r.exitReason}) — ${r.associateName}`,
        subtitle: `Proposed LWD: ${r.proposedLwd} • ${r.status}`,
        status,
        lifecycle: toLifecycle(status, locked),
        requestedOn: r.submittedOn,
        assignedToRole: 'Client SPOC',
        revisionCount: 0,
        locked,
      })
    );
  });
  // 6. Associate Expense Claims
  (params?.claims ?? []).forEach((c) => {
    const status = normalizeStatus(c.status);
    const locked = Boolean(c.lockedByClientApproval || c.status === 'Paid');
    const total = c.amount + c.gstAmount;
    out.push(
      attachWorkflowMeta({
        id: `appr-clm-${c.id}`,
        domain: 'expense_claim',
        workforceScope: 'associate',
        entityId: c.id,
        requesterId: c.associateId,
        subjectName: c.associateName,
        clientId: c.clientId,
        clientName: c.clientName,
        title: `${c.category} Claim (₹${total.toLocaleString('en-IN')}) — ${c.associateName}`,
        subtitle: `${c.billDate} • ${c.receiptRef} • ${c.payoutMode}`,
        status,
        lifecycle: toLifecycle(status, locked),
        requestedOn: c.billDate,
        assignedToRole: c.billableToClient ? 'Client SPOC' : 'Finance Checker',
        revisionCount: c.revisionCount ?? 0,
        locked,
        amountInr: total,
      })
    );
  });
  // 7. Client Proforma Invoices
  (params?.invoices ?? []).forEach((inv) => {
    const stage = inv.workflowStage ?? (inv.irnStatus === 'IRN Generated' ? 'Final IRN' : 'Proforma');
    const status: NormalizedApprovalStatus =
      stage === 'Proforma' ? 'Pending' : stage === 'Cancelled' ? 'Rejected' : 'Approved';
    const locked = stage === 'Final IRN';
    out.push(
      attachWorkflowMeta({
        id: `appr-inv-${inv.id}`,
        domain: 'proforma_invoice',
        workforceScope: 'client',
        entityId: inv.id,
        subjectName: inv.clientName,
        clientId: inv.clientId,
        clientName: inv.clientName,
        title: `Proforma ${inv.invoiceNo} (${inv.category})`,
        subtitle: `${inv.billingMonth} • ₹${inv.totalAmount.toLocaleString('en-IN')}`,
        status,
        lifecycle: toLifecycle(status, locked),
        requestedOn: inv.issueDate,
        assignedToRole: 'Client SPOC',
        revisionCount: 0,
        locked,
        amountInr: inv.totalAmount,
      })
    );
  });
  // 8. Core Team & Advisor Streams
  if (includeInternalAndAdv) {
    const core = readInternalStaffBundle();
    core.leaveEntries.forEach((l) => {
      const status = normalizeStatus(l.status);
      out.push(
        attachWorkflowMeta({
          id: `appr-core-lv-${l.id}`,
          domain: 'leave',
          workforceScope: 'coreTeam',
          entityId: l.id,
          requesterId: l.staffId,
          subjectName: l.staffName,
          clientName: 'Core Team',
          title: `Core Leave ${l.leaveType} (${l.days}d) — ${l.staffName}`,
          subtitle: `${l.fromDate} → ${l.toDate} • ${l.reason || 'Personal'}`,
          status,
          lifecycle: toLifecycle(status, status !== 'Pending'),
          requestedOn: l.appliedOn,
          assignedToRole: 'HR Head',
          revisionCount: 0,
          locked: status !== 'Pending',
        })
      );
    });
    core.regularizations.forEach((r) => {
      const status = normalizeStatus(r.status);
      out.push(
        attachWorkflowMeta({
          id: `appr-core-reg-${r.id}`,
          domain: 'attendance_reg',
          workforceScope: 'coreTeam',
          entityId: r.id,
          requesterId: r.staffId,
          subjectName: r.staffName,
          clientName: 'Core Team',
          title: `Core Att Reg (${r.dateIso} → ${r.requestedStatus}) — ${r.staffName}`,
          subtitle: `${r.cycle} • ${r.reason}`,
          status,
          lifecycle: toLifecycle(status, status !== 'Pending'),
          requestedOn: r.appliedOn,
          assignedToRole: 'HR Head',
          revisionCount: 0,
          locked: status !== 'Pending',
        })
      );
    });
    core.claims.forEach((c) => {
      const status = normalizeStatus(c.status);
      const locked = c.status === 'Paid';
      out.push(
        attachWorkflowMeta({
          id: `appr-core-clm-${c.id}`,
          domain: 'expense_claim',
          workforceScope: 'coreTeam',
          entityId: c.id,
          requesterId: c.staffId,
          subjectName: c.staffName,
          clientName: c.department || 'Core Team',
          title: `Core Expense (${c.category} ₹${c.amount.toLocaleString('en-IN')}) — ${c.staffName}`,
          subtitle: `${c.billDate} • ${c.notes || c.receiptRef || 'Expense claim'}`,
          status,
          lifecycle: toLifecycle(status, locked),
          requestedOn: c.billDate,
          assignedToRole: 'HR Head',
          revisionCount: 0,
          locked,
          amountInr: c.amount,
        })
      );
    });
    core.salaryRevisions.forEach((r) => {
      const status = normalizeStatus(r.status);
      out.push(
        attachWorkflowMeta({
          id: `appr-core-rev-${r.id}`,
          domain: 'salary_revision',
          workforceScope: 'coreTeam',
          entityId: r.id,
          requesterId: r.staffId,
          subjectName: r.staffName,
          clientName: r.department || 'Core Team',
          title: `Core Salary Revision — ${r.staffName} (${r.empCode})`,
          subtitle: `w.e.f ${r.effectiveDate} • ${r.reason}`,
          status,
          lifecycle: toLifecycle(status, status !== 'Pending'),
          requestedOn: r.requestedOn,
          assignedToRole: 'Super Admin',
          revisionCount: 0,
          locked: status !== 'Pending',
          amountInr: Math.max(0, r.revisedGross - r.previousGross),
        })
      );
    });
    core.profileChangeRequests.forEach((p) => {
      const status = normalizeStatus(p.status);
      out.push(
        attachWorkflowMeta({
          id: `appr-core-pcr-${p.id}`,
          domain: 'profile_change',
          workforceScope: 'coreTeam',
          entityId: p.id,
          requesterId: p.staffId,
          subjectName: p.staffName,
          clientName: 'Core Team',
          title: `Core Profile (${p.field}) — ${p.staffName}`,
          subtitle: `${p.oldValue || '—'} → ${p.newValue}`,
          status,
          lifecycle: toLifecycle(status, status !== 'Pending'),
          requestedOn: p.requestedOn,
          assignedToRole: 'HR Head',
          revisionCount: 0,
          locked: status !== 'Pending',
        })
      );
    });
    core.advances.forEach((a) => {
      const status = normalizeStatus(a.approvalStatus ?? 'Approved');
      out.push(
        attachWorkflowMeta({
          id: `appr-core-adv-${a.id}`,
          domain: 'core_advance',
          workforceScope: 'coreTeam',
          entityId: a.id,
          requesterId: a.associateId,
          subjectName: a.associateName,
          clientName: 'Core Team',
          title: `Core Advance (₹${a.principalAmount.toLocaleString('en-IN')}) — ${a.associateName}`,
          subtitle: `${a.type} • EMI ₹${a.monthlyEmi.toLocaleString('en-IN')}/mo`,
          status,
          lifecycle: toLifecycle(status, a.status === 'Settled'),
          requestedOn: a.issueDate,
          assignedToRole: 'Super Admin',
          revisionCount: 0,
          locked: a.status === 'Settled',
          amountInr: a.principalAmount,
        })
      );
    });
    core.resignations.forEach((r) => {
      const status = normalizeStatus(r.status);
      out.push(
        attachWorkflowMeta({
          id: `appr-core-res-${r.id}`,
          domain: 'resignation',
          workforceScope: 'coreTeam',
          entityId: r.id,
          requesterId: r.staffId,
          subjectName: r.staffName,
          clientName: r.department || 'Core Team',
          title: `Core Resignation — ${r.staffName} (${r.empCode})`,
          subtitle: `Requested LWD ${r.requestedLwd} • ${r.reason}`,
          status,
          lifecycle: toLifecycle(status, status !== 'Pending'),
          requestedOn: r.resignDate,
          assignedToRole: 'HR Head',
          revisionCount: 0,
          locked: status !== 'Pending',
        })
      );
    });
    core.fnfs.forEach((f) => {
      const status: NormalizedApprovalStatus =
        f.status === 'In Progress'
          ? 'Pending'
          : f.status === 'Needs Revision'
          ? 'Rejected'
          : 'Approved';
      out.push(
        attachWorkflowMeta({
          id: `appr-core-fnf-${f.id}`,
          domain: 'core_fnf',
          workforceScope: 'coreTeam',
          entityId: f.id,
          requesterId: f.associateId,
          subjectName: f.fullName,
          clientName: 'Core Team',
          title: `Core F&F — ${f.fullName} (${f.empCode})`,
          subtitle: `${f.exitReason} • LWD ${f.lastWorkingDay}`,
          status,
          lifecycle: toLifecycle(status, f.status === 'Settled'),
          requestedOn: f.lastWorkingDay,
          assignedToRole: 'Super Admin',
          revisionCount: 0,
          locked: f.status === 'Settled',
        })
      );
    });
    const consultants = readConsultantsBundle();
    consultants.invoices.forEach((inv) => {
      const status: NormalizedApprovalStatus =
        inv.status === 'Submitted' ? 'Pending' : inv.status === 'Rejected' ? 'Rejected' : 'Approved';
      out.push(
        attachWorkflowMeta({
          id: `appr-adv-inv-${inv.id}`,
          domain: 'advisor_invoice',
          workforceScope: 'advisor',
          entityId: inv.id,
          requesterId: inv.advisorId,
          subjectName: inv.advisorName,
          clientName: 'Advisors & Consultants',
          title: `Advisor Invoice ${inv.invoiceNo} (${inv.cycle}) — ${inv.advisorName}`,
          subtitle: `Net ₹${inv.netPayable.toLocaleString('en-IN')} • TDS 194J -₹${inv.tdsAmount.toLocaleString('en-IN')}`,
          status,
          lifecycle: toLifecycle(status, inv.status === 'Paid'),
          requestedOn: inv.invoiceDate,
          assignedToRole: 'Finance Checker',
          revisionCount: 0,
          locked: inv.status === 'Paid',
          amountInr: inv.netPayable,
        })
      );
    });
  }
  return out
    .filter((item) => {
      if (params?.onlyPending && item.status !== 'Pending') return false;
      if (params?.clientId && item.clientId !== params.clientId) return false;
      if (params?.domain && item.domain !== params.domain) return false;
      if (params?.workforceScope && item.workforceScope !== params.workforceScope) return false;
      return true;
    })
    .sort((a, b) => b.requestedOn.localeCompare(a.requestedOn));
};
