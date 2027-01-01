// ============================================================================
// Apxio HRMS — Phase F5 Golden-Fixture Tests: OSH Code 2020 Sec 32 / Form XX
// Company: Apxio PeopleTech Pvt Ltd
// ============================================================================

import { describe, expect, it } from 'vitest';
import fixtures from './fixtures/goldenFixtures.json';
import { computeOshLeaveWithWages } from '../attendanceAndLeave.engine';

describe('Apxio HRMS — OSH Code Sec 32 Leave with Wages / Form XX (Phase F5)', () => {
  it.each(fixtures.oshFormXxCases)(
    '$label',
    (tc) => {
      const res = computeOshLeaveWithWages({
        associateId: 'asc-osh-1',
        empCode: '1000001',
        fullName: 'Golden Associate',
        clientName: 'HDFC Bank Ltd.',
        role: 'Field Officer',
        joiningDate: tc.joiningDate,
        calendarYear: tc.calendarYear,
        basicPlusDaMonthly: tc.basicPlusDaMonthly,
        daysActuallyWorked: tc.daysActuallyWorked,
        eligibilityOnlyDays: tc.eligibilityOnlyDays,
        previousYearNormalBalance: tc.previousYearNormalBalance,
        refusedLeaveDays: tc.refusedLeaveDays,
        availedInYear: tc.availedInYear,
        isAdolescent: tc.isAdolescent,
      });

      expect(res.isEligible).toBe(tc.expectedEligible);
      expect(res.earnedCurrentYear).toBe(tc.expectedEarned);
      expect(res.normalCarryForwardCapped).toBe(tc.expectedNormalCf);
      expect(res.refusedCarryForward).toBe(tc.expectedRefusedCf);
      expect(res.excessEncashableDays).toBe(tc.expectedExcessEncashDays);
      expect(res.dailyWageRate).toBe(tc.expectedDailyWage);
      expect(res.yearEndEncashmentInr).toBe(tc.expectedEncashInr);
    }
  );
});
