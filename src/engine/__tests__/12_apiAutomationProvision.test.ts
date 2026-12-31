import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONNECTORS,
  backendHealthProvider,
  eSignProvider,
  emailProvider,
  getBackendEnvTemplate,
  kycVerificationProvider,
  payoutProvider,
  smsProvider,
  vaultStorageProvider,
  whatsAppProvider,
} from '../../services/integrations.service';

describe('API Automation Provision Pack (10 Connectors)', () => {
  it('registers all 10 shortlisted automation connectors with backend-only env keys', () => {
    expect(DEFAULT_CONNECTORS.length).toBe(10);
    const ids = DEFAULT_CONNECTORS.map((c) => c.id);
    expect(ids).toEqual([
      'conn-backend',
      'conn-r2',
      'conn-email',
      'conn-mailboxes',
      'conn-wa',
      'conn-sms',
      'conn-kyc',
      'conn-uan',
      'conn-esign',
      'conn-payout',
    ]);
    const envTpl = getBackendEnvTemplate();
    expect(envTpl).toContain('R2_BUCKET_NAME');
    expect(envTpl).toContain('DLT_ENTITY_ID');
    expect(envTpl).toContain('ESIGN_API_KEY');
    expect(envTpl).toContain('PAYOUT_KEY_ID');
  });

  it('degrades gracefully with INTEGRATION_NOT_CONFIGURED when VITE_API_BASE_URL is unset', async () => {
    const checks = await Promise.all([
      backendHealthProvider.ping(),
      vaultStorageProvider.getPresignedUploadUrl({
        entityId: 'asc-1',
        docKey: 'panCard',
        fileName: 'pan.pdf',
        contentType: 'application/pdf',
        sizeBytes: 12000,
      }),
      emailProvider.send({ to: 'a@b.com', subject: 'Test', bodyText: 'Hi' }),
      whatsAppProvider.send({ phoneE164: '+919999999999', templateName: 'payslip', variables: ['Oct'] }),
      smsProvider.send({ phoneE164: '+919999999999', dltTemplateId: 'DLT1', message: 'OTP 1234' }),
      kycVerificationProvider.verify({ kind: 'UAN_HISTORY', identifier: '101482910384' }),
      eSignProvider.initiate({
        memberId: 'asc-1',
        signerName: 'Aarav',
        documentTitle: 'Offer Letter',
        documentHash: 'SHA256-TEST',
        mode: 'aadhaar_esign',
      }),
      payoutProvider.disburseBatch({ cycle: 'Oct 2026', batchRef: 'B1', dryRun: true, items: [] }),
    ]);

    checks.forEach((res) => {
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe('INTEGRATION_NOT_CONFIGURED');
      }
    });
  });
});
