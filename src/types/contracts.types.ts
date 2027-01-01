// ============================================================================
// Apxio HRMS — Frozen Cross-Batch Shared Contracts (Batch 1 Lock)
// Consumed identically by Batch 1, Batch 2, and Batch 3 without breaking edits.
// Zero `any`, strict TypeScript (`verbatimModuleSyntax` + `erasableSyntaxOnly`).
// ============================================================================
import type { IndianState, NavSection, PayrollCycle, PortalMode, UserRole } from './hrms.types';
/** Lifecycle status for versioned Indian labour-law & policy rules */
export type RuleStatusFlag = 'ACTIVE' | 'DRAFT_TOGGLE' | 'ARCHIVED';
/** Override precedence cascade: Statutory -> State/Zone -> Client -> Contract/Employee */
export type OverridePrecedenceTier =
  | 'STATUTORY'
  | 'STATE_ZONE'
  | 'CLIENT'
  | 'CONTRACT_EMPLOYEE';
/** Versioned, effective-dated rule envelope */
export interface EffectiveDatedRuleRecord<TValue = number> {
  id: string;
  key: string;
  label: string;
  tier: OverridePrecedenceTier;
  scopeRef: string; // 'INDIA' | State name | Zone code | clientId | associateId
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo?: string; // optional inclusive YYYY-MM-DD
  status: RuleStatusFlag;
  gazetteRef: string;
  value: TValue;
  updatedBy: string;
  updatedAt: string;
}
/** UI-editable LWF rule per State / City / Zone / Effective Date */
export interface LwfJurisdictionRule {
  id: string;
  state: IndianState;
  cityOrZone: string; // 'ALL' or specific city/zone
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo?: string;
  status: RuleStatusFlag;
  employeeAmountInr: number;
  employerAmountInr: number;
  wageCeilingInr: number | null; // null = no wage slab (e.g. Maharashtra flat ₹25/₹75)
  wageRatePercent?: number; // e.g. Haryana 0.2% of wages capped at employeeAmountInr
  employerMultiplier?: number; // e.g. Haryana 2x actual EE capped at employerAmountInr
  registerMonths: number[]; // e.g. [6, 12] for 30 Jun & 31 Dec
  frequency: 'Half-Yearly' | 'Monthly' | 'Annual' | 'Not Applicable';
  paymentDueRule: string; // e.g. 'Before 15 Jul & 15 Jan'
  returnFormDueRule: string; // e.g. 'Form A-1 by 31 Jul & 31 Jan'
  gazetteRef: string;
}
/** Configurable 2026 OSH&WC & New Labour Code state/central rule toggles */
export interface OshwcNlcFlags {
  fourLabourCodesEffectiveDate: string; // '2025-11-21'
  centralRulesNotifiedDate: string; // '2026-05-08'
  moleFaqReferenceDate: string; // '2026-12-22'
  mhCodeOnWagesRulesDate: string; // '2026-11-05'
  mhOshwcRulesStatus: RuleStatusFlag; // 'DRAFT_TOGGLE' as of Dec 2026
  enableForm6AppointmentLetter: boolean;
  enableForm45AnnualHealthCheck40Plus: boolean;
  safetyCommitteeWorkerThreshold: number; // 150 general
  safetyCommitteeHazardousThreshold: number; // 50 hazardous
  enableWomenNightShiftConsentAndTransport: boolean;
  standingOrderWorkerThreshold: number; // 300 workers
  enableInterstateMigrantTracking: boolean;
  enableContractorUnifiedLicenseTracker: boolean;
  enableFteOneYearProRataGratuity: boolean;
  enforceFiftyPercentWageAddBack: boolean;
  fnfWageClockWorkingDays: number; // 2 working days (Code on Wages Sec 17(2))
  fnfGratuityClockCalendarDays: number; // 30 calendar days
  /** Code on Wages Sec 17(1): monthly wage payment due day of following month (default 7) */
  wagePaymentDueDayOfMonth: number;
  /** OSH&WC working hours & rest guardrails */
  maxWeeklyHours: number;
  maxDailySpreadOverHours: number;
  maxConsecutiveWorkDays: number;
  /** Inter-State Migrant Worker (ISMW) wage ceiling & annual journey allowance */
  ismwWageCeilingInr: number;
  ismwJourneyAllowanceAnnualInr: number;
  /** IR Code 2020 Sec 70 & Sec 83: Retrenchment & Re-Skilling Fund */
  retrenchmentDaysPerYear: number;
  reskillingFundDays: number;
  reskillingFundDepositDays: number;
  /** IR Code 2020 Grievance Redressal Committee (GRC) */
  grcWorkerThreshold: number;
  grcResolutionSlaDays: number;
}
/** F&F Two-Clock Statutory SLA Breakdown */
export interface FnfTwoClockSlaResult {
  exitDateIso: string;
  wageDueDateIso: string; // +2 working days (excluding Sundays)
  gratuityDueDateIso: string; // +30 calendar days
  wageDaysRemaining: number;
  gratuityDaysRemaining: number;
  wageClockStatus: 'ON_TRACK' | 'DUE_SOON' | 'BREACHED' | 'SETTLED';
  gratuityClockStatus: 'NOT_APPLICABLE' | 'ON_TRACK' | 'DUE_SOON' | 'BREACHED' | 'SETTLED';
  fiftyPercentAddBackApplied: boolean;
  addBackAmountInr: number;
}
/** Payroll Anomaly Radar finding prior to cycle lock */
export type AnomalySeverity = 'critical' | 'warning' | 'info';
export type AnomalyCode =
  | 'VARIANCE_GT_25_PCT'
  | 'DUPLICATE_BANK_ACCOUNT'
  | 'NEGATIVE_NET_PAY'
  | 'UNAPPROVED_REG_IN_OPEN_CYCLE'
  | 'RECENT_BANK_EDIT'
  | 'MISSING_KYC_FOR_NEFT'
  | 'BELOW_MIN_WAGE';
