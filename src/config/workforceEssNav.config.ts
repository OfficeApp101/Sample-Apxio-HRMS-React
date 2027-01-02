// ============================================================================
// Apxio HRMS — Canonical 7-Tab Bifurcated Unified Workforce ESS Navigation
// Single parameterized nav tree for Associates, Core Team & 194J Advisors.
// ============================================================================

export type UnifiedMemberType = 'associate' | 'core_team' | 'advisor';

export type UnifiedEssTabId =
  | 'pay_loans'
  | 'tax_declarations'
  | 'time_leaves'
  | 'claims_reimb'
  | 'docs_letters'
  | 'profile_privacy'
  | 'help_exit';

export interface UnifiedEssSubPill {
  id: string;
  label: string;
  visibleFor: UnifiedMemberType[];
}

export interface UnifiedEssTabSpec {
  id: UnifiedEssTabId;
  label: string;
  shortMobileLabel: string;
  /** True = pinned in sticky 4+More mobile bottom bar; False = inside 'More' drawer on mobile */
  mobilePrimary: boolean;
  visibleFor: UnifiedMemberType[];
  subPills: UnifiedEssSubPill[];
}

export const UNIFIED_ESS_TABS: readonly UnifiedEssTabSpec[] = [
  {
    id: 'pay_loans',
    label: '1. Pay & Loans',
    shortMobileLabel: 'Pay',
    mobilePrimary: true,
    visibleFor: ['associate', 'core_team', 'advisor'],
    subPills: [
      { id: 'payslips', label: 'Payslips & Explainer', visibleFor: ['associate', 'core_team'] },
      { id: 'advances', label: 'Salary Advances & EMIs', visibleFor: ['associate', 'core_team'] },
      { id: 'advisor_invoices', label: 'Monthly Retainer Invoices (194J)', visibleFor: ['advisor'] },
    ],
  },
  {
    id: 'tax_declarations',
    label: '2. Tax & Form 130',
    shortMobileLabel: 'Tax',
    mobilePrimary: false,
    visibleFor: ['associate', 'core_team', 'advisor'],
    subPills: [
      { id: 'regime_declarations', label: 'Tax Regime & Declarations (ITA 2025)', visibleFor: ['associate', 'core_team'] },
      { id: 'form130', label: 'Form 130 (ex-Form 16)', visibleFor: ['associate', 'core_team'] },
      { id: 'form131', label: 'Quarterly Form 131 (ex-Form 16A)', visibleFor: ['advisor'] },
    ],
  },
  {
    id: 'time_leaves',
    label: '3. Time & Leaves',
    shortMobileLabel: 'Time',
    mobilePrimary: true,
    visibleFor: ['associate', 'core_team'],
    subPills: [
      { id: 'daily_attendance', label: 'Daily Attendance & Regularization', visibleFor: ['associate', 'core_team'] },
      { id: 'leaves_holidays', label: 'Leaves & Holiday Calendar', visibleFor: ['associate', 'core_team'] },
    ],
  },
  {
    id: 'claims_reimb',
    label: '4. Claims & Reimb.',
    shortMobileLabel: 'Claims',
    mobilePrimary: true,
    visibleFor: ['associate', 'core_team', 'advisor'],
    subPills: [
      { id: 'submit_claim', label: 'Submit Expense Claim', visibleFor: ['associate', 'core_team', 'advisor'] },
      { id: 'claim_history', label: 'Claim Status & Policy Caps', visibleFor: ['associate', 'core_team', 'advisor'] },
    ],
  },
  {
    id: 'docs_letters',
    label: '5. Docs & Letters',
    shortMobileLabel: 'Docs',
    mobilePrimary: true,
    visibleFor: ['associate', 'core_team', 'advisor'],
    subPills: [
      { id: 'hr_letters', label: 'HR Letters & e-Sign', visibleFor: ['associate', 'core_team'] },
      { id: 'joining_kit', label: 'Joining Kit (Form 11 / III / ESIC)', visibleFor: ['associate', 'core_team'] },
      { id: 'agreements', label: 'Consultancy Agreement & NDA', visibleFor: ['advisor'] },
      { id: 'vault', label: 'Document Vault (KYC)', visibleFor: ['associate', 'core_team', 'advisor'] },
      { id: 'gmc', label: 'GMC Insurance E-Card', visibleFor: ['associate', 'core_team'] },
    ],
  },
  {
    id: 'profile_privacy',
    label: '6. Profile & Privacy',
    shortMobileLabel: 'Profile',
    mobilePrimary: false,
    visibleFor: ['associate', 'core_team', 'advisor'],
    subPills: [
      { id: 'bank_kyc', label: 'Bank (Penny-Drop & 72h Lock) & KYC', visibleFor: ['associate', 'core_team', 'advisor'] },
      { id: 'change_requests', label: 'Profile / Bank Change Requests', visibleFor: ['associate', 'core_team', 'advisor'] },
      { id: 'dpdp_privacy', label: 'DPDP Consent, Withdrawal & Nominee', visibleFor: ['associate', 'core_team', 'advisor'] },
    ],
  },
  {
    id: 'help_exit',
    label: '7. Help & Exit',
    shortMobileLabel: 'Help',
    mobilePrimary: false,
    visibleFor: ['associate', 'core_team', 'advisor'],
    subPills: [
      { id: 'tickets_posh', label: 'Helpdesk & Confidential POSH', visibleFor: ['associate', 'core_team', 'advisor'] },
      { id: 'exit_fnf', label: 'Resignation, NOC & 2-Day F&F Tracker', visibleFor: ['associate', 'core_team'] },
      { id: 'contract_closure', label: 'Engagement Closure', visibleFor: ['advisor'] },
    ],
  },
];

export const getEssTabsForMemberType = (memberType: UnifiedMemberType): UnifiedEssTabSpec[] =>
  UNIFIED_ESS_TABS
    .filter((tab) => tab.visibleFor.includes(memberType))
    .map((tab) => ({
      ...tab,
      subPills: tab.subPills.filter((sp) => sp.visibleFor.includes(memberType)),
    }));
