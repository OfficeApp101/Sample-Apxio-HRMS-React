// ============================================================================
// Apxio HRMS — Collision-Proof Record ID Generator (Phase 2)
// Uses Web Crypto `crypto.randomUUID()` when available, with a monotonic
// counter + timestamp fallback so same-millisecond bulk loops never collide.
// ============================================================================

let fallbackSeq = 0;

export const mintId = (prefix: string): string => {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'rec';
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    const shortUuid = globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    return `${cleanPrefix}-${shortUuid}`;
  }
  fallbackSeq = (fallbackSeq + 1) % 1_000_000;
  return `${cleanPrefix}-${Date.now().toString(36)}-${fallbackSeq.toString(36).padStart(4, '0')}`;
};