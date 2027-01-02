import { describe, expect, it } from 'vitest';
import type { ComplianceFiling, PayrollRow } from '../../types/hrms.types';
import type { IssuedAsset, MaternityCase } from '../../services/ops.store';
import { AGENCY_PROFILE } from '../../config/statutory.config';
import { SEED_ASSOCIATES } from '../../data/seed.data';
import {
  STATUTORY_MATERNITY_MEDICAL_BONUS_INR,
  buildRule53WomenRegisterCsv,
  evaluateMaternityCaseCompliance,
} from '../maternityBenefit.engine';
import {
  buildAssetCustodyCertificateText,
  computeDepreciatedRecoveryValue,
  parseBulkAssetsCsv,
} from '../assetLifecycle.engine';
import {
  buildChallanAssociateTraceabilityCsv,
  evaluateGazetteImpact,
  getActiveDeploymentStates,
  reconcileChallansVsPayroll,
} from '../complianceTracker.engine';

describe('20. Phase 7 Upgrades (Maternity CoSS 2020, Asset Lifecycle & Next-Level Compliance Hub)', () => {
  it('evaluates 80-day maternity eligibility, ESIC vs Employer benefit split, ₹3,500 bonus & Rule 53 CSV', () => {
    const employerStaff = { ...SEED_ASSOCIATES[0], monthlyGross: 45_000, esicNumber: null };
    const empEval = evaluateMaternityCaseCompliance({
      associate: employerStaff,
      benefitType: '26 Weeks (1st / 2nd Child)',
      tenureDays: 200,
      preDeliveryWeeks: 8,
      includeMedicalBonus: true,
    });
    expect(empEval.eligible80Days).toBe(true);
    expect(empEval.payerType).toBe('Employer');
    expect(empEval.medicalBonusInr).toBe(STATUTORY_MATERNITY_MEDICAL_BONUS_INR);
    expect(empEval.preDeliveryCompliant).toBe(true);

    const esicStaff = { ...SEED_ASSOCIATES[0], monthlyGross: 18_000, esicNumber: '3100123456' };
    const esicEval = evaluateMaternityCaseCompliance({
      associate: esicStaff,
      benefitType: '26 Weeks (1st / 2nd Child)',
      tenureDays: 120,
      preDeliveryWeeks: 10,
      includeMedicalBonus: true,
    });
    expect(esicEval.payerType).toBe('ESIC');
    expect(esicEval.medicalBonusInr).toBe(0);
    expect(esicEval.preDeliveryCompliant).toBe(false);

    const csv = buildRule53WomenRegisterCsv([
      {
        id: 'm1', associateId: 'a1', empCode: '1001', associateName: 'Sneha Rao',
        clientId: 'c1', clientName: 'Acme', benefitType: '26 Weeks (1st / 2nd Child)',
        startDate: '2027-01-01', expectedReturnDate: '2027-07-02', durationWeeks: 26,
        worked80DaysVerified: true, clientPassThroughBilling: false, payerType: 'Employer',
        medicalBonusInr: 3500, status: 'Active',
      } as MaternityCase,
    ]);
    expect(csv).toContain('Sneha Rao');
    expect(csv).toContain('3500');
  });

  it('computes depreciated asset book value, parses bulk assets CSV & builds custody certificate', () => {
    const asset: IssuedAsset = {
      id: 'ast-1', associateId: 'a1', empCode: '1001', associateName: 'Amit',
      clientId: 'c1', clientName: 'Acme', category: 'Laptop / IT Hardware',
      itemName: 'Dell Latitude', serialOrTagNo: 'DL-9901', issueDate: '2026-01-01',
      assetValue: 60_000, status: 'Issued', ownerType: 'Client', conditionOnIssue: 'New',
    };
    const dep = computeDepreciatedRecoveryValue(asset, '2027-01-01', 40_000);
    expect(dep.monthsUsed).toBe(12);
    expect(dep.depreciatedBookValue).toBe(40_000);
    expect(dep.maxMonthlyWageRecoveryHint).toBe(20_000);

    const parsed = parseBulkAssetsCsv(
      'EmpCode,OwnerType,Category,ItemName,SerialNo,IssueDate,AssetValue\n1001,Client,Laptop / IT Hardware,MacBook Air,MBA-101,2027-01-02,90000'
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.ownerType).toBe('Client');
    expect(parsed[0]?.error).toBeUndefined();

    const cert = buildAssetCustodyCertificateText(asset, AGENCY_PROFILE);
    expect(cert).toContain('Client Property');
    expect(cert).toContain('Sec. 18(3) 50% deduction cap');
  });

  it('reconciles 3-stage challans vs payroll, evaluates Gazette impact & exports worker traceability CSV', () => {
    const pr = {
      associateId: SEED_ASSOCIATES[0].id, empCode: SEED_ASSOCIATES[0].empCode,
      fullName: SEED_ASSOCIATES[0].fullName, clientName: SEED_ASSOCIATES[0].clientName,
      earnedGross: 40_000, epfEmployee: 3_000, vpfEmployee: 0, epfEmployer: 3_000,
      edliAndAdmin: 250, esicEmployee: 0, esicEmployer: 0, professionalTax: 200,
      lwfEmployee: 0, lwfEmployer: 0, tdsEstimated: 1_000,
    } as PayrollRow;
    const filing = {
      id: 'f1', act: 'EPF Monthly ECR', jurisdiction: 'Pan-India', dueDate: '2027-01-15',
      amount: 6_500, status: 'Filed', challanRef: 'TRRN-998811', paymentDate: '2027-01-10',
    } as ComplianceFiling;

    const recon = reconcileChallansVsPayroll([filing], [pr]);
    expect(recon[0]?.stage).toBe('Paid');
    expect(recon[0]?.computedPayrollAmount).toBe(6_250);
    expect(recon[0]?.varianceInr).toBe(250);
    expect(recon[0]?.hasVariance).toBe(true);

    const impacts = evaluateGazetteImpact(SEED_ASSOCIATES);
    expect(impacts.length).toBeGreaterThanOrEqual(5);

    const activeStates = getActiveDeploymentStates(SEED_ASSOCIATES);
    expect(activeStates.length).toBeGreaterThan(0);

    const traceCsv = buildChallanAssociateTraceabilityCsv({
      cycle: 'Dec 2026',
      challanRef: 'TRRN-998811',
      payrollRows: [pr],
      associates: SEED_ASSOCIATES,
    });
    expect(traceCsv).toContain('TRRN-998811');
    expect(traceCsv).toContain(SEED_ASSOCIATES[0].empCode);
  });
});
