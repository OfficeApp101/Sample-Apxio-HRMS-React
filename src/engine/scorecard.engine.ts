// ============================================================================
// Apxio HRMS — Client SLA & Recruiter QBR Scorecard Engine
// 100% Pure TypeScript (Zero React imports)
// ============================================================================

import type {
  Associate,
  AtsCandidate,
  ClientAccount,
  FnfRecord,
} from '../types/hrms.types';
import { csvQuote } from './formatters';

export interface ClientSlaRow {
  clientId: string;
  clientName: string;
  activeHeadcount: number;
  totalSourced: number;
  offered: number;
  joined: number;
  offerToJoinPct: number;
  avgTimeToFillDays: number;
  earlyAttritionCount: number;
  earlyAttritionPct: number;
  guaranteeDays: number;
}

export interface RecruiterQbrRow {
  recruiterName: string;
  totalCandidates: number;
  activePipeline: number;
  offered: number;
  joined: number;
  dropped: number;
  offerToJoinPct: number;
  avgTatDays: number;
  earlyAttritionCount: number;
}

const daysBetween = (startIso?: string, endIso?: string): number | null => {
  if (!startIso || !endIso) return null;
  const s = new Date(`${startIso}T00:00:00`).getTime();
  const e = new Date(`${endIso}T00:00:00`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return null;
  return Math.round((e - s) / 86_400_000);
};

export const computeClientSlaScorecard = (
  clients: ClientAccount[],
  candidates: AtsCandidate[],
  associates: Associate[],
  fnfs: FnfRecord[]
): ClientSlaRow[] => {
  return clients.map((cli) => {
    const cliCands = candidates.filter((c) => c.clientId === cli.id);
    const cliAscs = associates.filter((a) => a.clientId === cli.id && a.status !== 'Pre-Joining');
    const activeHeadcount = cliAscs.filter((a) => a.status !== 'Exited').length;
    const offered = cliCands.filter((c) => c.stage === 'Offer Released' || c.stage === 'Joined').length;
    const joined = cliCands.filter((c) => c.stage === 'Joined').length;
    const offerToJoinPct = offered > 0 ? Math.round((joined / offered) * 100) : 0;

    const tatList = cliCands
      .filter((c) => c.stage === 'Joined')
      .map((c) => daysBetween(c.createdAt, c.expectedDoj))
      .filter((d): d is number => d !== null);
    const avgTimeToFillDays =
      tatList.length > 0 ? Math.round(tatList.reduce((s, d) => s + d, 0) / tatList.length) : 0;

    const sourcingExits = fnfs.filter((f) => {
      const asc = associates.find((a) => a.id === f.associateId);
      if (!asc || asc.clientId !== cli.id || asc.engagementType === 'Transfer') return false;
      const tenure = daysBetween(asc.joiningDate, f.lastWorkingDay) ?? 999;
      return tenure <= cli.replacementGuaranteeDays;
    }).length;
    const sourcingTotal = cliAscs.filter((a) => a.engagementType !== 'Transfer').length;
    const earlyAttritionPct =
      sourcingTotal > 0 ? Math.round((sourcingExits / sourcingTotal) * 100) : 0;

    return {
      clientId: cli.id,
      clientName: cli.name,
      activeHeadcount,
      totalSourced: cliCands.length,
      offered,
      joined,
      offerToJoinPct,
      avgTimeToFillDays,
      earlyAttritionCount: sourcingExits,
      earlyAttritionPct,
      guaranteeDays: cli.replacementGuaranteeDays,
    };
  });
};

export const computeRecruiterScorecard = (
  recruiters: string[],
  candidates: AtsCandidate[],
  associates: Associate[],
  clients: ClientAccount[],
  fnfs: FnfRecord[]
): RecruiterQbrRow[] => {
  const names = Array.from(
    new Set([...recruiters, ...candidates.map((c) => c.recruiterName).filter(Boolean)])
  );
  return names.map((name) => {
    const mine = candidates.filter(
      (c) => (c.recruiterName || '').toLowerCase() === name.toLowerCase()
    );
    const activePipeline = mine.filter(
      (c) => c.stage === 'Screening' || c.stage === 'Client Interview' || c.stage === 'Offer Released'
    ).length;
    const offered = mine.filter((c) => c.stage === 'Offer Released' || c.stage === 'Joined').length;
    const joined = mine.filter((c) => c.stage === 'Joined').length;
    const dropped = mine.filter((c) => c.stage === 'Dropped').length;
    const offerToJoinPct = offered > 0 ? Math.round((joined / offered) * 100) : 0;

    const tatList = mine
      .filter((c) => c.stage === 'Joined')
      .map((c) => daysBetween(c.createdAt, c.expectedDoj))
      .filter((d): d is number => d !== null);
    const avgTatDays =
      tatList.length > 0 ? Math.round(tatList.reduce((s, d) => s + d, 0) / tatList.length) : 0;

    const linkedAscIds = new Set(mine.map((c) => c.linkedAssociateId).filter(Boolean));
    const earlyAttritionCount = fnfs.filter((f) => {
      if (!linkedAscIds.has(f.associateId)) return false;
      const asc = associates.find((a) => a.id === f.associateId);
      const cli = clients.find((c) => c.id === asc?.clientId);
      if (!asc || !cli || asc.engagementType === 'Transfer') return false;
      const tenure = daysBetween(asc.joiningDate, f.lastWorkingDay) ?? 999;
      return tenure <= cli.replacementGuaranteeDays;
    }).length;

    return {
      recruiterName: name,
      totalCandidates: mine.length,
      activePipeline,
      offered,
      joined,
      dropped,
      offerToJoinPct,
      avgTatDays,
      earlyAttritionCount,
    };
  });
};

export const buildScorecardCsv = (
  clientRows: ClientSlaRow[],
  recruiterRows: RecruiterQbrRow[]
): { filename: string; content: string } => {
  const lines = [
    'SECTION,Name,ActiveHC_or_Pipeline,TotalSourced,Offered,Joined,OfferToJoinPct,AvgTAT_Days,EarlyAttritionCount,Extra',
    ...clientRows.map((c) =>
      [
        'CLIENT_SLA',
        csvQuote(c.clientName),
        c.activeHeadcount,
        c.totalSourced,
        c.offered,
        c.joined,
        `${c.offerToJoinPct}%`,
        c.avgTimeToFillDays,
        c.earlyAttritionCount,
        `EarlyAttr ${c.earlyAttritionPct}% (${c.guaranteeDays}d guar.)`,
      ].join(',')
    ),
    ...recruiterRows.map((r) =>
      [
        'RECRUITER_QBR',
        csvQuote(r.recruiterName),
        r.activePipeline,
        r.totalCandidates,
        r.offered,
        r.joined,
        `${r.offerToJoinPct}%`,
        r.avgTatDays,
        r.earlyAttritionCount,
        `Dropped ${r.dropped}`,
      ].join(',')
    ),
  ];
  return {
    filename: 'Apxio_Client_SLA_Recruiter_QBR_Scorecard.csv',
    content: lines.join('\n'),
  };
};
