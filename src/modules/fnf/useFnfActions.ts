// ============================================================================
// Apxio HRMS — Atomic F&F Cross-Module Lifecycle Actions
// Wires: Associate Status (Notice/Absconding -> Exited), Auto-Settle Swept Advances,
//        Leave Tracker EL Zero-Out, Exit-Month Regular Payroll Double-Pay Guard
// ============================================================================

import type { FnfRecord, PayrollCycle } from '../../types/hrms.types';
import { MONTH_SHORTS } from '../../config/statutory.config';
import { inr } from '../../engine/formatters';
import { useWorkspace } from '../../store/WorkspaceContext';

const getCycleFromIsoDate = (isoDate: string): PayrollCycle | null => {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return `${MONTH_SHORTS[d.getMonth()]} ${d.getFullYear()}`;
};

export const useFnfActions = () => {
  const {
    clients,
    associates,
    setAssociates,
    fnfs,
    setFnfs,
    advances,
    setAdvances,
    setLeavesMap,
    patchCycleOverride,
    activeUser,
    logAudit,
    raiseFlag,
    toast,
  } = useWorkspace();

  /**
   * Initiates a new F&F case AND automatically updates Associate status
   * to 'Absconding' (when exitMode === 'Absconding') or 'Notice Period'.
   */
  const initiateFnfExit = (created: FnfRecord): void => {
    setFnfs((prev) => [created, ...prev]);

    const nextAscStatus =
      created.exitMode === 'Absconding' ? 'Absconding' : 'Notice Period';
    setAssociates((prev) =>
      prev.map((a) =>
        a.id === created.associateId && a.status !== 'Exited'
          ? { ...a, status: nextAscStatus }
          : a
      )
    );

    logAudit(
      activeUser.fullName,
      `Initiated F&F for ${created.fullName} (${created.empCode}) — Status set to ${nextAscStatus}, Track-1 due ${created.earnedWagesDueDate ?? created.fnfDueDate}`
    );
    toast(
      'Two-Track F&F Initiated',
      `${created.fullName} moved to ${nextAscStatus}. Track-1 wages due ${created.earnedWagesDueDate ?? created.fnfDueDate} (2 working days).`
    );
  };

  /**
   * Atomically settles one or more F&F cases and closes all 4 cross-module wires:
   *  1. Marks F&F `Settled` + Track-1 `Paid` + all 6 NOCs cleared
   *  2. Sets Associate status in Associate 360° -> `Exited`
   *  3. Auto-settles any `Active` Salary Advances / Imprests for that associate
   *  4. Zeroes encashed EL balance in Leave Tracker (`leavesMap`)
   *  5. Places an Exit-Month Regular Payroll Hold to guarantee zero double-payment
   */
  const settleFnfCases = (fnfIds: string[]): void => {
    const targets = fnfs.filter((r) => fnfIds.includes(r.id));
    if (targets.length === 0) return;

    const targetIdSet = new Set(targets.map((t) => t.id));
    const settledAscIds = new Set(targets.map((t) => t.associateId));

    // 1. Mark F&F records Settled
    setFnfs((prev) =>
      prev.map((r) =>
        targetIdSet.has(r.id)
          ? {
              ...r,
              earnedWagesSettled: true,
              assetCleared: true,
              clientNocCleared: true,
              idCardReturned: true,
              opsCleared: true,
              financeCleared: true,
              hrCleared: true,
              status: 'Settled',
            }
          : r
      )
    );

    // 2. Auto-mark Associates as `Exited` in Associate 360°
    setAssociates((prev) =>
      prev.map((a) => (settledAscIds.has(a.id) ? { ...a, status: 'Exited' } : a))
    );

    // 3. Auto-settle active Salary Advances / Field Imprests swept into F&F
    let autoSettledAdvances = 0;
    const activeAdvCount = advances.filter(
      (adv) => adv.status === 'Active' && settledAscIds.has(adv.associateId)
    ).length;
    if (activeAdvCount > 0) {
      autoSettledAdvances = activeAdvCount;
      setAdvances((prev) =>
        prev.map((adv) =>
          adv.status === 'Active' && settledAscIds.has(adv.associateId)
            ? { ...adv, recoveredAmount: adv.principalAmount, status: 'Settled' }
            : adv
        )
      );
    }

    // 4. Zero out encashed EL balance in Leave Tracker (`leavesMap`)
    setLeavesMap((prev) => {
      const next = { ...prev };
      targets.forEach((rec) => {
        const asc = associates.find((a) => a.id === rec.associateId);
        const cli = clients.find((c) => c.id === asc?.clientId);
        const annualEL = cli?.leavePolicy.earnedLeaves ?? 15;
        const curr = next[rec.associateId] ?? {
          clUsed: 0,
          slUsed: 0,
          elUsed: 0,
          pendingRequests: 0,
          lastLeaveDate: rec.lastWorkingDay,
        };
        next[rec.associateId] = {
          ...curr,
          elUsed: annualEL,
          pendingRequests: 0,
          lastLeaveDate: rec.lastWorkingDay,
        };
      });
      return next;
    });

    // 5. Place Exit-Month Regular Payroll Hold (prevents paying same month in Payroll AND F&F!)
    targets.forEach((rec) => {
      const exitCycle = getCycleFromIsoDate(rec.lastWorkingDay);
      if (exitCycle) {
        patchCycleOverride(
          rec.associateId,
          {
            salaryHold: true,
            salaryHoldReason: `F&F Settled (LWD ${rec.lastWorkingDay}) — Paid via F&F`,
          },
          exitCycle
        );
      }
    });

    logAudit(
      activeUser.fullName,
      `Settled ${targets.length} F&F case(s) → Marked Exited, auto-settled ${autoSettledAdvances} advance(s), zeroed EL & guarded exit-month payroll`
    );
    toast(
      `F&F Settled (${targets.length} Exit${targets.length === 1 ? '' : 's'})`,
      `Associate(s) marked Exited • ${autoSettledAdvances} Advance(s) cleared • Exit-month regular Payroll held against double-pay.`
    );
  };

  /** Escalates Negative Net F&F Recoverable Balance to Finance Checker via Support Center */
  const raiseRecoveryFlag = (rec: FnfRecord, recoverableAmount: number): void => {
    raiseFlag({
      channel: 'Internal Flag',
      category: 'Absconding / Compliance Escalation',
      priority: 'Urgent',
      title: `Negative F&F Recovery Due: ${rec.fullName} (${rec.empCode}) — ${inr(recoverableAmount)}`,
      description: `LWD ${rec.lastWorkingDay} (${rec.exitMode ?? 'Clean Exit'} • ${rec.exitReason}). Net recoverable balance of ${inr(
        recoverableAmount
      )} due from ex-associate (Notice/Advances/Assets). Issue formal Recovery Demand Notice & track buyout receipt.`,
      assignedToRole: 'Finance Checker',
      linkedModule: 'fnf',
      linkedEntityRef: rec.empCode,
      linkedEntityName: rec.fullName,
      clientName: rec.clientName,
    });
  };

  return {
    initiateFnfExit,
    settleFnfCases,
    raiseRecoveryFlag,
  };
};