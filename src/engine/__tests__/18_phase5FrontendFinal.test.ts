import { describe, expect, it } from 'vitest';
import { DEFAULT_MIN_WAGES_TABLE } from '../../config/statutory.config';
import { SEED_ASSOCIATES, SEED_CLIENTS } from '../../data/seed.data';
import { computeMidMonthTransferProRation } from '../midMonthTransfer.engine';
import {
  parseClientPaymentAdviceBulkCsv,
  parseClientTimesheetBulkCsv,
} from '../clientBulkParsers.engine';
import { resolveMemberPolicyProfile } from '../../modules/portals/UnifiedWorkforceEssView';

describe('18. Phase 5 Frontend Final (Mid-Month Transfer, Client Bulk Parsers & Unified ESS Policy)', () => {
  it('pro-rates mid-month inter-state client transfers while preserving ONE ₹25,000 EPF ceiling', () => {
    const cliA = SEED_CLIENTS[0];
    const cliB = SEED_CLIENTS[1] ?? { ...SEED_CLIENTS[0], id: 'cli-b', name: 'Client Beta' };
    const asc = {
      ...SEED_ASSOCIATES[0],
      monthlyGross: 60_000,
      salaryStructure: { basic: 32_000, hra: 16_000, specialAllowance: 12_000, customComponents: [] },
      pfOnActuals: false,
      isInternationalWorker: false,
    };

    const res = computeMidMonthTransferProRation({
      associate: asc,
      cycle: 'Dec 2026',
      segmentA: {
        client: cliA,
        location: 'Bengaluru',
        state: 'Karnataka',
        payableDays: 15,
        billableDays: 15,
        monthlyBillRate: 70_000,
      },
      segmentB: {
        client: cliB,
        location: 'Mumbai',
        state: 'Maharashtra',
        payableDays: 16,
        billableDays: 16,
        monthlyBillRate: 75_000,
      },
      minWagesTable: DEFAULT_MIN_WAGES_TABLE,
    });

    expect(res.epfCapPreserved).toBe(true);
    expect(res.combinedPfWageCapped).toBe(25_000);
    expect(res.combinedEpfEmployee).toBe(3_000);
    expect(res.segmentA.billAmount).toBeGreaterThan(0);
    expect(res.segmentB.billAmount).toBeGreaterThan(0);
    expect(res.totalBillAmount).toBe(res.segmentA.billAmount + res.segmentB.billAmount);
  });

  it('parses Client Portal bulk timesheets & payment advices with validation and UTR deduplication', () => {
    const tsRows = parseClientTimesheetBulkCsv(
      'EmpCode,PayableDays,BillableDays,OTHours\n1000001,31,31,4\n1000002,35,31,0',
      31
    );
    expect(tsRows).toHaveLength(2);
    expect(tsRows[0]?.error).toBeUndefined();
    expect(tsRows[0]?.overtimeHours).toBe(4);
    expect(tsRows[1]?.error).toContain('Invalid payableDays');

    const payRows = parseClientPaymentAdviceBulkCsv(
      'InvoiceNo,CreditDate,CashAmount,TdsDeducted,UtrRef\nINV-001,2027-01-02,118000,2000,HDFCR520270102001\nINV-001,2027-01-02,50000,0,HDFCR520270102001'
    );
    expect(payRows).toHaveLength(2);
    expect(payRows[0]?.error).toBeUndefined();
    expect(payRows[1]?.error).toContain('Duplicate UTR');
  });

  it('resolves MemberPolicyProfile flags accurately for Unified Workforce ESS', () => {
    expect(resolveMemberPolicyProfile('associate')).toMatchObject({
      isPayrollStatutory: true,
      isClientBillable: true,
      defaultTdsSection: '192',
      tabCount: 7,
    });
    expect(resolveMemberPolicyProfile('core_team')).toMatchObject({
      isPayrollStatutory: true,
      isClientBillable: false,
      defaultTdsSection: '192',
      tabCount: 7,
    });
    expect(resolveMemberPolicyProfile('advisor')).toMatchObject({
      isPayrollStatutory: false,
      isClientBillable: false,
      defaultTdsSection: '194J',
      tabCount: 6,
    });
  });
});
