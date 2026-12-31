// ============================================================================
// Apxio HRMS — Immutable One-Time Clickwrap e-Sign Audit Store
// Persisted in `apxio_clickwrap_esign_v1` (auto-bundled in JSON Backup Vault)
// Rules:
//   • Employee e-Sign is one-time & immutable (cannot undo or overwrite timestamp).
//   • Employee can Flag Error on any form/letter without altering signed timestamps.
//   • Only HR Ops / Super Admin can Request Re-Sign (archives prior signature & bumps version).
// ============================================================================

import { useEffect, useState } from 'react';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';

export type ClickwrapDocKind = 'joiningKit' | 'letter';
export type ClickwrapStatus = 'Signed' | 'Re-Sign Requested' | 'Discrepancy Flagged';

export interface ClickwrapArchiveEntry {
  version: number;
  signedAtIso: string;
  auditHash: string;
  signerName: string;
  replacedReason?: string;
}

export interface ClickwrapSignatureRecord {
  id: string;
  associateId: string;
  empCodeOrRef: string;
  signerName: string;
  docKind: ClickwrapDocKind;
  docKey: string;
  docTitle: string;
  signedAtIso: string;
  auditHash: string;
  version?: number;
  status?: ClickwrapStatus;
  discrepancyNote?: string;
  discrepancyFlaggedAtIso?: string;
  reSignReason?: string;
  reSignRequestedBy?: string;
  reSignRequestedAtIso?: string;
  previousSignatures?: ClickwrapArchiveEntry[];
}

export const CLICKWRAP_STORAGE_KEY = 'apxio_clickwrap_esign_v1';

