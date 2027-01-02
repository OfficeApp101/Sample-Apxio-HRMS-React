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
export const DPDP_BREACH_NOTIFY_HOURS = 72;
export const DPDP_GRIEVANCE_SLA_DAYS = 90;

export type DpdpLanguageCode = 'en' | 'hi' | 'mr' | 'ta' | 'te' | 'kn' | 'bn' | 'gu';

export const DPDP_LANGUAGE_OPTIONS: ReadonlyArray<{ code: DpdpLanguageCode; label: string; nativeLabel: string }> = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी (Hindi)' },
  { code: 'mr', label: 'Marathi', nativeLabel: 'मराठी (Marathi)' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ் (Tamil)' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు (Telugu)' },
  { code: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ (Kannada)' },
  { code: 'bn', label: 'Bengali', nativeLabel: 'বাংলা (Bengali)' },
  { code: 'gu', label: 'Gujarati', nativeLabel: 'ગુજરાતી (Gujarati)' },
];

export const DPDP_LOCALIZED_NOTICES: Record<DpdpLanguageCode, { heading: string; summary: string; withdrawHint: string }> = {
  en: {
    heading: 'DPDP Act, 2023 & Rules, 2025 — Itemized Privacy Notice',
    summary: 'Your identity, KYC, tax, attendance, and bank details are processed strictly for employment, statutory payroll (EPF, ESIC, PT, LWF, TDS Form 130/138), and client deployment. Optional preferences below are OFF by default and can be withdrawn anytime in one tap.',
    withdrawHint: 'You may withdraw optional consent, nominate a representative (Sec. 14), or raise a grievance (90-day statutory SLA) at any time.',
  },
  hi: {
    heading: 'डीपीडीपी अधिनियम 2023 — गोपनीयता सूचना और सहमति',
    summary: 'आपकी पहचान, केवाईसी, कर, उपस्थिति और बैंक विवरण का उपयोग केवल वेतन, वैधानिक अनुपालन (EPF, ESIC, PT, LWF, TDS) और रोजगार उद्देश्यों के लिए किया जाता है। वैकल्पिक सहमति कभी भी एक क्लिक में वापस ली जा सकती है।',
    withdrawHint: 'आप किसी भी समय वैकल्पिक सहमति वापस ले सकते हैं, नामिती (Nominee) जोड़ सकते हैं या शिकायत दर्ज कर सकते हैं।',
  },
  mr: {
    heading: 'डीपीडीपी कायदा २०२३ — गोपनीयता सूचना व संमती',
    summary: 'तुमची ओळख, केवायसी, कर, हजेरी आणि बँक तपशील केवळ वेतन, वैधानिक पूर्तता (EPF, ESIC, PT, LWF, TDS) आणि नोकरीच्या कामासाठी वापरले जातात. ऐच्छिक संमती कधीही एका क्लिकमध्ये मागे घेता येते.',
    withdrawHint: 'तुम्ही कधीही ऐच्छिक संमती मागे घेऊ शकता, नामनिर्देशित व्यक्ती (Nominee) जोडू शकता किंवा तक्रार नोंदवू शकता.',
  },
  ta: {
    heading: 'DPDP சட்டம் 2023 — தனியுரிமை அறிவிப்பு மற்றும் ஒப்புதல்',
    summary: 'உங்கள் அடையாளம், KYC, வரி, வருகை மற்றும் வங்கி விவரங்கள் சம்பளம் மற்றும் சட்டப்பூர்வ இணக்கத்திற்காக (EPF, ESIC, PT, LWF, TDS) மட்டுமே பயன்படுத்தப்படும். விருப்ப ஒப்புதலை எப்போது வேண்டுமானாலும் திரும்பப் பெறலாம்.',
    withdrawHint: 'நீங்கள் எந்த நேரத்திலும் விருப்ப ஒப்புதலைத் திரும்பப் பெறலாம் அல்லது நியமனதாரரை (Nominee) பதிவு செய்யலாம்.',
  },
  te: {
    heading: 'DPDP చట్టం 2023 — గోప్యతా నోటీసు మరియు సమ్మతి',
    summary: 'మీ గుర్తింపు, KYC, పన్ను, హాజరు మరియు బ్యాంక్ వివరాలు జీతం మరియు చట్టబద్ధమైన (EPF, ESIC, PT, LWF, TDS) అవసరాలకు మాత్రమే ఉపయోగించబడతాయి. ఐచ్ఛిక సమ్మతిని ఎప్పుడైనా ఉపసంహరించుకోవచ్చు.',
    withdrawHint: 'మీరు ఎప్పుడైనా ఐచ్ఛిక సమ్మతిని ఉపసంహరించుకోవచ్చు లేదా నామినీని నమోదు చేయవచ్చు.',
  },
  kn: {
    heading: 'DPDP ಕಾಯ್ದೆ 2023 — ಗೌಪ್ಯತಾ ಸೂಚನೆ ಮತ್ತು ಒಪ್ಪಿಗೆ',
    summary: 'ನಿಮ್ಮ ಗುರುತು, KYC, ತೆರಿಗೆ, ಹಾಜರಾತಿ ಮತ್ತು ಬ್ಯಾಂಕ್ ವಿವರಗಳನ್ನು ವೇತನ ಮತ್ತು ಶಾಸನಬದ್ಧ ಅನುಸರಣೆಗಾಗಿ (EPF, ESIC, PT, LWF, TDS) ಮಾತ್ರ ಬಳಸಲಾಗುತ್ತದೆ. ಐಚ್ಛಿಕ ಒಪ್ಪಿಗೆಯನ್ನು ಯಾವಾಗ ಬೇಕಾದರೂ ಹಿಂಪಡೆಯಬಹುದು.',
    withdrawHint: 'ನೀವು ಯಾವಾಗ ಬೇಕಾದರೂ ಐಚ್ಛಿಕ ಒಪ್ಪಿಗೆಯನ್ನು ಹಿಂಪಡೆಯಬಹುದು ಅಥವಾ ನಾಮಿನಿಯನ್ನು ಸೇರಿಸಬಹುದು.',
  },
  bn: {
    heading: 'ডিপিডিপি আইন ২০২৩ — গোপনীয়তা বিজ্ঞপ্তি ও সম্মতি',
    summary: 'আপনার পরিচয়, কেওয়াইসি, কর, উপস্থিতি এবং ব্যাঙ্কের বিবরণ শুধুমাত্র বেতন এবং বিধিবদ্ধ কমপ্লায়েন্সের (EPF, ESIC, PT, LWF, TDS) জন্য ব্যবহৃত হয়। ঐচ্ছিক সম্মতি যেকোনো সময় প্রত্যাহার করা যাবে।',
    withdrawHint: 'আপনি যেকোনো সময় ঐচ্ছিক সম্মতি প্রত্যাহার করতে পারেন বা নমিনি যুক্ত করতে পারেন।',
  },
  gu: {
    heading: 'DPDP અધિનિયમ 2023 — ગોપનીયતા સૂચના અને સંમતિ',
    summary: 'તમારી ઓળખ, KYC, કર, હાજરી અને બેંક વિગતોનો ઉપયોગ ફક્ત પગાર અને કાયદેસરના પાલન (EPF, ESIC, PT, LWF, TDS) માટે જ થાય છે. વૈકલ્પિક સંમતિ કોઈપણ સમયે પાછી ખેંચી શકાય છે.',
    withdrawHint: 'તમે કોઈપણ સમયે વૈકલ્પિક સંમતિ પાછી ખેંચી શકો છો અથવા નોમિની ઉમેરી શકો છો.',
  },
};

