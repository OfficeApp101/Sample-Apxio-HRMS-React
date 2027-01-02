// ============================================================================
// Apxio HRMS — Isolated Advisors / Independent Consultants Store
// Stored separately in `apxio_consultants_v1` (bundled in JSON Backup).
// Supports monthly invoice submission, payout ledger & quarterly Form 16A.
// ============================================================================
import { useEffect, useState } from 'react';
import type { Associate, PayrollCycle } from '../types/hrms.types';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';
export const CONSULTANTS_STORAGE_KEY = 'apxio_consultants_v1';
export interface AdvisorInvoiceRecord {
  id: string;
  advisorId: string;
  advisorName: string;
  cycle: PayrollCycle;
  invoiceNo: string;
  invoiceDate: string;
  deliverableSummary: string;
  retainerFee: number;
  /** Taxable & chargeable reimbursement claimed for this cycle (optional) */
  reimbursementAmount?: number;
  reimbursementNote?: string;
  gstAmount: number;
  grossInvoiceValue: number;
  tdsRate: number;
  tdsAmount: number;
  netPayable: number;
  /** Client billing fee breakdown pulled from mapped ClientAccount */
  clientServiceFee?: number;
  reimbursementServiceFee?: number;
  clientBillableTotal?: number;
  status: 'Submitted' | 'Approved' | 'Paid' | 'Rejected' | 'Revision Requested';
  /** Client SPOC revision query remarks when status is 'Revision Requested' */
  revisionRemarks?: string;
  /** Immutable Client SPOC approval stamp for billing pack audit trail */
  clientApprovedBy?: string;
  clientApprovedAt?: string;
  approvalCertRef?: string;
  deliverableSignedOff?: boolean;
  utrRef?: string;
  paidOn?: string;
  form16AQuarter?: string;
  form16AStatus?: 'Pending' | 'Issued';
}
export type AdvisorReimbursementCategory =
  | 'Travel & Conveyance'
  | 'Hotel & Stay'
  | 'Client Meal / Per Diem'
  | 'Telecom & Data'
  | 'Miscellaneous';
export interface AdvisorReimbursementRecord {
  id: string;
  advisorId: string;
  advisorName: string;
  clientId?: string;
  clientName?: string;
  cycle: PayrollCycle;
  expenseDate: string;
  category: AdvisorReimbursementCategory;
  description: string;
  amount: number;
  /** Client-level reimbursement service fee % pulled from ClientAccount */
  clientReimbFeePercent: number;
  clientReimbFeeAmount: number;
  clientBillableTotal: number;
  status: 'Submitted' | 'Approved' | 'Rejected' | 'Paid';
  submittedOn: string;
  approvedBy?: string;
  billedInvoiceNo?: string;
  paidOn?: string;
  utrRef?: string;
}
export interface ConsultantsBundle {
  advisors: Associate[];
  invoices: AdvisorInvoiceRecord[];
  reimbursements: AdvisorReimbursementRecord[];
}
const EMPTY_BUNDLE: ConsultantsBundle = {
  advisors: [],
  invoices: [],
  reimbursements: [],
};
export const readConsultantsBundle = (): ConsultantsBundle => {
  try {
    const raw = storageRepo.getItem(CONSULTANTS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_BUNDLE };
    const parsed = JSON.parse(raw) as Partial<ConsultantsBundle>;
    return {
      advisors: Array.isArray(parsed.advisors) ? parsed.advisors : [],
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
      reimbursements: Array.isArray(parsed.reimbursements) ? parsed.reimbursements : [],
    };
  } catch {
    return { ...EMPTY_BUNDLE };
  }
};
const dedupeActiveAdvisorInvoices = (
  invoices: AdvisorInvoiceRecord[]
): AdvisorInvoiceRecord[] => {
  const rank: Record<AdvisorInvoiceRecord['status'], number> = {
    Paid: 4,
    Approved: 3,
    Submitted: 2,
    'Revision Requested': 1,
    Rejected: 0,
  };
  const bestByKey = new Map<string, AdvisorInvoiceRecord>();
  invoices.forEach((inv) => {
    if (inv.status === 'Rejected') return;
    const key = `${inv.advisorId}::${inv.cycle.trim().toLowerCase()}`;
    const prev = bestByKey.get(key);
    if (!prev || rank[inv.status] > rank[prev.status]) {
      bestByKey.set(key, inv);
    }
  });
  const keepIds = new Set(Array.from(bestByKey.values()).map((i) => i.id));
  return invoices.filter((inv) => inv.status === 'Rejected' || keepIds.has(inv.id));
};
export const writeConsultantsBundle = (bundle: ConsultantsBundle): void => {
  try {
    const cleanBundle: ConsultantsBundle = {
      ...bundle,
      invoices: dedupeActiveAdvisorInvoices(bundle.invoices ?? []),
    };
    storageRepo.setItem(CONSULTANTS_STORAGE_KEY, JSON.stringify(cleanBundle));
    notifyAuxStoreChanged(CONSULTANTS_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors
  }
};
export const useConsultants = () => {
  const [bundle, setBundle] = useState<ConsultantsBundle>(() => readConsultantsBundle());
  useEffect(() => {
    const onAux = (e: Event) => {
      const detail = (e as CustomEvent<{ key?: string }>).detail;
      if (!detail?.key || detail.key === CONSULTANTS_STORAGE_KEY || detail.key === 'restore') {
        setBundle(readConsultantsBundle());
      }
    };
    window.addEventListener(AUX_UPDATED_EVENT, onAux);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, onAux);
  }, []);
  const updateBundle = (updater: (prev: ConsultantsBundle) => ConsultantsBundle): void => {
    setBundle((prev) => {
      const next = updater(prev);
      writeConsultantsBundle(next);
      return next;
    });
  };
  return {
    bundle,
    advisors: bundle.advisors,
    invoices: bundle.invoices,
    reimbursements: bundle.reimbursements ?? [],
    updateBundle,
  };
};