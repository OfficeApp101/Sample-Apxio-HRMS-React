import { describe, expect, it } from 'vitest';
import type { PayrollRow, ReimbursementClaim } from '../../types/hrms.types';
import type { AdvisorInvoiceRecord, AdvisorReimbursementRecord } from '../../services/consultants.store';
import type { LetterWorkflowRecord } from '../../services/letterWorkflow.store';
import { AGENCY_PROFILE } from '../../config/statutory.config';
import { SEED_ASSOCIATES } from '../../data/seed.data';
import {
  buildAdvisorFyTaxPackEntries,
  buildMemberClaimsCsv,
  buildMemberFyPayslipZipEntries,
  buildMemberLettersVaultZipEntries,
  shouldShowClraTab,
} from '../essBulkExport.engine';

describe('19. Phase 6 Bulk Exports (Associate, Core Team & Advisor) & CLRA Core Team Scope Guard', () => {
  it('hides CLRA Licences strictly when Compliance Hub scope is coreTeam', () => {
    expect(shouldShowClraTab('all')).toBe(true);
    expect(shouldShowClraTab('associates')).toBe(true);
    expect(shouldShowClraTab('coreTeam')).toBe(false);
  });

  it('builds masked FY Payslip ZIP entries & Letters Archive ZIP entries for ESS portals', () => {
    const member = { ...SEED_ASSOCIATES[0], bankAccountLast4: '9284' };
    const pr = {
      payableDays: 31, totalDays: 31, earnedGross: 45_000, epfEmployee: 3_000,
      esicEmployee: 0, professionalTax: 200, lwfEmployee: 0, tdsEstimated: 500,
      totalDeductions: 3_700, reimbursementPayout: 1_000, netTakeHome: 42_300,
    } as PayrollRow;

    const slipEntries = buildMemberFyPayslipZipEntries({
      member,
      fyLabel: 'FY 2026-27',
      agency: AGENCY_PROFILE,
      publishedSlips: [{ cycle: 'Dec 2026', payroll: pr, payslipText: 'PAYSLIP DEC 2026' }],
    });
    expect(slipEntries.length).toBe(3);
    expect(slipEntries[0]?.content).toContain('XXXX9284');
    expect(slipEntries[1]?.name).toContain('Dec_2026_Payslip.txt');

    const letterEntries = buildMemberLettersVaultZipEntries({
      member,
      letters: [
        {
          id: 'lw-1',
          associateId: member.id,
          letterKey: 'appointment',
          occurrenceNo: 1,
          version: 1,
          status: 'Issued',
          issuedText: 'APPOINTMENT LETTER BODY',
          issuedOn: '2026-12-01',
        } as LetterWorkflowRecord,
      ],
    });
    expect(letterEntries).toHaveLength(2);
    expect(letterEntries[1]?.content).toBe('APPOINTMENT LETTER BODY');
  });

  it('builds Member Claims CSV & Advisor FY CA Tax Pack ZIP entries (Form 131 + Agreement)', () => {
    const claim = {
      id: 'c1', billDate: '2026-12-10', category: 'Client Travel', receiptRef: 'REC-001',
      amount: 1_500, gstAmount: 270, payoutMode: 'With Payroll', status: 'Approved', notes: 'Cab',
    } as ReimbursementClaim;
    const csv = buildMemberClaimsCsv([claim]);
    expect(csv).toContain('REC-001');
    expect(csv).toContain('1770');

    const advInv = {
      id: 'ai-1', advisorId: 'adv-1', advisorName: 'Dr. Rao', cycle: 'Dec 2026',
      invoiceNo: 'ADV-001', invoiceDate: '2026-12-28', deliverableSummary: 'Audit review',
      retainerFee: 60_000, gstAmount: 0, grossInvoiceValue: 60_000, tdsRate: 10,
      tdsAmount: 6_000, netPayable: 54_000, status: 'Approved', approvalCertRef: 'APX-ADV-CERT-001',
    } as AdvisorInvoiceRecord;
    const advReimb = {
      id: 'ar-1', advisorId: 'adv-1', advisorName: 'Dr. Rao', cycle: 'Dec 2026',
      expenseDate: '2026-12-15', category: 'Travel & Conveyance', description: 'Flight',
      amount: 8_000, clientReimbFeePercent: 0, clientReimbFeeAmount: 0, clientBillableTotal: 8_000,
      status: 'Approved', submittedOn: '2026-12-16',
    } as AdvisorReimbursementRecord;

    const advEntries = buildAdvisorFyTaxPackEntries({
      advisor: SEED_ASSOCIATES[0],
      invoices: [advInv],
      reimbursements: [advReimb],
      agreementText: 'CONSULTANCY AGREEMENT TEXT',
      fyLabel: 'FY 2026-27',
    });
    expect(advEntries).toHaveLength(3);
    expect(advEntries[0]?.content).toContain('APX-ADV-CERT-001');
    expect(advEntries[2]?.content).toBe('CONSULTANCY AGREEMENT TEXT');
  });
});
