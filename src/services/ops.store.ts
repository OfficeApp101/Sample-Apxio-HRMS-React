// ============================================================================
// Apxio HRMS — Consolidated Domain Store (ops.store.ts)
// Unified from: assets.store.ts, maternity.store.ts, resignations.store.ts, clraLicences.store.ts, stage6Ops.store.ts
// ============================================================================
import type { FnfRecord, IndianState, PayrollCycle } from '../types/hrms.types';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { readMasterRules } from './masterRules.store';
import { storageRepo } from './storageRepository';
import { useEffect, useState } from 'react';
// ============================================================================
// SECTION: assets.store.ts
// ============================================================================
// ============================================================================
// Apxio HRMS — Associate Asset & Uniform Issuance Register Store
// Persisted in `apxio_asset_register_v1` (auto-bundled in JSON Backup!)
// ============================================================================
export type AssetCategory =
  | 'Laptop / IT Hardware'
  | 'Client ID / Access Badge'
  | 'Corporate SIM / Mobile'
  | 'Uniform / Safety Kit'
  | 'Site Keys / Tools'
  | 'Other Asset';
export type AssetStatus = 'Issued' | 'Returned' | 'Damaged / Lost';
export interface IssuedAsset {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  clientId: string;
  clientName: string;
  category: AssetCategory;
  itemName: string;
  serialOrTagNo: string;
  issueDate: string; // YYYY-MM-DD
  returnDate?: string;
  assetValue: number; // ₹ replacement / recovery value
  status: AssetStatus;
  /** Phase 7: Custody ownership split (Agency vs Client-owned hardware/badges) */
  ownerType?: 'Agency' | 'Client';
  /** Physical condition recorded at handover */
  conditionOnIssue?: 'New' | 'Good' | 'Minor Wear';
  /** Digital ESS handover acknowledgement stamp */
  handoverSignedAt?: string;
  handoverSignedBy?: string;
  notes?: string;
}
export const ASSET_STORAGE_KEY = 'apxio_asset_register_v1';
export const ASSET_CATEGORIES: AssetCategory[] = [
  'Laptop / IT Hardware',
  'Client ID / Access Badge',
  'Corporate SIM / Mobile',
  'Uniform / Safety Kit',
  'Site Keys / Tools',
  'Other Asset',
];
export const loadIssuedAssets = (): IssuedAsset[] => {
  try {
    const raw = storageRepo.getItem(ASSET_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as IssuedAsset[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
export const persistIssuedAssets = (list: IssuedAsset[]): void => {
  try {
    storageRepo.setItem(ASSET_STORAGE_KEY, JSON.stringify(list));
    notifyAuxStoreChanged(ASSET_STORAGE_KEY);
  } catch {
    // Ignore storage quota issues
  }
};
export const useIssuedAssets = () => {
  const [assets, setAssetsState] = useState<IssuedAsset[]>(loadIssuedAssets);
  useEffect(() => {
    const sync = (): void => setAssetsState(loadIssuedAssets());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);
  const updateAssets = (updater: (prev: IssuedAsset[]) => IssuedAsset[]): void => {
    const next = updater(loadIssuedAssets());
    setAssetsState(next);
    persistIssuedAssets(next);
  };
  /** Returns unreturned or damaged/lost assets + total recovery value for an associate (used by F&F NOC) */
  const getPendingAssetsForAssociate = (associateId: string) => {
    const pending = assets.filter(
      (a) => a.associateId === associateId && a.status !== 'Returned'
    );
    const totalRecoveryValue = pending.reduce((s, a) => s + Math.max(0, a.assetValue), 0);
    return { pending, totalRecoveryValue };
  };
  return { assets, updateAssets, getPendingAssetsForAssociate };
};
// ============================================================================
// SECTION: maternity.store.ts
// ============================================================================
// ============================================================================
// Apxio HRMS — 26-Week Maternity Benefit Act (1961) Tracker Store
// Persisted in `apxio_maternity_cases_v1` (auto-bundled in JSON Backup!)
// ============================================================================
export type MaternityBenefitType =
  | '26 Weeks (1st / 2nd Child)'
  | '12 Weeks (3rd+ Child / Adoption)'
  | '6 Weeks (Miscarriage / Medical)';
export interface MaternityCase {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  clientId: string;
  clientName: string;
  benefitType: MaternityBenefitType;
  startDate: string; // YYYY-MM-DD
  expectedReturnDate: string; // YYYY-MM-DD
  durationWeeks: number;
  worked80DaysVerified: boolean;
  /** True if Client contract reimburses Maternity Leave cost; false = Agency absorbs (0 billable days) */
  clientPassThroughBilling: boolean;
  /** Phase 7: Auto-routed benefit payer (ESIC pays cash benefit if IP covered, preventing double-pay) */
  payerType?: 'Employer' | 'ESIC';
  /** Mandatory ₹3,500 Medical Bonus u/s 64 CoSS 2020 when no free pre/post-natal care provided */
  medicalBonusInr?: number;
  /** Pre-delivery weeks taken (capped at 8 wks for 26w cases, 6 wks for 12w cases) */
  preDeliveryWeeks?: number;
  /** Linked ATS Temporary Replacement Requisition code (optional) */
  backfillReqCode?: string;
  /** Post-RTW statutory entitlements (2 nursing breaks/day, optional WFH u/s 60(5)) */
  nursingBreaksEnabled?: boolean;
  wfhExtensionApproved?: boolean;
  status: 'Active' | 'Completed';
  notes?: string;
}
export const MATERNITY_STORAGE_KEY = 'apxio_maternity_cases_v1';
export const getMaternityWeeks = (type: MaternityBenefitType): number => {
  if (type.startsWith('26')) return 26;
  if (type.startsWith('12')) return 12;
  return 6;
};
export const calcMaternityReturnIso = (startIso: string, weeks: number): string => {
  const d = new Date(`${startIso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return startIso;
  d.setDate(d.getDate() + weeks * 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
};
export const loadMaternityCases = (): MaternityCase[] => {
  try {
    const raw = storageRepo.getItem(MATERNITY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as MaternityCase[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
export const persistMaternityCases = (cases: MaternityCase[]): void => {
  try {
    storageRepo.setItem(MATERNITY_STORAGE_KEY, JSON.stringify(cases));
    notifyAuxStoreChanged(MATERNITY_STORAGE_KEY);
  } catch {
    // Ignore storage quota issues
  }
};
export const useMaternityCases = () => {
  const [cases, setCasesState] = useState<MaternityCase[]>(loadMaternityCases);
  useEffect(() => {
    const sync = (): void => setCasesState(loadMaternityCases());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);
  const updateCases = (updater: (prev: MaternityCase[]) => MaternityCase[]): void => {
    const next = updater(loadMaternityCases());
    setCasesState(next);
    persistMaternityCases(next);
  };
  return { cases, updateCases };
};
// ============================================================================
// SECTION: resignations.store.ts
// ============================================================================
// ============================================================================
// Apxio HRMS — Resignation, Revoke & Client F&F Clearance Approval Store
// Flow:
//   Associate ESS (Submit / Revoke) -> Client Portal (Approve w/ Full F&F Form
//   or Reject / Approve Revocation) -> Agency F&F Queue (Single or Bulk Create F&F)
// Persisted in `apxio_resignations_v1` (auto-bundled in JSON Backup Vault).
// ============================================================================
export type ResignationStatus =
  | 'Pending Client Review'
  | 'Client Approved'
  | 'Client Rejected'
  | 'Revocation Requested'
  | 'Revoked'
  | 'F&F Created';
export interface ClientFnfClearanceInput {
  confirmedLwd: string;
  exitReason: FnfRecord['exitReason'];
  exitMode: NonNullable<FnfRecord['exitMode']>;
  workedDaysInExitMonth: number;
  overrideUnavailedEl: boolean;
  unavailedLeaveDays: number;
  noticeShortfallDays: number;
  noticeRecoveryWaived: boolean;
  additionalRecovery: number;
  additionalRecoveryReason: string;
  bonusApplicable: boolean;
  gratuityApplicable: boolean;
  clientNocCleared: boolean;
  assetCleared: boolean;
  idCardReturned: boolean;
  opsCleared: boolean;
  managerRemarks: string;
  approvedBy: string;
  approvedOn: string;
}
export interface ResignationRequest {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  clientId: string;
  clientName: string;
  submittedOn: string;
  proposedLwd: string;
  exitReason: FnfRecord['exitReason'];
  noticeNote: string;
  handoverSummary: string;
  status: ResignationStatus;
  revokeReason?: string;
  clientRejectionReason?: string;
  clientClearance?: ClientFnfClearanceInput;
  linkedFnfId?: string;
}
export const RESIGNATIONS_STORAGE_KEY = 'apxio_resignations_v1';
export const loadResignations = (): ResignationRequest[] => {
  try {
    const raw = storageRepo.getItem(RESIGNATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ResignationRequest[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
export const persistResignations = (list: ResignationRequest[]): void => {
  try {
    storageRepo.setItem(RESIGNATIONS_STORAGE_KEY, JSON.stringify(list));
    notifyAuxStoreChanged(RESIGNATIONS_STORAGE_KEY);
  } catch {
    // Ignore storage quota issues
  }
};
export const useResignations = () => {
  const [resignations, setResignationsState] = useState<ResignationRequest[]>(loadResignations);
  useEffect(() => {
    const sync = (): void => setResignationsState(loadResignations());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);
  const updateResignations = (
    updater: (prev: ResignationRequest[]) => ResignationRequest[]
  ): void => {
    const next = updater(loadResignations());
    setResignationsState(next);
    persistResignations(next);
  };
  return { resignations, updateResignations };
};
// ============================================================================
// SECTION: clraLicences.store.ts
// ============================================================================
export interface ClraSiteLicence {
  id: string;
  clientId: string;
  clientName: string;
  locationLabel: string;
  state: IndianState;
  formVNumber: string;
  formVILicenceNo: string;
  maxHeadcountCap: number;
  validFrom: string;
  expiryDate: string;
  remarks?: string;
}
/**
 * State-wise CLRA worker threshold (20 vs 50) under State Amendments & OSH Code 2020.
 * States amended to 50 workers: Maharashtra, Gujarat, Karnataka, Haryana, Rajasthan,
 * Uttar Pradesh, Madhya Pradesh, Andhra Pradesh, Telangana, Tamil Nadu, Punjab, Bihar.
 * Default for remaining states: 20 workers.
 */
export const getClraStateThreshold = (state: string): number => {
  const { clraFiftyWorkerStates, clraEnhancedThreshold, clraDefaultThreshold } =
    readMasterRules().commercial;
  return clraFiftyWorkerStates.includes(state) ? clraEnhancedThreshold : clraDefaultThreshold;
};
export const CLRA_STORAGE_KEY = 'apxio_clra_licences_v1';
const CLRA_EVENT = 'apxio-clra-licences-changed';
export const loadClraLicences = (): ClraSiteLicence[] => {
  try {
    const raw = storageRepo.getItem(CLRA_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ClraSiteLicence[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
export const saveClraLicences = (list: ClraSiteLicence[]): void => {
  try {
    storageRepo.setItem(CLRA_STORAGE_KEY, JSON.stringify(list));
    notifyAuxStoreChanged(CLRA_STORAGE_KEY);
    window.dispatchEvent(new Event(CLRA_EVENT));
  } catch {
    // Ignore storage quota issues
  }
};
export const useClraLicences = () => {
  const [licences, setLicences] = useState<ClraSiteLicence[]>(loadClraLicences);
  useEffect(() => {
    const sync = (): void => setLicences(loadClraLicences());
    window.addEventListener(CLRA_EVENT, sync);
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => {
      window.removeEventListener(CLRA_EVENT, sync);
      window.removeEventListener(AUX_UPDATED_EVENT, sync);
    };
  }, []);
  const upsertLicence = (item: ClraSiteLicence): void => {
    const prev = loadClraLicences();
    const idx = prev.findIndex(
      (x) =>
        x.id === item.id ||
        (x.clientId === item.clientId &&
          x.locationLabel.toLowerCase() === item.locationLabel.toLowerCase())
    );
    const next =
      idx >= 0 ? prev.map((x, i) => (i === idx ? item : x)) : [item, ...prev];
    setLicences(next);
    saveClraLicences(next);
  };
  const deleteLicence = (id: string): void => {
    const next = loadClraLicences().filter((x) => x.id !== id);
    setLicences(next);
    saveClraLicences(next);
  };
  return { licences, upsertLicence, deleteLicence };
};
// ============================================================================
// SECTION: stage6Ops.store.ts
// ============================================================================
// ============================================================================
// Apxio HRMS — Stage 6 Operational Stores (Commercial, Governance & DBT)
// Auto-registered in `auxiliaryStore.ts` for lossless JSON Backup / Restore:
//   1. Free-Replacement Guarantee Pipeline (`apxio_replacements_v1`)
//   2. Recruiter / Sub-Vendor Commission Ledger (`apxio_incentives_v1`)
//   3. 3-Step Absconding Notice Escalation Trail (`apxio_absconding_notices_v1`)
//   4. BGV / Police / Medical Expiry Tracker (`apxio_compliance_expiries_v1`)
//   5. NAPS / NATS Govt. DBT Stipend Tracker (`apxio_naps_dbt_v1`)
// ============================================================================
export const REPLACEMENTS_STORAGE_KEY = 'apxio_replacements_v1';
export const INCENTIVES_STORAGE_KEY = 'apxio_incentives_v1';
export const ABSCONDING_STORAGE_KEY = 'apxio_absconding_notices_v1';
export const COMPLIANCE_EXPIRIES_STORAGE_KEY = 'apxio_compliance_expiries_v1';
export const NAPS_DBT_STORAGE_KEY = 'apxio_naps_dbt_v1';
// -------- Pure Date & Status Helpers (Zero React, testable in Node) --------
export const addDaysToIso = (isoDate: string, days: number): string => {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
};
export interface ReplacementCase {
  id: string;
  replacesAssociateId: string;
  replacesEmpCode: string;
  replacesName: string;
  fnfId?: string;
  clientId: string;
  clientName: string;
  role: string;
  tenureDays: number;
  guaranteeDays: number;
  guaranteeDeadline: string;
  openedOn: string;
  replacementAssociateId?: string;
  replacementEmpCode?: string;
  replacementName?: string;
  closedOn?: string;
  status: 'Open' | 'Candidate Sourced' | 'Closed - Day 1 Confirmed' | 'Expired / CN Issued';
  notes?: string;
}
export interface IncentiveEntry {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  clientId: string;
  clientName: string;
  payeeType: 'Recruiter' | 'Sub-Vendor';
  payeeName: string;
  joiningDate: string;
  guaranteeDays: number;
  unlockDate: string;
  amountInr: number;
  manualStatus?: 'Paid' | 'Voided';
  paidOn?: string;
  payoutRef?: string;
  notes?: string;
}
export type ComputedIncentiveStatus =
  | 'Pending Guarantee'
  | 'Payable'
  | 'Paid'
  | 'Clawback Voided';
export const computeIncentiveStatus = (
  entry: IncentiveEntry,
  todayIso: string,
  exitedWithinGuarantee = false
): ComputedIncentiveStatus => {
  if (entry.manualStatus === 'Voided' || exitedWithinGuarantee) return 'Clawback Voided';
  if (entry.manualStatus === 'Paid') return 'Paid';
  return todayIso >= entry.unlockDate ? 'Payable' : 'Pending Guarantee';
};
export interface AbscondingCase {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  clientId: string;
  clientName: string;
  absentSince: string;
  stage: 1 | 2 | 3;
  notice1Date?: string;
  notice2Date?: string;
  finalNoticeDate?: string;
  status: 'Active Escalation' | 'Resumed Duty' | 'Escalated to F&F';
  remarks?: string;
}
export type ComplianceCheckType =
  | 'BGV'
  | 'Police Verification'
  | 'Medical Fitness'
  | 'Safety Induction';
export interface ComplianceExpiryEntry {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  clientName: string;
  checkType: ComplianceCheckType;
  vendorOrAuthority: string;
  issuedDate: string;
  expiryDate: string;
  certRef: string;
  notes?: string;
}
export const computeExpiryStatus = (
  expiryDate: string,
  todayIso: string,
  warnWindowDays = 30
): 'Valid' | 'Renewal Due' | 'Expired' => {
  if (!expiryDate) return 'Renewal Due';
  const expMs = new Date(`${expiryDate}T00:00:00`).getTime();
  const nowMs = new Date(`${todayIso}T00:00:00`).getTime();
  if (Number.isNaN(expMs) || Number.isNaN(nowMs)) return 'Renewal Due';
  const diffDays = Math.ceil((expMs - nowMs) / 86_400_000);
  if (diffDays < 0) return 'Expired';
  if (diffDays <= warnWindowDays) return 'Renewal Due';
  return 'Valid';
};
export interface NapsDbtEntry {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  clientName: string;
  cycle: PayrollCycle;
  totalStipend: number;
  govtDbtShare: number;
  claimStatus: 'Pending' | 'Claimed' | 'Credited';
  portalRef: string;
  creditedDate?: string;
}
const loadList = <T,>(key: string): T[] => {
  try {
    const raw = storageRepo.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as T[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
const saveList = <T,>(key: string, items: T[]): void => {
  try {
    storageRepo.setItem(key, JSON.stringify(items));
    notifyAuxStoreChanged(key);
  } catch {
    // Ignore storage quota issues
  }
};
const useAuxList = <T,>(key: string) => {
  const [items, setItems] = useState<T[]>(() => loadList<T>(key));
  useEffect(() => {
    const sync = (): void => setItems(loadList<T>(key));
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, [key]);
  const update = (updater: (prev: T[]) => T[]): void => {
    const next = updater(loadList<T>(key));
    setItems(next);
    saveList(key, next);
  };
  return [items, update] as const;
};
export const useReplacementCases = () => {
  const [replacements, updateReplacements] = useAuxList<ReplacementCase>(REPLACEMENTS_STORAGE_KEY);
  return { replacements, updateReplacements };
};
export const useIncentiveLedger = () => {
  const [incentives, updateIncentives] = useAuxList<IncentiveEntry>(INCENTIVES_STORAGE_KEY);
  return { incentives, updateIncentives };
};
export const useAbscondingCases = () => {
  const [abscondingCases, updateAbscondingCases] = useAuxList<AbscondingCase>(ABSCONDING_STORAGE_KEY);
  return { abscondingCases, updateAbscondingCases };
};
export const loadComplianceExpiries = (): ComplianceExpiryEntry[] =>
  loadList<ComplianceExpiryEntry>(COMPLIANCE_EXPIRIES_STORAGE_KEY);
export const useComplianceExpiries = () => {
  const [expiries, updateExpiries] = useAuxList<ComplianceExpiryEntry>(COMPLIANCE_EXPIRIES_STORAGE_KEY);
  return { expiries, updateExpiries };
};
export const useNapsDbtLedger = () => {
  const [dbtEntries, updateDbtEntries] = useAuxList<NapsDbtEntry>(NAPS_DBT_STORAGE_KEY);
  return { dbtEntries, updateDbtEntries };
};