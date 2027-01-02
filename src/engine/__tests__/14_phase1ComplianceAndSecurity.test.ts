import { describe, expect, it } from 'vitest';
import {
  DPDP_LANGUAGE_OPTIONS,
  DPDP_LOCALIZED_NOTICES,
  computeBreachSlaStatus,
  computeGrievanceSlaDueIso,
} from '../../services/dpdpConsent.store';
import {
  BANK_COOLDOWN_HOURS,
  computeAccountNameMatchScore,
  evaluateBankChangeCooldown,
} from '../../services/bankChangeGuard.service';

describe('14. Phase 1 Compliance & Security (DPDP 2027, 72h Breach SLA, Bank Cooldown & Penny-Drop)', () => {
  it('provides English + 7 Eighth Schedule Indian language DPDP notices', () => {
    expect(DPDP_LANGUAGE_OPTIONS).toHaveLength(8);
    DPDP_LANGUAGE_OPTIONS.forEach((opt) => {
      const notice = DPDP_LOCALIZED_NOTICES[opt.code];
      expect(notice.heading.length).toBeGreaterThan(5);
      expect(notice.summary.length).toBeGreaterThan(20);
    });
  });

  it('computes 72-hour DPB breach intimation deadline & 90-day Rule 14(3) grievance SLA', () => {
    const disc = '2027-01-01T10:00:00.000Z';
    const onTime = computeBreachSlaStatus(disc, '2027-01-02T10:00:00.000Z');
    expect(onTime.isBreached).toBe(false);
    expect(onTime.remainingHours).toBe(48);

    const overdue = computeBreachSlaStatus(disc, '2027-01-05T10:00:00.000Z');
    expect(overdue.isBreached).toBe(true);
    expect(overdue.remainingHours).toBe(-24);

    const due90 = computeGrievanceSlaDueIso('2027-01-01T00:00:00.000Z');
    expect(due90).toBe('2027-04-01');
  });

  it('enforces 72-hour bank-account change cooling-off lock & Penny-Drop name matching', () => {
    const reqIso = '2027-01-01T08:00:00.000Z';
    const locked = evaluateBankChangeCooldown(reqIso, '2027-01-02T08:00:00.000Z');
    expect(locked.inCooldown).toBe(true);
    expect(locked.blockedForPayroll).toBe(true);
    expect(locked.remainingHours).toBe(BANK_COOLDOWN_HOURS - 24);

    const unlocked = evaluateBankChangeCooldown(reqIso, '2027-01-04T09:00:00.000Z');
    expect(unlocked.inCooldown).toBe(false);
    expect(unlocked.blockedForPayroll).toBe(false);

    const exact = computeAccountNameMatchScore('Rahul Sharma', 'MR RAHUL SHARMA');
    expect(exact.status).toBe('Verified');
    expect(exact.score).toBe(100);

    const mismatch = computeAccountNameMatchScore('Rahul Sharma', 'VIKRAM PATEL');
    expect(mismatch.status).toBe('Name Mismatch');
    expect(mismatch.score).toBe(0);
  });
});
