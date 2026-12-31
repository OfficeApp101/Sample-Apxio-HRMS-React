// ============================================================================
// ApexWork — Strict Indian Statutory KYC, GSTIN, PAN, UAN & Bank Validators
// Supports multi-entity / multi-state accounts sharing the same Corporate PAN
// ============================================================================

import type { IndianState } from '../types/hrms.types';
import { GST_CODE_TO_STATE, STATE_GST_CODES } from '../config/statutory.config';

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const TAN_REGEX = /^[A-Z]{4}[0-9]{5}[A-Z]$/;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const UAN_REGEX = /^[0-9]{12}$/;
const BANK_AC_REGEX = /^[0-9]{9,18}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

const CBIC_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const PAN_ENTITY_LABELS: Record<string, string> = {
  P: 'Individual',
  C: 'Company',
  F: 'Partnership / LLP',
  H: 'HUF',
  T: 'Trust',
  A: 'AOP',
  B: 'BOI',
  G: 'Government',
};

export interface ValidationOutcome {
  valid: boolean;
  error?: string;
  warning?: string;
}

export interface GstinValidationOutcome extends ValidationOutcome {
  cleaned: string;
  stateCode?: string;
  derivedState?: IndianState;
  derivedPan?: string;
  checksumValid?: boolean;
  expectedChecksum?: string;
}

/** Computes official CBIC Mod-36 15th-character checksum for the first 14 GSTIN chars */
export const computeGstinChecksum = (first14: string): string => {
  const s = first14.toUpperCase();
  if (s.length !== 14) return '';
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const codePoint = CBIC_ALPHABET.indexOf(s[i]);
    if (codePoint < 0) return '';
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    sum += Math.floor(product / 36) + (product % 36);
  }
  const rem = sum % 36;
  const checkCodePoint = (36 - rem) % 36;
  return CBIC_ALPHABET[checkCodePoint] ?? '';
};

/** Validates 10-character Indian PAN (5 Letters + 4 Digits + 1 Letter) */
export const validatePan = (
  raw: string,
  expectedKind: 'any' | 'individual' | 'corporate' = 'any'
): ValidationOutcome => {
  const cleaned = (raw ?? '').trim().toUpperCase();
  if (!cleaned) {
    return { valid: false, error: 'PAN is required (format: 5 letters, 4 digits, 1 letter).' };
  }
  if (!PAN_REGEX.test(cleaned)) {
    return {
      valid: false,
      error: 'Invalid PAN format. Must be 10 characters: 5 letters, 4 numbers, 1 letter (e.g. ABCDE1234F).',
    };
  }
  const fourth = cleaned[3];
  if (expectedKind === 'individual' && fourth !== 'P') {
    const kind = PAN_ENTITY_LABELS[fourth] ?? `Type '${fourth}'`;
    return {
      valid: true,
      warning: `4th PAN letter is '${fourth}' (${kind}); individual associates normally have 'P'.`,
    };
  }
  if (expectedKind === 'corporate' && fourth === 'P') {
    return {
      valid: true,
      warning: "4th PAN letter is 'P' (Individual); Private Limited / corporate entities normally use 'C' (Company) or 'F' (LLP / Partnership).",
    };
  }
  return { valid: true };
};

/** Validates 10-character Indian Employer TAN (4 Letters + 5 Digits + 1 Letter) */
export const validateTan = (raw: string): ValidationOutcome => {
  const cleaned = (raw ?? '').trim().toUpperCase();
  if (!cleaned) {
    return { valid: false, error: 'Employer TAN is required on Form 16 / 24Q (format: ABCD12345E).' };
  }
  if (!TAN_REGEX.test(cleaned)) {
    return {
      valid: false,
      error: 'Invalid TAN format. Must be 10 characters: 4 letters, 5 digits, 1 letter (e.g. MUMA12345B).',
    };
  }
  return { valid: true };
};

