import { describe, expect, it } from 'vitest';
import type { Associate, ClientInvoice } from '../../types/hrms.types';
import { DEFAULT_MIN_WAGES_TABLE } from '../../config/statutory.config';
import { SEED_ASSOCIATES, SEED_CLIENTS } from '../../data/seed.data';
import { computePayroll, evaluatePrePayrollExceptions } from '../payroll.engine';
import { recordBankChangeCooldown } from '../../services/bankChangeGuard.service';
import { computeActiveDeadlines } from '../deadlineMonitor.engine';

describe('22. Phase 9 Final Frontend Wiring (Bank Cooldown Pre-Payroll Blocker & Cross-Portal Deadlines)', () => {
  it('blocks pre-payroll NEFT release with BANK_COOLDOWN_LOCK when bank account changed within 72h', () => {
    const store: Record<string, string> = {};
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (k: string) => store[k] ?? null,
          setItem: (k: string, v: string) => { store[k] = v; },
          removeItem: (k: string) => { delete store[k]; },
        },
        dispatchEvent: () => true,
      },
      configurable: true,
    });

    const asc: Associate = {
      ...SEED_ASSOCIATES[0],
      id: 'p9-bank-lock-asc',
      bankAccountNumber: '50100284719999',
      bankAccountLast4: '9999',
      ifscCode: 'HDFC0000240',
      uanNumber: '101482910384',
      salaryHold: false,
      payableDays: 31,
      totalDays: 31,
    };

    recordBankChangeCooldown({
      memberId: asc.id,
      accountNumber: asc.bankAccountNumber!,
      ifscCode: asc.ifscCode,
      memberName: asc.fullName,
    });

    const row = computePayroll(asc, 'Dec 2026', undefined, DEFAULT_MIN_WAGES_TABLE);
    const gate = evaluatePrePayrollExceptions({
      payrollRows: [row],
      associates: [asc],
      fnfs: [],
      cycle: 'Dec 2026',
    });

    expect(gate.blockers.some((b) => b.code === 'BANK_COOLDOWN_LOCK')).toBe(true);
  });

  it('restricts deadline notification bar strictly to Agency Ops (returns empty for Client & ESS portals)', () => {
    const proformaInv = {
      id: 'inv-p1',
      invoiceNo: 'INV/26-27/099',
      category: 'Payroll',
      billingMonth: 'Dec 2026',
      workflowStage: 'Proforma',
      dueDate: '2027-01-10',
      totalAmount: 100_000,
      payments: [],
    } as unknown as ClientInvoice;

    expect(
      computeActiveDeadlines({
        portal: 'client',
        todayIso: '2027-01-02',
        compliance: [],
        fnfs: [],
        clients: SEED_CLIENTS,
        invoices: [proformaInv],
      })
    ).toEqual([]);

    expect(
      computeActiveDeadlines({
        portal: 'associate',
        todayIso: '2027-01-02',
        compliance: [],
        fnfs: [],
        clients: [],
        invoices: [],
      })
    ).toEqual([]);
  });
});
