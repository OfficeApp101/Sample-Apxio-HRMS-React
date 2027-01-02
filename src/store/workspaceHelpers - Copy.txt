// ============================================================================
// Apxio HRMS — Pure Workspace Domain Helpers (Sanitizers, Hydrators & Sequences)
// Extracted from WorkspaceContext.tsx for clean backend-ready modularity & testing.
// ============================================================================

import type {
  Associate,
  AtsCandidate,
  AtsStage,
  ClientAccount,
  ExtensionRecord,
  IdSequences,
  UserAccount,
} from '../types/hrms.types';
import {
  SEED_CANDIDATES,
  SEED_ID_SEQUENCES,
} from '../data/seed.data';
import { formatApplicationRef } from '../engine/formatters';

export const DEFAULT_RECRUITERS: string[] = [
  'Anjali Verma',
  'Rohan Kulkarni',
  'Priya Nair',
  'Siddhesh Patil',
];

export const BLANK_ID_SEQUENCES: IdSequences = {
  appSeqByMonth: {},
  lastAssociateSeq: 1_000_000,
  lastCoreTeamSeq: 100,
  lastAdvisorSeq: 100,
};

export const getNextClientCode = (list: ClientAccount[]): string => {
  const used = new Set<number>();
  list.forEach((c) => {
    const m = /^CLI(\d+)$/i.exec((c.clientCode ?? '').trim());
    if (m) used.add(Number(m[1]));
  });
  let candidate = 1;
  while (used.has(candidate)) {
    candidate += 1;
  }
  return `CLI${candidate}`;
};

export const hydrateClientCodes = (list: ClientAccount[]): ClientAccount[] => {
  let maxNum = list.reduce((mx, c) => {
    const m = /^CLI(\d+)$/i.exec((c.clientCode ?? '').trim());
    return m ? Math.max(mx, Number(m[1])) : mx;
  }, 0);
  return list.map((c) => {
    if (c.clientCode && /^CLI\d+$/i.test(c.clientCode.trim())) {
      return { ...c, clientCode: c.clientCode.trim().toUpperCase() };
    }
    maxNum += 1;
    return { ...c, clientCode: `CLI${maxNum}` };
  });
};

export const cleanStr = (v?: string | null): string =>
  // oxlint-disable-next-line no-control-regex
  (v ?? '').replace(/\uFFFD/g, '').replace(/[\u0000-\u001F\u007F]/g, '').trim();

export const sanitizeClients = (list: ClientAccount[]): ClientAccount[] =>
  hydrateClientCodes(list).map((c) => ({
    ...c,
    name: cleanStr(c.name) || c.name,
    workLocations: (c.workLocations ?? []).map((loc) => ({
      ...loc,
      label: cleanStr(loc.label) || loc.label,
      pos: (loc.pos ?? []).map((po) => ({
        ...po,
        poNumber: cleanStr(po.poNumber),
      })),
    })),
  }));

export const sanitizeAssociates = (list: Associate[]): Associate[] =>
  list.map((a) => ({
    ...a,
    fullName: cleanStr(a.fullName) || a.fullName,
    poNumber: cleanStr(a.poNumber),
    location: cleanStr(a.location) || a.location,
    clientName: cleanStr(a.clientName) || a.clientName,
    panNumber: cleanStr(a.panNumber),
    uanNumber: cleanStr(a.uanNumber),
    ifscCode: cleanStr(a.ifscCode),
  }));

export const sanitizeExtensions = (list: ExtensionRecord[]): ExtensionRecord[] =>
  list.map((ex) => ({
    ...ex,
    poReference: cleanStr(ex.poReference),
  }));

export const computeNextUnusedAssociateId = (
  list: Associate[],
  extraReserved?: ReadonlySet<number>
): number => {
  const used = new Set<number>();
  list.forEach((a) => {
    const n = Number(String(a.empCode ?? '').trim());
    if (Number.isFinite(n) && n >= 1_000_001) {
      used.add(Math.floor(n));
    }
  });
  if (extraReserved) {
    extraReserved.forEach((n) => used.add(n));
  }
  let candidate = 1_000_001;
  while (used.has(candidate)) {
    candidate += 1;
  }
  return candidate;
};

/** Returns (nextUnusedId - 1) so `idSequences.lastAssociateSeq + 1` always equals the exact next available ID */
export const computeLastAssociateSeq = (
  list: Associate[],
  extraReserved?: ReadonlySet<number>
): number => computeNextUnusedAssociateId(list, extraReserved) - 1;

export interface ThemeClasses {
  card: string;
  bdr: string;
  muted: string;
  inp: string;
}

export const getThemeClasses = (dark: boolean): ThemeClasses => ({
  card: dark
    ? 'bg-slate-900/75 border-slate-800/90 backdrop-blur-xl'
    : 'bg-white border-slate-200 shadow-sm',
  bdr: dark ? 'border-slate-800' : 'border-slate-200',
  muted: dark ? 'text-slate-400' : 'text-slate-500',
  inp: dark
    ? 'bg-slate-950 border-slate-700 text-slate-100 focus:border-indigo-500'
    : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-indigo-600',
});


export const isInvalidRecruiter = (name?: string): boolean => {
  const clean = (name ?? '').trim().toLowerCase();
  return !clean || clean === 'undefined' || clean === 'unassigned recruiter' || clean === 'unassigned';
};

