// ============================================================================
// Apxio HRMS — Immutable Leave Ledger Engine (Drift Reconciliation)
// Computes Opening + Accruals - ApprovedLeaves - Encashed = Closing so Payroll
// & ESS can detect any drift between manual `leavesMap` edits and actual
// client-approved leave applications.
// ============================================================================

import type { AssociateLeaveRecord, ClientLeavePolicy } from '../types/hrms.types';
import type { LeaveApplication } from '../services/approvals.store';

export interface LeaveTypeLedgerRow {
  quota: number;
  carriedForward: number;
  creditedDelta: number;
  approvedFromApps: number;
  recordedUsed: number;
  encashed: number;
  closingBalance: number;
  driftDays: number;
}

export interface AssociateLeaveLedger {
  associateId: string;
  cl: LeaveTypeLedgerRow;
  sl: LeaveTypeLedgerRow;
  el: LeaveTypeLedgerRow;
  hasDrift: boolean;
}

const buildRow = (params: {
  quota: number;
  carriedForward?: number;
  creditedDelta?: number;
  approvedFromApps: number;
  recordedUsed: number;
  encashed?: number;
}): LeaveTypeLedgerRow => {
  const cf = params.carriedForward ?? 0;
  const delta = params.creditedDelta ?? 0;
  const enc = params.encashed ?? 0;
  const effectiveUsed = Math.max(params.approvedFromApps, params.recordedUsed);
  const closingBalance = Math.max(0, Number((params.quota + cf + delta - effectiveUsed - enc).toFixed(1)));
  const driftDays = Number((params.recordedUsed - params.approvedFromApps).toFixed(1));
  return {
    quota: params.quota,
    carriedForward: cf,
    creditedDelta: delta,
    approvedFromApps: params.approvedFromApps,
    recordedUsed: params.recordedUsed,
    encashed: enc,
    closingBalance,
    driftDays,
  };
};

export const computeAssociateLeaveLedger = (params: {
  associateId: string;
  policy: Pick<ClientLeavePolicy, 'casualLeaves' | 'sickLeaves' | 'earnedLeaves'>;
  leaveRecord?: AssociateLeaveRecord;
  applications: LeaveApplication[];
}): AssociateLeaveLedger => {
  const { associateId, policy, leaveRecord, applications } = params;
  const approved = applications.filter(
    (a) => a.associateId === associateId && a.status === 'Approved'
  );
  const sumApproved = (code: 'CL' | 'SL' | 'EL'): number =>
    Number(approved.filter((a) => a.leaveType === code).reduce((s, a) => s + a.days, 0).toFixed(1));

  const cl = buildRow({
    quota: policy.casualLeaves,
    creditedDelta: leaveRecord?.clCreditedDelta,
    approvedFromApps: sumApproved('CL'),
    recordedUsed: leaveRecord?.clUsed ?? 0,
  });
  const sl = buildRow({
    quota: policy.sickLeaves,
    creditedDelta: leaveRecord?.slCreditedDelta,
    approvedFromApps: sumApproved('SL'),
    recordedUsed: leaveRecord?.slUsed ?? 0,
  });
  const el = buildRow({
    quota: policy.earnedLeaves,
    carriedForward: leaveRecord?.elCarriedForward,
    creditedDelta: leaveRecord?.elCreditedDelta,
    approvedFromApps: sumApproved('EL'),
    recordedUsed: leaveRecord?.elUsed ?? 0,
    encashed: leaveRecord?.elEncashedDays,
  });

  return {
    associateId,
    cl,
    sl,
    el,
    hasDrift: cl.driftDays !== 0 || sl.driftDays !== 0 || el.driftDays !== 0,
  };
};
