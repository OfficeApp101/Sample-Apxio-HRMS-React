// ============================================================================
// Apxio HRMS — Backend-Proxy API Automation Provision Layer
// Zero secrets in frontend: every provider proxies via VITE_API_BASE_URL
// Degrades gracefully to local CSV/Clickwrap/IndexedDB when offline/unconfigured
// ============================================================================
import type { ApiResult } from '../types/api.types';
import { storageRepo } from './storageRepository';
export const API_HUB_STORAGE_KEY = 'apxio_api_connectors_v1';
export type ConnectorCategory =
  | 'Backend & DB'
  | 'Vault Storage'
  | 'Email'
  | 'Mailboxes'
  | 'Messaging'
  | 'SMS & DLT'
  | 'KYC & Bank'
  | 'BGV / EPFO'
  | 'Aadhaar eSign'
  | 'Payouts';
export type ConnectorMode = 'Sandbox' | 'Live';
export interface ConnectorConfig {
  id: string;
  name: string;
  provider: string;
  category: ConnectorCategory;
  endpointOrAccount: string;
  envKey: string;
  webhookPath: string;
  mode: ConnectorMode;
  enabled: boolean;
  lastTestedAt: string;
  lastStatus: 'Ready' | 'Simulated OK' | 'Live OK' | 'Failed (Flagged)';
  /** Provider-specific public configuration fields (zero secrets stored in browser) */
  extraFields?: Record<string, string>;
  /** Event-to-template mapping (e.g. DLT Template ID / WhatsApp Template Name) */
  templateMap?: Record<string, string>;
  /** Daily outbound spend / request rate cap */
  dailyRateCap?: number;
  /** Whether encrypted backend vault secret has been confirmed configured */
  secretConfiguredInVault?: boolean;
  /** Recent test ping history entries */
  pingLog?: Array<{ at: string; ok: boolean; detail: string }>;
}
export const DEFAULT_CONNECTORS: ConnectorConfig[] = [
  {
    id: 'conn-backend',
    name: 'Backend API + Postgres + Cron',
    provider: 'Render / Railway / Supabase (Node.js / Hono)',
    category: 'Backend & DB',
    endpointOrAccount: 'https://api.apxio.in/v1',
    envKey: 'DATABASE_URL + CRON_SECRET',
    webhookPath: '/api/health',
    mode: 'Sandbox',
    enabled: false,
    lastTestedAt: 'Not tested',
    lastStatus: 'Ready',
  },
  {
    id: 'conn-r2',
    name: 'Document Vault Storage (KYC & PDFs)',
    provider: 'Cloudflare R2 (Zero Egress • 10 GB Free)',
    category: 'Vault Storage',
    endpointOrAccount: 'apxio-vault-prod (Signed URLs)',
    envKey: 'R2_ACCESS_KEY_ID + R2_SECRET_ACCESS_KEY',
    webhookPath: '/api/storage/presign',
    mode: 'Sandbox',
    enabled: false,
    lastTestedAt: 'Not tested',
    lastStatus: 'Ready',
  },
  {
    id: 'conn-email',
    name: 'Transactional Email API',
    provider: 'ZeptoMail (Zoho CPaaS) / Resend',
    category: 'Email',
    endpointOrAccount: 'hr@apxio.in (SPF/DKIM Ready)',
    envKey: 'EMAIL_API_KEY',
    webhookPath: '/api/webhooks/email',
    mode: 'Sandbox',
    enabled: true,
    lastTestedAt: 'Not tested',
    lastStatus: 'Ready',
  },
  {
    id: 'conn-mailboxes',
    name: 'Internal HR & Finance Mailboxes',
    provider: 'Zoho Mail / Google Workspace / Microsoft 365',
    category: 'Mailboxes',
    endpointOrAccount: 'hr@apxio.in • payroll@apxio.in • billing@apxio.in',
    envKey: 'REPLY_TO_HR_EMAIL (HQ Offices Panel)',
    webhookPath: 'External IMAP/SMTP (No App Webhook)',
    mode: 'Live',
    enabled: true,
    lastTestedAt: 'Configured',
    lastStatus: 'Ready',
  },
  {
    id: 'conn-wa',
    name: 'WhatsApp Business API',
    provider: 'Direct Meta Cloud API / Gupshup',
    category: 'Messaging',
    endpointOrAccount: 'Payslips, KYC Nudges, Reg Alerts & OTPs',
    envKey: 'WHATSAPP_ACCESS_TOKEN + PHONE_NUMBER_ID',
    webhookPath: '/api/webhooks/whatsapp',
    mode: 'Sandbox',
    enabled: false,
    lastTestedAt: 'Not tested',
    lastStatus: 'Ready',
  },
  {
    id: 'conn-sms',
    name: 'SMS API + Operator DLT',
    provider: 'MSG91 / Zoho CPaaS SMS + Airtel DLT',
    category: 'SMS & DLT',
    endpointOrAccount: 'DLT Entity ID + Sender APXIOH',
    envKey: 'SMS_API_KEY + DLT_ENTITY_ID',
    webhookPath: '/api/webhooks/sms',
    mode: 'Sandbox',
    enabled: false,
    lastTestedAt: 'Not tested',
    lastStatus: 'Ready',
  },
  {
    id: 'conn-kyc',
    name: 'Onboarding KYC + Bank Penny Drop',
    provider: 'Cashfree / Setu / Surepass',
    category: 'KYC & Bank',
    endpointOrAccount: 'PAN • Bank Penny Drop • DigiLocker OKYC • GSTIN',
    envKey: 'KYC_PROVIDER_API_KEY',
    webhookPath: '/api/webhooks/kyc',
    mode: 'Sandbox',
    enabled: true,
    lastTestedAt: 'Not tested',
    lastStatus: 'Ready',
  },
  {
    id: 'conn-uan',
    name: 'UAN / EPFO Employment History API',
    provider: 'Surepass / Cashfree / DocuExprt (Client-Optional BGV)',
    category: 'BGV / EPFO',
    endpointOrAccount: 'Moonlighting & Dual-Employment Check',
    envKey: 'EPFO_HISTORY_API_KEY',
    webhookPath: '/api/webhooks/uan-bgv',
    mode: 'Sandbox',
    enabled: false,
    lastTestedAt: 'Not tested',
    lastStatus: 'Ready',
  },
  {
    id: 'conn-esign',
    name: 'Aadhaar eSign API (Letters & F&F)',
    provider: 'SignCare / SignYu / Leegality / Zoho Sign',
    category: 'Aadhaar eSign',
    endpointOrAccount: 'Offer, Appointment, Extension & F&F eSign',
    envKey: 'ESIGN_API_KEY + ESIGN_WEBHOOK_SECRET',
    webhookPath: '/api/webhooks/esign',
    mode: 'Sandbox',
    enabled: false,
    lastTestedAt: 'Not tested',
    lastStatus: 'Ready',
  },
  {
    id: 'conn-payout',
    name: 'Salary & Reimb. Payout API',
    provider: 'RazorpayX Payouts / Cashfree Payouts',
    category: 'Payouts',
    endpointOrAccount: 'Automated NEFT / IMPS / UPI Disbursal + UTR Sync',
    envKey: 'PAYOUT_KEY_ID + PAYOUT_KEY_SECRET',
    webhookPath: '/api/webhooks/payouts',
    mode: 'Sandbox',
    enabled: false,
    lastTestedAt: 'Not tested',
    lastStatus: 'Ready',
  },
];
export const loadConnectorConfigs = (): ConnectorConfig[] => {
  const saved = storageRepo.getJson<Partial<ConnectorConfig>[]>(API_HUB_STORAGE_KEY, []);
  if (!Array.isArray(saved) || saved.length === 0) return DEFAULT_CONNECTORS;
  const savedById = new Map(saved.filter((c) => c && c.id).map((c) => [c.id as string, c]));
  return DEFAULT_CONNECTORS.map((def) => {
    const prev = savedById.get(def.id);
    if (!prev) return def;
    return {
      ...def,
      endpointOrAccount: typeof prev.endpointOrAccount === 'string' ? prev.endpointOrAccount : def.endpointOrAccount,
      enabled: typeof prev.enabled === 'boolean' ? prev.enabled : def.enabled,
      mode: prev.mode === 'Live' ? 'Live' : 'Sandbox',
      lastTestedAt: typeof prev.lastTestedAt === 'string' ? prev.lastTestedAt : def.lastTestedAt,
      lastStatus: prev.lastStatus ?? def.lastStatus,
      extraFields:
        prev.extraFields && typeof prev.extraFields === 'object'
          ? { ...(def.extraFields ?? {}), ...prev.extraFields }
          : def.extraFields,
      templateMap:
        prev.templateMap && typeof prev.templateMap === 'object'
          ? { ...(def.templateMap ?? {}), ...prev.templateMap }
          : def.templateMap,
      dailyRateCap:
        typeof prev.dailyRateCap === 'number' && Number.isFinite(prev.dailyRateCap)
          ? prev.dailyRateCap
          : def.dailyRateCap,
      secretConfiguredInVault:
        typeof prev.secretConfiguredInVault === 'boolean'
          ? prev.secretConfiguredInVault
          : def.secretConfiguredInVault,
      pingLog: Array.isArray(prev.pingLog) ? prev.pingLog.slice(0, 10) : def.pingLog,
    };
  });
};
export const isConnectorEnabled = (connectorId: string): boolean => {
  const found = loadConnectorConfigs().find((c) => c.id === connectorId);
  return Boolean(found?.enabled);
};
export const getBackendEnvTemplate = (): string =>
  [
    '# ==========================================================================',
    '# Apxio HRMS — Backend Integration Environment Template (.env.example)',
    '# Keep ALL keys strictly on your Node.js / Hono backend (NEVER in Vite)',
    '# ==========================================================================',
    'DATABASE_URL=postgres://user:pass@host:5432/apxio_hrms',
    'CRON_SECRET=replace_with_32_char_secret',
    '',
    '# Cloudflare R2 Document Vault Storage',
    'R2_ACCOUNT_ID=',
    'R2_BUCKET_NAME=apxio-vault-prod',
    'R2_ACCESS_KEY_ID=',
    'R2_SECRET_ACCESS_KEY=',
    '',
    '# Transactional Email (ZeptoMail or Resend)',
    'EMAIL_PROVIDER=zeptomail',
    'EMAIL_API_KEY=',
    'EMAIL_FROM_ADDRESS=hr@apxio.in',
    '',
    '# WhatsApp Business API (Meta Cloud API or Gupshup)',
    'WHATSAPP_PROVIDER=meta_cloud',
    'WHATSAPP_ACCESS_TOKEN=',
    'WHATSAPP_PHONE_NUMBER_ID=',
    '',
    '# SMS + Operator DLT (MSG91 or Zoho CPaaS)',
    'SMS_PROVIDER=msg91',
    'SMS_API_KEY=',
    'DLT_ENTITY_ID=',
    'SMS_SENDER_ID=APXIOH',
    '',
    '# Onboarding KYC, Bank Penny Drop & Optional UAN/EPFO History',
    'KYC_PROVIDER=cashfree',
    'KYC_PROVIDER_API_KEY=',
    'EPFO_HISTORY_API_KEY=',
    '',
    '# Aadhaar eSign (SignCare / SignYu / Leegality / Zoho Sign)',
    'ESIGN_PROVIDER=signcare',
    'ESIGN_API_KEY=',
    'ESIGN_WEBHOOK_SECRET=',
    '',
    '# Optional Automated Payouts (RazorpayX / Cashfree Payouts)',
    'PAYOUT_PROVIDER=razorpayx',
    'PAYOUT_KEY_ID=',
    'PAYOUT_KEY_SECRET=',
    'PAYOUT_WEBHOOK_SECRET=',
  ].join('\n');
