import type { LwwPolicyConfig } from '../engine/lwwTypes';
// ============================================================================
// ApexWork — Strict TypeScript Domain Contracts (Zero `any`)
// Dependency Level: 0 (Imports nothing; imported across all layers)
// ============================================================================
export type IndianState =
  | 'Andaman & Nicobar Islands'
  | 'Andhra Pradesh'
  | 'Arunachal Pradesh'
  | 'Assam'
  | 'Bihar'
  | 'Chandigarh'
  | 'Chhattisgarh'
  | 'Dadra & Nagar Haveli and Daman & Diu'
  | 'Delhi'
  | 'Goa'
  | 'Gujarat'
  | 'Haryana'
  | 'Himachal Pradesh'
  | 'Jammu & Kashmir'
  | 'Jharkhand'
  | 'Karnataka'
  | 'Kerala'
  | 'Ladakh'
  | 'Lakshadweep'
  | 'Madhya Pradesh'
  | 'Maharashtra'
  | 'Manipur'
  | 'Meghalaya'
  | 'Mizoram'
  | 'Nagaland'
  | 'Odisha'
  | 'Puducherry'
  | 'Punjab'
  | 'Rajasthan'
  | 'Sikkim'
  | 'Tamil Nadu'
  | 'Telangana'
  | 'Tripura'
  | 'Uttar Pradesh'
  | 'Uttarakhand'
  | 'West Bengal';
export type NavSection =
  | 'command'
  | 'mis'
  | 'clients'
  | 'associates'
  | 'payroll'
  | 'all_attendance'
  | 'reimbursements'
  | 'fnf'
  | 'bank_recon'
  | 'compliance'
  | 'billing'
  | 'ats'
  | 'audit'
  | 'users'
  | 'coreTeam'
  | 'advisors'
  | 'support'
  | 'integrations';
export type PortalMode = 'agency' | 'client' | 'associate' | 'coreTeam' | 'advisor';
export type StaffingCategory =
  | 'IT Contract'
  | 'General Staffing'
  | 'BFSI Sales'
  | 'Industrial & Supply Chain'
  | 'NAPS Apprentice';
export type EngagementType = 'Sourcing' | 'Transfer';
/** Isolates External Staffing Associates, Internal Core Staff, and Independent Consultants (incl. 60+) */
export type EmploymentClass = 'External Associate' | 'Internal Staff' | 'Consultant';
export type TransferSource = 'Client-Referred' | 'Vendor Takeover';
export type ServiceFeeType =
  | '% Markup on CTC'
  | 'Fixed Fee / Associate'
  | 'Rate Card'
  | '% on Gross';
export type AtsStage =
  | 'Screening'
  | 'Client Interview'
  | 'Offer Released'
  | 'Joined'
  | 'Dropped';
export type Gender = 'Male' | 'Female' | 'Other';
export type SkillLevel = 'Unskilled' | 'Semi-Skilled' | 'Skilled' | 'Highly Skilled';
export type PayrollCycle = string;
export type PayrollCycleStatus = 'Draft' | 'Verified' | 'Locked';
export type LetterTemplateKey =
  | 'offer'
  | 'appointment'
  | 'extension'
  | 'appraisal'
  | 'transfer'
  | 'warning'
  | 'showCause'
  | 'secondShowCause'
  | 'termination'
  | 'terminationForCause'
  | 'relieving'
  | 'verificationNoc';
