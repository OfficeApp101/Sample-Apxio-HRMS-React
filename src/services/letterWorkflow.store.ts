// ============================================================================
// Apxio HRMS — Gated HR Letter Visibility, Request, Multi-Issuance & Discrepancy Store
// Rules:
//   • All 12 HR letters (including Conditional Offer & Appointment) are on-request / HR-issued.
//   • Repeatable letters (Extension, Appraisal, Transfer, Show-Cause) store EACH issuance (#1, #2, #3...)
//     as its own separate record so all issued letters remain visible & e-signable in ESS.
//   • Revising an occurrence bumps its `version` (v1 -> v2) without losing prior occurrences.
// Persisted in `apxio_letter_workflow_v1` (auto-bundled in JSON Backup Vault).
// ============================================================================

import { useEffect, useState } from 'react';
import type { AnyLetterKey } from '../types/hrms.types';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';

export type LetterWorkflowStatus =
  | 'Requested'
  | 'Issued'
  | 'Updated - Action Required'
  | 'Accepted'
  | 'Rejected'
  | 'Discrepancy Flagged'
  | 'Client Review Pending'
  | 'Revision Requested'
  | 'Client Approved Offer';

export interface LetterWorkflowHistoryItem {
  version: number;
  occurrenceNo?: number;
  action: string;
  actor: string;
  timestampIso: string;
  note?: string;
}

export interface LetterWorkflowRecord {
  id: string;
  associateId: string;
  empCodeOrRef: string;
  associateName: string;
  clientId: string;
  clientName: string;
  letterKey: AnyLetterKey;
  letterTitle: string;
  /** Optional subtitle for custom / other consent letters */
  customSubtitle?: string;
  /** Optional consent block toggle for custom / other consent letters */
  requiresConsent?: boolean;
  /** Occurrence number for repeatable letters (#1, #2, #3...) */
  occurrenceNo?: number;
  /** Total issued count mirror for convenience */
  issueCount?: number;
  version: number;
  status: LetterWorkflowStatus;
  issuedText?: string;
  requestedBy?: string;
  requestedOn?: string;
  requestNote?: string;
  issuedBy?: string;
  issuedOn?: string;
  associateNote?: string;
  respondedOn?: string;
  clientReviewNote?: string;
  linkedFlagTicketNo?: string;
  clientApprovedBy?: string;
  clientApprovedOn?: string;
  history: LetterWorkflowHistoryItem[];
}

export const LETTER_WORKFLOW_STORAGE_KEY = 'apxio_letter_workflow_v1';

/** All 12 HR letters (including Conditional Offer & Appointment) are on-request / HR-issued only */
export const isCustomLetterKey = (key: AnyLetterKey | string): boolean =>
  typeof key === 'string' && key.startsWith('custom:');

export const DEFAULT_VISIBLE_LETTER_KEYS: ReadonlySet<AnyLetterKey> = new Set<AnyLetterKey>([]);

export const isLetterVisibleByDefault = (key: AnyLetterKey): boolean =>
  DEFAULT_VISIBLE_LETTER_KEYS.has(key);

/** Repeatable letters that store separate visible records per issuance (#1, #2, #3...) */
export const REPEATABLE_LETTER_KEYS: ReadonlySet<AnyLetterKey> = new Set<AnyLetterKey>([
  'extension',
  'appraisal',
  'transfer',
  'warning',
  'showCause',
  'secondShowCause',
]);

export const isRepeatableLetter = (key: AnyLetterKey): boolean =>
  isCustomLetterKey(key) || REPEATABLE_LETTER_KEYS.has(key);

/** Clickwrap docKey helper: keeps `letterKey` for #1 (backward-compatible) and `letterKey#N` for #2+ */
export const getLetterClickwrapKey = (
  letterKey: AnyLetterKey,
  occurrenceNo?: number
): string => (occurrenceNo && occurrenceNo > 1 ? `${letterKey}#${occurrenceNo}` : letterKey);

