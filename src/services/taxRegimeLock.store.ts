// ============================================================================
// Apxio HRMS — FY Locked Tax Regime Declaration Store (CBDT Circular 04/2023)
// Once an Associate or Core Team member declares & locks their Tax Regime
// (New u/s 115BAC vs Old Regime) for a Financial Year, they cannot switch it.
// Only Super Admin can unlock an exceptional correction (audit-logged).
// ============================================================================

import { useEffect, useState } from 'react';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import type { TaxDeclaration, TaxRegime } from '../engine/tax.engine';
import { storageRepo } from './storageRepository';

export interface TaxRegimeLockRecord {
  memberId: string;
  empCode: string;
  memberName: string;
  fyLabel: string;
  regime: TaxRegime;
  lockedAtIso: string;
  declarationRef: string;
}

const LOCKS_STORAGE_KEY = 'apxio_tax_regime_locks_v1';
const TAX_DECL_STORAGE_KEY = 'apxio_tax_declarations_v1';

export const makeTaxLockKey = (fyLabel: string, memberId: string): string =>
  `${fyLabel}::${memberId}`;

export const readTaxRegimeLocks = (): Record<string, TaxRegimeLockRecord> => {
  try {
    const raw = storageRepo.getItem(LOCKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TaxRegimeLockRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const writeTaxRegimeLocks = (next: Record<string, TaxRegimeLockRecord>): void => {
  try {
    storageRepo.setItem(LOCKS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  notifyAuxStoreChanged(LOCKS_STORAGE_KEY);
};

/** Also syncs the Associate's locked regime into apxio_tax_declarations_v1 so Payroll TDS updates immediately */
export const syncAssociateTaxRegimeDeclaration = (
  associateId: string,
  regime: TaxRegime
): void => {
  try {
    const raw = storageRepo.getItem(TAX_DECL_STORAGE_KEY);
    const map: Record<string, TaxDeclaration> = raw ? (JSON.parse(raw) as Record<string, TaxDeclaration>) : {};
    const existing = map[associateId];
    map[associateId] = {
      associateId,
      regime,
      sec80C: existing?.sec80C ?? 0,
      sec80D: existing?.sec80D ?? 0,
      hraExemption: existing?.hraExemption ?? 0,
      otherDeductions: existing?.otherDeductions ?? 0,
      prevEmployerIncome: existing?.prevEmployerIncome ?? 0,
      prevEmployerTds: existing?.prevEmployerTds ?? 0,
    };
    storageRepo.setItem(TAX_DECL_STORAGE_KEY, JSON.stringify(map));
    notifyAuxStoreChanged(TAX_DECL_STORAGE_KEY);
  } catch {
    // ignore
  }
};


/** Saves partial TaxDeclaration edits (80C / 80D / HRA / regime) for an Associate */
export const saveAssociateTaxDeclaration = (
  associateId: string,
  patch: Partial<TaxDeclaration>
): void => {
  try {
    const raw = storageRepo.getItem(TAX_DECL_STORAGE_KEY);
    const map: Record<string, TaxDeclaration> = raw ? (JSON.parse(raw) as Record<string, TaxDeclaration>) : {};
    const existing = map[associateId];
    map[associateId] = {
      associateId,
      regime: patch.regime ?? existing?.regime ?? 'New',
      sec80C: patch.sec80C ?? existing?.sec80C ?? 0,
      sec80D: patch.sec80D ?? existing?.sec80D ?? 0,
      hraExemption: patch.hraExemption ?? existing?.hraExemption ?? 0,
      otherDeductions: patch.otherDeductions ?? existing?.otherDeductions ?? 0,
      prevEmployerIncome: patch.prevEmployerIncome ?? existing?.prevEmployerIncome ?? 0,
      prevEmployerTds: patch.prevEmployerTds ?? existing?.prevEmployerTds ?? 0,
    };
    storageRepo.setItem(TAX_DECL_STORAGE_KEY, JSON.stringify(map));
    notifyAuxStoreChanged(TAX_DECL_STORAGE_KEY);
  } catch {
    // ignore
  }
};

export const useTaxRegimeLocks = () => {
  const [locks, setLocks] = useState<Record<string, TaxRegimeLockRecord>>(readTaxRegimeLocks);

  useEffect(() => {
    const onSync = (): void => setLocks(readTaxRegimeLocks());
    window.addEventListener(AUX_UPDATED_EVENT, onSync);
    window.addEventListener('storage', onSync);
    return () => {
      window.removeEventListener(AUX_UPDATED_EVENT, onSync);
      window.removeEventListener('storage', onSync);
    };
  }, []);

  const getLock = (fyLabel: string, memberId: string): TaxRegimeLockRecord | null =>
    locks[makeTaxLockKey(fyLabel, memberId)] ?? null;

  const lockRegime = (params: {
    fyLabel: string;
    memberId: string;
    empCode: string;
    memberName: string;
    regime: TaxRegime;
    syncAssociateDecl?: boolean;
  }): TaxRegimeLockRecord => {
    const cur = readTaxRegimeLocks();
    const shortFy = params.fyLabel.replace(/[^0-9]/g, '').slice(0, 6) || 'FY';
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    const rec: TaxRegimeLockRecord = {
      memberId: params.memberId,
      empCode: params.empCode,
      memberName: params.memberName,
      fyLabel: params.fyLabel,
      regime: params.regime,
      lockedAtIso: new Date().toISOString().slice(0, 16).replace('T', ' '),
      declarationRef: `TAX-${shortFy}-${(params.empCode || 'EMP').replace(/[^A-Z0-9]/gi, '').slice(0, 8).toUpperCase()}-${rand}`,
    };
    const next = { ...cur, [makeTaxLockKey(params.fyLabel, params.memberId)]: rec };
    writeTaxRegimeLocks(next);
    setLocks(next);
    if (params.syncAssociateDecl) {
      syncAssociateTaxRegimeDeclaration(params.memberId, params.regime);
    }
    return rec;
  };

  const unlockRegime = (fyLabel: string, memberId: string): void => {
    const cur = readTaxRegimeLocks();
    const key = makeTaxLockKey(fyLabel, memberId);
    if (!cur[key]) return;
    const next = { ...cur };
    delete next[key];
    writeTaxRegimeLocks(next);
    setLocks(next);
  };

  return {
    taxRegimeLocks: locks,
    getTaxRegimeLock: getLock,
    lockTaxRegime: lockRegime,
    unlockTaxRegime: unlockRegime,
  };
};
