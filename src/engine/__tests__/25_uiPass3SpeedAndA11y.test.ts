import { describe, expect, it } from 'vitest';
import { readTableDensity, saveTableDensity } from '../../hooks/useTableDensity';
import {
  readSavedFilterPresets,
  writeSavedFilterPresets,
} from '../../hooks/useSavedFilterPresets';
import { QUICK_JUMP_REGISTRY } from '../../config/quickJumpRegistry';

describe('25. UI Pass 3 (Table Density, Saved Filter Presets & Quick-Jump Registry)', () => {
  it('persists Compact / Comfortable table density cleanly in storage', () => {
    const store: Record<string, string> = {};
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (k: string) => store[k] ?? null,
          setItem: (k: string, v: string) => { store[k] = v; },
        },
      },
      configurable: true,
    });

    expect(readTableDensity()).toBe('comfortable');
    saveTableDensity('compact');
    expect(readTableDensity()).toBe('compact');
  });

  it('persists and reads scoped Saved Filter Presets without cross-module collision', () => {
    writeSavedFilterPresets('client_billing', [
      {
        id: 'fp-1',
        name: 'Overdue AR',
        filters: { billingStatusFilter: 'Overdue', clientFilter: 'ALL' },
        createdAtIso: '2027-01-02T10:00:00.000Z',
      },
    ]);
    const billing = readSavedFilterPresets('client_billing');
    const users = readSavedFilterPresets('users_access');
    expect(billing).toHaveLength(1);
    expect(billing[0]?.name).toBe('Overdue AR');
    expect(users).toHaveLength(0);
  });

  it('exposes complete Quick-Jump registry entries covering DPDP, GST RCM, F&F & Auditors', () => {
    expect(QUICK_JUMP_REGISTRY.length).toBeGreaterThanOrEqual(10);
    expect(QUICK_JUMP_REGISTRY.some((q) => q.id === 'qj-dpdp' && q.subTab === 'dpdp')).toBe(true);
    expect(QUICK_JUMP_REGISTRY.some((q) => q.id === 'qj-rcm-ims' && q.nav === 'billing')).toBe(true);
    expect(QUICK_JUMP_REGISTRY.some((q) => q.id === 'qj-auditors' && q.nav === 'users')).toBe(true);
  });
});
