// ============================================================================
// Apxio HRMS — Client-Wise Payroll Lock, Reimb Auto-Sync, Auto-EMI & Exception Gate
// Decoupled via `clientCycleLocks.adapter.ts` so every Lock / Unlock transition
// routes through `storageRepo` and emits typed domain events (`payroll.locked` /
// `payroll.unlocked`) for webhooks, audit trails, and backend migration parity.
// ============================================================================

import { useEffect, useMemo, useState } from 'react';
import type { PayrollCycleStatus } from '../../types/hrms.types';
import { getPreviousCycle } from '../../config/statutory.config';
import {
  computePayroll,
  evaluatePrePayrollExceptions,
  resolveCycleAssociate,
} from '../../engine/payroll.engine';
import { inr } from '../../engine/formatters';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from '../../services/auxiliaryStore';
import {
  readAllClientCycleLocks,
  setClientCycleLockStatus,
  type ClientCycleLocksMap,
} from '../../services/clientCycleLocks.adapter';
import { storageRepo } from '../../services/storageRepository';
import { useWorkspace } from '../../store/WorkspaceContext';

const POSTED_EMI_STORAGE_KEY = 'apxio_posted_emi_keys_v1';

const loadJson = <T,>(key: string, fallback: T): T => storageRepo.getJson<T>(key, fallback);

