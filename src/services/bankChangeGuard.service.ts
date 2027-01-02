// ============================================================================
// Apxio HRMS — Bank-Account Change 72-Hour Cooling-Off & Penny-Drop Guard
// Mitigates pre-payroll bank-swap fraud by enforcing a 72-hour cooling-off
// window and account-holder name match verification before NEFT disbursement.
// ============================================================================
import { storageRepo } from './storageRepository';

export const BANK_COOLDOWN_HOURS = 72;
const BANK_GUARD_STORAGE_KEY = 'apxio_bank_change_guard_v1';

export type PennyDropStatus = 'Pending' | 'Verified' | 'Name Mismatch' | 'Failed';

export interface BankChangeGuardRecord {
  memberId: string;
  requestedAtIso: string;
  unlocksAtIso: string;
  maskedLast4: string;
  ifscCode: string;
  pennyDropStatus: PennyDropStatus;
  nameMatchScore: number;
  bankHolderName?: string;
}

export const evaluateBankChangeCooldown = (
  requestedAtIso: string,
  nowIso: string = new Date().toISOString(),
  cooldownHours: number = BANK_COOLDOWN_HOURS
): {
  inCooldown: boolean;
  remainingHours: number;
  unlocksAtIso: string;
  blockedForPayroll: boolean;
} => {
  const reqMs = new Date(requestedAtIso).getTime();
  const nowMs = new Date(nowIso).getTime();
  const safeReqMs = Number.isNaN(reqMs) ? Date.now() : reqMs;
  const safeNowMs = Number.isNaN(nowMs) ? Date.now() : nowMs;
  const unlocksMs = safeReqMs + cooldownHours * 3_600_000;
  const remainingHours = Math.max(0, Math.round(((unlocksMs - safeNowMs) / 3_600_000) * 10) / 10);
  const inCooldown = safeNowMs < unlocksMs;
  return {
    inCooldown,
    remainingHours,
    unlocksAtIso: new Date(unlocksMs).toISOString(),
    blockedForPayroll: inCooldown,
  };
};

/** Computes deterministic token-overlap name match score (0..100%) for Penny-Drop verification */
export const computeAccountNameMatchScore = (
  memberName: string,
  bankHolderName: string
): { score: number; status: PennyDropStatus } => {
  const tokenize = (s: string): string[] =>
    s
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !['MR', 'MS', 'MRS', 'SHREE', 'SHRI', 'SMT'].includes(t));

  const a = tokenize(memberName);
  const b = tokenize(bankHolderName);
  if (a.length === 0 || b.length === 0) {
    return { score: 0, status: 'Pending' };
  }
  const setB = new Set(b);
  const hits = a.filter((tok) => setB.has(tok)).length;
  const score = Math.round((hits / Math.max(a.length, b.length)) * 100);
  return {
    score,
    status: score >= 75 ? 'Verified' : 'Name Mismatch',
  };
};

const readGuardMap = (): Record<string, BankChangeGuardRecord> => {
  try {
    const raw = storageRepo.getItem(BANK_GUARD_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, BankChangeGuardRecord>) : {};
  } catch {
    return {};
  }
};

export const recordBankChangeCooldown = (params: {
  memberId: string;
  accountNumber: string;
  ifscCode: string;
  memberName: string;
  bankHolderName?: string;
}): BankChangeGuardRecord => {
  const nowIso = new Date().toISOString();
  const { unlocksAtIso } = evaluateBankChangeCooldown(nowIso, nowIso);
  const match = params.bankHolderName
    ? computeAccountNameMatchScore(params.memberName, params.bankHolderName)
    : { score: 0, status: 'Pending' as PennyDropStatus };

  const rec: BankChangeGuardRecord = {
    memberId: params.memberId,
    requestedAtIso: nowIso,
    unlocksAtIso,
    maskedLast4: params.accountNumber.replace(/\D/g, '').slice(-4),
    ifscCode: params.ifscCode.trim().toUpperCase(),
    pennyDropStatus: match.status,
    nameMatchScore: match.score,
    bankHolderName: params.bankHolderName,
  };
  const map = readGuardMap();
  map[params.memberId] = rec;
  storageRepo.setItem(BANK_GUARD_STORAGE_KEY, JSON.stringify(map));
  return rec;
};

export const getActiveBankChangeCooldown = (
  memberId: string,
  nowIso: string = new Date().toISOString()
): (BankChangeGuardRecord & { remainingHours: number }) | null => {
  const rec = readGuardMap()[memberId];
  if (!rec) return null;
  const status = evaluateBankChangeCooldown(rec.requestedAtIso, nowIso);
  if (!status.inCooldown) return null;
  return { ...rec, remainingHours: status.remainingHours };
};
