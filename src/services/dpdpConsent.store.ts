// ============================================================================
// Apxio HRMS — DPDP Act 2023 Consent Ledger, Retention & Anonymization Store
// Persisted in `apxio_dpdp_consent_v1` (auto-bundled in JSON Backup Vault).
// Tracks purpose-wise consent ahead of the May 13, 2027 compliance milestone.
// ============================================================================

import { useEffect, useState } from 'react';
import type { Associate, AtsCandidate } from '../types/hrms.types';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';

export const DPDP_CONSENT_STORAGE_KEY = 'apxio_dpdp_consent_v1';
export const DPDP_MILESTONE_ISO = '2027-05-13';
export const ANONYMIZED_NAME_MARKER = 'Anonymized Candidate';

export type DpdpPurposeKey =
  | 'mandatory_employment_notice'
  | 'employment_payroll'
  | 'kyc_bgv'
  | 'client_sharing'
  | 'group_insurance'
  | 'alumni_opportunities'
  | 'opt_whatsapp_non_statutory'
  | 'opt_directory_photo'
  | 'opt_internal_analytics';

export const DPDP_OPTIONAL_PURPOSES: Array<{ key: DpdpPurposeKey; title: string; desc: string }> = [
  {
    key: 'opt_whatsapp_non_statutory',
    title: 'Non-Statutory WhatsApp / SMS Updates',
    desc: 'Receive optional non-urgent announcements, festival greetings, and community alerts on WhatsApp/SMS.',
  },
  {
    key: 'opt_directory_photo',
    title: 'Internal Directory Photo Display',
    desc: 'Show your profile photo inside internal team directories (ID card and statutory forms remain unaffected).',
  },
  {
    key: 'opt_internal_analytics',
    title: 'Optional Wellness & Partner Offers',
    desc: 'Receive optional partner wellness benefits and anonymized workplace feedback surveys.',
  },
  {
    key: 'alumni_opportunities',
    title: 'Post-Exit Redeployment & Alumni Alerts',
    desc: 'Optional outreach for future staffing contracts or redeployment opportunities after contract closure.',
  },
];

export interface DpdpRightsRequestEntry {
  id: string;
  subjectId: string;
  subjectRef: string;
  subjectName: string;
  portalType: 'associate' | 'coreTeam' | 'advisor';
  requestType: 'Access' | 'Correction' | 'Erasure';
  details: string;
  status: 'Open' | 'Resolved';
  createdAtIso: string;
}

export interface DpdpPurposeMeta {
  key: DpdpPurposeKey;
  title: string;
  desc: string;
  mandatoryForPayroll: boolean;
}

export const DPDP_PURPOSES: DpdpPurposeMeta[] = [
  {
    key: 'employment_payroll',
    title: 'Employment & Statutory Payroll Processing',
    desc: 'Salary processing, EPFO, ESIC, PT, LWF, TDS Form 16/24Q & bank NEFT transfers.',
    mandatoryForPayroll: true,
  },
  {
    key: 'kyc_bgv',
    title: 'KYC & Background Verification',
    desc: 'PAN, masked Aadhaar, bank verification & authorized BGV / Police checks.',
    mandatoryForPayroll: true,
  },
  {
    key: 'client_sharing',
    title: 'Principal Employer Deployment Sharing',
    desc: 'Sharing compliance muster, ID card & attendance logs with assigned Client SPOC.',
    mandatoryForPayroll: true,
  },
  {
    key: 'group_insurance',
    title: 'Group Insurance Enrollment (GMC / GPA / WC / GTL)',
    desc: 'Sharing employee & nominated dependent details with empanelled insurers.',
    mandatoryForPayroll: false,
  },
  {
    key: 'alumni_opportunities',
    title: 'Future Staffing & Redeployment Alerts',
    desc: 'Optional outreach for new contracts or redeployment opportunities post-exit.',
    mandatoryForPayroll: false,
  },
];

export interface DpdpConsentEntry {
  id: string;
  subjectType: 'associate' | 'coreTeam' | 'candidate' | 'advisor';
  subjectId: string;
  subjectRef: string;
  subjectName: string;
  purpose: DpdpPurposeKey;
  status: 'Granted' | 'Withdrawn';
  version: string;
  source: 'ESS' | 'Pre-Joining' | 'HR Ops';
  updatedAtIso: string;
  note?: string;
}

export interface DpdpPolicyConfig {
  noticeVersion: string;
  droppedCandidateRetentionDays: number;
  statutoryRecordsRetentionYears: number;
  grievanceOfficerName: string;
  grievanceOfficerEmail: string;
}

export interface DpdpStorePayload {
  policy: DpdpPolicyConfig;
  consents: DpdpConsentEntry[];
  rightsRequests?: DpdpRightsRequestEntry[];
}