export const usePayrollGovernance = () => {
  const {
    activeCycle,
    currentCycleStatus,
    isCycleLocked,
    cycleOverrides,
    clients,
    associates,
    resolvedAssociates,
    payrollRows,
    payrollMap,
    fnfs,
    fnfLwdMap,
    claims,
    setClaims,
    advances,
    recordAdvanceEmi,
    minWagesConfig,
    activeUser,
    logAudit,
    raiseFlag,
    toast,
  } = useWorkspace();

  const [clientLocks, setClientLocks] = useState<ClientCycleLocksMap>(() =>
    readAllClientCycleLocks()
  );
  const [postedEmiKeys, setPostedEmiKeys] = useState<string[]>(() =>
    loadJson<string[]>(POSTED_EMI_STORAGE_KEY, [])
  );

  useEffect(() => {
    const sync = (): void => {
      setClientLocks(readAllClientCycleLocks());
      setPostedEmiKeys(loadJson<string[]>(POSTED_EMI_STORAGE_KEY, []));
    };
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  useEffect(() => {
    storageRepo.setJson(POSTED_EMI_STORAGE_KEY, postedEmiKeys);
    notifyAuxStoreChanged(POSTED_EMI_STORAGE_KEY);
  }, [postedEmiKeys]);

  const approvedWithPayrollReimbMap = useMemo(() => {
    const map = new Map<string, number>();
    claims.forEach((c) => {
      if (c.status === 'Approved' && c.payoutMode === 'With Payroll') {
        map.set(c.associateId, (map.get(c.associateId) ?? 0) + c.amount + c.gstAmount);
      }
    });
    return map;
  }, [claims]);

  const prevNetMap = useMemo(() => {
    const prevCycle = getPreviousCycle(activeCycle, 1);
    const map = new Map<string, number>();
    associates
      .filter((a) => a.status !== 'Pre-Joining')
      .forEach((a) => {
        const prevAsc = resolveCycleAssociate(a, prevCycle, cycleOverrides, fnfLwdMap.get(a.id));
        const prevPr = computePayroll(prevAsc, prevCycle, fnfLwdMap.get(a.id), minWagesConfig.table, 0, 0);
        map.set(a.id, prevPr.netTakeHome);
      });
    return map;
  }, [associates, activeCycle, cycleOverrides, fnfLwdMap, minWagesConfig.table]);

  const getClientCycleStatus = (clientId: string): PayrollCycleStatus => {
    if (isCycleLocked) return 'Locked';
    return clientLocks[activeCycle]?.[clientId] ?? currentCycleStatus;
  };

  const isAssociateRowLocked = (ascId: string): boolean => {
    if (isCycleLocked) return true;
    const asc = associates.find((a) => a.id === ascId);
    if (!asc) return false;
    return getClientCycleStatus(asc.clientId) === 'Locked';
  };

  const getExceptionsForScope = (clientId: string) => {
    const scopedRows = payrollRows.filter(
      (r) =>
        clientId === 'ALL' ||
        associates.find((a) => a.id === r.associateId)?.clientId === clientId
    );
    return evaluatePrePayrollExceptions({
      payrollRows: scopedRows,
      associates: resolvedAssociates,
      fnfs,
      cycle: activeCycle,
      prevNetMap,
    });
  };

  const lockClientPayroll = (
    clientId: string,
    allowBlockerOverride = false
  ): boolean => {
    const cli = clients.find((c) => c.id === clientId);
    if (!cli) return false;

    const report = getExceptionsForScope(clientId);
    if (report.blockers.length > 0 && !allowBlockerOverride) {
      toast(
        `Pre-Payroll Gate Blocked (${report.blockers.length} Blocker${report.blockers.length === 1 ? '' : 's'})`,
        `${report.blockers[0].fullName}: ${report.blockers[0].message}`,
        'warning'
      );
      return false;
    }

    const nextLocks = setClientCycleLockStatus({
      cycle: activeCycle,
      clientId,
      status: 'Locked',
      actor: activeUser.fullName,
      onNotify: notifyAuxStoreChanged,
    });
    setClientLocks(nextLocks);

    const emiKey = `${activeCycle}::${clientId}`;
    let postedEmis = 0;
    if (!postedEmiKeys.includes(emiKey)) {
      const cliAscIds = new Set(
        resolvedAssociates.filter((a) => a.clientId === clientId && !a.salaryHold).map((a) => a.id)
      );
      advances.forEach((adv) => {
        if (adv.status === 'Active' && cliAscIds.has(adv.associateId)) {
          recordAdvanceEmi(adv.id);
          postedEmis += 1;
        }
      });
      setPostedEmiKeys((prev) => [...prev, emiKey]);
    }

    let settledClaims = 0;
    let settledClaimsTotal = 0;
    setClaims((prev) =>
      prev.map((c) => {
        if (
          c.clientName === cli.name &&
          c.status === 'Approved' &&
          c.payoutMode === 'With Payroll'
        ) {
          settledClaims += 1;
          settledClaimsTotal += c.amount + c.gstAmount;
          return { ...c, status: 'Paid' };
        }
        return c;
      })
    );

    if (report.blockers.length > 0 && allowBlockerOverride) {
      raiseFlag({
        channel: 'Internal Flag',
        category: 'Missing Bank A/C or UAN Before Payroll',
        priority: 'Urgent',
        title: `Manual Lock Override — ${cli.name} (${activeCycle}) with ${report.blockers.length} Blocker(s)`,
        description: report.blockers.map((b) => `${b.fullName} (${b.empCode}): ${b.message}`).join('\n'),
        assignedToRole: 'Finance Checker',
        linkedModule: 'payroll',
        linkedEntityRef: activeCycle,
        clientName: cli.name,
      });
    }

    logAudit(
      activeUser.fullName,
      `Locked ${cli.name} (${activeCycle}) — Posted ${postedEmis} EMI(s) & marked ${settledClaims} 'With Payroll' claim(s) Paid (${inr(settledClaimsTotal)})`
    );
    toast(
      `${cli.name} Payroll Locked`,
      `Auto-posted ${postedEmis} Advance EMI(s) & settled ${settledClaims} 'With Payroll' reimbursement(s).`
    );
    return true;
  };

  const setClientCycleStatus = (clientId: string, status: PayrollCycleStatus): void => {
    const cli = clients.find((c) => c.id === clientId);
    const currentStatus = getClientCycleStatus(clientId);
    if ((currentStatus === 'Locked' || isCycleLocked) && activeUser.role !== 'Super Admin') {
      toast(
        'Payroll Locked — Super Admin Only',
        `${cli?.name ?? 'Client'} (${activeCycle}) is locked. Only Super Admin can unlock or alter a locked payroll.`,
        'warning'
      );
      return;
    }
    const nextLocks = setClientCycleLockStatus({
      cycle: activeCycle,
      clientId,
      status,
      actor: activeUser.fullName,
      onNotify: notifyAuxStoreChanged,
    });
    setClientLocks(nextLocks);
    logAudit(activeUser.fullName, `Set ${cli?.name ?? clientId} (${activeCycle}) status → ${status}`);
    toast(`${cli?.name ?? 'Client'} → ${status}`, `${activeCycle} status updated to ${status}.`);
  };

  return {
    clientLocks,
    approvedWithPayrollReimbMap,
    enrichedPayrollRows: payrollRows,
    enrichedPayrollMap: payrollMap,
    getClientCycleStatus,
    isAssociateRowLocked,
    getExceptionsForScope,
    lockClientPayroll,
    setClientCycleStatus,
  };
};