export const loadLetterWorkflows = (): LetterWorkflowRecord[] => {
  try {
    const raw = storageRepo.getItem(LETTER_WORKFLOW_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LetterWorkflowRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const persistLetterWorkflows = (list: LetterWorkflowRecord[]): void => {
  try {
    storageRepo.setItem(LETTER_WORKFLOW_STORAGE_KEY, JSON.stringify(list));
    notifyAuxStoreChanged(LETTER_WORKFLOW_STORAGE_KEY);
  } catch {
    // Ignore storage quota issues
  }
};

const NON_ESS_LETTER_STATUSES: ReadonlySet<LetterWorkflowStatus> = new Set<LetterWorkflowStatus>([
  'Requested',
  'Client Review Pending',
  'Revision Requested',
]);

export const isLetterIssuedToAssociate = (
  associateId: string,
  letterKey: AnyLetterKey,
  list?: LetterWorkflowRecord[]
): boolean => {
  if (isLetterVisibleByDefault(letterKey)) return true;
  const pool = list ?? loadLetterWorkflows();
  return pool.some(
    (r) =>
      r.associateId === associateId &&
      r.letterKey === letterKey &&
      !NON_ESS_LETTER_STATUSES.has(r.status)
  );
};

const getEffectiveOcc = (rec: LetterWorkflowRecord): number =>
  Math.max(1, rec.occurrenceNo ?? rec.issueCount ?? 1);

export const useLetterWorkflow = () => {
  const [records, setRecordsState] = useState<LetterWorkflowRecord[]>(loadLetterWorkflows);

  useEffect(() => {
    const sync = (): void => setRecordsState(loadLetterWorkflows());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const commit = (updater: (prev: LetterWorkflowRecord[]) => LetterWorkflowRecord[]): void => {
    const next = updater(loadLetterWorkflows());
    setRecordsState(next);
    persistLetterWorkflows(next);
  };

  /** Returns all occurrences for a given (associateId, letterKey), sorted newest (#N) first */
  const getRecordsForLetter = (
    associateId: string,
    letterKey: AnyLetterKey
  ): LetterWorkflowRecord[] =>
    records
      .filter((r) => r.associateId === associateId && r.letterKey === letterKey)
      .sort((a, b) => getEffectiveOcc(b) - getEffectiveOcc(a));

  /** Returns the latest occurrence for a given (associateId, letterKey) */
  const getRecord = (
    associateId: string,
    letterKey: AnyLetterKey
  ): LetterWorkflowRecord | undefined => getRecordsForLetter(associateId, letterKey)[0];

  /** Returns ALL issued letter records for an associate (so #1, #2, #3 all show up in ESS) */
  const getIssuedRecordsForAssociate = (associateId: string): LetterWorkflowRecord[] =>
    records
      .filter((r) => r.associateId === associateId && !NON_ESS_LETTER_STATUSES.has(r.status))
      .sort((a, b) => {
        if (a.letterKey === b.letterKey) return getEffectiveOcc(a) - getEffectiveOcc(b);
        return (b.issuedOn ?? '').localeCompare(a.issuedOn ?? '');
      });

  const requestLetter = (params: {
    associateId: string;
    empCodeOrRef: string;
    associateName: string;
    clientId: string;
    clientName: string;
    letterKey: AnyLetterKey;
    letterTitle: string;
    requestedBy: string;
    requestNote?: string;
  }): LetterWorkflowRecord => {
    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);
    let result!: LetterWorkflowRecord;
    commit((prev) => {
      const sameKey = prev.filter(
        (r) => r.associateId === params.associateId && r.letterKey === params.letterKey
      );
      const pendingReq = sameKey.find((r) => r.status === 'Requested');
      if (pendingReq) {
        result = {
          ...pendingReq,
          requestedBy: params.requestedBy,
          requestedOn: today,
          requestNote: params.requestNote?.trim() || pendingReq.requestNote,
          history: [
            {
              version: pendingReq.version,
              occurrenceNo: getEffectiveOcc(pendingReq),
              action: 'Requested',
              actor: params.requestedBy,
              timestampIso: nowIso,
              note: params.requestNote?.trim(),
            },
            ...pendingReq.history,
          ],
        };
        return prev.map((r) => (r.id === pendingReq.id ? result : r));
      }

      if (!isRepeatableLetter(params.letterKey) && sameKey.length > 0) {
        const existing = sameKey[0];
        result = {
          ...existing,
          status: 'Requested',
          requestedBy: params.requestedBy,
          requestedOn: today,
          requestNote: params.requestNote?.trim() || existing.requestNote,
          history: [
            {
              version: existing.version,
              occurrenceNo: 1,
              action: 'Requested',
              actor: params.requestedBy,
              timestampIso: nowIso,
              note: params.requestNote?.trim(),
            },
            ...existing.history,
          ],
        };
        return prev.map((r) => (r.id === existing.id ? result : r));
      }

      const nextOcc =
        sameKey.reduce((mx, r) => Math.max(mx, getEffectiveOcc(r)), 0) + 1;
      result = {
        id: `ltr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        associateId: params.associateId,
        empCodeOrRef: params.empCodeOrRef,
        associateName: params.associateName,
        clientId: params.clientId,
        clientName: params.clientName,
        letterKey: params.letterKey,
        letterTitle: params.letterTitle,
        occurrenceNo: isRepeatableLetter(params.letterKey) ? nextOcc : 1,
        issueCount: isRepeatableLetter(params.letterKey) ? nextOcc : 1,
        version: 0,
        status: 'Requested',
        requestedBy: params.requestedBy,
        requestedOn: today,
        requestNote: params.requestNote?.trim(),
        history: [
          {
            version: 0,
            occurrenceNo: isRepeatableLetter(params.letterKey) ? nextOcc : 1,
            action: 'Requested',
            actor: params.requestedBy,
            timestampIso: nowIso,
            note: params.requestNote?.trim(),
          },
        ],
      };
      return [result, ...prev];
    });
    return result;
  };

  const issueOrReissueLetter = (params: {
    associateId: string;
    empCodeOrRef: string;
    associateName: string;
    clientId: string;
    clientName: string;
    letterKey: AnyLetterKey;
    letterTitle: string;
    issuedBy: string;
    issuedText?: string;
    note?: string;
    customSubtitle?: string;
    requiresConsent?: boolean;
    /** Target a specific existing record ID when revising a specific occurrence */
    recordId?: string;
    /** 'new_issue' creates a brand-new separate visible letter (#2, #3...) without overwriting #1 */
    mode?: 'revise' | 'new_issue';
  }): LetterWorkflowRecord => {
    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);
    let result!: LetterWorkflowRecord;
    commit((prev) => {
      const sameKey = prev
        .filter((r) => r.associateId === params.associateId && r.letterKey === params.letterKey)
        .sort((a, b) => getEffectiveOcc(b) - getEffectiveOcc(a));

      const repeatable = isRepeatableLetter(params.letterKey);
      const isNewOccurrence = params.mode === 'new_issue' && repeatable;

      // Brand-new occurrence (#2, #3...) for repeatable letters -> INSERT new record, keep #1 intact!
      if (isNewOccurrence) {
        const maxOcc = sameKey.reduce((mx, r) => Math.max(mx, getEffectiveOcc(r)), 0);
        const nextOcc = maxOcc + 1;
        result = {
          id: `ltr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          associateId: params.associateId,
          empCodeOrRef: params.empCodeOrRef,
          associateName: params.associateName,
          clientId: params.clientId,
          clientName: params.clientName,
          letterKey: params.letterKey,
          letterTitle: params.letterTitle,
          ...(params.customSubtitle ? { customSubtitle: params.customSubtitle } : {}),
          ...(params.requiresConsent !== undefined ? { requiresConsent: params.requiresConsent } : {}),
          occurrenceNo: nextOcc,
          issueCount: nextOcc,
          version: 1,
          status: 'Issued',
          issuedText: params.issuedText,
          issuedBy: params.issuedBy,
          issuedOn: today,
          history: [
            {
              version: 1,
              occurrenceNo: nextOcc,
              action: `Issued New #${nextOcc} (v1)`,
              actor: params.issuedBy,
              timestampIso: nowIso,
              note: params.note?.trim(),
            },
          ],
        };
        return [result, ...prev];
      }

      const target =
        (params.recordId ? prev.find((r) => r.id === params.recordId) : undefined) ?? sameKey[0];

      if (target) {
        const occNo = getEffectiveOcc(target);
        const nextVer = target.version + 1;
        const isReissue = target.version >= 1;
        const occTag = repeatable ? `#${occNo} ` : '';
        result = {
          ...target,
          empCodeOrRef: params.empCodeOrRef,
          occurrenceNo: occNo,
          issueCount: Math.max(occNo, sameKey.length),
          version: nextVer,
          status: isReissue ? 'Updated - Action Required' : 'Issued',
          issuedText: params.issuedText ?? target.issuedText,
          issuedBy: params.issuedBy,
          issuedOn: today,
          associateNote: undefined,
          history: [
            {
              version: nextVer,
              occurrenceNo: occNo,
              action: isReissue
                ? `Re-issued Updated ${occTag}v${nextVer}`
                : `Issued ${occTag}v${nextVer}`,
              actor: params.issuedBy,
              timestampIso: nowIso,
              note: params.note?.trim(),
            },
            ...target.history,
          ],
        };
        return prev.map((r) => (r.id === target.id ? result : r));
      }

      const occTag = repeatable ? '#1 ' : '';
      result = {
        id: `ltr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        associateId: params.associateId,
        empCodeOrRef: params.empCodeOrRef,
        associateName: params.associateName,
        clientId: params.clientId,
        clientName: params.clientName,
        letterKey: params.letterKey,
        letterTitle: params.letterTitle,
        ...(params.customSubtitle ? { customSubtitle: params.customSubtitle } : {}),
        ...(params.requiresConsent !== undefined ? { requiresConsent: params.requiresConsent } : {}),
        occurrenceNo: 1,
        issueCount: 1,
        version: 1,
        status: 'Issued',
        issuedText: params.issuedText,
        issuedBy: params.issuedBy,
        issuedOn: today,
        history: [
          {
            version: 1,
            occurrenceNo: 1,
            action: `Issued ${occTag}v1`,
            actor: params.issuedBy,
            timestampIso: nowIso,
            note: params.note?.trim(),
          },
        ],
      };
      return [result, ...prev];
    });
    return result;
  };

  const respondAsAssociate = (params: {
    recordId?: string;
    associateId: string;
    empCodeOrRef: string;
    associateName: string;
    clientId: string;
    clientName: string;
    letterKey: AnyLetterKey;
    letterTitle: string;
    decision: 'Accepted' | 'Rejected' | 'Discrepancy Flagged';
    note?: string;
  }): LetterWorkflowRecord => {
    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);
    let result!: LetterWorkflowRecord;
    commit((prev) => {
      const target =
        (params.recordId ? prev.find((r) => r.id === params.recordId) : undefined) ??
        prev
          .filter((r) => r.associateId === params.associateId && r.letterKey === params.letterKey)
          .sort((a, b) => getEffectiveOcc(b) - getEffectiveOcc(a))[0];

      if (target) {
        const occNo = getEffectiveOcc(target);
        result = {
          ...target,
          status: params.decision,
          associateNote: params.note?.trim() || undefined,
          respondedOn: today,
          history: [
            {
              version: Math.max(1, target.version),
              occurrenceNo: occNo,
              action: params.decision,
              actor: params.associateName,
              timestampIso: nowIso,
              note: params.note?.trim(),
            },
            ...target.history,
          ],
        };
        return prev.map((r) => (r.id === target.id ? result : r));
      }

      result = {
        id: `ltr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        associateId: params.associateId,
        empCodeOrRef: params.empCodeOrRef,
        associateName: params.associateName,
        clientId: params.clientId,
        clientName: params.clientName,
        letterKey: params.letterKey,
        letterTitle: params.letterTitle,
        occurrenceNo: 1,
        issueCount: 1,
        version: 1,
        status: params.decision,
        associateNote: params.note?.trim() || undefined,
        respondedOn: today,
        history: [
          {
            version: 1,
            occurrenceNo: 1,
            action: params.decision,
            actor: params.associateName,
            timestampIso: nowIso,
            note: params.note?.trim(),
          },
        ],
      };
      return [result, ...prev];
    });
    return result;
  };

  const submitDraftOfferForClientReview = (params: {
    associateId: string;
    empCodeOrRef: string;
    associateName: string;
    clientId: string;
    clientName: string;
    issuedBy: string;
    issuedText: string;
    note?: string;
  }): LetterWorkflowRecord => {
    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);
    let result!: LetterWorkflowRecord;
    commit((prev) => {
      const existing = prev.find((r) => r.associateId === params.associateId && r.letterKey === 'offer');
      const nextVer = existing ? existing.version + 1 : 1;
      result = {
        id: existing?.id ?? `ltr-offer-${params.associateId}`,
        associateId: params.associateId,
        empCodeOrRef: params.empCodeOrRef,
        associateName: params.associateName,
        clientId: params.clientId,
        clientName: params.clientName,
        letterKey: 'offer',
        letterTitle: 'Conditional Offer Letter',
        occurrenceNo: 1,
        issueCount: 1,
        version: nextVer,
        status: 'Client Review Pending',
        issuedText: params.issuedText,
        issuedBy: params.issuedBy,
        issuedOn: today,
        clientReviewNote: undefined,
        history: [
          {
            version: nextVer,
            occurrenceNo: 1,
            action: `Sent Draft Offer v${nextVer} to Client Portal`,
            actor: params.issuedBy,
            timestampIso: nowIso,
            note: params.note,
          },
          ...(existing?.history ?? []),
        ],
      };
      return existing ? prev.map((r) => (r.id === existing.id ? result : r)) : [result, ...prev];
    });
    return result;
  };

  const requestOfferRevision = (params: {
    recordId: string;
    associateId: string;
    clientReviewNote: string;
    linkedFlagTicketNo?: string;
  }): void => {
    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);
    commit((prev) =>
      prev.map((r) => {
        if (r.id !== params.recordId && !(r.associateId === params.associateId && r.letterKey === 'offer')) return r;
        return {
          ...r,
          status: 'Revision Requested',
          clientReviewNote: params.clientReviewNote.trim(),
          linkedFlagTicketNo: params.linkedFlagTicketNo ?? r.linkedFlagTicketNo,
          respondedOn: today,
          history: [
            {
              version: Math.max(1, r.version),
              occurrenceNo: 1,
              action: `Requested Offer Revision${params.linkedFlagTicketNo ? ` (${params.linkedFlagTicketNo})` : ''}`,
              actor: 'Client SPOC',
              timestampIso: nowIso,
              note: params.clientReviewNote.trim(),
            },
            ...r.history,
          ],
        };
      })
    );
  };

  const resolveOfferRevision = (params: {
    recordId: string;
    associateId: string;
    issuedBy: string;
    issuedText: string;
    note?: string;
  }): void => {
    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);
    commit((prev) =>
      prev.map((r) => {
        if (r.id !== params.recordId && !(r.associateId === params.associateId && r.letterKey === 'offer')) return r;
        const nextVer = r.version + 1;
        return {
          ...r,
          status: 'Client Review Pending',
          version: nextVer,
          issuedBy: params.issuedBy,
          issuedOn: today,
          issuedText: params.issuedText,
          clientReviewNote: undefined,
          history: [
            {
              version: nextVer,
              occurrenceNo: 1,
              action: `Revised Offer v${nextVer} & Resolved Ticket — Pending Client Approval`,
              actor: params.issuedBy,
              timestampIso: nowIso,
              note: params.note,
            },
            ...r.history,
          ],
        };
      })
    );
  };

  const approveOfferForEss = (params: {
    recordId: string;
    associateId: string;
    approvedBy: string;
  }): void => {
    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);
    commit((prev) =>
      prev.map((r) => {
        if (r.id !== params.recordId && !(r.associateId === params.associateId && r.letterKey === 'offer')) return r;
        return {
          ...r,
          status: 'Issued',
          clientApprovedBy: params.approvedBy,
          clientApprovedOn: today,
          issuedOn: today,
          history: [
            {
              version: Math.max(1, r.version),
              occurrenceNo: 1,
              action: 'Client Approved Offer — Released to Associate ESS',
              actor: params.approvedBy,
              timestampIso: nowIso,
            },
            ...r.history,
          ],
        };
      })
    );
  };

  return {
    records,
    getRecord,
    getRecordsForLetter,
    getIssuedRecordsForAssociate,
    requestLetter,
    issueOrReissueLetter,
    respondAsAssociate,
    submitDraftOfferForClientReview,
    requestOfferRevision,
    resolveOfferRevision,
    approveOfferForEss,
  };
};