/** Built-in 12 letter keys OR reusable custom consent letters (`custom:<id>`) */
export type AnyLetterKey = LetterTemplateKey | `custom:${string}`;
export type JoiningKitDocKey = 'form2' | 'form11' | 'formF' | 'esicForm1' | 'ndaBgv';
export type InvoiceCategory = 'Payroll' | 'Reimbursement' | 'F&F' | 'Advisor';
export interface IdSequences {
  /** Monthly sequential counters keyed by YYMM (e.g., '2612': 3 -> APP-2612-3) */
  appSeqByMonth: Record<string, number>;
  /** Uncapped monotonic counter for Day-1 Associate IDs (1000000 -> first minted is 1000001) */
  lastAssociateSeq: number;
  /** Per-FY monotonic invoice sequence keyed by FY short code (e.g., '26-27::PAY': 1205) */
  invoiceSeqByFy?: Record<string, number>;
  /** Per-FY monotonic CN/DN sequence keyed by FY+type (e.g., '26-27::CN': 16) */
  noteSeqByFy?: Record<string, number>;
  /** Monotonic Support/Internal Flag counter (e.g., 101 -> FLG-101) */
  flagSeq?: number;
  /** Monthly monotonic Requisition counter keyed by YYMM (e.g., '2612': 1 -> REQ-2612-1) */
  reqSeqByMonth?: Record<string, number>;
  /** Monotonic counter for Core Team employee codes (100 -> first minted is APX101; never reused on delete) */
  lastCoreTeamSeq?: number;
  /** Monotonic counter for Advisor codes (100 -> first minted is ADV101; never reused on delete) */
  lastAdvisorSeq?: number;
}
// ============================================================================
// Statutory Configuration Types
// ============================================================================
export type MinWagesTable = Record<IndianState, Record<SkillLevel, number>>;
export interface MinWagesDraft {
  table: MinWagesTable;
  effectiveDate: string;
  gazetteRef: string;
  sourceNote: string;
}
export interface MinWagesConfig {
  table: MinWagesTable;
  effectiveDate: string;
  gazetteRef: string;
  lastUpdatedBy: string;
  pendingDraft?: MinWagesDraft | null;
}
export interface LwfRule {
  ee: number;
  er: number;
  months: number[];
  freq: 'Monthly' | 'Half-Yearly' | 'Annual' | 'Not Applicable';
  dueLabel: string;
  /** Optional wage-linked percentage (e.g., Haryana 0.2% of monthly wages capped at `ee` / `er`) */
  wageRatePercent?: number;
  /** Optional employer share multiplier on actual EE share (e.g., Haryana 2x actual EE capped at `er`) */
  employerMultiplier?: number;
}
export interface CycleMeta {
  monthIndex: number;
  year?: number;
  monthShort: string;
  firstDayIso: string;
  lastDayIso: string;
  daysInMonth: number;
}
export interface AgencyProfile {
  legalName: string;
  tradeName: string;
  cin: string;
  gstin: string;
  pan: string;
  /** Employer Tax Deduction Account Number (mandatory on Form 16 & TRACES 24Q) */
  tanNumber?: string;
  state: IndianState;
  stateCode: string;
  address1: string;
  city: string;
  pincode: string;
  epfEstCode: string;
  esicCode: string;
  signatoryName: string;
  signatoryTitle: string;
  hrEmail: string;
  /** Optional GST Letter of Undertaking (LUT) ARN for Zero-Rated SEZ Billing */
  lutNumber?: string;
  /** Full Registered Office Address (propagated to all letterheads/invoices) */
  registeredOfficeAddress?: string;
  /** State Professional Tax (PT / PTRC) Registration Number */
  ptRegNumber?: string;
  /** Labour Welfare Fund (LWF) Registration Number */
  lwfNumber?: string;
  /** Workers Welfare Fund (WWF) Registration Number (e.g. Kerala) */
  wwfNumber?: string;
  /** Corporate Remittance Bank Name & Branch */
  bankName?: string;
  /** Corporate Remittance Bank Account Number */
  bankAccountNumber?: string;
  /** Corporate Remittance Bank IFSC Code */
  bankIfsc?: string;
}
export interface AgencyOffice extends AgencyProfile {
  id: string;
  officeLabel: string;
  isDefault: boolean;
}
// ============================================================================
// Audit & Cycle Governance Types
// ============================================================================
export interface AuditLogEntry {
  id: string;
  timestamp: string;
  /** Phase F2: Immutable user UUID for backend foreign-key & handover integrity */
  actorUserId?: string;
  /** Phase F3: Original Super Admin UUID when acting via audited View-As impersonation */
  impersonatedByUserId?: string;
  actor: string;
  action: string;
  cycle: PayrollCycle;
}
export interface CycleAssociateOverride {
  payableDays?: number;
  overtimeHours?: number;
  arrearsAmount?: number;
  arrearsReason?: string;
  /** Phase F1: Explicit historical statutory differentials from month-by-month Arrears Recalculator */
  arrearsEpfEeDiff?: number;
  arrearsEpfErDiff?: number;
  arrearsEsicEeDiff?: number;
  arrearsEsicErDiff?: number;
  arrearsPtDiff?: number;
  timesheetStatus?: 'Approved' | 'Pending Client' | 'Flagged';
  salaryHold?: boolean;
  salaryHoldReason?: string;
    /** Client Billable Days (defaults to payableDays when unset — supports T&M / leave-absorbed contracts) */
  billableDays?: number;
  /** Monthly Variable Pay / Sales Incentive / Attendance Bonus / Shift Pay */
  variableIncentive?: number;
  variableIncentiveLabel?: string;
  /** Ad-hoc non-statutory recovery (Uniform / Damage / Penalty) */
  adhocRecovery?: number;
  adhocRecoveryReason?: string;
  /** Marks associate for Supplementary / Off-Cycle Batch 2 payout after primary client lock */
  supplementaryBatch?: boolean;
}
export type CycleOverridesMap = Record<PayrollCycle, Record<string, CycleAssociateOverride>>;
// ============================================================================
// Client 360° Types (Dual Sourcing / Transfer Rate Card + Location PO Burn)
// ============================================================================
export interface LocationPo {
  id: string;
  poType: 'PO' | 'SOW';
  poNumber: string;
  poExpiryDate: string;
  poBudget: number;
  poUtilized: number;
}
export interface WorkLocation {
  id: string;
  label: string;
  address: string;
  city: string;
  state: IndianState;
  pincode: string;
  /** True for SEZ Unit / Developer sites eligible for 0% IGST under LUT (NIC SupTyp: SEZWOP) */
  isSezLut?: boolean;
  /** Optional site-level Bill-To GSTIN when client uses Site-Wise Billing (defaults to Client HQ GSTIN) */
  billingGstin?: string;
  /** Optional site-level Bill-To State when client uses Site-Wise Billing (defaults to Site State) */
  billingState?: IndianState;
  pos: LocationPo[];
}
export interface ClientInsurance {
  gmcEnabled: boolean;
  gmcSumInsured: string;
  gmcCoverageType?: 'Self Only' | 'Family Floater';
  gmcSumInsuredAmount?: string;
  gmcPremium: number;
  gpaEnabled: boolean;
  gpaPremium: number;
  wcEnabled: boolean;
  wcPremium: number;
  gtlEnabled: boolean;
  gtlPremium: number;
}
export interface ClientLeavePolicy {
  mode: 'State S&E Act' | 'Custom Client Policy';
  casualLeaves: number;
  sickLeaves: number;
  earnedLeaves: number;
  /** Paternity Leave quota in days (default 15) */
  paternityLeaves?: number;
  /** Statutory Maternity Leave in weeks (default 26 weeks = 182 days) */
  maternityWeeks?: number;
  /** Max Earned Leave (EL) carry-forward days to next year (default 30) */
  maxCarryForwardEl?: number;
  /** Max EL days eligible for encashment at year-end / F&F exit (default 30) */
  maxEncashmentDays?: number;
  /** Max Casual Leaves allowed per calendar month (0 = no monthly cap, e.g. 2) */
  maxClPerMonth?: number;
  /** Max consecutive Casual Leave days per application (0 = no cap, e.g. 3) */
  maxConsecutiveCl?: number;
  /** Minimum advance notice days required for Earned Leave (0 = no cap) */
  minNoticeDaysEl?: number;
  /** Require medical certificate note when Sick Leave exceeds N days (0 = off) */
  slMedicalCertAfterDays?: number;
  /** If true, intervening Weekly Offs / Holidays inside a leave span are flagged as sandwich days */
  sandwichRuleEnabled?: boolean;
  /** Encashment payout schedule configured at Client Onboarding */
  encashmentMode?: 'EXIT_ONLY' | 'JANUARY_PAYROLL';
  /** Per-client/site configurable Leave With Wages (LWW) policy */
  lwwPolicy?: LwwPolicyConfig;
  /** Labour Code Sec. 2(y) Special Allowance bucket policy flag */
  codeWageTreatSpecialAs?: 'WAGES' | 'EXCLUDED_A_TO_I';
  /** Include Gratuity / Retrenchment / Ex-Gratia (j)-(k) inside 50% cap denominator */
  codeWageIncludeJKInCap?: boolean;
}
export interface ClientAccount {
  id: string;
  /** Auto-allotted client code (e.g. CLI1, CLI2) — resets cleanly when deleted */
  clientCode?: string;
  name: string;
  industry: string;
  gstin: string;
  panNumber: string;
  state: IndianState;
    /** Date client was onboarded / MSA effective date (YYYY-MM-DD) */
  onboardingDate?: string;
  /** Attendance cut-off cycle start day (1 = 1st–End of Month, 16 = 16th–15th, 21 = 21st–20th, 26 = 26th–25th, or custom 1–28) */
  attendanceCycleStartDay?: number;
  /** Toggle Daily Attendance Grid & ESS punching ON/OFF (default false — Bulk Upload / Monthly Summary mode; strictly controlled by Super Admin) */
  dailyAttendanceEnabled?: boolean;
  /** Kerala dual welfare fund selector: LWF Act 1975 (₹45 half-yearly) vs Shops & Commercial Est. WWF Peedika (₹50 monthly) vs Both */
  keralaWelfareFundMode?: 'lwf_only' | 'wwf_shops_only' | 'both';
  /** Optional mapped Apxio billing office/branch ID (defaults to primary HQ office) */
  billingOfficeId?: string;
  /** Centralized HQ (all sites billed to HQ GSTIN/State) vs. Site-Wise Billing (billed to deployment site GSTIN/State) */
  billingModel?: 'Centralized HQ' | 'Site-Wise Billing';
  paymentTermsDays: number;
  tdsSection: '194C' | '194J';
  tdsRate: number;
  replacementGuaranteeDays: number;
  serviceFeeType: ServiceFeeType;
  /** Sourcing service fee (% markup or fixed per associate) */
  markupPercent: number;
  serviceFeeFixed: number;
  /** Transfer / Payrolling service fee (% markup or fixed per associate) */
  transferMarkupPercent: number;
  transferServiceFeeFixed: number;
  onboardingFee: number;
    /** Optional one-time Transfer / Vendor Takeover setup fee (default ₹0) */
  transferSetupFee?: number;
  /** Optional Service Fee % applied on Client-Billable Reimbursements (default 0%) */
  reimbursementServiceFeePercent?: number;
  contactName: string;
  contactEmail: string;
  workLocations: WorkLocation[];
  insurance: ClientInsurance;
  leavePolicy: ClientLeavePolicy;
    /** Optional client-specific reimbursement caps overriding global POLICY_CAPS */
  customPolicyCaps?: Partial<Record<ReimbursementClaim['category'], number>>;
  /** Client lifecycle status (Exited clients become read-only archive while preserving audit history) */
  status?: 'Active' | 'Notice Period' | 'Exited';
  exitDate?: string;
  exitReason?: string;
  /** Metadata-driven custom field values keyed by MasterCustomFieldDef.key */
  customFieldValues?: Record<string, string | number | boolean>;
}
// ============================================================================
// Associate 360° Types
// ============================================================================
export interface FamilyMember {
  id: string;
  name: string;
  relationship: 'Spouse' | 'Father' | 'Mother' | 'Child' | 'Sibling';
  dob: string;
  isNominee: boolean;
  nomineePercent: number;
}
export interface CustomComponent {
  id: string;
  name: string;
  amount: number;
}
export interface SalaryStructure {
  basic: number;
  hra: number;
  specialAllowance: number;
  customComponents: CustomComponent[];
}
export interface DocChecklist {
  aadhaar: boolean;
  panCard: boolean;
  cancelledCheque: boolean;
  educationCert: boolean;
  bgvCleared: boolean;
}
export interface Associate {
  id: string;
  /** Blank while in Pre-Joining; permanently minted (e.g. '1000001') on Day-1 confirmation */
  empCode: string;
  /** Ascending application/offer ref (e.g. 'APP-2612-1') retained for audit trail */
  applicationRef?: string;
  /** Primary mobile-first lookup & WhatsApp/OTP login key */
  mobileNumber?: string;
  email?: string;
  /** Date of Birth (YYYY-MM-DD) for EPF Form 2, TPA Insurance & ESS KYC */
  dob?: string;
  fatherOrSpouseName?: string;
  residentialAddress?: string;
  isDnr?: boolean;
  dnrReason?: string;
  /** Recruiter who handled client coordination & onboarding initiator audit */
  recruiterUserId?: string;
  recruiterName?: string;
  initiatedBy?: string;
  fullName: string;
  gender: Gender;
  role: string;
  category: StaffingCategory;
  skillLevel: SkillLevel;
  /** Sourcing (ATS + Replacement Guarantee) vs. Transfer (Payrolling / Vendor Takeover) */
  engagementType: EngagementType;
  transferSource?: TransferSource;
  previousVendorName?: string;
  /** Original vendor joining date carried forward for Payment of Gratuity Act tenure */
  continuityDoj?: string;
  /** EPFO EPS 8.33% eligibility (false for post-Sep 2014 joinees > ₹15k PF wage or age >= 58) */
  epsEligible: boolean;
  /** EPFO 3.0 Revamped ECR: explicit deferred pension flag for active members aged >= 58 */
  deferredPensionOpted?: boolean;
  /** Labour Codes (OSH 2020): women's night-shift written consent & safety acknowledgement */
  nightShiftConsentOn?: string;
  /** Labour Codes (OSH 2020): annual health check-up date (mandatory for age 45+) */
  lastAnnualHealthCheckOn?: string;
  /** Metadata-driven custom field values keyed by MasterCustomFieldDef.key */
  customFieldValues?: Record<string, string | number | boolean>;
  clientId: string;
  clientName: string;
  location: string;
  poNumber: string;
  state: IndianState;
  status:
    | 'Pre-Joining'
    | 'Active'
    | 'Onboarding'
    | 'Notice Period'
    | 'Bench'
    | 'Maternity Leave'
    | 'Absconding'
    | 'Exited';
  joiningDate: string;
  contractEndDate: string;
  monthlyGross: number;
  monthlyBillRate: number;
  salaryStructure: SalaryStructure;
  familyMembers: FamilyMember[];
  panNumber: string;
  aadhaarMasked: string;
  uanNumber: string;
  esicNumber: string | null;
  esicLockedUntil: string | null;
  bankAccountLast4: string;
    /** Complete 9–18 digit Bank Account Number (used directly for Bank NEFT CSV uploads) */
  bankAccountNumber?: string;
  ifscCode: string;
  pfOnActuals: boolean;
  /** Optional Voluntary PF (VPF %) contributed by employee over & above mandatory 12% */
  vpfPercent?: number;
  /** EPFO International Worker (IW) — mandatory uncapped 12% PF on full statutory wages */
  isInternationalWorker?: boolean;
  lwfApplicable: boolean;
  /** Fixed-Term Employee (default true -> 1-Year Pro-Rata Gratuity under CoSS 2020; false -> 5-Year Permanent rule) */
  isFixedTerm?: boolean;
  /** Person with Disability (ESIC wage ceiling ₹25,000 instead of ₹21,000 per S.O. 6338(E)) */
  isPwd?: boolean;
  /** Include Monthly Statutory Bonus (8.33% on max(₹7k, Min Wage)) in Employer CTC & Billing */
  includeMonthlyBonus?: boolean;
  /** Include Monthly Gratuity Provision (4.81% on Statutory Wages) in Employer CTC & Billing (legacy boolean mirror) */
  includeMonthlyGratuity?: boolean;
  /**
   * Phase 8: Mandatory CoSS Sec. 53 Gratuity (1-Yr FTE / 5-Yr Perm) is always active by law.
   * This controls commercial/accounting provisioning flexibility:
   *  - 'monthly_ctc_bill': 4.81% accrued monthly in CTC & passed through on Client Invoice
   *  - 'actuals_on_exit': 0% monthly provision; billed at-actuals on F&F exit
   *  - 'agency_reserve': 4.81% accrued internally in JV without inflating monthly Client Bill Rate
   */
  gratuityProvisionMode?: 'monthly_ctc_bill' | 'actuals_on_exit' | 'agency_reserve';
  /** Optional Department / Cost Center (shown on NetPay sheet & Internal JV) */
  department?: string;
  /** Relational Org Hierarchy Foreign Keys (Backend-Ready) */
  departmentId?: string;
  costCenterId?: string;
  managerId?: string;
  /** Optional Employee-specific EPF Member ID (Est Code + 7-digit suffix; distinct from universal UAN) */
  pfMemberId?: string;
  /** Opt-in Leave With Wages (LWW) monthly provision tracking & billing (default false) */
  lwwApplicable?: boolean;
  /** Contractual notice period in exact calendar days locked at onboarding (default 30) */
  noticePeriodDays?: number;
  /** Workforce classification (defaults to 'External Associate' for backward compatibility) */
  employmentClass?: EmploymentClass;
  /** Consultant TDS u/s 194J rate % (default 10% for professional/technical services) */
  tds194jRate?: number;
  /** Monthly retainer fee for Consultants (INR, pre-GST) */
  monthlyRetainerFee?: number;
  /** True if Consultant is GST-registered and charges 18% GST on their invoice */
  consultantGstRegistered?: boolean;
  /** Consultant GSTIN (optional) */
  consultantGstin?: string;
  /** Phase 8 Advisor Onboarding Initiator metadata */
  advisorEngagementModel?: 'Fixed Monthly Retainer' | 'Milestone / Deliverable-Based' | 'Per-Day / Hourly';
  advisorSowSummary?: string;
  advisorOnboardingStage?: 'Invited' | 'KYC Pending' | 'Agreement Signed' | 'Active';
  advisorRcmMode?: 'NONE' | 'RCMDOM' | 'RCMIMP';
  advisorLdcCertNo?: string;
  advisorLdcRate?: number;
  advisorLdcValidTo?: string;
  advisorLdcCeiling?: number;
    /** Optional 8.33% Contractual Ex-Gratia for associates earning > ₹21,000 Statutory Wages */
  includeContractualExGratia?: boolean;
  insuranceMonthlyCost: number;
  insuranceTags: string[];
  docs: DocChecklist;
  joiningKitCollected: Record<JoiningKitDocKey, boolean>;
  salaryHold: boolean;
  salaryHoldReason: string;
  arrearsAmount: number;
  arrearsReason: string;
  arrearsEpfEeDiff?: number;
  arrearsEpfErDiff?: number;
  arrearsEsicEeDiff?: number;
  arrearsEsicErDiff?: number;
  arrearsPtDiff?: number;
  payableDays: number;
  totalDays: number;
  overtimeHours: number;
  billableDays?: number;
  variableIncentive?: number;
  variableIncentiveLabel?: string;
  adhocRecovery?: number;
  adhocRecoveryReason?: string;
  supplementaryBatch?: boolean;
  timesheetStatus: 'Approved' | 'Pending Client' | 'Flagged';
  clientManager: string;
}
export interface ExtensionRecord {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  clientId?: string;
  clientName: string;
  previousEndDate: string;
  newEndDate: string;
  revisedGross: number;
  revisedBillRate: number;
  poReference: string;
  approvedOn: string;
}
export interface SalaryRevisionRecord {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  clientId?: string;
  clientName: string;
  effectiveDate: string;
  previousGross: number;
  revisedGross: number;
  previousCtc: number;
  revisedCtc: number;
  revisedBillRate: number;
  hikePercent: number;
  reason: string;
  approvedOn: string;
}
export interface RedeploymentRecord {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  fromClientId: string;
  fromClientName: string;
  fromLocation: string;
  toClientId: string;
  toClientName: string;
  toLocation: string;
  toState: IndianState;
  toPoNumber: string;
  effectiveDate: string;
  revisedBillRate: number;
  notes: string;
}
export interface DnrBlacklistEntry {
  id: string;
  associateId?: string;
  empCode?: string;
  fullName: string;
  panNumber: string;
  mobileNumber: string;
  reason: string;
  flaggedOn: string;
  flaggedBy: string;
}
// ============================================================================
// Payroll, Leave, Reimbursement, F&F, Compliance, Billing & ATS Types
// ============================================================================
export interface SalaryAdvance {
  id: string;
  associateId: string;
  empCode: string;
  associateName: string;
  clientId?: string;
  clientName: string;
  type: 'Salary Advance' | 'Field Imprest' | 'Staff Loan';
  issueDate: string;
  principalAmount: number;
  monthlyEmi: number;
  recoveredAmount: number;
  reason: string;
  status: 'Active' | 'Settled';
}
export interface PayrollRow {
  associateId: string;
  empCode: string;
  fullName: string;
  clientName: string;
  state: IndianState;
  payableDays: number;
  totalDays: number;
  basic: number;
  hra: number;
  specialAllowance: number;
  customComponents: CustomComponent[];
  overtimePay: number;
  arrearsAmount: number;
  earnedGross: number;
  pfWage: number;
  epsWage: number;
  edliWage: number;
  esicWage: number;
  epfEmployee: number;
  /** Voluntary PF (Employee-only deduction; does not increase Employer CTC) */
  vpfEmployee?: number;
  epfEmployer: number;
  epsEmployer: number;
  epfDiffEmployer: number;
  edliAndAdmin: number;
  esicEmployee: number;
  esicEmployer: number;
  esicLocked: boolean;
  professionalTax: number;
  ptNote: string;
  lwfEmployee: number;
  lwfEmployer: number;
  lwfNote: string;
  tdsEstimated: number;
  insuranceCost: number;
  totalDeductions: number;
  netTakeHome: number;
  totalEmployerCTC: number;
  billAmount: number;
  grossMarginAmount: number;
  grossMarginPercent: number;
  minWageRequired: number;
  belowMinWage: boolean;
  below50PctBasic: boolean;
  salaryHold: boolean;
  /** Sec 2(y) / CoSS Sec 2(88) Statutory Wage after 50% Wage Rule add-back */
  statutoryWage: number;
  /** Date-aware EPF statutory ceiling applied (₹15,000 pre-Sep 2026, ₹25,000 Sep 2026+) */
  pfCeilingApplied: number;
  /** Optional Monthly Statutory Bonus (8.33%) provisioned in Employer CTC */
  bonusProvision: number;
    /** Distinguishes 'Statutory Bonus (8.33%)' (<= ₹21k) vs 'Contractual Ex-Gratia (8.33%)' (> ₹21k) */
  bonusLabel?: string;
  /** Optional Monthly Gratuity (4.81%) provisioned in Employer CTC */
  gratuityProvision: number;
  /** Active Salary Advance / Field Imprest EMI deducted in this cycle */
  advanceRecovery: number;
  /** True when daily ESIC wage <= ₹176 (EE 0.75% exempt; ER 3.25% still applies) */
  esicDailyExempt: boolean;
  /** Statutory minimum HRA required in Maharashtra & West Bengal (5% of Basic + DA) */
  mandatoryHraRequired: number;
  /** True when HRA is below state statutory minimum HRA floor (MH / WB Acts) */
  belowMandatoryHra: boolean;
    /** Billable days billed to Client (may differ from payableDays on T&M contracts) */
  billableDays: number;
  /** Monthly variable incentive / shift pay included in Earned Gross */
  variableIncentive: number;
  /** Ad-hoc recovery deducted safely from Net Take-Home */
  adhocRecovery: number;
  /** Approved 'With Payroll' reimbursement claims auto-paid with salary (non-taxable pass-through) */
  reimbursementPayout: number;
  /** True if queued in Supplementary / Off-Cycle Batch 2 */
  supplementaryBatch: boolean;
  /** Standalone monthly LWW_PROVISION line (only when associate.lwwApplicable === true) */
  lwwProvision?: number;
  lwwWageBaseUsed?: string;
  /** Taxable active-service Leave Encashment days paid in this cycle (e.g. January payroll) */
  leaveEncashmentDays?: number;
  /** Taxable active-service Leave Encashment amount (excluded from PF/ESIC wage; included in TDS/Net/Bill) */
  leaveEncashmentAmount?: number;
  /** Code on Wages Sec. 18(3): Statutory maximum deduction % of wages (50%) */
  sec18DeductionCapPct?: number;
  /** Code on Wages Sec. 18(3): Maximum permissible total deduction ceiling (INR) for this wage period */
  sec18MaxDeductionCeiling?: number;
  /** True when aggregate proposed deductions exceeded 50% of wages and excess was deferred per Rule 13 */
  sec18DeductionCapApplied?: boolean;
  /** Total excess deduction (INR) carried forward to succeeding wage periods per Sec. 18(4) & Rule 13 */
  sec18ExcessCarriedForward?: number;
  /** Portion of salary advance EMI deferred to next cycle due to 50% cap */
  deferredAdvanceRecovery?: number;
  /** Portion of ad-hoc recovery deferred to next cycle due to 50% cap */
  deferredAdhocRecovery?: number;
}
export interface PayrollExceptionItem {
  id: string;
  associateId: string;
  empCode: string;
  fullName: string;
  clientId: string;
  clientName: string;
  severity: 'blocker' | 'warning';
  code:
    | 'MISSING_BANK'
    | 'MISSING_UAN'
    | 'FNF_DOUBLE_PAY'
    | 'PENDING_TIMESHEET'
    | 'BELOW_MIN_WAGE'
    | 'BELOW_MANDATORY_HRA'
    | 'NEGATIVE_MARGIN'
    | 'HIGH_VARIANCE'
    | 'SEC18_DEDUCTION_CAP'
    | 'BANK_COOLDOWN_LOCK';
  message: string;
}
export interface AssociateLeaveRecord {
  clUsed: number;
  slUsed: number;
  elUsed: number;
  pendingRequests: number;
  lastLeaveDate: string;
  elCarriedForward?: number;
  elCreditedDelta?: number;
  slCreditedDelta?: number;
  clCreditedDelta?: number;
  elEncashedDays?: number;
  lastCreditedCycle?: string;
  lastJanEncashedYear?: number;
}
export interface ReimbursementClaim {
  id: string;
  associateId: string;
  associateName: string;
  clientId?: string;
  clientName: string;
  category:
    | 'Client Travel'
    | 'Food & Per Diem'
    | 'Broadband / WFH'
    | 'Relocation'
    | 'Field Conveyance'
    | 'Other';
  billDate: string;
  amount: number;
  gstAmount: number;
  billableToClient: boolean;
  payoutMode: 'With Payroll' | 'Off-Cycle NEFT';
  status: 'Pending' | 'Approved' | 'Paid' | 'Rejected';
  receiptRef: string;
  notes?: string;
  /** Custom label entered when category === 'Other' */
  customCategory?: string;
  /** True once approved by Client Portal — 1 genuine correction allowed, then Super Admin only */
  lockedByClientApproval?: boolean;
  /** Tracks 1-time genuine-mistake re-edit (0 = 1 edit allowed; >= 1 = Super Admin only) */
  revisionCount?: number;
  /** Stamped automatically when billed to client (prevents double-billing) */
  billedInvoiceNo?: string;
}
export interface FnfRecord {
  id: string;
  associateId: string;
  empCode: string;
  fullName: string;
  clientId?: string;
  clientName: string;
  exitReason: 'Resignation' | 'Contract Completion' | 'Client Ramp-Down';
  lastWorkingDay: string;
  workedDaysInExitMonth: number;
  unavailedLeaveDays: number;
  leaveAutoFetched: boolean;
  noticeShortfallDays: number;
  noticeRecoveryWaived: boolean;
  additionalRecovery: number;
  additionalRecoveryReason: string;
  bonusApplicable: boolean;
  bonusAmount: number;
  gratuityApplicable: boolean;
  yearsOfService: number;
  pendingReimbursements: number;
  fnfDueDate: string;
  assetCleared: boolean;
  clientNocCleared: boolean;
  idCardReturned: boolean;
  /** Track 1 (Code on Wages Sec 17(2)): Earned wages due within 2 working days of LWD */
  earnedWagesDueDate?: string;
  earnedWagesSettled?: boolean;
  /** Auto-swept unpaid balance from Salary Advances / Field Imprest ledger */
  unpaidAdvanceRecovery?: number;
  /** Expanded 6-Department No Dues Clearance (Template 14) */
  opsCleared?: boolean;
  financeCleared?: boolean;
  hrCleared?: boolean;
  /** Determines Template 16 (Clean Relieving) vs Template 17 (Factual Service Certificate) */
  exitMode?: 'Clean Exit' | 'Absconding' | 'Termination';
  /** Ex-Parte NOC Closure for Termination / Absconding when Client refuses KT sign-off (HR Head / Super Admin only) */
  exParteNocClosed?: boolean;
  exParteNocReason?: string;
  exParteNocBy?: string;
  exParteNocOn?: string;
  exParteNocRef?: string;
  status: 'In Progress' | 'Approved' | 'Settled' | 'Needs Revision';
    /** Stamped automatically when billed to client (prevents double-billing) */
  billedInvoiceNo?: string;
}
export type EcrReturnType = 'Regular' | 'Supplementary' | 'Revised';
export interface ComplianceFiling {
  id: string;
  act: string;
  jurisdiction: string;
  dueDate: string;
  amount: number;
  status: 'Filed' | 'Due Soon' | 'Pending';
  challanRef: string;
  /** EPFO 3.0 Revamped ECR: Return Type & separated Filing vs. Payment timestamps */
  ecrReturnType?: EcrReturnType;
  filingDate?: string;
  paymentDate?: string;
  interestSec7Q?: number;
}
export interface PaymentEntry {
  id: string;
  date: string;
  amount: number;
  tdsDeducted: number;
  utrRef: string;
  mode: 'NEFT/RTGS' | 'IMPS' | 'Cheque';
  /** Client / Finance payment advice remark (highlighted on Invoice rows) */
  remark?: string;
  /** True when this payment advice settles only part of the remaining invoice balance */
  isPartial?: boolean;
  /** Tracks 1-time genuine-mistake re-edit (0 = 1 edit allowed; >= 1 = Super Admin only) */
  revisionCount?: number;
  editedAt?: string;
}
export interface CreditDebitNote {
  id: string;
  noteNo: string;
  type: 'CN' | 'DN';
  invoiceId: string;
  invoiceNo: string;
  clientId: string;
  clientName: string;
  category: InvoiceCategory;
  issueDate: string;
  reason: string;
  taxableAmount: number;
  gstType: 'CGST+SGST' | 'IGST' | 'SEZ-LUT (0%)';
  gstRate: number;
  gstAmount: number;
  totalAmount: number;
  irnStatus: 'IRN Generated' | 'Pending IRN';
  /** GST IMS (Invoice Management System) counterparty acceptance state */
  imsStatus?: 'Pending Action' | 'Accepted' | 'Rejected' | 'Deemed Accepted';
  /** Mandatory Jan 2027 RCM e-invoice classification */
  rcmType?: 'NONE' | 'RCMDOM' | 'RCMIMP';
  /** Optional mapped PO/SOW reference for automatic PO burn adjustment */
  poNumber?: string;
}
export type InvoiceWorkflowStage = 'Proforma' | 'Client Approved' | 'Final IRN' | 'Cancelled';
export interface ClientInvoice {
  id: string;
  invoiceNo: string;
  clientId: string;
  clientName: string;
  category: InvoiceCategory;
  billingMonth: string;
  issueDate: string;
  dueDate: string;
  sacCode: string;
  /** Principal / Pass-Through cost before Agency Service Fee & Setup Fee */
  baseValue?: number;
  /** Agency Service / Management Fee shown separately before GST calculation */
  serviceFeeAmount?: number;
  taxableValue: number;
  gstType: 'CGST+SGST' | 'IGST' | 'SEZ-LUT (0%)';
  gstRate: number;
  gstAmount: number;
  totalAmount: number;
  irnStatus: 'IRN Generated' | 'Pending IRN';
  payments: PaymentEntry[];
  lineSummary: string;
    /** 3-stage enterprise sign-off workflow (Proforma -> Client Approved -> Final IRN) */
  workflowStage?: InvoiceWorkflowStage;
  /** ISO timestamp when Final IRN was generated (enforces 24-hour NIC cancellation lock) */
  irnIssuedAt?: string;
  /** Optional site & PO scope when splitting invoices per PO/Location */
  locationLabel?: string;
  poNumber?: string;
  /** Underlying claim/F&F/associate IDs stamped by this invoice */
  sourceIds?: string[];
  /** One-time Sourcing Onboarding + Transfer Setup fees included in this invoice */
  setupFeesIncluded?: number;
  /** Form 16A / 26AS TDS Certificate Reconciliation */
  form16ACertNo?: string;
  form16AQuarter?: string;
  form16AStatus?: 'Pending' | 'Received' | 'Matched 26AS';
  /** GST IMS (Invoice Management System) counterparty acceptance state */
  imsStatus?: 'Pending Action' | 'Accepted' | 'Rejected' | 'Deemed Accepted';
  /** Mandatory Jan 2027 RCM e-invoice classification (RCMDOM / RCMIMP) */
  rcmType?: 'NONE' | 'RCMDOM' | 'RCMIMP';
}
export type AtsSalaryMode = 'ctc' | 'gross' | 'net';
export interface AtsCandidate {
  id: string;
  applicationRef: string;
  mobileNumber: string;
  /** Optional candidate PAN (10-char) checked against DNR watchlist at offer stage */
  panNumber?: string;
  email?: string;
  fullName: string;
  gender?: Gender;
  role: string;
  skillLevel?: SkillLevel;
  engagementType?: EngagementType;
  clientId: string;
  clientName: string;
  location?: string;
  poNumber?: string;
  state: IndianState;
  /** Immutable user UUID of assigned recruiter (Phase F2) */
  recruiterUserId?: string;
  /** Recruiter assigned to coordinate with client & toggle status */
  recruiterName: string;
  /** Onboarding team / SPOC who initiated the sourcing request */
  initiatedBy: string;
  expectedDoj?: string;
  offerValidUntil?: string;
  createdAt?: string;
  experienceYears: number;
  noticePeriodDays: number;
  /** Salary input mode chosen in ATS (Monthly CTC, Monthly Gross, or Net Take-Home) */
  salaryMode?: AtsSalaryMode;
  /** Exact amount entered by HR/Recruiter in the chosen `salaryMode` */
  offeredSalaryAmount?: number;
  /** Customizable Basic % of CTC (>= 51%) */
  basicPctOfCtc?: number;
  /** Solved Monthly Gross (kept in sync for backward compatibility & Payroll handoff) */
  expectedMonthlyGross: number;
  computedMonthlyCtc?: number;
  computedMonthlyNet?: number;
  stage: AtsStage;
  /** Linked Client Hiring Request / Requisition ID & Code (e.g. REQ-2612-1) */
  requisitionId?: string;
  requisitionCode?: string;
  /** Phase 2 Offer-to-Joining Warmth milestones for drop-off prevention */
  offerWarmth?: {
    offerAccepted?: boolean;
    resignationProofUploaded?: boolean;
    t7Confirmed?: boolean;
    kycCompleted?: boolean;
  };
  linkedAssociateId?: string;
  dropReason?: string;
  notes?: string;
}
export interface ToastMessage {
  id: string;
  title: string;
  desc: string;
  tone: 'success' | 'warning';
}
// ============================================================================
// Multi-User Access Control (RBAC) & Unified Support / Flag Escalations
// ============================================================================
/** Strict 2-role login architecture enforced at API/Auth layer (capabilities control feature access) */
export type BaseLoginRole = 'super_admin' | 'general_user';
export type PortalScope = 'agency_ops' | 'client_portal' | 'workforce_ess';
/** Statutory compliance form column mapping for zero-code future format updates */
export interface ComplianceFormColumnSpec {
  columnNo: number;
  headerTitle: string;
  sourceFieldPath: string;
  formatRule?: 'text' | 'currency' | 'date_dmy' | 'number' | 'percent';
  visible: boolean;
}
/** Effective-dated, jurisdiction-overridable law-prescribed statutory form template */
export interface ComplianceFormTemplate {
  id: string;
  formCode: string;
  title: string;
  governingAct: string;
  jurisdictionState: 'CENTRAL' | IndianState;
  effectiveFrom: string;
  effectiveTo?: string | null;
  version: number;
  retentionYears: number;
  filingDueRule: string;
  r2BlankPdfKey?: string | null;
  headerDeclaration: string;
  columns: ComplianceFormColumnSpec[];
}
export type UserRole =
  | 'Super Admin'
  | 'HR Head'
  | 'Recruiter'
  | 'Recruitment Lead'
  | 'HR Ops'
  | 'Payroll Maker'
  | 'Finance Checker'
  | 'Compliance Officer';
