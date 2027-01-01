// ============================================================================
// Apxio HRMS — Phase F5 Golden-Fixture Tests: Billing GST & AR Reconciliation
// Company: Apxio PeopleTech Pvt Ltd
// ============================================================================

import { describe, expect, it } from 'vitest';
import type { ClientAccount, ClientInvoice, CreditDebitNote } from '../../types/hrms.types';
import { SEED_CLIENTS, SEED_INVOICES, SEED_NOTES } from '../../data/seed.data';
import {
  checkCreditNoteEligibility,
  getInvoiceFinancials,
  resolveClientBillingMeta,
} from '../billing.engine';

describe('Apxio HRMS — GST Resolution & Invoice AR Financials (Phase F5)', () => {
  it('resolves CGST+SGST for intra-state, IGST for inter-state, and 0% for SEZ-LUT sites', () => {
    const baseClient: ClientAccount = {
      ...SEED_CLIENTS[0],
      state: 'Maharashtra',
      billingModel: 'Centralized HQ',
      workLocations: [
        {
          id: 'loc-mh',
          label: 'Mumbai HQ',
          state: 'Maharashtra',
          isSezLut: false,
          pos: [],
        },
        {
          id: 'loc-sez',
          label: 'Pune SEZ Unit',
          state: 'Maharashtra',
          isSezLut: true,
          pos: [],
        },
      ],
    };

    const intra = resolveClientBillingMeta(baseClient, { state: 'Maharashtra' }, 'Mumbai HQ');
    expect(intra.gstType).toBe('CGST+SGST');
    expect(intra.gstRate).toBe(18);

    const inter = resolveClientBillingMeta(baseClient, { state: 'Karnataka' }, 'Mumbai HQ');
    expect(inter.gstType).toBe('IGST');
    expect(inter.gstRate).toBe(18);

    const sez = resolveClientBillingMeta(baseClient, { state: 'Maharashtra' }, 'Pune SEZ Unit');
    expect(sez.gstType).toBe('SEZ-LUT (0%)');
    expect(sez.gstRate).toBe(0);
  });

  it('computes net receivable and open balance accurately across CN, DN, Cash, TDS, and Cancelled invoices', () => {
    const inv: ClientInvoice = {
      ...SEED_INVOICES[0],
      id: 'inv-golden-1',
      taxableValue: 100_000,
      gstAmount: 18_000,
      totalAmount: 118_000,
      workflowStage: 'Final IRN',
      irnStatus: 'IRN Generated',
      payments: [
        {
          id: 'pay-1',
          date: '2026-12-20',
          amount: 50_000,
          tdsDeducted: 2_000,
          utrRef: 'HDFCR20261220001',
          mode: 'NEFT/RTGS',
          isPartial: true,
        },
      ],
    };

    const notes: CreditDebitNote[] = [
      {
        ...(SEED_NOTES[0] ?? {
          id: 'cn-1',
          noteNo: 'CN-2627-001',
          type: 'CN',
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          clientId: inv.clientId,
          clientName: inv.clientName,
          category: 'Payroll',
          issueDate: '2026-12-22',
          reason: 'Billing Adjustment',
          taxableAmount: 10_000,
          gstType: 'CGST+SGST',
          gstRate: 18,
          gstAmount: 1_800,
          totalAmount: 11_800,
          irnStatus: 'Pending IRN',
        }),
        id: 'cn-golden-1',
        type: 'CN',
        invoiceId: inv.id,
        taxableAmount: 10_000,
        gstAmount: 1_800,
        totalAmount: 11_800,
      },
      {
        ...(SEED_NOTES[0] ?? {
          id: 'dn-1',
          noteNo: 'DN-2627-001',
          type: 'DN',
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          clientId: inv.clientId,
          clientName: inv.clientName,
          category: 'Payroll',
          issueDate: '2026-12-23',
          reason: 'Arrears Recovery',
          taxableAmount: 5_000,
          gstType: 'CGST+SGST',
          gstRate: 18,
          gstAmount: 900,
          totalAmount: 5_900,
          irnStatus: 'Pending IRN',
        }),
        id: 'dn-golden-1',
        type: 'DN',
        invoiceId: inv.id,
        taxableAmount: 5_000,
        gstAmount: 900,
        totalAmount: 5_900,
      },
    ];

    // Net Receivable = 118,000 - 11,800 (CN) + 5,900 (DN) = 112,100
    // Total Settled  = 50,000 (Cash) + 2,000 (TDS) = 52,000
    // Outstanding    = 112,100 - 52,000 = 60,100
    const fin = getInvoiceFinancials(inv, notes, '2026-12-25');
    expect(fin.netReceivable).toBe(112_100);
    expect(fin.totalSettled).toBe(52_000);
    expect(fin.outstanding).toBe(60_100);
    expect(fin.status).toBe('Partial');

    // Credit Note eligibility check: eligible taxable = 100,000 + 5,000 - 10,000 = 95,000
    const cnCheckOk = checkCreditNoteEligibility(inv, notes, 50_000);
    expect(cnCheckOk.allowed).toBe(true);
    expect(cnCheckOk.eligibleTaxable).toBe(95_000);

    const cnCheckOver = checkCreditNoteEligibility(inv, notes, 96_000);
    expect(cnCheckOver.allowed).toBe(false);

    // Cancelled invoice must report zero netReceivable & zero outstanding
    const cancelledFin = getInvoiceFinancials({ ...inv, workflowStage: 'Cancelled' }, notes);
    expect(cancelledFin.netReceivable).toBe(0);
    expect(cancelledFin.outstanding).toBe(0);
    expect(cancelledFin.status).toBe('Cancelled');
  });
});
