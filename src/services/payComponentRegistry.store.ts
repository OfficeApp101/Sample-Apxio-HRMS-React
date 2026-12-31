// ============================================================================
// Apxio HRMS — Dynamic Pay & Billing Component Registry (Step 2)
// Lets admins define unlimited Earnings, Deductions, Reimbursements, and
// Employer Provisions with statutory flags & safe AST calculation rules.
// Persisted via `storageRepo` under `apxio_pay_components_v1`.
// ============================================================================

import { useEffect, useState } from 'react';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';

export const PAY_COMPONENTS_STORAGE_KEY = 'apxio_pay_components_v1';

export type PayComponentKind =
  | 'Earning'
  | 'Deduction'
  | 'Reimbursement'
  | 'EmployerProvision';

export type PayComponentCalcMode = 'FIXED' | 'PCT_OF_BASIC' | 'PCT_OF_GROSS' | 'PER_DAY';

export interface PayComponentDef {
  id: string;
  code: string; // e.g. 'SHIFT_ALLOW', 'FOOD_COUPON', 'CANTEEN_DED'
  label: string;
  kind: PayComponentKind;
  calcMode: PayComponentCalcMode;
  defaultValue: number;
  capAmount?: number;
  floorAmount?: number;
  /** Statutory & Billing Behavior Flags */
  isCodeWage: boolean;
  pfApplicable: boolean;
  esicApplicable: boolean;
  ptApplicable: boolean;
  tdsTaxable: boolean;
  proratable: boolean;
  billableToClient: boolean;
  glCode?: string;
  active: boolean;
}

export const DEFAULT_PAY_COMPONENTS: PayComponentDef[] = [
  {
    id: 'pc-shift-allow',
    code: 'SHIFT_ALLOW',
    label: 'Night / Evening Shift Allowance',
    kind: 'Earning',
    calcMode: 'PER_DAY',
    defaultValue: 200,
    isCodeWage: false,
    pfApplicable: false,
    esicApplicable: true,
    ptApplicable: true,
    tdsTaxable: true,
    proratable: false,
    billableToClient: true,
    glCode: '51040',
    active: true,
  },
  {
    id: 'pc-att-bonus',
    code: 'ATTENDANCE_BONUS',
    label: 'Attendance / Punctuality Bonus',
    kind: 'Earning',
    calcMode: 'FIXED',
    defaultValue: 1500,
    isCodeWage: false,
    pfApplicable: false,
    esicApplicable: true,
    ptApplicable: true,
    tdsTaxable: true,
    proratable: false,
    billableToClient: true,
    glCode: '51045',
    active: true,
  },
  {
    id: 'pc-canteen-ded',
    code: 'CANTEEN_DED',
    label: 'Subsidized Canteen / Transport Recovery',
    kind: 'Deduction',
    calcMode: 'FIXED',
    defaultValue: 0,
    isCodeWage: false,
    pfApplicable: false,
    esicApplicable: false,
    ptApplicable: false,
    tdsTaxable: false,
    proratable: false,
    billableToClient: false,
    glCode: '21080',
    active: true,
  },
];

export const readPayComponents = (): PayComponentDef[] => {
  const saved = storageRepo.getJson<PayComponentDef[] | null>(PAY_COMPONENTS_STORAGE_KEY, null);
  return Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_PAY_COMPONENTS;
};

export const writePayComponents = (list: PayComponentDef[]): void => {
  storageRepo.setJson(PAY_COMPONENTS_STORAGE_KEY, list);
  notifyAuxStoreChanged(PAY_COMPONENTS_STORAGE_KEY);
};

/** Pure, safe evaluator for a PayComponentDef (zero eval, deterministic) */
export const evaluatePayComponentAmount = (
  def: PayComponentDef,
  ctx: {
    basic: number;
    monthlyGross: number;
    payableDays: number;
    totalDays: number;
    overrideValue?: number;
  }
): number => {
  if (!def.active) return 0;
  const val = ctx.overrideValue ?? def.defaultValue;
  let raw = 0;

  if (def.calcMode === 'FIXED') {
    raw = val;
  } else if (def.calcMode === 'PCT_OF_BASIC') {
    raw = (ctx.basic * val) / 100;
  } else if (def.calcMode === 'PCT_OF_GROSS') {
    raw = (ctx.monthlyGross * val) / 100;
  } else if (def.calcMode === 'PER_DAY') {
    raw = val * ctx.payableDays;
  }

  if (def.proratable && def.calcMode !== 'PER_DAY' && ctx.totalDays > 0) {
    raw = (raw * ctx.payableDays) / ctx.totalDays;
  }

  if (def.floorAmount !== undefined) raw = Math.max(def.floorAmount, raw);
  if (def.capAmount !== undefined && def.capAmount > 0) raw = Math.min(def.capAmount, raw);
  return Math.max(0, Math.round(raw));
};

export const usePayComponentRegistry = () => {
  const [components, setComponents] = useState<PayComponentDef[]>(readPayComponents);

  useEffect(() => {
    const sync = (): void => setComponents(readPayComponents());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const upsertComponent = (comp: PayComponentDef): void => {
    const prev = readPayComponents();
    const exists = prev.some((c) => c.id === comp.id || c.code === comp.code);
    const next = exists
      ? prev.map((c) => (c.id === comp.id || c.code === comp.code ? comp : c))
      : [...prev, comp];
    setComponents(next);
    writePayComponents(next);
  };

  const deleteComponent = (id: string): void => {
    const next = readPayComponents().filter((c) => c.id !== id);
    setComponents(next);
    writePayComponents(next);
  };

  return { components, upsertComponent, deleteComponent };
};