// ============================================================================
// TYPED REQUEST / RESPONSE CONTRACTS
// ============================================================================
export interface EmailMessageRequest {
  to: string;
  subject: string;
  bodyText: string;
  bodyHtml?: string;
  attachmentName?: string;
}
export interface WhatsAppMessageRequest {
  phoneE164: string;
  templateName: string;
  variables: string[];
}
export interface SmsMessageRequest {
  phoneE164: string;
  dltTemplateId: string;
  message: string;
}
export interface KycVerificationRequest {
  kind: 'PAN' | 'GSTIN' | 'BANK_PENNY_DROP' | 'AADHAAR_OKYC' | 'UAN' | 'UAN_HISTORY';
  identifier: string;
  secondaryIdentifier?: string;
}
export interface KycVerificationResponse {
  verified: boolean;
  registeredName?: string;
  providerRef?: string;
  employmentCount?: number;
  overlapDetected?: boolean;
}
export interface PresignedUrlRequest {
  entityId: string;
  docKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}
export interface PresignedUrlResponse {
  uploadUrl: string;
  objectKey: string;
  expiresInSeconds: number;
}
export interface AadhaarESignRequest {
  memberId: string;
  signerName: string;
  signerEmail?: string;
  signerMobile?: string;
  documentTitle: string;
  documentHash: string;
  mode: 'aadhaar_esign' | 'standard_esign';
}
export interface AadhaarESignResponse {
  requestId: string;
  signingUrl: string;
  status: 'INITIATED' | 'SIGNED' | 'EXPIRED' | 'REJECTED';
}
export interface PayoutBatchItem {
  empCode: string;
  beneficiaryName: string;
  accountNumber: string;
  ifsc: string;
  amountInr: number;
  mode: 'NEFT' | 'IMPS' | 'RTGS' | 'UPI';
  narration: string;
}
export interface PayoutBatchRequest {
  cycle: string;
  batchRef: string;
  dryRun?: boolean;
  items: PayoutBatchItem[];
}
export interface PayoutBatchResponse {
  batchId: string;
  acceptedCount: number;
  totalAmountInr: number;
  status: 'DRY_RUN_OK' | 'QUEUED' | 'PROCESSING' | 'COMPLETED';
}
export interface BackendHealthResponse {
  status: 'ok' | 'degraded';
  database: 'connected' | 'disconnected';
  serverTimeIso: string;
}
export interface DeliveryReceipt {
  messageId: string;
  acceptedAtIso: string;
}
export interface IEmailProvider {
  send(req: EmailMessageRequest): Promise<ApiResult<DeliveryReceipt>>;
}
export interface IWhatsAppProvider {
  send(req: WhatsAppMessageRequest): Promise<ApiResult<DeliveryReceipt>>;
}
export interface ISmsProvider {
  send(req: SmsMessageRequest): Promise<ApiResult<DeliveryReceipt>>;
}
export interface IKycVerificationProvider {
  verify(req: KycVerificationRequest): Promise<ApiResult<KycVerificationResponse>>;
}
export interface IVaultStorageProvider {
  getPresignedUploadUrl(req: PresignedUrlRequest): Promise<ApiResult<PresignedUrlResponse>>;
  getPresignedDownloadUrl(objectKey: string): Promise<ApiResult<{ downloadUrl: string; expiresInSeconds: number }>>;
}
export interface IESignProvider {
  initiate(req: AadhaarESignRequest): Promise<ApiResult<AadhaarESignResponse>>;
  getStatus(requestId: string): Promise<ApiResult<AadhaarESignResponse>>;
}
export interface IPayoutProvider {
  disburseBatch(req: PayoutBatchRequest): Promise<ApiResult<PayoutBatchResponse>>;
  getBatchStatus(batchId: string): Promise<ApiResult<PayoutBatchResponse>>;
}
export interface IBackendHealthProvider {
  ping(): Promise<ApiResult<BackendHealthResponse>>;
}
const readEnv = (key: string): string => {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return (env?.[key] ?? '').trim();
};
export const getIntegrationBaseUrl = (): string => readEnv('VITE_API_BASE_URL');
const requestIntegration = async <TRes>(
  method: 'GET' | 'POST',
  path: string,
  payload?: unknown
): Promise<ApiResult<TRes>> => {
  const baseUrl = getIntegrationBaseUrl();
  if (!baseUrl) {
    return {
      ok: false,
      error: {
        code: 'INTEGRATION_NOT_CONFIGURED',
        message: 'Configure VITE_API_BASE_URL to enable external gateway delivery.',
      },
    };
  }
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}${path}`, {
      method,
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'POST' ? JSON.stringify(payload ?? {}) : undefined,
    });
    if (!res.ok) {
      return {
        ok: false,
        error: {
          code: 'GATEWAY_HTTP_ERROR',
          status: res.status,
          message: `Gateway responded with HTTP ${res.status}.`,
        },
      };
    }
    const data = (await res.json()) as TRes;
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      error: {
        code: 'GATEWAY_NETWORK_ERROR',
        message: err instanceof Error ? err.message : 'Network error calling integration gateway.',
      },
    };
  }
};
export const backendHealthProvider: IBackendHealthProvider = {
  ping: () => requestIntegration<BackendHealthResponse>('GET', '/health'),
};
export const vaultStorageProvider: IVaultStorageProvider = {
  getPresignedUploadUrl: (req) =>
    requestIntegration<PresignedUrlResponse>('POST', '/integrations/storage/presign-upload', req),
  getPresignedDownloadUrl: (objectKey) =>
    requestIntegration<{ downloadUrl: string; expiresInSeconds: number }>(
      'POST',
      '/integrations/storage/presign-download',
      { objectKey }
    ),
};
export const emailProvider: IEmailProvider = {
  send: (req) => requestIntegration<DeliveryReceipt>('POST', '/integrations/email/send', req),
};
export const whatsAppProvider: IWhatsAppProvider = {
  send: (req) => requestIntegration<DeliveryReceipt>('POST', '/integrations/whatsapp/send', req),
};
export const smsProvider: ISmsProvider = {
  send: (req) => requestIntegration<DeliveryReceipt>('POST', '/integrations/sms/send', req),
};
export const kycVerificationProvider: IKycVerificationProvider = {
  verify: (req) => requestIntegration<KycVerificationResponse>('POST', '/integrations/kyc/verify', req),
};
export const eSignProvider: IESignProvider = {
  initiate: (req) => requestIntegration<AadhaarESignResponse>('POST', '/integrations/esign/initiate', req),
  getStatus: (requestId) =>
    requestIntegration<AadhaarESignResponse>('GET', `/integrations/esign/status/${encodeURIComponent(requestId)}`),
};
export const payoutProvider: IPayoutProvider = {
  disburseBatch: (req) => requestIntegration<PayoutBatchResponse>('POST', '/integrations/payouts/disburse', req),
  getBatchStatus: (batchId) =>
    requestIntegration<PayoutBatchResponse>('GET', `/integrations/payouts/status/${encodeURIComponent(batchId)}`),
};