export interface DpdpNomineeRecord {
  subjectId: string;
  nomineeName: string;
  relationship: string;
  contact: string;
  updatedAtIso: string;
}

export interface DpdpBreachIncident {
  id: string;
  title: string;
  severity: 'Low' | 'Medium' | 'High' | 'Critical';
  affectedCount: number;
  discoveredAtIso: string;
  /** Mandatory 72-hour Data Protection Board of India intimation deadline (Rule 7) */
  dpbDueAtIso: string;
  containmentSummary: string;
  individualsNotifiedAtIso?: string | null;
  dpbReportedAtIso?: string | null;
  status: 'Open' | 'Notified' | 'Closed';
  loggedBy: string;
}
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
  /** DPDP Rules 2025 Rule 14(3): Statutory 90-day grievance resolution deadline */
  slaDueIso?: string;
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
  languageCode?: DpdpLanguageCode;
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
  nominees?: Record<string, DpdpNomineeRecord>;
  breachIncidents?: DpdpBreachIncident[];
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
      nominees: parsed.nominees && typeof parsed.nominees === 'object' ? parsed.nominees : {},
      breachIncidents: Array.isArray(parsed.breachIncidents) ? parsed.breachIncidents : [],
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
/** Computes 72-hour DPB breach intimation deadline & remaining hours (DPDP Rules 2025 Rule 7) */
export const computeBreachSlaStatus = (
  discoveredAtIso: string,
  nowIso: string = new Date().toISOString()
): { dpbDueAtIso: string; remainingHours: number; isBreached: boolean } => {
  const discMs = new Date(discoveredAtIso).getTime();
  const nowMs = new Date(nowIso).getTime();
  const dueMs = (Number.isNaN(discMs) ? Date.now() : discMs) + DPDP_BREACH_NOTIFY_HOURS * 3_600_000;
  const remainingHours = Math.round(((dueMs - (Number.isNaN(nowMs) ? Date.now() : nowMs)) / 3_600_000) * 10) / 10;
  return {
    dpbDueAtIso: new Date(dueMs).toISOString(),
    remainingHours,
    isBreached: remainingHours < 0,
  };
};

