// ============================================================================
// Apxio HRMS — Shared Client Hiring Requests & ATS Requisitions Store
// Persisted in `apxio_ats_requisitions_v1` with live cross-tab/cross-view sync
// ============================================================================

import { useEffect, useState } from 'react';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';

export interface RecruiterSeatSplit {
  recruiterName: string;
  seats: number;
}

export interface ClientRequisition {
  id: string;
  reqCode: string;
  clientId: string;
  clientName: string;
  roleTitle: string;
  location: string;
  openings: number;
  budgetMonthlyCtc: number;
  budgetNote?: string;
  priority: 'Normal' | 'High' | 'Urgent';
  targetDate: string;
  status: 'Open' | 'Closed';
  /** Primary recruiter assigned by Recruitment Lead / Super Admin */
  assignedRecruiter?: string;
  /** Multi-recruiter pod / seat split for high-volume (e.g. 100-seat) requisitions */
  recruiterSplits?: RecruiterSeatSplit[];
  /** Optional HR Ops SPOC (configured inside Edit modal if needed) */
  assignedHrOps?: string;
  requestedByClient?: boolean;
  /** True when auto-created from an Early Attrition F&F under client guarantee */
  isFreeReplacement?: boolean;
  replacesEmpCode?: string;
  createdOn?: string;
}

export const getRecruitersForReq = (r: ClientRequisition): string[] => {
  const names: string[] = [];
  if (r.recruiterSplits && r.recruiterSplits.length > 0) {
    r.recruiterSplits.forEach((s) => {
      if (s.recruiterName?.trim()) names.push(s.recruiterName.trim());
    });
  }
  if (r.assignedRecruiter?.trim() && !names.includes(r.assignedRecruiter.trim())) {
    names.unshift(r.assignedRecruiter.trim());
  }
  return names;
};

export const REQ_STORAGE_KEY = 'apxio_ats_requisitions_v1';

export const loadRequisitions = (): ClientRequisition[] => {
  try {
    const raw = storageRepo.getItem(REQ_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ClientRequisition[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const persistRequisitions = (list: ClientRequisition[]): void => {
  try {
    storageRepo.setItem(REQ_STORAGE_KEY, JSON.stringify(list));
    notifyAuxStoreChanged(REQ_STORAGE_KEY);
  } catch {
    // Ignore storage quota issues
  }
};

export const useRequisitions = () => {
  const [requisitions, setRequisitionsState] = useState<ClientRequisition[]>(loadRequisitions);

  useEffect(() => {
    const sync = (): void => setRequisitionsState(loadRequisitions());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const updateRequisitions = (
    updater: (prev: ClientRequisition[]) => ClientRequisition[]
  ): void => {
    const next = updater(loadRequisitions());
    setRequisitionsState(next);
    persistRequisitions(next);
  };

  return { requisitions, updateRequisitions };
};