export const DEFAULT_DPDP_POLICY: DpdpPolicyConfig = {
  noticeVersion: 'v1.0 (DPDP Act 2023)',
  droppedCandidateRetentionDays: 90,
  statutoryRecordsRetentionYears: 8,
  grievanceOfficerName: 'Data Protection / Grievance Officer',
  grievanceOfficerEmail: 'privacy@apxio.in',
};

const loadPayload = (): DpdpStorePayload => {
  try {
    const raw = storageRepo.getItem(DPDP_CONSENT_STORAGE_KEY);
    if (!raw) return { policy: { ...DEFAULT_DPDP_POLICY }, consents: [] };
    const parsed = JSON.parse(raw) as Partial<DpdpStorePayload>;
    return {
      policy: { ...DEFAULT_DPDP_POLICY, ...(parsed.policy ?? {}) },
      consents: Array.isArray(parsed.consents) ? parsed.consents : [],
      rightsRequests: Array.isArray(parsed.rightsRequests) ? parsed.rightsRequests : [],
    };
  } catch {
    return { policy: { ...DEFAULT_DPDP_POLICY }, consents: [] };
  }
};

const savePayload = (payload: DpdpStorePayload): void => {
  try {
    storageRepo.setItem(DPDP_CONSENT_STORAGE_KEY, JSON.stringify(payload));
    notifyAuxStoreChanged(DPDP_CONSENT_STORAGE_KEY);
  } catch {
    // Ignore storage quota issues
  }
};

// ---------------- Pure Helpers (Zero React, Vitest-friendly) ----------------

export const isCandidateAnonymized = (cand: Pick<AtsCandidate, 'fullName' | 'mobileNumber' | 'notes'>): boolean =>
  cand.fullName === ANONYMIZED_NAME_MARKER ||
  cand.mobileNumber === 'XXXXXXXXXX' ||
  Boolean(cand.notes?.includes('[PII Anonymized under DPDP'));

export const daysBetweenIso = (fromIso: string, toIso: string): number | null => {
  const s = new Date(`${fromIso}T00:00:00`).getTime();
  const e = new Date(`${toIso}T00:00:00`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e)) return null;
  return Math.floor((e - s) / 86_400_000);
};

export const findRetentionExpiredCandidates = (
  candidates: AtsCandidate[],
  retentionDays: number,
  todayIso: string
): AtsCandidate[] => {
  const safeDays = Math.max(1, Math.round(retentionDays));
  return candidates.filter((c) => {
    if (c.stage !== 'Dropped') return false;
    if (isCandidateAnonymized(c)) return false;
    const baseDate = c.createdAt || todayIso;
    const age = daysBetweenIso(baseDate, todayIso);
    return age !== null && age >= safeDays;
  });
};

/** Irreversibly scrubs personal identifiers while keeping anonymized recruitment metrics intact */
export const anonymizeCandidateRecord = (
  cand: AtsCandidate,
  todayIso: string
): AtsCandidate => ({
  ...cand,
  fullName: ANONYMIZED_NAME_MARKER,
  mobileNumber: 'XXXXXXXXXX',
  email: 'anonymized@redacted.local',
  panNumber: undefined,
  notes: `[PII Anonymized under DPDP on ${todayIso}]`,
});

export const getLatestConsentStatus = (
  consents: DpdpConsentEntry[],
  subjectId: string,
  purpose: DpdpPurposeKey
): DpdpConsentEntry | undefined =>
  consents.find((c) => c.subjectId === subjectId && c.purpose === purpose);

export const computeDpdpReadinessSummary = (params: {
  associates: Associate[];
  candidates: AtsCandidate[];
  consents: DpdpConsentEntry[];
  retentionDays: number;
  todayIso: string;
}): {
  daysToMilestone: number;
  totalConfirmed: number;
  associatesWithAnyConsent: number;
  activeWithdrawnCount: number;
  expiredDroppedCount: number;
  alreadyAnonymizedCount: number;
} => {
  const { associates, candidates, consents, retentionDays, todayIso } = params;
  const daysRaw = daysBetweenIso(todayIso, DPDP_MILESTONE_ISO);
  const confirmed = associates.filter((a) => a.status !== 'Pre-Joining');
  const consentedIds = new Set(
    consents.filter((c) => c.status === 'Granted').map((c) => c.subjectId)
  );
  const associatesWithAnyConsent = confirmed.filter((a) => consentedIds.has(a.id)).length;

  const latestKeySeen = new Set<string>();
  let activeWithdrawnCount = 0;
  consents.forEach((c) => {
    const k = `${c.subjectId}::${c.purpose}`;
    if (latestKeySeen.has(k)) return;
    latestKeySeen.add(k);
    if (c.status === 'Withdrawn') activeWithdrawnCount += 1;
  });

  const expiredDroppedCount = findRetentionExpiredCandidates(
    candidates,
    retentionDays,
    todayIso
  ).length;
  const alreadyAnonymizedCount = candidates.filter(isCandidateAnonymized).length;

  return {
    daysToMilestone: daysRaw === null ? 0 : Math.max(0, daysRaw),
    totalConfirmed: confirmed.length,
    associatesWithAnyConsent,
    activeWithdrawnCount,
    expiredDroppedCount,
    alreadyAnonymizedCount,
  };
};

