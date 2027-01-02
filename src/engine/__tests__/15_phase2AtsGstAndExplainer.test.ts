import { describe, expect, it } from 'vitest';
import type { AtsCandidate, ClientInvoice, CreditDebitNote, PayrollRow } from '../../types/hrms.types';
import { AGENCY_PROFILE } from '../../config/statutory.config';
import { SEED_ASSOCIATES, SEED_CLIENTS } from '../../data/seed.data';
import {
  checkCandidateDuplicateAndCooldown,
  computeRetentionWeightedScorecard,
  evaluateOfferWarmth,
  evaluateRequisitionPoHeadroom,
} from '../atsGuards.engine';
import { buildRcmEInvoicePayload, evaluateImsComplianceSummary } from '../gstRcmAndIms.engine';
import { explainPayslipDelta } from '../payslipExplainer.engine';

const makeCand = (overrides: Partial<AtsCandidate> = {}): AtsCandidate => ({
  id: 'cand-1',
  applicationRef: 'APP-2612-1',
  mobileNumber: '9876543210',
  panNumber: 'ABCDE1234F',
  fullName: 'Amit Deshmukh',
  role: 'Warehouse Supervisor',
  clientId: SEED_CLIENTS[0].id,
  clientName: SEED_CLIENTS[0].name,
  state: 'Maharashtra',
  recruiterName: 'Anjali Verma',
  initiatedBy: 'Smith Dhavan',
  createdAt: '2026-12-01',
  expectedDoj: '2027-01-05',
  experienceYears: 4,
  noticePeriodDays: 15,
  expectedMonthlyGross: 32_000,
  stage: 'Offer Released',
  ...overrides,
});

describe('15. Phase 2 ATS Guards, GST RCMDOM/RCMIMP + IMS & Payslip Explainer', () => {
  it('blocks duplicate ATS candidate submissions within 90-day recruiter ownership cooldown', () => {
    const existing = makeCand({ createdAt: '2026-12-10', recruiterName: 'Anjali Verma' });
    const blocked = checkCandidateDuplicateAndCooldown({
      mobileNumber: '9876543210',
      clientId: existing.clientId,
      recruiterName: 'Rohan Kulkarni',
      candidates: [existing],
      associates: [],
      todayIso: '2027-01-02',
    });
    expect(blocked.isDuplicate).toBe(true);
    expect(blocked.ownerRecruiter).toBe('Anjali Verma');
    expect(blocked.cooldownRemainingDays).toBeGreaterThan(60);

    const expiredCooldown = checkCandidateDuplicateAndCooldown({
      mobileNumber: '9876543210',
      clientId: existing.clientId,
      recruiterName: 'Rohan Kulkarni',
      candidates: [existing],
      associates: [],
      todayIso: '2027-04-15',
    });
    expect(expiredCooldown.isDuplicate).toBe(false);
  });

  it('scores Offer-to-Joining warmth risk & evaluates PO budget headroom + 90-day recruiter survival', () => {
    const risky = makeCand({ expectedDoj: '2027-01-05', offerWarmth: { offerAccepted: true } });
    const w = evaluateOfferWarmth(risky, '2027-01-02');
    expect(w.riskLevel).toBe('High');
    expect(w.warmthScore).toBe(30);

    const po = SEED_CLIENTS[0].workLocations[0]?.pos[0];
    if (po) {
      const hr = evaluateRequisitionPoHeadroom(SEED_CLIENTS[0], po.poNumber, 100_000, '2026-12-15');
      expect(hr?.poNumber).toBe(po.poNumber);
    }

    const joinedCand = makeCand({ stage: 'Joined', linkedAssociateId: SEED_ASSOCIATES[0].id });
    const sc = computeRetentionWeightedScorecard([joinedCand], SEED_ASSOCIATES, '2027-01-02');
    expect(sc[0]?.recruiterName).toBe('Anjali Verma');
    expect(sc[0]?.joined).toBe(1);
  });

  it('builds GSTN Schema v1.2 RCMDOM & RCMIMP e-invoice payloads and tracks IMS Credit Note risk', () => {
    const rcmDom = buildRcmEInvoicePayload({
      docType: 'RCMDOM',
      selfInvoiceNo: 'RCM/26-27/001',
      docDateIso: '2027-01-02',
      supplierName: 'Unregistered Legal Advisor',
      supplierStateCode: '27',
      sacCode: '998211',
      description: 'Legal advisory retainer',
      taxableValue: 50_000,
      gstRate: 18,
      agency: AGENCY_PROFILE,
    });
    expect(rcmDom.Version).toBe('1.2');
    expect(rcmDom.DocDtls.Typ).toBe('RCMDOM');
    expect(rcmDom.ValDtls.CgstVal).toBe(4_500);
    expect(rcmDom.ValDtls.SgstVal).toBe(4_500);

    const rcmImp = buildRcmEInvoicePayload({
      docType: 'RCMIMP',
      selfInvoiceNo: 'RCMI/26-27/001',
      docDateIso: '2027-01-02',
      supplierName: 'Global Cloud SaaS Inc',
      sacCode: '998314',
      description: 'Overseas cloud hosting',
      taxableValue: 100_000,
      gstRate: 18,
      agency: AGENCY_PROFILE,
    });
    expect(rcmImp.SellerDtls.Stcd).toBe('96');
    expect(rcmImp.ValDtls.IgstVal).toBe(18_000);

    const inv = { id: 'i1', imsStatus: 'Accepted' } as ClientInvoice;
    const cn = { id: 'n1', type: 'CN', gstAmount: 3_600, imsStatus: 'Pending Action' } as CreditDebitNote;
    const ims = evaluateImsComplianceSummary([inv], [cn]);
    expect(ims.acceptedCount).toBe(1);
    expect(ims.pendingCreditNotesCount).toBe(1);
    expect(ims.creditNoteItcAtRiskInr).toBe(3_600);
  });

  it('explains Net Pay variances in plain English including Sec. 18(3) 50% cap & PT spikes', () => {
    const prev = {
      payableDays: 31, totalDays: 31, earnedGross: 30_000, epfEmployee: 1_800,
      pfCeilingApplied: 15_000, professionalTax: 200, ptNote: 'MH Std', lwfEmployee: 0,
      lwfNote: '', tdsEstimated: 0, overtimePay: 0, arrearsAmount: 0, reimbursementPayout: 0,
      netTakeHome: 28_000,
    } as PayrollRow;
    const cur = {
      ...prev, epfEmployee: 3_000, pfCeilingApplied: 25_000, professionalTax: 300,
      ptNote: 'MH Feb ₹300', sec18DeductionCapApplied: true, sec18ExcessCarriedForward: 1_500,
      netTakeHome: 26_700,
    } as PayrollRow;

    const exp = explainPayslipDelta(cur, prev);
    expect(exp.netDeltaInr).toBe(-1_300);
    expect(exp.headline).toContain('lower');
    expect(exp.reasons.some((r) => r.category === 'Recovery/Cap')).toBe(true);
    expect(exp.reasons.some((r) => r.summary.includes('Employee EPF'))).toBe(true);
  });
});
