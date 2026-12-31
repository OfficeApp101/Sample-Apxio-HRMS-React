// ============================================================================
// Apxio HRMS — Strict CSV / TSV Line Parser & Exact Client Account Matcher
// Prevents silent `"".includes("")` & `?? clients[0]` mis-assignments during
// Bulk Associate Onboarding and Bulk ATS Candidate Uploads.
// 100% Pure TypeScript (Zero React imports — reusable in Node/Backend)
// ============================================================================

import type { ClientAccount } from '../types/hrms.types';

/** Auto-detects comma vs tab (Excel copy-paste) and respects double-quoted fields */
export const parseCsvLine = (rawLine: string): string[] => {
  const cleaned = rawLine.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];

  // Use tab delimiter if line contains tabs and no unquoted commas
  const hasTab = cleaned.includes('\t');
  const hasComma = cleaned.includes(',');
  const delimiter = hasTab && !hasComma ? '\t' : ',';

  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === '"') {
      if (inQuotes && cleaned[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
};

/** Detects standard header rows (e.g. "FullName,...", "Full Name,...", "Name,Mobile,...") */
export const isCsvHeaderRow = (rawLine: string): boolean => {
  const cols = parseCsvLine(rawLine);
  if (cols.length < 2) return false;
  const first = cols[0].toLowerCase().replace(/[^a-z]/g, '');
  const second = cols[1].toLowerCase().replace(/[^a-z]/g, '');
  const firstMatch =
    first === 'fullname' ||
    first === 'name' ||
    first === 'associatename' ||
    first === 'candidatename' ||
    first === 'empname';
  const secondMatch =
    second.includes('mobile') ||
    second.includes('phone') ||
    second.includes('contact');
  return firstMatch && secondMatch;
};

const normalizeCompanyName = (name: string): string =>
  name
    .toLowerCase()
    .replace(/\b(private|pvt|limited|ltd|llp|india|ind|co|corp|corporation|solutions|services)\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export interface CsvClientMatchResult {
  client: ClientAccount | null;
  matchedBy?: 'id' | 'name' | 'gstin' | 'pan' | 'partial-name' | 'default';
  error?: string;
}

/**
 * Strictly resolves a ClientAccount from a CSV Client column (ID, Name, GSTIN, or unique PAN).
 * NEVER falls back blindly to `clients[0]` — blank refs only use `defaultClientId` when
 * explicitly chosen by the user, and unknown/ambiguous refs return a clear blocker error.
 */
export const resolveCsvClientMatch = (
  rawClientRef: string | undefined,
  clients: ClientAccount[],
  defaultClientId?: string
): CsvClientMatchResult => {
  const ref = (rawClientRef ?? '').trim();

  if (!ref) {
    if (defaultClientId) {
      const defCli = clients.find((c) => c.id === defaultClientId);
      if (defCli) {
        return { client: defCli, matchedBy: 'default' };
      }
    }
    return {
      client: null,
      error: 'Missing Client ID / Name — fill the Client column or choose a Default Client above.',
    };
  }

  const refLower = ref.toLowerCase();
  const refUpper = ref.toUpperCase();

  // 1. Exact Client ID match (e.g., "cli-2")
  const byId = clients.find((c) => c.id.trim().toLowerCase() === refLower);
  if (byId) return { client: byId, matchedBy: 'id' };

  // 2. Exact GSTIN match (15-char)
  if (refUpper.length === 15) {
    const byGstin = clients.find((c) => (c.gstin ?? '').trim().toUpperCase() === refUpper);
    if (byGstin) return { client: byGstin, matchedBy: 'gstin' };
  }

  // 3. Exact Legal Name match
  const exactNames = clients.filter((c) => c.name.trim().toLowerCase() === refLower);
  if (exactNames.length === 1) return { client: exactNames[0], matchedBy: 'name' };
  if (exactNames.length > 1) {
    return {
      client: null,
      error: `Client "${ref}" matches multiple accounts — use exact Client ID or GSTIN.`,
    };
  }

  // 4. Unique Corporate PAN match (only if exactly 1 entity uses that PAN)
  if (refUpper.length === 10) {
    const byPan = clients.filter((c) => (c.panNumber ?? '').trim().toUpperCase() === refUpper);
    if (byPan.length === 1) return { client: byPan[0], matchedBy: 'pan' };
    if (byPan.length > 1) {
      return {
        client: null,
        error: `PAN "${refUpper}" is shared by ${byPan.length} accounts (${byPan.map((c) => c.id).join(', ')}) — use exact Client ID or GSTIN.`,
      };
    }
  }

  // 5. Normalized name exact match (ignores "Pvt. Ltd." / punctuation)
  const normRef = normalizeCompanyName(ref);
  if (normRef.length >= 2) {
    const normExact = clients.filter((c) => normalizeCompanyName(c.name) === normRef);
    if (normExact.length === 1) return { client: normExact[0], matchedBy: 'name' };

    // 6. Unambiguous single substring match
    const partialHits = clients.filter(
      (c) =>
        c.name.toLowerCase().includes(refLower) ||
        (normRef.length >= 3 && normalizeCompanyName(c.name).includes(normRef))
    );
    if (partialHits.length === 1) {
      return { client: partialHits[0], matchedBy: 'partial-name' };
    }
    if (partialHits.length > 1) {
      return {
        client: null,
        error: `Client "${ref}" is ambiguous (${partialHits.map((c) => `${c.id}: ${c.name}`).slice(0, 3).join(', ')}) — use exact Client ID.`,
      };
    }
  }

  return {
    client: null,
    error: `Client "${ref}" not found — use a valid Client ID (${clients.slice(0, 3).map((c) => c.id).join(', ')}${clients.length > 3 ? '…' : ''}), Name, or GSTIN.`,
  };
};