/** Builds a portable Data Principal Access Dossier JSON (DPDP Right to Access) */
export const buildDataPrincipalDossier = (
  associate: Associate,
  consents: DpdpConsentEntry[],
  exportedAtIso: string
): { filename: string; content: string } => {
  const ascConsents = consents.filter((c) => c.subjectId === associate.id);
  const payload = {
    standard: 'DPDP Act 2023 — Data Principal Access Export',
    exportedAtIso,
    principal: {
      empCode: associate.empCode,
      applicationRef: associate.applicationRef,
      fullName: associate.fullName,
      gender: associate.gender,
      dob: associate.dob,
      email: associate.email,
      mobileNumber: associate.mobileNumber,
      residentialAddress: associate.residentialAddress,
      role: associate.role,
      clientName: associate.clientName,
      location: associate.location,
      state: associate.state,
      joiningDate: associate.joiningDate,
      contractEndDate: associate.contractEndDate,
      status: associate.status,
      monthlyGross: associate.monthlyGross,
      panNumber: associate.panNumber,
      uanNumber: associate.uanNumber,
      esicNumber: associate.esicNumber,
      bankAccountLast4: associate.bankAccountLast4,
      ifscCode: associate.ifscCode,
      familyMembers: associate.familyMembers,
    },
    consentHistory: ascConsents,
  };
  const safeRef = (associate.empCode || associate.applicationRef || associate.id).replace(/[^a-zA-Z0-9_-]/g, '');
  return {
    filename: `Apxio_DPDP_Data_Dossier_${safeRef}.json`,
    content: JSON.stringify(payload, null, 2),
  };
};

/** Returns true if the Data Principal has acknowledged the active Privacy Notice version */
export const hasAcknowledgedNoticeVersion = (
  consents: DpdpConsentEntry[],
  subjectId: string,
  noticeVersion: string
): boolean =>
  consents.some(
    (c) =>
      c.subjectId === subjectId &&
      c.purpose === 'mandatory_employment_notice' &&
      c.status === 'Granted' &&
      c.version === noticeVersion
  );

// ---------------- React Hook ----------------

export const useDpdpConsentStore = () => {
  const [state, setState] = useState<DpdpStorePayload>(loadPayload);

  useEffect(() => {
    const sync = (): void => setState(loadPayload());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const updatePolicy = (patch: Partial<DpdpPolicyConfig>): void => {
    const cur = loadPayload();
    const next: DpdpStorePayload = {
      ...cur,
      policy: { ...cur.policy, ...patch },
    };
    setState(next);
    savePayload(next);
  };

  const recordConsent = (params: {
    subjectType: 'associate' | 'coreTeam' | 'candidate' | 'advisor';
    subjectId: string;
    subjectRef: string;
    subjectName: string;
    purpose: DpdpPurposeKey;
    status: 'Granted' | 'Withdrawn';
    source: 'ESS' | 'Pre-Joining' | 'HR Ops';
    note?: string;
  }): DpdpConsentEntry => {
    const cur = loadPayload();
    const entry: DpdpConsentEntry = {
      id: `dpdp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      subjectType: params.subjectType,
      subjectId: params.subjectId,
      subjectRef: params.subjectRef,
      subjectName: params.subjectName,
      purpose: params.purpose,
      status: params.status,
      version: cur.policy.noticeVersion,
      source: params.source,
      updatedAtIso: new Date().toISOString(),
      note: params.note?.trim() || undefined,
    };
    const next: DpdpStorePayload = {
      ...cur,
      consents: [entry, ...cur.consents],
    };
    setState(next);
    savePayload(next);
    return entry;
  };

  const submitRightsRequest = (params: {
    subjectId: string;
    subjectRef: string;
    subjectName: string;
    portalType: 'associate' | 'coreTeam' | 'advisor';
    requestType: 'Access' | 'Correction' | 'Erasure';
    details: string;
  }): DpdpRightsRequestEntry => {
    const cur = loadPayload();
    const entry: DpdpRightsRequestEntry = {
      id: `dpdp-req-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      ...params,
      status: 'Open',
      createdAtIso: new Date().toISOString(),
    };
    const next: DpdpStorePayload = {
      ...cur,
      rightsRequests: [entry, ...(cur.rightsRequests ?? [])],
    };
    setState(next);
    savePayload(next);
    return entry;
  };

  return {
    policy: state.policy,
    consents: state.consents,
    rightsRequests: state.rightsRequests ?? [],
    updatePolicy,
    recordConsent,
    submitRightsRequest,
  };
};
