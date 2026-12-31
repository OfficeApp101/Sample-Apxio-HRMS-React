// ============================================================================
// Apxio HRMS — Payslip Publishing Governance Store
// Modes:
//   - 'auto_on_lock': Auto-publishes payslips ONLY for clients (or Core Team)
//                     whose payroll is Locked for that cycle.
//   - 'manual'      : Payslips remain hidden even after Payroll Lock until
//                     explicitly published via hard confirmation.
// ============================================================================

import { useEffect, useState } from 'react';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';

export type PayslipPublishMode = 'auto_on_lock' | 'manual';

export interface ManualPublishStamp {
  publishedAt: string;
  publishedBy: string;
}

export interface PayslipPublishState {
  mode: PayslipPublishMode;
  /** Keys: `${cycle}::${clientId}` for Associates, `${cycle}::CORE` for Core Team */
  manualPublished: Record<string, ManualPublishStamp>;
}

const STORAGE_KEY = 'apxio_payslip_publish_policy_v1';

const DEFAULT_STATE: PayslipPublishState = {
  mode: 'auto_on_lock',
  manualPublished: {},
};

export const readPayslipPublishState = (): PayslipPublishState => {
  try {
    const raw = storageRepo.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<PayslipPublishState>;
    return {
      mode: parsed.mode === 'manual' ? 'manual' : 'auto_on_lock',
      manualPublished:
        parsed.manualPublished && typeof parsed.manualPublished === 'object'
          ? parsed.manualPublished
          : {},
    };
  } catch {
    return DEFAULT_STATE;
  }
};

export const writePayslipPublishState = (next: PayslipPublishState): void => {
  try {
    storageRepo.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  notifyAuxStoreChanged(STORAGE_KEY);
};

export const makePublishKey = (cycle: string, scopeId: string): string =>
  `${cycle}::${scopeId}`;

export const isAssociatePayslipPublished = (params: {
  cycle: string;
  clientId: string;
  isGlobalCycleLocked: boolean;
  isClientLocked: boolean;
  state: PayslipPublishState;
}): boolean => {
  const locked = Boolean(params.isClientLocked || params.isGlobalCycleLocked);
  if (!locked) return false;
  if (params.state.mode === 'auto_on_lock') return true;
  return Boolean(params.state.manualPublished[makePublishKey(params.cycle, params.clientId)]);
};

export const isCorePayslipPublished = (params: {
  cycle: string;
  isCoreLocked: boolean;
  state: PayslipPublishState;
}): boolean => {
  if (!params.isCoreLocked) return false;
  if (params.state.mode === 'auto_on_lock') return true;
  return Boolean(params.state.manualPublished[makePublishKey(params.cycle, 'CORE')]);
};

export const usePayslipPublishStore = () => {
  const [state, setState] = useState<PayslipPublishState>(readPayslipPublishState);

  useEffect(() => {
    const onSync = (): void => setState(readPayslipPublishState());
    window.addEventListener(AUX_UPDATED_EVENT, onSync);
    window.addEventListener('storage', onSync);
    return () => {
      window.removeEventListener(AUX_UPDATED_EVENT, onSync);
      window.removeEventListener('storage', onSync);
    };
  }, []);

  const setMode = (mode: PayslipPublishMode): void => {
    const cur = readPayslipPublishState();
    const next: PayslipPublishState = { ...cur, mode };
    writePayslipPublishState(next);
    setState(next);
  };

  const setScopePublished = (
    cycle: string,
    scopeId: string,
    publish: boolean,
    actor: string
  ): void => {
    const cur = readPayslipPublishState();
    const key = makePublishKey(cycle, scopeId);
    const nextMap = { ...cur.manualPublished };
    if (publish) {
      nextMap[key] = {
        publishedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        publishedBy: actor,
      };
    } else {
      delete nextMap[key];
    }
    const next: PayslipPublishState = { ...cur, manualPublished: nextMap };
    writePayslipPublishState(next);
    setState(next);
  };

  return {
    publishState: state,
    setPublishMode: setMode,
    setScopePublished,
  };
};
