import { escapeHtml, safeCsvCell, safeCsvQuote } from '../utils/hygiene';
// ============================================================================
// ApexWork — Pure Currency, Date, Salary Structure & File Utilities
// ============================================================================

import type {
  ClientInsurance,
  CustomComponent,
  IndianState,
  SalaryStructure,
} from '../types/hrms.types';
import { METRO_50_HRA_STATES, getMandatoryHra, getTodayIso } from '../config/statutory.config';

export const inr = (n: number): string =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(n));

export const compactInr = (n: number): string =>
  Math.abs(n) >= 10_000_000
    ? `₹${(n / 10_000_000).toFixed(2)} Cr`
    : Math.abs(n) >= 100_000
    ? `₹${(n / 100_000).toFixed(2)} L`
    : inr(n);

export const addMonths = (dateStr: string, m: number): string => {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  const n = new Date(d.getFullYear(), d.getMonth() + m, d.getDate());
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(
    n.getDate()
  ).padStart(2, '0')}`;
};

/** Converts ISO `YYYY-MM-DD` to Indian portal standard `DD/MM/YYYY` (ESIC & NIC GST) */
export const formatDateDDMMYYYY = (isoDate: string): string => {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

export const sumStructure = (s: SalaryStructure): number =>
  (Number(s.basic) || 0) +
  (Number(s.hra) || 0) +
  (Number(s.specialAllowance) || 0) +
  s.customComponents.reduce((acc, c) => acc + (Number(c.amount) || 0), 0);

export const defaultStructure = (
  gross: number,
  state: IndianState,
  custom: CustomComponent[] = []
): SalaryStructure => {
  const rem = Math.max(0, gross - custom.reduce((s, c) => s + c.amount, 0));
  const basic = Math.round(rem * 0.5);
  const isMetroHra = METRO_50_HRA_STATES.has(state);
  const rawHra = Math.round(basic * (isMetroHra ? 0.5 : 0.4));
  const mandatoryFloor = getMandatoryHra(state, basic);
  const hra = Math.min(Math.max(rawHra, mandatoryFloor), Math.max(0, rem - basic));
  return {
    basic,
    hra,
    specialAllowance: Math.max(0, rem - basic - hra),
    customComponents: custom,
  };
};

export const getInsuranceSummary = (ins: ClientInsurance): { total: number; tags: string[] } => {
  let total = 0;
  const tags: string[] = [];
  if (ins.gmcEnabled) {
    total += ins.gmcPremium;
    tags.push(`GMC (${ins.gmcSumInsured})`);
  }
  if (ins.gpaEnabled) {
    total += ins.gpaPremium;
    tags.push('GPA');
  }
  if (ins.wcEnabled) {
    total += ins.wcPremium;
    tags.push('WC');
  }
  if (ins.gtlEnabled) {
    total += ins.gtlPremium;
    tags.push('GTL');
  }
  return { total, tags };
};

export const getEsicLockLabel = (lockedUntil: string | null): string =>
  lockedUntil ? `ESIC Contribution Lock till ${lockedUntil}` : 'Standard ₹21k Threshold';

export const downloadFile = (name: string, content: string, type = 'text/csv'): void => {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

export const printDocumentWindow = (title: string, bodyText: string): void => {
  const win = window.open('', '_blank', 'width=860,height=740');
  if (!win) return;
  const escaped = bodyText
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  win.document.write(`<!doctype html><html><head><title>${escapeHtml(title)}</title>
    <style>
      body{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;padding:32px;color:#0f172a;line-height:1.55;font-size:12px;}
      pre{white-space:pre-wrap;word-break:break-word;margin:0;}
      @media print{body{padding:12px;}}
    </style></head><body><pre>${escaped}</pre></body></html>`);
  win.document.close();
  win.focus();
  win.print();
};

/** Returns YYMM month key (e.g. '2612' for Dec 2026) */
export const getYearMonthKey = (dateIso?: string): string => {
  const d = dateIso ? new Date(dateIso) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const yy = String(safe.getFullYear()).slice(-2);
  const mm = String(safe.getMonth() + 1).padStart(2, '0');
  return `${yy}${mm}`;
};

/**
 * Formats Ascending Application Ref: APP-YYMM-1, APP-YYMM-2, ... (no fixed digit cap)
 */
export const formatApplicationRef = (yymm: string, seq: number): string =>
  `APP-${yymm}-${seq}`;

/** True numeric ascending comparator for APP-YYMM-N (ensures APP-2612-2 comes before APP-2612-10) */
export const compareApplicationRefAsc = (a?: string, b?: string): number => {
  const parse = (ref?: string): [number, number] => {
    const m = /^APP-(\d{4})-(\d+)$/i.exec((ref ?? '').trim());
    if (!m) return [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
    return [Number(m[1]), Number(m[2])];
  };
  const [ymA, seqA] = parse(a);
  const [ymB, seqB] = parse(b);
  if (ymA !== ymB) return ymA - ymB;
  return seqA - seqB;
};

/** Normalizes Indian mobile numbers to clean 10 digits */
export const normalizeMobile = (raw: string): string => {
  const digits = raw.replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
};

// ============================================================================
// Indian Numbering Words (Rupees / Crores / Lakhs / Thousands)
// Canonical source used by documents.engine.ts and invoicePrint.engine.ts
// ============================================================================

const INDIAN_ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];

const INDIAN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const twoDigitWordsTitle = (n: number): string =>
  n < 20 ? INDIAN_ONES[n] : `${INDIAN_TENS[Math.floor(n / 10)]}${n % 10 ? ` ${INDIAN_ONES[n % 10]}` : ''}`;

const threeDigitWordsTitle = (n: number): string => {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  return `${h ? `${INDIAN_ONES[h]} Hundred${rem ? ' ' : ''}` : ''}${rem ? twoDigitWordsTitle(rem) : ''}`;
};

const indianWordsCore = (n: number): string => {
  if (n < 100) return twoDigitWordsTitle(n);
  if (n < 1000) return threeDigitWordsTitle(n);
  const th = Math.floor(n / 1000);
  const rem = n % 1000;
  return rem > 0 ? `${twoDigitWordsTitle(th)} Thousand ${threeDigitWordsTitle(rem)}` : `${twoDigitWordsTitle(th)} Thousand`;
};

/** Converts a non-negative INR integer into Indian numbering words (Title Case) */
export const inrToWords = (raw: number): string => {
  const num = Math.round(Math.max(0, Number(raw) || 0));
  if (num === 0) return 'Rupees Zero Only';
  const parts: string[] = [];
  const crore = Math.floor(num / 10_000_000);
  const lakh = Math.floor((num % 10_000_000) / 100_000);
  const thousand = Math.floor((num % 100_000) / 1_000);
  const rest = num % 1_000;
  if (crore) parts.push(`${indianWordsCore(crore)} Crore`);
  if (lakh) parts.push(`${twoDigitWordsTitle(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigitWordsTitle(thousand)} Thousand`);
  if (rest) parts.push(threeDigitWordsTitle(rest));
  return `Rupees ${parts.join(' ')} Only`;
};

/** Converts an INR figure (including paise) into standard UPPERCASE GST invoice words */
export const amountInIndianWords = (amount: number): string => {
  const clean = Math.abs(Number.isFinite(amount) ? amount : 0);
  const rupees = Math.floor(clean);
  const paise = Math.round((clean - rupees) * 100);
  if (rupees === 0 && paise === 0) return 'RUPEES ZERO ONLY';
  const parts: string[] = [];
  const crores = Math.floor(rupees / 10_000_000);
  const lakhs = Math.floor((rupees % 10_000_000) / 100_000);
  const thousands = Math.floor((rupees % 100_000) / 1_000);
  const hundreds = rupees % 1_000;
  if (crores > 0) parts.push(`${indianWordsCore(crores)} Crore`);
  if (lakhs > 0) parts.push(`${twoDigitWordsTitle(lakhs)} Lakh`);
  if (thousands > 0) parts.push(`${twoDigitWordsTitle(thousands)} Thousand`);
  if (hundreds > 0) parts.push(threeDigitWordsTitle(hundreds));
  const rupeeStr = parts.length > 0 ? `Rupees ${parts.join(' ')}` : 'Rupees Zero';
  if (paise > 0) {
    return `${rupeeStr} and ${twoDigitWordsTitle(paise)} Paise Only`.toUpperCase();
  }
  return `${rupeeStr} Only`.toUpperCase();
};

// ============================================================================
// Shared CSV, HTML Escaping & Date Helpers (deduplicated across engines/UI)
// ============================================================================

/** Escapes a value for RFC-4180 CSV (quotes only when needed, strips U+FFFD) */
export const csvEsc = (val: unknown): string => safeCsvCell(val);

/** Always wraps a CSV cell in double quotes (RFC-4180 strict quoting) */
export const csvQuote = (val: unknown): string => safeCsvQuote(val);

/** Escapes HTML special characters for safe template interpolation */
export const escHtml = (raw: string | number | null | undefined): string => escapeHtml(raw);

/** Returns whole calendar days from refIso (defaults to today) until isoDate */
export const daysUntil = (isoDate?: string, refIso = getTodayIso()): number | null => {
  if (!isoDate) return null;
  const target = new Date(`${isoDate}T00:00:00`).getTime();
  const ref = new Date(`${refIso}T00:00:00`).getTime();
  if (Number.isNaN(target) || Number.isNaN(ref)) return null;
  return Math.ceil((target - ref) / 86_400_000);
};