export const hydrateRecruiters = (
  rawRecruiters?: string[],
  rawCandidates?: AtsCandidate[],
  rawUsers?: UserAccount[]
): string[] => {
  const set = new Set<string>(
    rawRecruiters && rawRecruiters.length > 0
      ? rawRecruiters.map((r) => r.trim()).filter((r) => !isInvalidRecruiter(r))
      : DEFAULT_RECRUITERS
  );
  (rawUsers ?? []).forEach((u) => {
    if (
      u.status === 'Active' &&
      (u.role === 'Recruiter' || u.role === 'Recruitment Lead') &&
      !isInvalidRecruiter(u.fullName)
    ) {
      set.add(u.fullName.trim());
    }
  });
  (rawCandidates ?? []).forEach((c) => {
    if (!isInvalidRecruiter(c.recruiterName)) {
      set.add(c.recruiterName.trim());
    }
  });
  const list = Array.from(set);
  return list.length > 0 ? list : [...DEFAULT_RECRUITERS];
};

export const hydrateCandidates = (raw: AtsCandidate[] | undefined, validRecruiters: string[]): AtsCandidate[] => {
  const fallbackRecruiter = validRecruiters[0] ?? DEFAULT_RECRUITERS[0];
  const list = raw ?? SEED_CANDIDATES;
  return list.map((c, idx) => {
    const rawStage = String(c.stage);
    const safeStage: AtsStage = rawStage === 'Sourced' ? 'Screening' : (c.stage as AtsStage);
    const cleanRef = c.applicationRef
      ? c.applicationRef.replace(/^(APP-\d{4}-)0+(\d+)$/i, '$1$2')
      : formatApplicationRef('2612', idx + 1);
    const cleanRecruiter = isInvalidRecruiter(c.recruiterName)
      ? fallbackRecruiter
      : c.recruiterName.trim();

    return {
      ...c,
      applicationRef: cleanRef,
      mobileNumber: c.mobileNumber || '',
      email: c.email || '',
      gender: c.gender ?? 'Male',
      skillLevel: c.skillLevel ?? 'Skilled',
      engagementType: c.engagementType ?? 'Sourcing',
      salaryMode: c.salaryMode ?? 'gross',
      offeredSalaryAmount: c.offeredSalaryAmount ?? c.expectedMonthlyGross,
      basicPctOfCtc: Math.max(51, c.basicPctOfCtc ?? 51),
      recruiterName: cleanRecruiter,
      initiatedBy: c.initiatedBy?.trim() || 'Onboarding Team',
      poNumber: cleanStr(c.poNumber),
      stage: safeStage,
    };
  });
};

export const hydrateSequences = (
  raw?: Partial<IdSequences>,
  existingAssociates?: Associate[]
): IdSequences => ({
  appSeqByMonth: {
    ...(raw?.appSeqByMonth ?? SEED_ID_SEQUENCES.appSeqByMonth),
  },
  lastAssociateSeq: existingAssociates
    ? computeLastAssociateSeq(existingAssociates)
    : (raw?.lastAssociateSeq ?? SEED_ID_SEQUENCES.lastAssociateSeq),
  invoiceSeqByFy: { ...(raw?.invoiceSeqByFy ?? {}) },
  noteSeqByFy: { ...(raw?.noteSeqByFy ?? {}) },
  flagSeq: raw?.flagSeq ?? 100,
  reqSeqByMonth: { ...(raw?.reqSeqByMonth ?? {}) },
  lastCoreTeamSeq:
    raw?.lastCoreTeamSeq && raw.lastCoreTeamSeq < 900_000 ? raw.lastCoreTeamSeq : 100,
  lastAdvisorSeq: raw?.lastAdvisorSeq ?? 100,
});

/**
 * Backfills relational `clientId` foreign keys onto records that only have `clientName`
 * (or associateId) so client renames never break filtering, billing, or portal joins.
 */
export const backfillClientId = <
  T extends { clientId?: string; clientName?: string; associateId?: string }
>(
  items: T[],
  clients: ClientAccount[],
  associates: Associate[] = []
): T[] => {
  if (items.length === 0 || (clients.length === 0 && associates.length === 0)) return items;
  const byClientId = new Set(clients.map((c) => c.id));
  const byClientName = new Map(clients.map((c) => [c.name.trim().toLowerCase(), c.id]));
  const byAscId = new Map(associates.map((a) => [a.id, a.clientId]));

  return items.map((item) => {
    if (item.clientId && byClientId.has(item.clientId)) return item;
    const fromAsc = item.associateId ? byAscId.get(item.associateId) : undefined;
    const fromName = item.clientName
      ? byClientName.get(item.clientName.trim().toLowerCase())
      : undefined;
    const resolvedId = fromAsc || fromName;
    return resolvedId ? { ...item, clientId: resolvedId } : item;
  });
};

/** Canonical Client FK matcher: matches by `clientId` first, with safe `clientName` fallback */
export const matchesClientScope = (
  record: { clientId?: string; clientName?: string },
  client: Pick<ClientAccount, 'id' | 'name'>
): boolean => {
  if (record.clientId) return record.clientId === client.id;
  return (record.clientName ?? '').trim().toLowerCase() === client.name.trim().toLowerCase();
};
