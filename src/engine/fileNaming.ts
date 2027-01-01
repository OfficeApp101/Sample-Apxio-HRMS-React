// ============================================================================
// Apxio HRMS — Centralized Short & Clean Document File Naming Engine
// 100% Pure TypeScript • Automatic trimming of trailing/leading spaces &
// stripping of unsafe OS/URL characters (`/\:*?"<>|#%`) so names with spaces
// at the end or special punctuation never cause download or cloud-path issues.
// ============================================================================

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** Trims whitespace and removes OS/URL-unsafe characters, collapsing separators to `_` */
export const sanitizeToken = (raw?: string | null, fallback = 'DOC'): string => {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .replace(/[\s-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
};

/** Extracts a clean, trim-safe first name token (max 18 chars) */
export const cleanFirstName = (fullName?: string | null): string => {
  const trimmed = String(fullName ?? '').trim();
  if (!trimmed) return 'Staff';
  const firstWord = trimmed.split(/\s+/)[0] ?? 'Staff';
  return sanitizeToken(firstWord, 'Staff').slice(0, 18);
};

/** Clean ID token (removes spaces, slashes, quotes) */
export const cleanIdToken = (id?: string | null, fallback = 'DRAFT'): string =>
  sanitizeToken(id, fallback).replace(/_/g, '').slice(0, 20) || fallback;

/** Formats "Dec 2026" -> "Dec26" or ISO "2026-12-31" -> "Dec26" */
export const formatShortCycle = (cycleOrIso?: string | null): string => {
  const raw = String(cycleOrIso ?? '').trim();
  if (!raw) return 'CurMo';
  const isoMatch = /^(\d{4})-(\d{2})/.exec(raw);
  if (isoMatch) {
    const yy = isoMatch[1].slice(2);
    const mm = Math.max(0, Math.min(11, Number(isoMatch[2]) - 1));
    return `${MONTHS_SHORT[mm]}${yy}`;
  }
  const cycMatch = /^([A-Za-z]{3})[a-z]*\s+(\d{4})$/.exec(raw);
  if (cycMatch) {
    const mon = cycMatch[1][0].toUpperCase() + cycMatch[1].slice(1).toLowerCase();
    return `${mon}${cycMatch[2].slice(2)}`;
  }
  return sanitizeToken(raw, 'CurMo').slice(0, 10);
};

/** Formats ISO "2026-12-31" -> "31Dec26" */
export const formatShortDate = (iso?: string | null): string => {
  const raw = String(iso ?? '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!m) return formatShortCycle(raw);
  const dd = m[3];
  const mm = Math.max(0, Math.min(11, Number(m[2]) - 1));
  const yy = m[1].slice(2);
  return `${dd}${MONTHS_SHORT[mm]}${yy}`;
};

const LETTER_SHORT_LABELS: Record<string, string> = {
  offer: 'Offer',
  appointment: 'Appoint',
  extension: 'Extension',
  appraisal: 'Appraisal',
  transfer: 'Transfer',
  warning: 'Warning',
  showCause: 'ShowCause1',
  secondShowCause: 'ShowCause2',
  termination: 'Termination',
  terminationForCause: 'TermCause',
  relieving: 'Relieving',
  verificationNoc: 'VerifyNOC',
};

export const getShortLetterType = (letterKey: string, customTitle?: string): string => {
  if (letterKey.startsWith('custom:')) {
    return sanitizeToken(customTitle || 'Custom', 'Custom').slice(0, 16);
  }
  return LETTER_SHORT_LABELS[letterKey] ?? sanitizeToken(letterKey, 'Letter').slice(0, 14);
};

export const getShortInvoiceStream = (category?: string): string => {
  const c = String(category ?? '').toLowerCase();
  if (c.includes('reimb')) return 'Reimb';
  if (c.includes('f&f') || c.includes('fnf') || c.includes('settlement')) return 'FnF';
  if (c.includes('advis') || c.includes('consult')) return 'Advisor';
  return 'Salary';
};

export const buildPayslipFilename = (params: {
  empCode: string;
  fullName: string;
  cycle: string;
  isCoreTeam?: boolean;
  ext?: string;
}): string => {
  const prefix = params.isCoreTeam ? 'CorePayslip' : 'Payslip';
  const base = `${prefix}_${cleanIdToken(params.empCode)}_${cleanFirstName(params.fullName)}_${formatShortCycle(params.cycle)}`;
  return params.ext ? `${base}.${params.ext}` : base;
};

export const buildLetterFilename = (params: {
  letterKey: string;
  customTitle?: string;
  empCodeOrRef: string;
  fullName: string;
  isCoreTeam?: boolean;
  isPreJoining?: boolean;
  instanceNo?: number;
  versionNo?: number;
  ext?: string;
}): string => {
  const typeLbl = getShortLetterType(params.letterKey, params.customTitle);
  const id = cleanIdToken(params.empCodeOrRef);
  const first = cleanFirstName(params.fullName);
  const inst = Math.max(1, params.instanceNo ?? 1);
  const ver = Math.max(1, params.versionNo ?? 1);
  let base: string;
  if (params.letterKey === 'offer' && params.isPreJoining) {
    base = `Offer_${id}_${first}_v${ver}`;
  } else if (params.isCoreTeam) {
    base = `Core_${typeLbl}_${id}_${first}_${inst}v${ver}`;
  } else {
    base = `${typeLbl}_${id}_${first}_${inst}v${ver}`;
  }
  return params.ext ? `${base}.${params.ext}` : base;
};

export const buildAbscondingNoticeFilename = (params: {
  stage: 1 | 2 | 3;
  empCode: string;
  fullName: string;
  dateIso: string;
  ext?: string;
}): string => {
  const stageLbl = params.stage === 1 ? 'ShowCause1' : params.stage === 2 ? 'ShowCause2' : 'AbandonTerm';
  const base = `${stageLbl}_${cleanIdToken(params.empCode)}_${cleanFirstName(params.fullName)}_${formatShortDate(params.dateIso)}`;
  return params.ext ? `${base}.${params.ext}` : base;
};

export const buildFnfFilename = (params: {
  empCode: string;
  fullName: string;
  lwdIso: string;
  isRecoveryNotice?: boolean;
  ext?: string;
}): string => {
  const prefix = params.isRecoveryNotice ? 'FnFRecovery' : 'FnF';
  const base = `${prefix}_${cleanIdToken(params.empCode)}_${cleanFirstName(params.fullName)}_${formatShortCycle(params.lwdIso)}`;
  return params.ext ? `${base}.${params.ext}` : base;
};

export const buildInvoiceFilename = (params: {
  invoiceNo: string;
  category?: string;
  billingMonth: string;
  isFinalIrn: boolean;
  ext?: string;
}): string => {
  const prefix = params.isFinalIrn ? 'Invoice' : 'Proforma';
  const base = `${prefix}_${cleanIdToken(params.invoiceNo)}_${getShortInvoiceStream(params.category)}_${formatShortCycle(params.billingMonth)}`;
  return params.ext ? `${base}.${params.ext}` : base;
};

export const buildNetPayFilename = (params: {
  invoiceNo: string;
  category?: string;
  billingMonth: string;
  ext?: string;
}): string => {
  const base = `NetPay_${cleanIdToken(params.invoiceNo)}_${getShortInvoiceStream(params.category)}_${formatShortCycle(params.billingMonth)}`;
  return params.ext ? `${base}.${params.ext}` : base;
};

export const buildNoteFilename = (params: {
  noteNo: string;
  type: 'CN' | 'DN';
  dateOrMonth: string;
  ext?: string;
}): string => {
  const prefix = params.type === 'CN' ? 'CreditNote' : 'DebitNote';
  const base = `${prefix}_${cleanIdToken(params.noteNo)}_${formatShortCycle(params.dateOrMonth)}`;
  return params.ext ? `${base}.${params.ext}` : base;
};

/** Exact locked pattern: Kit_<ID>_<First> (e.g. Kit_1000001_Rahul.pdf) */
export const buildJoiningKitFilename = (params: {
  empCodeOrRef: string;
  fullName: string;
  ext?: string;
}): string => {
  const base = `Kit_${cleanIdToken(params.empCodeOrRef)}_${cleanFirstName(params.fullName)}`;
  return params.ext ? `${base}.${params.ext}` : base;
};

export const buildIdCardFilename = (params: {
  empCodeOrRef: string;
  fullName: string;
  isCoreTeam?: boolean;
  ext?: string;
}): string => {
  const prefix = params.isCoreTeam ? 'CoreIDCard' : 'IDCard';
  const base = `${prefix}_${cleanIdToken(params.empCodeOrRef)}_${cleanFirstName(params.fullName)}`;
  return params.ext ? `${base}.${params.ext}` : base;
};

export const buildAdvisorDocFilename = (params: {
  docShort: string;
  empCode: string;
  fullName: string;
  ext?: string;
}): string => {
  const base = `Advisor_${sanitizeToken(params.docShort, 'Agr')}_${cleanIdToken(params.empCode)}_${cleanFirstName(params.fullName)}`;
  return params.ext ? `${base}.${params.ext}` : base;
};

export const buildSalaryQuoteFilename = (params: {
  clientName: string;
  dateIso: string;
  ext?: string;
}): string => {
  const clientSlug = sanitizeToken(params.clientName, 'Client').slice(0, 14);
  const base = `Quote_${clientSlug}_${formatShortDate(params.dateIso)}`;
  return params.ext ? `${base}.${params.ext}` : base;
};

export const buildBulkZipFilename = (categoryLabel: string, cycleOrDate: string): string =>
  `BulkDocs_${sanitizeToken(categoryLabel, 'Bundle').slice(0, 16)}_${formatShortCycle(cycleOrDate)}.zip`;

export const buildDocDispatchLogFilename = (dateIso: string): string =>
  `DocDispatchLog_${formatShortDate(dateIso)}.xlsx`;
