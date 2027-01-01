// ============================================================================
// Apxio HRMS — Phase F5 Golden-Fixture Tests: Tax Engine & Year-End Statutory
// Company: Apxio PeopleTech Pvt Ltd
// ============================================================================

import { describe, expect, it } from 'vitest';
import fixtures from './fixtures/goldenFixtures.json';
import { DEFAULT_MIN_WAGES_TABLE } from '../../config/statutory.config';
import { SEED_ASSOCIATES } from '../../data/seed.data';
import {
  computeFyYtdTaxSummary,
  computeNewRegimeAnnualTax,
  computeOldRegimeAnnualTax,
  defaultTaxDeclaration,
} from '../tax.engine';
import { computeAnnualBonusFormC } from '../yearEndStatutory.engine';

describe('Apxio HRMS — FY 2026-27 Income Tax & Bonus Form C (Phase F5)', () => {
  it.each(fixtures.taxNewRegimeCases)(
    'New Tax Regime (115BAC): $label',
    ({ annualGross, expectedTaxable, expectedTax }) => {
      const res = computeNewRegimeAnnualTax(annualGross);
      expect(res.taxable).toBe(expectedTaxable);
      expect(res.tax).toBe(expectedTax);
    }
  );

  it.each(fixtures.taxOldRegimeCases)(
    'Old Tax Regime: $label',
    ({ annualGross, annualPt, sec80C, sec80D, hraExemption, otherDeductions, expectedTaxable, expectedTax }) => {
      const decl = {
        ...defaultTaxDeclaration('asc-tax-test'),
        regime: 'Old' as const,
        sec80C,
        sec80D,
        hraExemption,
        otherDeductions,
      };
      const res = computeOldRegimeAnnualTax(annualGross, annualPt, decl);
      expect(res.taxable).toBe(expectedTaxable);
      expect(res.tax).toBe(expectedTax);
    }
  );

  it('excludes NAPS Apprentices and clamps Bonus Form C percentage to [8.33%, 20%]', () => {
    const confirmed = SEED_ASSOCIATES.filter((a) => a.status !== 'Pre-Joining');
    const ytdRows = computeFyYtdTaxSummary({
      associates: confirmed,
      activeCycle: 'Dec 2026',
      cycleOverrides: {},
      fnfLwdMap: new Map(),
      minWagesTable: DEFAULT_MIN_WAGES_TABLE,
      declarations: {},
    });

    const bonusLowClamp = computeAnnualBonusFormC({
      associates: confirmed,
      ytdRows,
      minWagesTable: DEFAULT_MIN_WAGES_TABLE,
      bonusRatePct: 2,
    });
    const bonusHighClamp = computeAnnualBonusFormC({
      associates: confirmed,
      ytdRows,
      minWagesTable: DEFAULT_MIN_WAGES_TABLE,
      bonusRatePct: 35,
    });

    expect(bonusLowClamp.length).toBe(confirmed.length);
    bonusLowClamp.forEach((row) => {
      const asc = confirmed.find((a) => a.id === row.associateId);
      if (asc?.category === 'NAPS Apprentice') {
        expect(row.statutoryEligible).toBe(false);
        expect(row.netBonusPayable).toBe(0);
      }
      expect(row.bonusRatePct).toBe(8.33);
    });
    bonusHighClamp.forEach((row) => {
      expect(row.bonusRatePct).toBe(20);
    });
  });
});