/** Deterministic FNV-1a 32-bit verification fingerprint for tamper-evident audit footers */
const computeSignatureHash = (payload: string): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `APX-SIG-${(h >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
};

export const loadClickwrapSignatures = (): ClickwrapSignatureRecord[] => {
  try {
    const raw = storageRepo.getItem(CLICKWRAP_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ClickwrapSignatureRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const persistClickwrapSignatures = (records: ClickwrapSignatureRecord[]): void => {
  try {
    storageRepo.setItem(CLICKWRAP_STORAGE_KEY, JSON.stringify(records));
    notifyAuxStoreChanged(CLICKWRAP_STORAGE_KEY);
  } catch {
    // Ignore storage quota issues
  }
};

export const isSignatureLocked = (rec?: ClickwrapSignatureRecord | null): boolean => {
  if (!rec || !rec.signedAtIso) return false;
  return rec.status !== 'Re-Sign Requested';
};

export const findClickwrapSignature = (
  associateId: string,
  docKind: ClickwrapDocKind,
  docKey: string,
  list?: ClickwrapSignatureRecord[]
): ClickwrapSignatureRecord | undefined => {
  const pool = list ?? loadClickwrapSignatures();
  return pool.find(
    (r) => r.associateId === associateId && r.docKind === docKind && r.docKey === docKey
  );
};

export const useClickwrapSignatures = () => {
  const [signatures, setSignaturesState] = useState<ClickwrapSignatureRecord[]>(
    loadClickwrapSignatures
  );

  useEffect(() => {
    const sync = (): void => setSignaturesState(loadClickwrapSignatures());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  /**
   * One-time immutable e-Sign:
   * - If already signed and NOT unlocked via HR `requestReSign`, returns the original immutable record unchanged.
   * - If HR requested a re-sign, increments version and locks the new signature permanently.
   */
  const recordSignature = (params: {
    associateId: string;
    empCodeOrRef: string;
    signerName: string;
    docKind: ClickwrapDocKind;
    docKey: string;
    docTitle: string;
  }): ClickwrapSignatureRecord => {
    const currentList = loadClickwrapSignatures();
    const existing = currentList.find(
      (r) =>
        r.associateId === params.associateId &&
        r.docKind === params.docKind &&
        r.docKey === params.docKey
    );

    // Immutable guard: do NOT overwrite an already-signed record unless HR explicitly requested re-sign
    if (existing && existing.signedAtIso && existing.status !== 'Re-Sign Requested') {
      return existing;
    }

    const signedAtIso = new Date().toISOString();
    const nextVersion = existing
      ? Math.max(1, (existing.version ?? 1) + (existing.status === 'Re-Sign Requested' ? 1 : 0))
      : 1;
    const auditHash = computeSignatureHash(
      `${params.associateId}|${params.empCodeOrRef}|${params.docKind}|${params.docKey}|v${nextVersion}|${signedAtIso}`
    );
    const rec: ClickwrapSignatureRecord = {
      id: `sig-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      ...params,
      signedAtIso,
      auditHash,
      version: nextVersion,
      status: 'Signed',
      previousSignatures: existing?.previousSignatures,
    };
    const next = [
      rec,
      ...currentList.filter(
        (r) =>
          !(
            r.associateId === params.associateId &&
            r.docKind === params.docKind &&
            r.docKey === params.docKey
          )
      ),
    ];
    setSignaturesState(next);
    persistClickwrapSignatures(next);
    return rec;
  };

  /** Employee flags an error on a form/letter without modifying any existing signature timestamp */
  const flagSignatureDiscrepancy = (params: {
    associateId: string;
    empCodeOrRef: string;
    signerName: string;
    docKind: ClickwrapDocKind;
    docKey: string;
    docTitle: string;
    note: string;
  }): ClickwrapSignatureRecord => {
    const currentList = loadClickwrapSignatures();
    const existing = currentList.find(
      (r) =>
        r.associateId === params.associateId &&
        r.docKind === params.docKind &&
        r.docKey === params.docKey
    );
    const nowIso = new Date().toISOString();
    const updated: ClickwrapSignatureRecord = existing
      ? {
          ...existing,
          status: 'Discrepancy Flagged',
          discrepancyNote: params.note.trim(),
          discrepancyFlaggedAtIso: nowIso,
        }
      : {
          id: `sig-flg-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          associateId: params.associateId,
          empCodeOrRef: params.empCodeOrRef,
          signerName: params.signerName,
          docKind: params.docKind,
          docKey: params.docKey,
          docTitle: params.docTitle,
          signedAtIso: '',
          auditHash: '',
          version: 1,
          status: 'Discrepancy Flagged',
          discrepancyNote: params.note.trim(),
          discrepancyFlaggedAtIso: nowIso,
        };

    const next = [
      updated,
      ...currentList.filter(
        (r) =>
          !(
            r.associateId === params.associateId &&
            r.docKind === params.docKind &&
            r.docKey === params.docKey
          )
      ),
    ];
    setSignaturesState(next);
    persistClickwrapSignatures(next);
    return updated;
  };

  /** HR Ops / Super Admin unlocks a fresh e-Sign cycle while archiving prior signature(s) for audit trail */
  const requestReSign = (params: {
    associateId: string;
    empCodeOrRef: string;
    signerName: string;
    docKind: ClickwrapDocKind;
    docKey: string;
    docTitle: string;
    reason: string;
    requestedBy: string;
  }): ClickwrapSignatureRecord => {
    const currentList = loadClickwrapSignatures();
    const existing = currentList.find(
      (r) =>
        r.associateId === params.associateId &&
        r.docKind === params.docKind &&
        r.docKey === params.docKey
    );
    const nowIso = new Date().toISOString();
    const prevArchive: ClickwrapArchiveEntry[] = [...(existing?.previousSignatures ?? [])];
    if (existing && existing.signedAtIso && existing.auditHash) {
      prevArchive.unshift({
        version: existing.version ?? 1,
        signedAtIso: existing.signedAtIso,
        auditHash: existing.auditHash,
        signerName: existing.signerName,
        replacedReason: params.reason.trim(),
      });
    }

    const updated: ClickwrapSignatureRecord = {
      id: existing?.id ?? `sig-req-${Date.now()}`,
      associateId: params.associateId,
      empCodeOrRef: params.empCodeOrRef,
      signerName: params.signerName,
      docKind: params.docKind,
      docKey: params.docKey,
      docTitle: params.docTitle,
      signedAtIso: '',
      auditHash: '',
      version: existing?.version ?? 1,
      status: 'Re-Sign Requested',
      reSignReason: params.reason.trim(),
      reSignRequestedBy: params.requestedBy,
      reSignRequestedAtIso: nowIso,
      previousSignatures: prevArchive,
    };

    const next = [
      updated,
      ...currentList.filter(
        (r) =>
          !(
            r.associateId === params.associateId &&
            r.docKind === params.docKind &&
            r.docKey === params.docKey
          )
      ),
    ];
    setSignaturesState(next);
    persistClickwrapSignatures(next);
    return updated;
  };

  /** Retained for internal admin/reset compatibility only — ESS employees cannot call revoke */
  const revokeSignature = (
    associateId: string,
    docKind: ClickwrapDocKind,
    docKey: string
  ): void => {
    const next = loadClickwrapSignatures().filter(
      (r) =>
        !(r.associateId === associateId && r.docKind === docKind && r.docKey === docKey)
    );
    setSignaturesState(next);
    persistClickwrapSignatures(next);
  };

  const getSignature = (
    associateId: string,
    docKind: ClickwrapDocKind,
    docKey: string
  ): ClickwrapSignatureRecord | undefined =>
    findClickwrapSignature(associateId, docKind, docKey, signatures);

  return {
    signatures,
    recordSignature,
    flagSignatureDiscrepancy,
    requestReSign,
    revokeSignature,
    getSignature,
  };
};
