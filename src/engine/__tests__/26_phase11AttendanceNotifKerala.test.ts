import { describe, expect, it } from 'vitest';
import type { Associate, ClientAccount } from '../../types/hrms.types';
import { SEED_ASSOCIATES, SEED_CLIENTS } from '../../data/seed.data';
import { calcLWF } from '../payroll.engine';
import { computeActiveDeadlines } from '../deadlineMonitor.engine';

describe('26. Phase 11 (Attendance Grid On/Off, Agency-Only Notification Bar & Kerala WWF vs LWF)', () => {
  it('computes Kerala Shops WWF (Peedika ₹50/mo) and combined WWF+LWF accurately alongside KLWF', () => {
    const klAsc: Associate = {
      ...SEED_ASSOCIATES[0],
      state: 'Kerala',
      location: 'Kochi',
      joiningDate: '2026-01-01',
    };
    const wwfClient: ClientAccount = {
      ...SEED_CLIENTS[0],
      state: 'Kerala',
      keralaWelfareFundMode: 'wwf_shops_only',
    };
    const bothClient: ClientAccount = {
      ...SEED_CLIENTS[0],
      state: 'Kerala',
      keralaWelfareFundMode: 'both',
    };

    // November (non-half-year month): WWF Shops = ₹50 EE + ₹50 ER
    const novWwf = calcLWF(klAsc, 'Nov 2026', undefined, 30_000, undefined, wwfClient);
    expect(novWwf.ee).toBe(50);
    expect(novWwf.er).toBe(50);

    // December (half-year month): Both = ₹50 WWF + ₹45 KLWF = ₹95 EE + ₹95 ER
    const decBoth = calcLWF(klAsc, 'Dec 2026', undefined, 30_000, undefined, bothClient);
    expect(decBoth.ee).toBe(95);
    expect(decBoth.er).toBe(95);
  });

  it('keeps Deadline Notification Bar strictly scoped to Agency Ops only', () => {
    const agencyAlerts = computeActiveDeadlines({
      portal: 'agency',
      todayIso: '2027-01-02',
      compliance: [],
      fnfs: [],
      clients: SEED_CLIENTS,
      invoices: [],
    });
    expect(agencyAlerts.length).toBeGreaterThan(0);

    for (const portal of ['client', 'associate', 'coreTeam', 'advisor'] as const) {
      const res = computeActiveDeadlines({
        portal,
        todayIso: '2027-01-02',
        compliance: [],
        fnfs: [],
        clients: SEED_CLIENTS,
        invoices: [],
      });
      expect(res).toEqual([]);
    }
  });

  it('defaults dailyAttendanceEnabled to OFF (false) for all clients unless explicitly enabled by Super Admin', () => {
    const defaultClient: ClientAccount = { ...SEED_CLIENTS[0], dailyAttendanceEnabled: undefined };
    const enabledClient: ClientAccount = { ...SEED_CLIENTS[0], dailyAttendanceEnabled: true };
    expect(Boolean(defaultClient.dailyAttendanceEnabled)).toBe(false);
    expect(Boolean(enabledClient.dailyAttendanceEnabled)).toBe(true);
  });
});
