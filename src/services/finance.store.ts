// ============================================================================
// Apxio HRMS — Consolidated Domain Store (finance.store.ts)
// Unified from: netPaySheets.store.ts, bankUtr.store.ts, commercialExtras.store.ts, taxProofs.store.ts, dispatchQueue.store.ts
// ============================================================================

import type { NetPayReviewSheet } from '../engine/netPaySheet.engine';
import { csvQuote as csvEsc } from '../engine/formatters';
import type { Associate, PayrollCycle } from '../types/hrms.types';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { readMasterRules } from './masterRules.store';
import { storageRepo } from './storageRepository';
import { useEffect, useState } from 'react';

// ============================================================================
// SECTION: netPaySheets.store.ts
// ============================================================================

// ============================================================================
// Apxio HRMS — Reactive NetPay Review Sheets Store (`apxio_netpay_sheets_v1`)
// Automatically included in JSON Backup via Stage 8A `auxiliaryStore.ts`!
// ============================================================================


export const NETPAY_SHEETS_KEY = 'apxio_netpay_sheets_v1';

export const loadNetPaySheets = (): NetPayReviewSheet[] => {
  try {
    const raw = storageRepo.getItem(NETPAY_SHEETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as NetPayReviewSheet[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const persistNetPaySheets = (sheets: NetPayReviewSheet[]): void => {
  try {
    storageRepo.setItem(NETPAY_SHEETS_KEY, JSON.stringify(sheets));
    notifyAuxStoreChanged(NETPAY_SHEETS_KEY);
  } catch {
    // Ignore storage quota issues
  }
};

/** Shared reactive hook keeping Payroll Engine, Client Billing & Client Portal synced */
export const useNetPaySheets = () => {
  const [sheets, setSheetsState] = useState<NetPayReviewSheet[]>(loadNetPaySheets);

  useEffect(() => {
    const sync = (): void => setSheetsState(loadNetPaySheets());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const updateSheets = (
    updater: (prev: NetPayReviewSheet[]) => NetPayReviewSheet[]
  ): void => {
    const next = updater(loadNetPaySheets());
    setSheetsState(next);
    persistNetPaySheets(next);
  };

  const getSheetForInvoice = (invoiceId?: string | null): NetPayReviewSheet | undefined =>
    invoiceId ? sheets.find((s) => s.invoiceId === invoiceId) : undefined;

  return {
    sheets,
    updateSheets,
    getSheetForInvoice,
  };
};

// ============================================================================
// SECTION: bankUtr.store.ts
// ============================================================================

export interface BankUtrStamp {
  cycle: string;
  empCode: string;
  utrRef: string;
  amount: number;
  reconciledAt: string;
  status: 'Credited' | 'Bounced';
}

export const BANK_UTR_STORAGE_KEY = 'apxio_bank_utr_stamps_v1';
const UTR_EVENT = 'apxio-bank-utr-changed';

export const makeUtrKey = (cycle: string, empCode: string): string =>
  `${cycle.trim().toLowerCase()}::${empCode.trim().toLowerCase()}`;

export const readBankUtrMap = (): Record<string, BankUtrStamp> => {
  try {
    const raw = storageRepo.getItem(BANK_UTR_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, BankUtrStamp>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const stampBankUtrsForCycle = (
  cycle: string,
  rows: { empCode: string; utrRef: string; amount: number; status: 'Credited' | 'Bounced' }[]
): number => {
  const prev = readBankUtrMap();
  const next = { ...prev };
  const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
  let stamped = 0;

  rows.forEach((r) => {
    if (!r.empCode?.trim()) return;
    const key = makeUtrKey(cycle, r.empCode);
    if (r.status === 'Credited' && r.utrRef?.trim()) {
      next[key] = {
        cycle,
        empCode: r.empCode.trim(),
        utrRef: r.utrRef.trim().toUpperCase(),
        amount: r.amount,
        reconciledAt: nowStr,
        status: 'Credited',
      };
      stamped += 1;
    } else if (r.status === 'Bounced') {
      next[key] = {
        cycle,
        empCode: r.empCode.trim(),
        utrRef: r.utrRef?.trim() || 'BOUNCED',
        amount: r.amount,
        reconciledAt: nowStr,
        status: 'Bounced',
      };
    }
  });

  try {
    storageRepo.setItem(BANK_UTR_STORAGE_KEY, JSON.stringify(next));
    notifyAuxStoreChanged(BANK_UTR_STORAGE_KEY);
    window.dispatchEvent(new Event(UTR_EVENT));
  } catch {
    // Ignore quota errors
  }
  return stamped;
};

export const useBankUtrStamps = () => {
  const [utrMap, setUtrMap] = useState<Record<string, BankUtrStamp>>(readBankUtrMap);

  useEffect(() => {
    const sync = (): void => setUtrMap(readBankUtrMap());
    window.addEventListener(UTR_EVENT, sync);
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => {
      window.removeEventListener(UTR_EVENT, sync);
      window.removeEventListener(AUX_UPDATED_EVENT, sync);
    };
  }, []);

  const getUtrStamp = (cycle: string, empCode?: string): BankUtrStamp | null => {
    if (!empCode) return null;
    return utrMap[makeUtrKey(cycle, empCode)] ?? null;
  };

  return { utrMap, getUtrStamp };
};

// ============================================================================
// SECTION: commercialExtras.store.ts
// ============================================================================

// ============================================================================
// Apxio HRMS — Client Role/Hourly/Shift Rate Cards & Parent PAN Credit Limits
// Persisted in `apxio_rate_cards_v1` & `apxio_credit_limits_v1` (Lossless Backup)
// ============================================================================


export type RateCardUnit =
  | 'Fixed Monthly / Asc'
  | '% Markup on CTC'
  | 'Hourly Rate (₹/hr)'
  | 'Shift Rate (₹/shift)';

export interface ClientRateCard {
  id: string;
  clientId: string;
  clientName: string;
  roleOrGrade: string;
  unit: RateCardUnit;
  rateValue: number;
  standardUnitsPerMonth: number; // e.g. 168 hrs, 26 shifts, or 1 month
  overtimeMultiplier: number; // e.g. 1.5x or 2.0x
  notes?: string;
}

export interface ParentCreditLimit {
  panNumber: string; // 10-char Corporate PAN
  creditLimitInr: number;
  manualCreditHold: boolean;
  holdNote?: string;
}

export const RATE_CARDS_KEY = 'apxio_rate_cards_v1';
export const CREDIT_LIMITS_KEY = 'apxio_credit_limits_v1';

const loadJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = storageRepo.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

export const useCommercialExtras = () => {
  const [rateCards, setRateCardsState] = useState<ClientRateCard[]>(() =>
    loadJson<ClientRateCard[]>(RATE_CARDS_KEY, [])
  );
  const [creditLimits, setCreditLimitsState] = useState<Record<string, ParentCreditLimit>>(() =>
    loadJson<Record<string, ParentCreditLimit>>(CREDIT_LIMITS_KEY, {})
  );

  useEffect(() => {
    const sync = (): void => {
      setRateCardsState(loadJson<ClientRateCard[]>(RATE_CARDS_KEY, []));
      setCreditLimitsState(loadJson<Record<string, ParentCreditLimit>>(CREDIT_LIMITS_KEY, {}));
    };
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const updateRateCards = (updater: (prev: ClientRateCard[]) => ClientRateCard[]): void => {
    const next = updater(loadJson<ClientRateCard[]>(RATE_CARDS_KEY, []));
    setRateCardsState(next);
    try {
      storageRepo.setItem(RATE_CARDS_KEY, JSON.stringify(next));
      notifyAuxStoreChanged(RATE_CARDS_KEY);
    } catch {
      // Ignore storage quota issues
    }
  };

  const upsertCreditLimit = (panNumber: string, patch: Partial<ParentCreditLimit>): void => {
    const cleanPan = panNumber.trim().toUpperCase();
    if (!cleanPan) return;
    const prev = loadJson<Record<string, ParentCreditLimit>>(CREDIT_LIMITS_KEY, {});
    const existing = prev[cleanPan] ?? {
      panNumber: cleanPan,
      creditLimitInr: readMasterRules().commercial.defaultCreditLimitInr,
      manualCreditHold: false,
    };
    const next = {
      ...prev,
      [cleanPan]: { ...existing, ...patch, panNumber: cleanPan },
    };
    setCreditLimitsState(next);
    try {
      storageRepo.setItem(CREDIT_LIMITS_KEY, JSON.stringify(next));
      notifyAuxStoreChanged(CREDIT_LIMITS_KEY);
    } catch {
      // Ignore storage quota issues
    }
  };

  return {
    rateCards,
    updateRateCards,
    creditLimits,
    upsertCreditLimit,
  };
};

// ============================================================================
// SECTION: taxProofs.store.ts
// ============================================================================

// ============================================================================
// Apxio HRMS — ESS Tax Investment Proof Metadata Store (80C / 80D / HRA / Other)
// File blobs live in IndexedDB (`tax_proofs`); metadata lives in localStorage
// under `apxio_tax_proof_meta_v1` (auto-bundled in JSON Backup via auxiliaryStore).
// ============================================================================


export type TaxProofCategory = '80C' | '80D' | 'HRA Rent' | 'Other';
export type TaxProofStatus = 'Submitted' | 'Verified' | 'Rejected';

export interface TaxProofRecord {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  fyLabel: string;
  category: TaxProofCategory;
  description: string;
  declaredAmount: number;
  landlordPan?: string;
  fileName?: string;
  sizeBytes?: number;
  uploadedAt: string;
  status: TaxProofStatus;
  reviewedBy?: string;
  reviewedOn?: string;
  rejectReason?: string;
}

export const TAX_PROOFS_STORAGE_KEY = 'apxio_tax_proof_meta_v1';

export const loadTaxProofs = (): TaxProofRecord[] => {
  try {
    const raw = storageRepo.getItem(TAX_PROOFS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TaxProofRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const persistTaxProofs = (items: TaxProofRecord[]): void => {
  try {
    storageRepo.setItem(TAX_PROOFS_STORAGE_KEY, JSON.stringify(items));
    notifyAuxStoreChanged(TAX_PROOFS_STORAGE_KEY);
  } catch {
    // Ignore storage quota issues
  }
};

export const summarizeAssociateProofs = (
  proofs: TaxProofRecord[],
  associateId: string
): {
  total: number;
  submitted: number;
  verified: number;
  rejected: number;
  verified80C: number;
  verified80D: number;
  verifiedHra: number;
} => {
  const mine = proofs.filter((p) => p.associateId === associateId);
  return {
    total: mine.length,
    submitted: mine.filter((p) => p.status === 'Submitted').length,
    verified: mine.filter((p) => p.status === 'Verified').length,
    rejected: mine.filter((p) => p.status === 'Rejected').length,
    verified80C: mine
      .filter((p) => p.status === 'Verified' && p.category === '80C')
      .reduce((s, p) => s + p.declaredAmount, 0),
    verified80D: mine
      .filter((p) => p.status === 'Verified' && p.category === '80D')
      .reduce((s, p) => s + p.declaredAmount, 0),
    verifiedHra: mine
      .filter((p) => p.status === 'Verified' && p.category === 'HRA Rent')
      .reduce((s, p) => s + p.declaredAmount, 0),
  };
};

export const useTaxProofs = () => {
  const [proofs, setProofsState] = useState<TaxProofRecord[]>(loadTaxProofs);

  useEffect(() => {
    const sync = (): void => setProofsState(loadTaxProofs());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const updateProofs = (updater: (prev: TaxProofRecord[]) => TaxProofRecord[]): void => {
    const next = updater(loadTaxProofs());
    setProofsState(next);
    persistTaxProofs(next);
  };

  return { proofs, updateProofs };
};

// ============================================================================
// SECTION: dispatchQueue.store.ts
// ============================================================================

// ============================================================================
// Apxio HRMS — Bulk Payslip & HR Letter Dispatch Queue Store
// Persisted in `apxio_dispatch_queue_v1` (auto-bundled in JSON Backup Vault).
// Detects missing contact details -> flags Failed rows & exports Manual Pack CSV.
// ============================================================================


export const DISPATCH_QUEUE_STORAGE_KEY = 'apxio_dispatch_queue_v1';

export type DispatchChannel = 'Email' | 'WhatsApp' | 'SMS' | 'ESS Portal';
export type DispatchDocKind = 'Payslip' | 'HR Letter';
export type DispatchStatus = 'Queued' | 'Sent' | 'Delivered' | 'Bounced' | 'Failed';

export interface DispatchQueueItem {
  id: string;
  batchId: string;
  docKind: DispatchDocKind;
  docTitle: string;
  cycle: PayrollCycle;
  channel: DispatchChannel;
  associateId: string;
  empCode: string;
  associateName: string;
  clientName: string;
  recipientContact: string;
  status: DispatchStatus;
  attempts: number;
  failureReason?: string;
  updatedAtIso: string;
}

const EMAIL_SIMPLE_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const loadQueue = (): DispatchQueueItem[] => {
  try {
    const raw = storageRepo.getItem(DISPATCH_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DispatchQueueItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveQueue = (items: DispatchQueueItem[]): void => {
  try {
    storageRepo.setItem(DISPATCH_QUEUE_STORAGE_KEY, JSON.stringify(items));
    notifyAuxStoreChanged(DISPATCH_QUEUE_STORAGE_KEY);
  } catch {
    // Ignore storage quota issues
  }
};

// ---------------- Pure Helpers (Zero React, Vitest-friendly) ----------------

export const validateDispatchContact = (
  asc: Pick<Associate, 'email' | 'mobileNumber' | 'empCode' | 'status'>,
  channel: DispatchChannel
): { valid: boolean; contact: string; error?: string } => {
  if (channel === 'Email') {
    const em = (asc.email ?? '').trim();
    if (!em || !EMAIL_SIMPLE_REGEX.test(em)) {
      return {
        valid: false,
        contact: em || 'MISSING EMAIL',
        error: 'Missing or invalid email address on Associate 360° profile',
      };
    }
    return { valid: true, contact: em };
  }
  if (channel === 'WhatsApp' || channel === 'SMS') {
    const mob = (asc.mobileNumber ?? '').replace(/\D/g, '');
    if (mob.length < 10) {
      return {
        valid: false,
        contact: mob || 'MISSING MOBILE',
        error: `Missing valid 10-digit ${channel} mobile number`,
      };
    }
    return { valid: true, contact: `+91 ${mob.slice(-10)}` };
  }
  // ESS Portal only requires active Associate ID
  if (!asc.empCode && asc.status === 'Pre-Joining') {
    return {
      valid: false,
      contact: 'NO EMP CODE',
      error: 'Pre-Joining associate has not been assigned Day-1 Associate ID yet',
    };
  }
  return { valid: true, contact: `ESS (${asc.empCode || 'PORTAL'})` };
};

export const buildDispatchBatch = (params: {
  associates: Associate[];
  docKind: DispatchDocKind;
  docTitle: string;
  cycle: PayrollCycle;
  channel: DispatchChannel;
  simulateSend?: boolean;
  nowIso?: string;
}): DispatchQueueItem[] => {
  const {
    associates,
    docKind,
    docTitle,
    cycle,
    channel,
    simulateSend = true,
    nowIso = new Date().toISOString(),
  } = params;
  const batchId = `dsp-${Date.now()}`;

  return associates.map((asc, idx) => {
    const check = validateDispatchContact(asc, channel);
    const status: DispatchStatus = !check.valid
      ? 'Failed'
      : simulateSend
      ? 'Sent'
      : 'Queued';
    return {
      id: `${batchId}-${idx}-${asc.id}`,
      batchId,
      docKind,
      docTitle,
      cycle,
      channel,
      associateId: asc.id,
      empCode: asc.empCode || asc.applicationRef || 'DRAFT',
      associateName: asc.fullName,
      clientName: asc.clientName,
      recipientContact: check.contact,
      status,
      attempts: simulateSend || !check.valid ? 1 : 0,
      failureReason: check.error,
      updatedAtIso: nowIso,
    };
  });
};

export const computeDispatchStats = (
  items: DispatchQueueItem[]
): { total: number; sent: number; failed: number; queued: number } => ({
  total: items.length,
  sent: items.filter((i) => i.status === 'Sent' || i.status === 'Delivered').length,
  failed: items.filter((i) => i.status === 'Failed' || i.status === 'Bounced').length,
  queued: items.filter((i) => i.status === 'Queued').length,
});

export const computeDetailedDispatchStats = (
  items: DispatchQueueItem[]
): { total: number; sent: number; delivered: number; bounced: number; failed: number; queued: number } => ({
  ...computeDispatchStats(items),
  delivered: items.filter((i) => i.status === 'Delivered').length,
  bounced: items.filter((i) => i.status === 'Bounced').length,
});


export const buildFailedDispatchManualPackCsv = (
  items: DispatchQueueItem[]
): { filename: string; content: string; rowCount: number } => {
  const failed = items.filter((i) => i.status === 'Failed' || i.status === 'Bounced');
  const header =
    'BatchId,DocKind,DocTitle,Cycle,Channel,EmpCode,AssociateName,ClientName,ContactFound,Attempts,FailureReason,UpdatedAt';
  const rows = failed.map((f) =>
    [
      f.batchId,
      f.docKind,
      csvEsc(f.docTitle),
      csvEsc(f.cycle),
      f.channel,
      f.empCode,
      csvEsc(f.associateName),
      csvEsc(f.clientName),
      csvEsc(f.recipientContact),
      f.attempts,
      csvEsc(f.failureReason || 'Delivery failed'),
      f.updatedAtIso,
    ].join(',')
  );
  const dateTag = new Date().toISOString().slice(0, 10);
  return {
    filename: `Apxio_Failed_Dispatch_Manual_Pack_${dateTag}.csv`,
    content: [header, ...rows].join('\n'),
    rowCount: failed.length,
  };
};

// ---------------- React Hook ----------------

export const useDispatchQueue = () => {
  const [queue, setQueue] = useState<DispatchQueueItem[]>(loadQueue);

  useEffect(() => {
    const sync = (): void => setQueue(loadQueue());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const updateQueue = (updater: (prev: DispatchQueueItem[]) => DispatchQueueItem[]): void => {
    const next = updater(loadQueue());
    setQueue(next);
    saveQueue(next);
  };

  return { queue, updateQueue };
};