/** Validates 15-character Indian GSTIN, verifies CBIC State Code, extracts PAN & Billing State */
export const validateGstin = (
  raw: string,
  selectedState?: IndianState,
  enteredPan?: string
): GstinValidationOutcome => {
  const cleaned = (raw ?? '').trim().toUpperCase();
  if (!cleaned) {
    return {
      valid: false,
      cleaned,
      error: 'GSTIN is required (15 characters, e.g. 27AAACH2702H1Z0).',
    };
  }
  if (!GSTIN_REGEX.test(cleaned)) {
    return {
      valid: false,
      cleaned,
      error: 'Invalid GSTIN format. Must be 15 chars: 2-digit State + 10-char PAN + Entity + Z + Checksum.',
    };
  }

  const stateCode = cleaned.slice(0, 2);
  const derivedState = GST_CODE_TO_STATE[stateCode];
  if (!derivedState) {
    return {
      valid: false,
      cleaned,
      stateCode,
      error: `State code '${stateCode}' is not a valid Indian CBIC GST State/UT code (01–38).`,
    };
  }

  const derivedPan = cleaned.slice(2, 12);
  const expectedChecksum = computeGstinChecksum(cleaned.slice(0, 14));
  const checksumValid = expectedChecksum !== '' && cleaned[14] === expectedChecksum;

  const warnings: string[] = [];
  if (!checksumValid && expectedChecksum) {
    warnings.push(
      `CBIC checksum mismatch on 15th char (found '${cleaned[14]}', expected '${expectedChecksum}'). Verify before GSTR-1 filing.`
    );
  }
  if (selectedState && STATE_GST_CODES[selectedState] !== stateCode) {
    warnings.push(
      `GSTIN starts with '${stateCode}' (${derivedState}), which differs from selected Billing State (${selectedState} = ${STATE_GST_CODES[selectedState]}).`
    );
  }
  const cleanPan = (enteredPan ?? '').trim().toUpperCase();
  if (cleanPan && PAN_REGEX.test(cleanPan) && cleanPan !== derivedPan) {
    warnings.push(
      `Embedded GSTIN PAN (${derivedPan}) differs from Corporate PAN (${cleanPan}).`
    );
  }

  return {
    valid: true,
    cleaned,
    stateCode,
    derivedState,
    derivedPan,
    checksumValid,
    expectedChecksum,
    warning: warnings.length > 0 ? warnings.join(' ') : undefined,
  };
};

/** Validates 12-digit numeric EPFO UAN */
export const validateUan = (raw: string): ValidationOutcome => {
  const cleaned = (raw ?? '').replace(/\s+/g, '');
  if (!cleaned) {
    return { valid: false, error: 'EPFO UAN is required (strictly 12 digits).' };
  }
  if (!UAN_REGEX.test(cleaned)) {
    return {
      valid: false,
      error: `Invalid UAN (${cleaned.length}/12 digits). Must contain strictly 12 numeric digits.`,
    };
  }
  return { valid: true };
};

/** Validates full Indian Bank Account Number (9 to 18 digits) */
export const validateBankAccount = (raw: string): ValidationOutcome => {
  const cleaned = (raw ?? '').replace(/\s+/g, '');
  if (!cleaned) {
    return { valid: false, error: 'Full Bank Account Number is required (9–18 digits).' };
  }
  if (!BANK_AC_REGEX.test(cleaned)) {
    return {
      valid: false,
      error: `Invalid Bank Account Number (${cleaned.length} digits). Must be 9 to 18 numeric digits.`,
    };
  }
  return { valid: true };
};

/** Validates 11-character RBI IFSC Code (4 Letters + '0' + 6 Alphanumeric) */
export const validateIfsc = (raw: string): ValidationOutcome => {
  const cleaned = (raw ?? '').trim().toUpperCase();
  if (!cleaned) {
    return { valid: false, error: 'Bank IFSC Code is required (11 alphanumeric characters).' };
  }
  if (!IFSC_REGEX.test(cleaned)) {
    return {
      valid: false,
      error: 'Invalid IFSC. Must be 11 alphanumeric chars: 4 bank letters + 0 + 6 branch chars (e.g. HDFC0000240).',
    };
  }
  return { valid: true };
};

/** Strips non-digits (for UAN & Bank Account inputs) */
export const digitsOnly = (raw: string, maxLen?: number): string => {
  const d = (raw ?? '').replace(/\D/g, '');
  return maxLen ? d.slice(0, maxLen) : d;
};

/** Masks a full bank account number for DPDP privacy on payslips & tables */
export const maskBankAccount = (fullAccount?: string, fallbackLast4?: string): string => {
  const clean = (fullAccount ?? '').replace(/\D/g, '');
  if (clean.length >= 4) {
    return `${'X'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
  }
  return fallbackLast4 ? `XXXX${fallbackLast4}` : '—';
};

/** Masks a 10-character PAN for DPDP privacy (shows last 4 chars only, e.g. XXXXXX234F) */
export const maskPan = (pan?: string): string => {
  const clean = (pan ?? '').trim().toUpperCase();
  if (!clean) return '—';
  if (clean.length <= 4) return 'X'.repeat(clean.length);
  return `${'X'.repeat(clean.length - 4)}${clean.slice(-4)}`;
};

/** Masks a 12-digit EPFO UAN for DPDP privacy (shows last 4 digits only) */
export const maskUan = (uan?: string): string => {
  const clean = (uan ?? '').replace(/\D/g, '');
  if (!clean) return '—';
  if (clean.length <= 4) return 'X'.repeat(clean.length);
  return `${'X'.repeat(clean.length - 4)}${clean.slice(-4)}`;
};

/** Masks a 10-digit Indian mobile number for DPDP privacy (shows last 4 digits only) */
export const maskMobile = (mobile?: string): string => {
  const clean = (mobile ?? '').replace(/\D/g, '');
  if (!clean) return '—';
  if (clean.length <= 4) return 'X'.repeat(clean.length);
  return `${'X'.repeat(clean.length - 4)}${clean.slice(-4)}`;
};