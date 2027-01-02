// ============================================================================
// Apxio HRMS — Phase 2 ATS Intelligence & Commercial Guardrails Engine
//   1. Duplicate Candidate & 90-Day Recruiter Ownership Cooldown Guard
//   2. Offer-to-Joining Warmth Radar (Drop-Off Risk Scoring)
//   3. Requisition-to-PO Budget Headroom Guard
//   4. Retention-Weighted Recruiter Scorecard (90-Day Survival Rate)
// ============================================================================
import type { Associate, AtsCandidate, ClientAccount } from '../types/hrms.types';
import { getTodayIso } from '../config/statutory.config';
import { normalizeMobile } from './formatters';

export const DEFAULT_RECRUITER_OWNERSHIP_COOLDOWN_DAYS = 90;

export interface DuplicateCandidateCheckResult {
  isDuplicate: boolean;
  inCooldown: boolean;
  matchedBy: 'mobile' | 'pan' | 'active_associate' | null;
  existingRef?: string;
  existingName?: string;
  ownerRecruiter?: string;
  daysSinceSubmission?: number;
  cooldownRemainingDays?: number;
  message: string;
}

const diffDaysIso = (fromIso: string, toIso: string): number => {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((b - a) / 86_400_000));
};

/**
 * Checks whether a candidate (by 10-digit mobile or 10-char PAN) is already active
 * or owned by another recruiter for the same client within the ownership cooldown window.
 */
export const checkCandidateDuplicateAndCooldown = (params: {
  mobileNumber: string;
  panNumber?: string;
  clientId: string;
  recruiterName: string;
  candidates: AtsCandidate[];
  associates: Associate[];
  editingCandidateId?: string | null;
  cooldownDays?: number;
  todayIso?: string;
}): DuplicateCandidateCheckResult => {
  const {
    mobileNumber,
    panNumber,
    clientId,
    candidates,
    associates,
    editingCandidateId,
    cooldownDays = DEFAULT_RECRUITER_OWNERSHIP_COOLDOWN_DAYS,
    todayIso = getTodayIso(),
  } = params;

  const normMob = normalizeMobile(mobileNumber);
  const normPan = (panNumber ?? '').trim().toUpperCase();

  // 1. Check active / pre-joining associates on the same client
  const existingAsc = associates.find((a) => {
    if (a.status === 'Exited' || a.clientId !== clientId) return false;
    const mobHit = normMob.length >= 10 && normalizeMobile(a.mobileNumber ?? '') === normMob;
    const panHit = normPan.length === 10 && (a.panNumber ?? '').trim().toUpperCase() === normPan;
    return mobHit || panHit;
  });

  if (existingAsc) {
    return {
      isDuplicate: true,
      inCooldown: true,
      matchedBy: 'active_associate',
      existingRef: existingAsc.empCode || existingAsc.applicationRef || existingAsc.id,
      existingName: existingAsc.fullName,
      ownerRecruiter: existingAsc.clientManager || 'Operations',
      message: `${existingAsc.fullName} (${existingAsc.empCode || existingAsc.applicationRef}) is already ${existingAsc.status} for this client.`,
    };
  }

  // 2. Check existing ATS submissions for the same client within cooldownDays
  const matchCand = candidates.find((c) => {
    if (editingCandidateId && c.id === editingCandidateId) return false;
    if (c.clientId !== clientId) return false;
    const mobHit = normMob.length >= 10 && normalizeMobile(c.mobileNumber) === normMob;
    const panHit = normPan.length === 10 && (c.panNumber ?? '').trim().toUpperCase() === normPan;
    if (!mobHit && !panHit) return false;
    const ageDays = diffDaysIso(c.createdAt || todayIso, todayIso);
    return ageDays < cooldownDays;
  });

  if (matchCand) {
    const mobHit = normMob.length >= 10 && normalizeMobile(matchCand.mobileNumber) === normMob;
    const ageDays = diffDaysIso(matchCand.createdAt || todayIso, todayIso);
    const remaining = Math.max(1, cooldownDays - ageDays);
    return {
      isDuplicate: true,
      inCooldown: true,
      matchedBy: mobHit ? 'mobile' : 'pan',
      existingRef: matchCand.applicationRef,
      existingName: matchCand.fullName,
      ownerRecruiter: matchCand.recruiterName,
      daysSinceSubmission: ageDays,
      cooldownRemainingDays: remaining,
      message: `Duplicate detected (${matchCand.applicationRef} — ${matchCand.fullName}, Stage: ${matchCand.stage}). Owned by ${matchCand.recruiterName} (${remaining}d ownership lock remaining).`,
    };
  }

  return {
    isDuplicate: false,
    inCooldown: false,
    matchedBy: null,
    message: 'Clear — no active duplicate within cooldown window.',
  };
};

export interface OfferWarmthAssessment {
  candidateId: string;
  warmthScore: number; // 0..100
  riskLevel: 'Low' | 'Medium' | 'High';
  daysToDoj: number | null;
  missingMilestones: string[];
  recommendedAction: string;
}

