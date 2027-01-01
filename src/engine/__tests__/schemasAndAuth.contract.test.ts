// ============================================================================
// Apxio HRMS — Phase F5 Contract Tests: NUMERIC(14,2) DTOs & Auth Session
// Company: Apxio PeopleTech Pvt Ltd
// ============================================================================

import { describe, expect, it } from 'vitest';
import fixtures from './fixtures/goldenFixtures.json';
import { SEED_USERS } from '../../config/rbac.config';
import {
  isValidNumeric14_2,
  parseMoney,
  toCamelCaseRow,
  toNumeric14_2,
  toSnakeCaseRow,
  validateInvoiceReceiptDto,
  validatePayrollOverrideDto,
  validateReimbursementClaimDto,
  validateSupportFlagDto,
} from '../../schemas/apxio.schemas';
import { validateImpersonationTransition } from '../../services/authSession.service';

describe('Apxio HRMS — PostgreSQL NUMERIC(14,2) & DTO Contracts (Phase F5)', () => {
  it.each(fixtures.numeric14_2Cases)(
    'formats $input to exact NUMERIC(14,2) string $expectedStr',
    ({ input, expectedStr }) => {
      expect(toNumeric14_2(input)).toBe(expectedStr);
      expect(isValidNumeric14_2(input)).toBe(true);
    }
  );

  it('round-trips camelCase <-> snake_case PostgreSQL rows cleanly', () => {
    const snake = toSnakeCaseRow({
      orgId: 'org-1',
      associateId: 'asc-1',
      arrearsEpfEeDiff: '1200.00',
    });
    expect(snake).toEqual({
      org_id: 'org-1',
      associate_id: 'asc-1',
      arrears_epf_ee_diff: '1200.00',
    });
    expect(toCamelCaseRow(snake)).toEqual({
      orgId: 'org-1',
      associateId: 'asc-1',
      arrearsEpfEeDiff: '1200.00',
    });
    expect(parseMoney('12,345.678')).toBe(12345.68);
  });

  it('validates Reimbursement, Invoice Receipt, Payroll Override & Support Flag DTOs', () => {
    const badClaim = validateReimbursementClaimDto({
      associateId: '',
      clientId: 'cli-1',
      category: 'Other',
      billDate: 'bad-date',
      amount: -50,
      receiptRef: '',
    });
    expect(badClaim.ok).toBe(false);

    const okClaim = validateReimbursementClaimDto({
      associateId: 'asc-1',
      clientId: 'cli-1',
      category: 'Client Travel',
      billDate: '2026-12-15',
      amount: 3500.5,
      gstAmount: 175.03,
      billableToClient: true,
      payoutMode: 'With Payroll',
      receiptRef: 'inv-exp-99',
    });
    expect(okClaim.ok).toBe(true);
    if (okClaim.ok) expect(okClaim.data.receiptRef).toBe('INV-EXP-99');

    const okReceipt = validateInvoiceReceiptDto({
      invoiceId: 'inv-1',
      date: '2026-12-28',
      amount: 50000,
      tdsDeducted: 1000,
      utrRef: 'hdfcr520261228',
      mode: 'NEFT/RTGS',
    });
    expect(okReceipt.ok).toBe(true);
    if (okReceipt.ok) expect(okReceipt.data.utrRef).toBe('HDFCR520261228');

    const badOverride = validatePayrollOverrideDto(
      { cycle: 'Dec 2026', personId: 'asc-1', payableDays: 35 },
      31
    );
    expect(badOverride.ok).toBe(false);

    const okFlag = validateSupportFlagDto({
      channel: 'Internal Flag',
      category: 'Payroll Discrepancy',
      priority: 'Urgent',
      title: 'Verify UAN before lock',
      description: 'Missing UAN for 1 associate',
      assignedToRole: 'Compliance Officer',
      linkedModule: 'payroll',
      clientId: 'cli-1',
    });
    expect(okFlag.ok).toBe(true);
  });

  it('enforces Super Admin-only audited View-As impersonation transitions', () => {
    const superAdmin = SEED_USERS.find((u) => u.role === 'Super Admin' && u.status === 'Active')!;
    const nonAdmin = SEED_USERS.find((u) => u.role !== 'Super Admin' && u.status === 'Active')!;

    // Non-Super Admin cannot initiate impersonation
    const denied = validateImpersonationTransition({
      currentUser: nonAdmin,
      targetUser: superAdmin,
      existingImpersonatorId: null,
    });
    expect(denied.allowed).toBe(false);

    // Super Admin can start impersonating a non-admin
    const started = validateImpersonationTransition({
      currentUser: superAdmin,
      targetUser: nonAdmin,
      existingImpersonatorId: null,
    });
    expect(started.allowed).toBe(true);
    expect(started.nextImpersonatorId).toBe(superAdmin.id);

    // Returning to the original Super Admin clears impersonator ID
    const exited = validateImpersonationTransition({
      currentUser: nonAdmin,
      targetUser: superAdmin,
      existingImpersonatorId: superAdmin.id,
    });
    expect(exited.allowed).toBe(true);
    expect(exited.nextImpersonatorId).toBeNull();
  });
});