/** Computes 90-day DPDP Rule 14(3) grievance resolution due date (ISO YYYY-MM-DD) */
export const computeGrievanceSlaDueIso = (createdAtIso: string): string => {
  const baseMs = new Date(createdAtIso).getTime();
  const dueMs = (Number.isNaN(baseMs) ? Date.now() : baseMs) + DPDP_GRIEVANCE_SLA_DAYS * 86_400_000;
  return new Date(dueMs).toISOString().slice(0, 10);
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
    languageCode?: DpdpLanguageCode;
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
      languageCode: params.languageCode ?? 'en',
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
    const createdAtIso = new Date().toISOString();
    const entry: DpdpRightsRequestEntry = {
      id: `dpdp-req-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      ...params,
      status: 'Open',
      createdAtIso,
      slaDueIso: computeGrievanceSlaDueIso(createdAtIso),
    };
    const next: DpdpStorePayload = {
      ...cur,
      rightsRequests: [entry, ...(cur.rightsRequests ?? [])],
    };
    setState(next);
    savePayload(next);
    return entry;
  };
  const setNominee = (subjectId: string, nomineeName: string, relationship: string, contact: string): DpdpNomineeRecord => {
    const cur = loadPayload();
    const rec: DpdpNomineeRecord = {
      subjectId,
      nomineeName: nomineeName.trim(),
      relationship: relationship.trim(),
      contact: contact.trim(),
      updatedAtIso: new Date().toISOString(),
    };
    const next: DpdpStorePayload = {
      ...cur,
      nominees: { ...(cur.nominees ?? {}), [subjectId]: rec },
    };
    setState(next);
    savePayload(next);
    return rec;
  };
  const logBreachIncident = (params: {
    title: string;
    severity: DpdpBreachIncident['severity'];
    affectedCount: number;
    containmentSummary: string;
    loggedBy: string;
    discoveredAtIso?: string;
  }): DpdpBreachIncident => {
    const cur = loadPayload();
    const discoveredAtIso = params.discoveredAtIso ?? new Date().toISOString();
    const { dpbDueAtIso } = computeBreachSlaStatus(discoveredAtIso);
    const entry: DpdpBreachIncident = {
      id: `dpdp-br-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      title: params.title.trim(),
      severity: params.severity,
      affectedCount: Math.max(1, Math.round(params.affectedCount)),
      discoveredAtIso,
      dpbDueAtIso,
      containmentSummary: params.containmentSummary.trim(),
      individualsNotifiedAtIso: null,
      dpbReportedAtIso: null,
      status: 'Open',
      loggedBy: params.loggedBy,
    };
    const next: DpdpStorePayload = {
      ...cur,
      breachIncidents: [entry, ...(cur.breachIncidents ?? [])],
    };
    setState(next);
    savePayload(next);
    return entry;
  };
  const updateBreachIncident = (id: string, patch: Partial<DpdpBreachIncident>): void => {
    const cur = loadPayload();
    const next: DpdpStorePayload = {
      ...cur,
      breachIncidents: (cur.breachIncidents ?? []).map((b) => (b.id === id ? { ...b, ...patch } : b)),
    };
    setState(next);
    savePayload(next);
  };
  return {
    policy: state.policy,
    consents: state.consents,
    rightsRequests: state.rightsRequests ?? [],
    nominees: state.nominees ?? {},
    breachIncidents: state.breachIncidents ?? [],
    updatePolicy,
    recordConsent,
    submitRightsRequest,
    setNominee,
    logBreachIncident,
    updateBreachIncident,
  };
};