/** Evaluates drop-off risk for an 'Offer Released' candidate ahead of DOJ */
export const evaluateOfferWarmth = (
  cand: AtsCandidate,
  todayIso: string = getTodayIso()
): OfferWarmthAssessment => {
  const w = cand.offerWarmth ?? {};
  const missing: string[] = [];
  let score = 0;

  if (w.offerAccepted) score += 30;
  else missing.push('Offer Acceptance');

  if (w.resignationProofUploaded) score += 25;
  else missing.push('Resignation Proof');

  if (w.kycCompleted) score += 25;
  else missing.push('KYC & Bank Details');

  if (w.t7Confirmed) score += 20;
  else missing.push('T-7 Joining Confirm');

  let daysToDoj: number | null = null;
  if (cand.expectedDoj) {
    const dojMs = new Date(`${cand.expectedDoj}T00:00:00`).getTime();
    const nowMs = new Date(`${todayIso}T00:00:00`).getTime();
    if (!Number.isNaN(dojMs) && !Number.isNaN(nowMs)) {
      daysToDoj = Math.floor((dojMs - nowMs) / 86_400_000);
    }
  }

  const urgentNearDoj = daysToDoj !== null && daysToDoj <= 7 && score < 75;
  const riskLevel: OfferWarmthAssessment['riskLevel'] =
    urgentNearDoj || score < 40 ? 'High' : score < 75 ? 'Medium' : 'Low';

  const recommendedAction =
    riskLevel === 'High'
      ? `Urgent WhatsApp / Call follow-up (${missing[0] || 'Confirm DOJ'}) — high drop-off risk.`
      : riskLevel === 'Medium'
      ? `Send automated reminder for ${missing.join(', ')}.`
      : 'Warm — ready for Day-1 onboarding.';

  return {
    candidateId: cand.id,
    warmthScore: score,
    riskLevel,
    daysToDoj,
    missingMilestones: missing,
    recommendedAction,
  };
};

export interface PoHeadroomResult {
  poNumber: string;
  poBudget: number;
  poUtilized: number;
  remainingBudget: number;
  utilizationPct: number;
  isExpired: boolean;
  canReleaseOffer: boolean;
  warning?: string;
}

/** Checks client PO budget & validity before releasing a new offer */
export const evaluateRequisitionPoHeadroom = (
  client: ClientAccount,
  poNumber: string,
  proposedAnnualCtc: number,
  todayIso: string = getTodayIso()
): PoHeadroomResult | null => {
  const allPos = client.workLocations.flatMap((loc) => loc.pos);
  const po = allPos.find((p) => p.poNumber.trim().toLowerCase() === poNumber.trim().toLowerCase());
  if (!po) return null;

  const remainingBudget = Math.max(0, po.poBudget - po.poUtilized);
  const utilizationPct = po.poBudget > 0 ? Math.round((po.poUtilized / po.poBudget) * 100) : 0;
  const isExpired = Boolean(po.poExpiryDate && po.poExpiryDate < todayIso);
  const exceedsBudget = proposedAnnualCtc > remainingBudget;

  return {
    poNumber: po.poNumber,
    poBudget: po.poBudget,
    poUtilized: po.poUtilized,
    remainingBudget,
    utilizationPct,
    isExpired,
    canReleaseOffer: !isExpired && !exceedsBudget,
    warning: isExpired
      ? `PO ${po.poNumber} expired on ${po.poExpiryDate}. Renew PO before offer release.`
      : exceedsBudget
      ? `Proposed annual CTC exceeds remaining PO budget (₹${remainingBudget.toLocaleString('en-IN')}).`
      : undefined,
  };
};

export interface RetentionScorecardRow {
  recruiterName: string;
  submitted: number;
  offersReleased: number;
  joined: number;
  survived90Days: number;
  survivalRatePct: number;
}

/** Computes retention-weighted recruiter scorecard (90-day survival rate) */
export const computeRetentionWeightedScorecard = (
  candidates: AtsCandidate[],
  associates: Associate[],
  todayIso: string = getTodayIso()
): RetentionScorecardRow[] => {
  const byRec = new Map<string, AtsCandidate[]>();
  candidates.forEach((c) => {
    const key = (c.recruiterName || 'Unassigned').trim();
    const arr = byRec.get(key) ?? [];
    arr.push(c);
    byRec.set(key, arr);
  });

  const ascById = new Map(associates.map((a) => [a.id, a]));
  const ascByApp = new Map(associates.filter((a) => a.applicationRef).map((a) => [a.applicationRef!, a]));

  return Array.from(byRec.entries())
    .map(([recruiterName, list]) => {
      const submitted = list.length;
      const offersReleased = list.filter((c) => c.stage === 'Offer Released' || c.stage === 'Joined').length;
      const joinedList = list.filter((c) => c.stage === 'Joined');
      const survived90Days = joinedList.filter((c) => {
        const asc = (c.linkedAssociateId ? ascById.get(c.linkedAssociateId) : undefined) ?? ascByApp.get(c.applicationRef);
        if (!asc || asc.status === 'Exited' || asc.status === 'Absconding') return false;
        return diffDaysIso(asc.joiningDate || todayIso, todayIso) >= 90;
      }).length;
      return {
        recruiterName,
        submitted,
        offersReleased,
        joined: joinedList.length,
        survived90Days,
        survivalRatePct: joinedList.length > 0 ? Math.round((survived90Days / joinedList.length) * 100) : 0,
      };
    })
    .sort((a, b) => b.joined - a.joined || b.submitted - a.submitted);
};