export type DataScope = 'own' | 'clients' | 'all';
export interface UserPermissions {
  canViewDashboard: boolean;
  canManageClients: boolean;
  canManageAssociates: boolean;
  canRunPayroll: boolean;
  canLockPayroll: boolean;
  canManageBilling: boolean;
  canManageCompliance: boolean;
  canUseSalaryCalculator: boolean;
  /** False for Recruiters & Leads -> hides Agency Markup %, Bill Rate & Margin */
  viewCommercialMargins: boolean;
  canAccessAts: boolean;
  canBulkUploadAts: boolean;
  canConfirmDay1: boolean;
  canRaiseFlags: boolean;
  canResolveFlags: boolean;
  canManageUsers: boolean;
  /** Approves Core Team leaves, expenses, revisions, advances, resignations, F&F & payroll lock */
  canApproveCoreTeam: boolean;
}
export interface UserAccount {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  role: UserRole;
  dataScope: DataScope;
  /** Mapped Client IDs when dataScope is 'clients' or 'own' (empty = all clients allowed) */
  assignedClientIds: string[];
  /** Optional per-user overrides on top of the role preset */
  permissionOverrides?: Partial<UserPermissions>;
  /** Strict 2-role auth classification ('super_admin' | 'general_user') */
  baseRole?: BaseLoginRole;
  /** Target portal shell for this login */
  portalScope?: PortalScope;
  /** Optional ISO expiry timestamp for time-boxed External CA / Legal Auditors */
  accessExpiresAt?: string | null;
  status: 'Active' | 'Suspended' | 'Archived';
  createdOn: string;
  lastActiveAt: string;
}
export type FlagChannel = 'Internal Flag' | 'Associate Ticket';
export type FlagPriority = 'Normal' | 'High' | 'Urgent';
export type FlagStatus = 'Open' | 'Acknowledged' | 'In Progress' | 'Resolved' | 'Closed';
export interface FlagComment {
  id: string;
  authorName: string;
  authorRole: string;
  timestamp: string;
  message: string;
}
export interface SupportFlag {
  id: string;
  ticketNo: string;
  channel: FlagChannel;
  category: string;
  priority: FlagPriority;
  status: FlagStatus;
  title: string;
  description: string;
  raisedByUserId: string;
  raisedByName: string;
  raisedByRole: string;
  assignedToRole: UserRole;
  assignedToUserId?: string;
  linkedModule: NavSection;
  linkedEntityRef?: string;
  linkedEntityName?: string;
  clientId?: string;
  clientName?: string;
  createdAt: string;
  updatedAt: string;
  comments: FlagComment[];
}
export interface WorkspaceSnapshot {
  version: number;
  savedAt: string;
  activeCycle: PayrollCycle;
  cycleStatusMap: Record<PayrollCycle, PayrollCycleStatus>;
  cycleOverrides: CycleOverridesMap;
  auditLogs: AuditLogEntry[];
  clients: ClientAccount[];
  associates: Associate[];
  extensions: ExtensionRecord[];
  claims: ReimbursementClaim[];
  fnfs: FnfRecord[];
  compliance: ComplianceFiling[];
  invoices: ClientInvoice[];
  notes: CreditDebitNote[];
  candidates: AtsCandidate[];
  leavesMap: Record<string, AssociateLeaveRecord>;
  letterTemplates: Record<LetterTemplateKey, string>;
  minWagesConfig: MinWagesConfig;
  idSequences?: IdSequences;
  recruiters?: string[];
  advances?: SalaryAdvance[];
  agencyProfile?: AgencyProfile;
  agencyOffices?: AgencyOffice[];
  salaryRevisions?: SalaryRevisionRecord[];
  redeployments?: RedeploymentRecord[];
  dnrList?: DnrBlacklistEntry[];
  users?: UserAccount[];
  activeUserId?: string;
  flags?: SupportFlag[];
  /** Unified bundle of auxiliary localStorage datasets for 100% lossless backups */
  auxiliaryStores?: Record<string, unknown>;
}
// ============================================================================
// Tax Regime & Declaration (moved from tax.engine.ts to break circular import)
// ============================================================================
export type TaxRegime = 'New' | 'Old';
export interface TaxDeclaration {
  associateId: string;
  regime: TaxRegime;
  sec80C: number;
  sec80D: number;
  hraExemption: number;
  otherDeductions: number;
  prevEmployerIncome: number;
  prevEmployerTds: number;
}
// ============================================================================
// Backend-Ready Domain Entity Splits (Non-Breaking Type Aliases over Associate)
// ============================================================================
export type PersonKycBase = Pick<
  Associate,
  | 'id'
  | 'empCode'
  | 'fullName'
  | 'gender'
  | 'dob'
  | 'mobileNumber'
  | 'email'
  | 'residentialAddress'
  | 'panNumber'
  | 'aadhaarMasked'
  | 'uanNumber'
  | 'bankAccountNumber'
  | 'bankAccountLast4'
  | 'ifscCode'
  | 'state'
>;
export type ExternalAssociate = Associate & { employmentClass?: 'External Associate' };
export type InternalStaffMember = Associate & { employmentClass: 'Internal Staff' };
export type IndependentConsultant = Associate & { employmentClass: 'Consultant' };
// ============================================================================
// Phase F2: Persisted Form XX (OSH Code 2020 Sec 32) Annual Overrides
// ============================================================================
export interface FormXxYearOverride {
  daysWorked?: number;
  eligibilityOnlyDays?: number;
  openingNormal?: number;
  refusedDays?: number;
  availedInYear?: number;
  isAdolescent?: boolean;
}