export interface AnomalyRadarFinding {
  id: string;
  code: AnomalyCode;
  severity: AnomalySeverity;
  associateId: string;
  empCode: string;
  fullName: string;
  clientName: string;
  message: string;
  fixNav?: NavSection;
  metricValue?: string;
}
export interface PayrollAnomalyReport {
  cycle: PayrollCycle;
  scannedCount: number;
  criticalCount: number;
  warningCount: number;
  findings: AnomalyRadarFinding[];
}
/** Unified Portal Capability Descriptor (Associate ESS vs. Core Team ESS parity) */
export interface UnifiedPortalCapabilityConfig {
  portalType: Extract<PortalMode, 'associate' | 'coreTeam'>;
  displayLabel: string;
  idSeriesPrefix: string;
  approverLabel: string;
  supportsClientHolidays: boolean;
  supportsClientBillableClaims: boolean;
  supportsDigitalIdCard: boolean;
  supportsExitResignation: boolean;
  supportsTaxProofUpload: boolean;
  supportsProfileChangeRequests: boolean;
}
/** DPDP Versioned Rejected KYC Archive Entry (no silent hard-delete) */
export interface RejectedVaultArchiveEntry {
  version: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  rejectedAt: string;
  rejectedBy: string;
  reason: string;
}
/** Optimistic Bulk Mutation Receipt with Undo snapshot */
export interface BulkMutationReceipt<TSnapshot = unknown> {
  id: string;
  actionLabel: string;
  updatedCount: number;
  skippedCount: number;
  skippedReasons: string[];
  occurredAtIso: string;
  undoSnapshot?: TSnapshot;
}
/** Auth Session & RBAC Data-Adapter Seam */
export interface AuthSessionState {
  userId: string;
  role: UserRole;
  portal: PortalMode;
  tenantClientIds: string[];
  isDemoMode: boolean;
  issuedAtIso: string;
}
/** Async Persistence Seam (LocalStorage/IndexedDB today -> REST/PostgreSQL tomorrow) */
export interface IAsyncWorkspaceRepository<TSnapshot = Record<string, unknown>> {
  readonly driver: 'local' | 'indexeddb' | 'rest_api';
  loadAsync(): Promise<Partial<TSnapshot> | null>;
  saveAsync(snapshot: TSnapshot, expectedVersion?: number): Promise<{ ok: boolean; version: number; conflict?: boolean }>;
  clearAsync(): Promise<void>;
}
/** Outbound Webhook Provider Contract */
export interface WebhookProviderContract {
  providerId: string;
  channel: 'email' | 'whatsapp' | 'kyc' | 'bgv' | 'gst_irp';
  endpointUrl: string;
  signatureHeader: string;
  retryPolicy: { maxAttempts: number; backoffMs: number };
}
