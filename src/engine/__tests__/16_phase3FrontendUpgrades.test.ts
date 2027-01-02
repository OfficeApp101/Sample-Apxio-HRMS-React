import { describe, expect, it } from 'vitest';
import type { Associate, ComplianceFiling } from '../../types/hrms.types';
import { SEED_ASSOCIATES, SEED_CLIENTS } from '../../data/seed.data';
import { evaluateRequisitionPoHeadroom } from '../atsGuards.engine';
import { computeClientComplianceHealthScore } from '../clientComplianceScore.engine';

describe('16. Phase 3 Frontend Upgrades (LocationPo Headroom & Client PE Compliance Health Score)', () => {
  it('computes PO budget headroom accurately using LocationPo fields (poBudget, poUtilized, poExpiryDate)', () => {
    const cli = {
      ...SEED_CLIENTS[0],
      workLocations: [
        {
          id: 'loc-1',
          label: 'Mumbai HQ',
          state: 'Maharashtra' as const,
          isSezLut: false,
          pos: [
            {
              id: 'po-1',
              poType: 'PO' as const,
              poNumber: 'PO-TEST-2027',
              poExpiryDate: '2027-12-31',
              poBudget: 10_00_000,
              poUtilized: 4_00_000,
            },
          ],
        },
      ],
    };
    const ok = evaluateRequisitionPoHeadroom(cli, 'PO-TEST-2027', 5_00_000, '2027-01-02');
    expect(ok?.remainingBudget).toBe(6_00_000);
    expect(ok?.utilizationPct).toBe(40);
    expect(ok?.isExpired).toBe(false);
    expect(ok?.canReleaseOffer).toBe(true);

    const overBudget = evaluateRequisitionPoHeadroom(cli, 'PO-TEST-2027', 7_50_000, '2027-01-02');
    expect(overBudget?.canReleaseOffer).toBe(false);
    expect(overBudget?.warning).toContain('exceeds remaining PO budget');
  });

  it('computes Principal-Employer Compliance Health Score (0-100) across all 4 statutory buckets', () => {
    const verifiedAsc: Associate = {
      ...SEED_ASSOCIATES[0],
      status: 'Active',
      bankAccountNumber: '50100284719284',
      bankAccountLast4: '9284',
      uanNumber: '101482910384',
    };
    const filedChallan = { id: 'f1', status: 'Filed' } as ComplianceFiling;
    const pendingChallan = { id: 'f2', status: 'Pending' } as ComplianceFiling;

    const fullScore = computeClientComplianceHealthScore({
      isCycleLocked: true,
      cycleFilings: [filedChallan],
      resolvedAssociates: [verifiedAsc],
      clraSites: [],
    });
    expect(fullScore.score).toBe(100);
    expect(fullScore.grade).toBe('Audit Ready');

    const partial = computeClientComplianceHealthScore({
      isCycleLocked: false,
      cycleFilings: [pendingChallan],
      resolvedAssociates: [verifiedAsc],
      clraSites: [],
    });
    expect(partial.score).toBeLessThan(85);
  });
});
