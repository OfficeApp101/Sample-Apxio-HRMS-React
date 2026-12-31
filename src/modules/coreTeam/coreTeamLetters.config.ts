// ============================================================================
// Apxio HRMS — Core Team Dedicated HR Letter Templates & Studio Metadata
// Distinct Corporate HQ / Permanent Internal Employment wording (zero client
// deputation/PO clauses), following identical Associate Letter Studio rules.
// ============================================================================

import type {
  AgencyProfile,
  AnyLetterKey,
  Associate,
  FnfRecord,
  LetterTemplateKey,
  MinWagesTable,
  PayrollCycle,
} from '../../types/hrms.types';
import { getTodayIso } from '../../config/statutory.config';
import { buildSalaryTableText, inrToWords, renderAutoFilledLetter } from '../../engine/documents.engine';
import { inr } from '../../engine/formatters';
import { buildInternalEmployerClient } from './coreTeamHelpers';

export interface CoreLetterMetaItem {
  key: LetterTemplateKey;
  code: string;
  title: string;
  subtitle: string;
  idPolicy: 'application' | 'associate';
  requiresAcceptanceBlock: boolean;
  repeatable: boolean;
}

export const CORE_LETTER_META: CoreLetterMetaItem[] = [
  {
    key: 'offer',
    code: 'CORE-OFR',
    title: 'Core Team Offer Letter',
    subtitle: 'Pre-joining corporate offer, compensation annexure & onboarding checklist',
    idPolicy: 'application',
    requiresAcceptanceBlock: true,
    repeatable: false,
  },
  {
    key: 'appointment',
    code: 'CORE-APT',
    title: 'Core Team Appointment Letter',
    subtitle: 'Full-time permanent internal employment contract, confidentiality & 15-day deemed acceptance',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
    repeatable: false,
  },
  {
    key: 'extension',
    code: 'CORE-EXT',
    title: 'Role Confirmation / Tenure Addendum',
    subtitle: 'Confirmation of permanent services or fixed-term internal tenure extension',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
    repeatable: true,
  },
  {
    key: 'appraisal',
    code: 'CORE-APR',
    title: 'Annual Appraisal & Revision Letter',
    subtitle: 'Internal compensation revision & role progression with 15-day deemed acceptance',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
    repeatable: true,
  },
  {
    key: 'transfer',
    code: 'CORE-TRF',
    title: 'Internal Transfer / Department Order',
    subtitle: 'Office relocation, department change or reporting line realignment (5-day acceptance)',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
    repeatable: true,
  },
  {
    key: 'warning',
    code: 'CORE-WRN',
    title: 'Formal Warning Letter',
    subtitle: 'Written disciplinary / performance warning with 30-day review window',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
    repeatable: true,
  },
  {
    key: 'showCause',
    code: 'CORE-SCN1',
    title: '1st Show-Cause Notice (Day 3)',
    subtitle: 'Stage 1 internal disciplinary / unauthorized absence notice (reply before Day 7)',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
    repeatable: true,
  },
  {
    key: 'secondShowCause',
    code: 'CORE-SCN2',
    title: '2nd Show-Cause Notice (Day 7)',
    subtitle: 'Stage 2 final natural-justice notice (48-hour window before Day 9 ex-parte separation)',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
    repeatable: true,
  },
  {
    key: 'termination',
    code: 'CORE-TRM',
    title: 'Separation Letter (Without Cause)',
    subtitle: 'No-fault separation with notice / pay in lieu & two-track F&F settlement',
    idPolicy: 'associate',
    requiresAcceptanceBlock: false,
    repeatable: false,
  },
  {
    key: 'terminationForCause',
    code: 'CORE-TFC',
    title: 'Termination Letter (For Cause)',
    subtitle: 'Disciplinary / Day-9 abandonment separation after natural-justice notices',
    idPolicy: 'associate',
    requiresAcceptanceBlock: false,
    repeatable: false,
  },
  {
    key: 'relieving',
    code: 'CORE-REL',
    title: 'Relieving & Experience Certificate',
    subtitle: 'Clean internal service confirmation & release post 5-Dept Internal NOC',
    idPolicy: 'associate',
    requiresAcceptanceBlock: false,
    repeatable: false,
  },
  {
    key: 'verificationNoc',
    code: 'CORE-NOC',
    title: 'Bonafide Employment & NOC',
    subtitle: 'Official Core Team employment verification for bank, passport, visa or housing',
    idPolicy: 'associate',
    requiresAcceptanceBlock: false,
    repeatable: true,
  },
];

export const isCoreRepeatableLetter = (key: AnyLetterKey): boolean => {
  if (key.startsWith('custom:')) return true;
  const meta = CORE_LETTER_META.find((m) => m.key === key);
  return Boolean(meta?.repeatable);
};

export const CORE_DEFAULT_LETTER_TEMPLATES: Record<LetterTemplateKey, string> = {
  offer: `Date: {{TODAY}}
Ref: {{AGENCY_TRADE}}/CORE/OFR/{{APP_REF}}

To,
{{FULL_NAME}}
{{ADDRESS}}
Mobile: {{MOBILE}} | Email: {{EMAIL}}

Subject: Conditional Offer of Core Team Employment — {{ROLE}} ({{DEPARTMENT}})

Dear {{FULL_NAME}},

We are pleased to offer you a full-time Core Team position with {{AGENCY_NAME}} ("the Company") as {{ROLE}} in the {{DEPARTMENT}} department, based at our {{OFFICE_LOCATION}}, {{STATE}} office.

1. REPORTING & JOINING
   • Reporting Manager: {{REPORTING_MANAGER}}
   • Target Date of Joining (DOJ): {{DOJ}}
   • Employment Type: Internal Corporate Staff (Core Team)

2. COMPENSATION STRUCTURE
   Your offered Monthly Gross compensation is {{MONTHLY_GROSS}} ({{MONTHLY_GROSS_WORDS}}).

{{SALARY_TABLE}}

3. PRE-JOINING CONDITIONS & DOCUMENT VAULT
   This conditional offer is subject to successful verification of your KYC documents (PAN, Masked Aadhaar, Cancelled Cheque, Education & Relieving Certificates) uploaded to the Core Team ESS Document Vault and satisfactory background verification.

4. ACCEPTANCE
   Kindly acknowledge and e-Sign this offer via Core Team ESS within 7 days of issuance. A binding Appointment Letter will be issued upon Day-1 joining confirmation.

For {{AGENCY_NAME}},

{{SIGNATORY_NAME}}
{{SIGNATORY_TITLE}}`,

  appointment: `Date: {{TODAY}}
Ref: {{AGENCY_TRADE}}/CORE/APT/{{EMP_CODE}}

To,
{{FULL_NAME}} (Core Emp ID: {{EMP_CODE}})
{{ADDRESS}}

Subject: Letter of Appointment — {{ROLE}} ({{DEPARTMENT}})

Dear {{FULL_NAME}},

Consequent to your joining {{AGENCY_NAME}} on {{DOJ}}, we are pleased to formally appoint you as {{ROLE}} in the {{DEPARTMENT}} department at {{OFFICE_LOCATION}}, {{STATE}}.

1. REPORTING & DUTIES
   You will report to {{REPORTING_MANAGER}} and perform duties aligned with internal corporate operations, governance, and growth mandates of {{AGENCY_NAME}}.

2. COMPENSATION & STATUTORY COMPLIANCE
   Your Monthly Gross salary is {{MONTHLY_GROSS}} ({{MONTHLY_GROSS_WORDS}}), structured in compliance with the Code on Wages, 2019 (51% Wage Rule), EPF & MP Act, 1952, ESIC (where applicable), State Professional Tax, LWF, Income Tax (TDS u/s 192), and Payment of Gratuity / Code on Social Security, 2020.

{{SALARY_TABLE}}

3. LEAVE & WORKING HOURS
   You are entitled to Core Team annual leave quotas (12 CL, 10 SL, 18 EL, Statutory Maternity/Paternity) governed by Company policy, with approvals routed through HR Head / Super Admin.

4. CONFIDENTIALITY, IP, POSH & DPDP ACT 2023
   All proprietary software, client records, commercial rate cards, and employee data accessed during employment remain strictly confidential property of {{AGENCY_NAME}}. You agree to abide by the Company's POSH Policy and DPDP Act, 2023 data-protection standards.

5. NOTICE PERIOD & SEPARATION
   Either party may terminate employment by giving 30 days' written notice or salary in lieu thereof (subject to management discretion and complete 5-Department Internal No-Dues Clearance).

6. DEEMED ACCEPTANCE (15 DAYS)
   If you do not e-Sign or raise a written discrepancy on Core Team ESS within 15 calendar days of issuance while continuing in service, this Appointment Letter shall stand deemed accepted in full.

For {{AGENCY_NAME}},

{{SIGNATORY_NAME}}
{{SIGNATORY_TITLE}}`,

  extension: `Date: {{TODAY}}
Ref: {{AGENCY_TRADE}}/CORE/EXT/{{EMP_CODE}}

To,
{{FULL_NAME}} (Core Emp ID: {{EMP_CODE}})
Department: {{DEPARTMENT}} | Office: {{OFFICE_LOCATION}}

Subject: Confirmation of Services / Employment Tenure Addendum

Dear {{FULL_NAME}},

Following review by {{REPORTING_MANAGER}} and HR Leadership, we are pleased to confirm your continued Core Team engagement with {{AGENCY_NAME}} as {{ROLE}} in {{DEPARTMENT}}.

All terms of your Appointment Letter, Confidentiality, POSH, and statutory benefits remain in full force. If no written objection is recorded on Core Team ESS within 15 calendar days of issuance, this addendum shall stand deemed accepted.

For {{AGENCY_NAME}},

{{SIGNATORY_NAME}}
{{SIGNATORY_TITLE}}`,

  appraisal: `Date: {{TODAY}}
Ref: {{AGENCY_TRADE}}/CORE/APR/{{EMP_CODE}}

To,
{{FULL_NAME}} (Core Emp ID: {{EMP_CODE}})
Designation: {{ROLE}} | Department: {{DEPARTMENT}}

Subject: Annual Appraisal & Compensation Revision Letter

Dear {{FULL_NAME}},

In recognition of your contributions to {{AGENCY_NAME}}, Management and HR Leadership are pleased to revise your compensation structure effective {{CYCLE}}.

REVISED COMPENSATION ANNEXURE
Revised Monthly Gross: {{MONTHLY_GROSS}} ({{MONTHLY_GROSS_WORDS}})

{{SALARY_TABLE}}

All other terms of your Core Team Appointment Letter remain unchanged. Please acknowledge via Clickwrap e-Sign on Core Team ESS within 15 calendar days (deemed accepted thereafter upon continued service).

For {{AGENCY_NAME}},

{{SIGNATORY_NAME}}
{{SIGNATORY_TITLE}}`,

  transfer: `Date: {{TODAY}}
Ref: {{AGENCY_TRADE}}/CORE/TRF/{{EMP_CODE}}

To,
{{FULL_NAME}} (Core Emp ID: {{EMP_CODE}})
Department: {{DEPARTMENT}}

Subject: Internal Transfer / Reporting Realignment Order

Dear {{FULL_NAME}},

In view of organizational requirements, your Core Team role ({{ROLE}}) is aligned to {{DEPARTMENT}} at {{OFFICE_LOCATION}}, {{STATE}}, reporting to {{REPORTING_MANAGER}}.

Your continuity of service, Employee ID ({{EMP_CODE}}), leave balances, and statutory benefits remain uninterrupted. Kindly acknowledge via Core Team ESS within 5 working days (deemed accepted thereafter).

For {{AGENCY_NAME}},

{{SIGNATORY_NAME}}
{{SIGNATORY_TITLE}}`,

  warning: `Date: {{TODAY}}
Ref: {{AGENCY_TRADE}}/CORE/WRN/{{EMP_CODE}}

To,
{{FULL_NAME}} (Core Emp ID: {{EMP_CODE}})
Department: {{DEPARTMENT}} | Reporting To: {{REPORTING_MANAGER}}

Subject: Formal Written Warning — Performance / Workplace Conduct

Dear {{FULL_NAME}},

This formal written warning is issued regarding non-adherence to Core Team operational / conduct standards observed by your Reporting Manager ({{REPORTING_MANAGER}}).

You are placed under a 30-day corrective review period effective {{TODAY}}. Failure to demonstrate sustained improvement may lead to further disciplinary action up to termination for cause.

Kindly acknowledge receipt on Core Team ESS.

For {{AGENCY_NAME}},

{{SIGNATORY_NAME}}
{{SIGNATORY_TITLE}}`,

  showCause: `Date: {{TODAY}}
Ref: {{AGENCY_TRADE}}/CORE/SCN1/{{EMP_CODE}}

To,
{{FULL_NAME}} (Core Emp ID: {{EMP_CODE}})
Department: {{DEPARTMENT}} | Mobile: {{MOBILE}}

Subject: 1st Show-Cause Notice — Unauthorized Absence / Misconduct (Stage 1 — Day 3)

Dear {{FULL_NAME}},

It has been reported by {{REPORTING_MANAGER}} that you have remained absent without approved leave / violated Company policy.

You are hereby directed to submit a written explanation to HR Head ({{HR_EMAIL}}) and report for duty before Day 7 from the date of initial absence, failing which a 2nd & Final Show-Cause Notice will be issued. Salary disbursement stands placed on administrative hold pending resolution.

For {{AGENCY_NAME}},

{{SIGNATORY_NAME}}
{{SIGNATORY_TITLE}}`,

  secondShowCause: `Date: {{TODAY}}
Ref: {{AGENCY_TRADE}}/CORE/SCN2/{{EMP_CODE}}

To,
{{FULL_NAME}} (Core Emp ID: {{EMP_CODE}})
Department: {{DEPARTMENT}} | Mobile: {{MOBILE}}

Subject: 2nd & Final Show-Cause Notice — 48-Hour Window (Stage 2 — Day 7)

Dear {{FULL_NAME}},

Despite our 1st Show-Cause Notice, you have neither resumed duty nor furnished a satisfactory written explanation.

This constitutes your final opportunity under principles of natural justice. You are granted 48 hours from receipt of this notice to reply in writing to HR Head ({{HR_EMAIL}}) and report to {{OFFICE_LOCATION}}, failing which {{AGENCY_NAME}} shall proceed with ex-parte Termination for Cause on Day 9.

For {{AGENCY_NAME}},

{{SIGNATORY_NAME}}
{{SIGNATORY_TITLE}}`,

  termination: `Date: {{TODAY}}
Ref: {{AGENCY_TRADE}}/CORE/TRM/{{EMP_CODE}}

To,
{{FULL_NAME}} (Core Emp ID: {{EMP_CODE}})
Department: {{DEPARTMENT}}

Subject: Notice of Separation (Without Cause)

Dear {{FULL_NAME}},

We regret to inform you that your Core Team employment with {{AGENCY_NAME}} as {{ROLE}} stands concluded without cause in accordance with your Appointment Letter.

1. Earned wages up to your Last Working Day will be settled within 2 working days (Code on Wages Sec. 17(2)).
2. Terminal dues (notice pay in lieu where applicable, unavailed EL encashment, and statutory gratuity if eligible) will be settled upon completion of the 5-Department Internal No-Dues Clearance (IT/Laptop, ID/Access Card, Reporting Manager, Finance & HR Head).

For {{AGENCY_NAME}},

{{SIGNATORY_NAME}}
{{SIGNATORY_TITLE}}`,

  terminationForCause: `Date: {{TODAY}}
Ref: {{AGENCY_TRADE}}/CORE/TFC/{{EMP_CODE}}

To,
{{FULL_NAME}} (Core Emp ID: {{EMP_CODE}})
Department: {{DEPARTMENT}}

Subject: Termination of Employment (For Cause / Abandonment of Service)

Dear {{FULL_NAME}},

Consequent to our Stage 1 and Stage 2 Show-Cause Notices and your failure to furnish a satisfactory response, your Core Team employment with {{AGENCY_NAME}} stands terminated for cause with immediate effect.

You are required to immediately return all Company assets (laptop, access badge, credentials) to IT/Admin. Statutory earned wages up to your last actual day worked will be reconciled net of lawful recoveries under Full & Final settlement.

For {{AGENCY_NAME}},

{{SIGNATORY_NAME}}
{{SIGNATORY_TITLE}}`,

  relieving: `Date: {{TODAY}}
Ref: {{AGENCY_TRADE}}/CORE/REL/{{EMP_CODE}}

TO WHOMSOEVER IT MAY CONCERN

Subject: Relieving & Experience Certificate — {{FULL_NAME}}

This is to certify that {{FULL_NAME}} (Core Employee ID: {{EMP_CODE}}) was employed full-time with {{AGENCY_NAME}} as {{ROLE}} in the {{DEPARTMENT}} department at {{OFFICE_LOCATION}}, {{STATE}} from {{DOJ}} until {{LWD}}.

{{FULL_NAME}} has completed all 5-Department Internal No-Dues Clearances and stands relieved of duties. During tenure with {{AGENCY_NAME}}, their conduct and performance were found to be professional.

We wish {{FULL_NAME}} every success in future endeavours.

For {{AGENCY_NAME}},

{{SIGNATORY_NAME}}
{{SIGNATORY_TITLE}}`,

  verificationNoc: `Date: {{TODAY}}
Ref: {{AGENCY_TRADE}}/CORE/NOC/{{EMP_CODE}}

TO WHOMSOEVER IT MAY CONCERN

Subject: Bonafide Core Team Employment Verification & No-Objection Certificate

This is to certify that {{FULL_NAME}} (Core Employee ID: {{EMP_CODE}}, PAN: {{PAN}}) is a bonafide permanent Core Team employee of {{AGENCY_NAME}}, currently serving as {{ROLE}} in the {{DEPARTMENT}} department at {{OFFICE_LOCATION}}, {{STATE}} since {{DOJ}}.

This certificate is issued at the employee's request for official verification (bank / passport / visa / residential lease) without financial liability on {{AGENCY_NAME}}.

For {{AGENCY_NAME}},

{{SIGNATORY_NAME}}
{{SIGNATORY_TITLE}}`,
};

export const renderCoreTeamLetter = (params: {
  template: string;
  member: Associate;
  fnfs: FnfRecord[];
  cycle: PayrollCycle;
  minWagesTable: MinWagesTable;
  agency: AgencyProfile;
}): string => {
  const { template, member, fnfs, cycle, minWagesTable, agency } = params;
  const internalClient = buildInternalEmployerClient(agency);
  const salaryTable = buildSalaryTableText(member, cycle);
  const fnf = fnfs.find((f) => f.associateId === member.id);

  const tokenMap: Record<string, string> = {
    '{{TODAY}}': getTodayIso(),
    '{{CYCLE}}': cycle,
    '{{AGENCY_NAME}}': agency.legalName || 'Apxio Workforce Solutions Pvt. Ltd.',
    '{{AGENCY_TRADE}}': (agency.tradeName || 'APXIO').toUpperCase(),
    '{{SIGNATORY_NAME}}': agency.signatoryName || 'Smith Dhavan',
    '{{SIGNATORY_TITLE}}': agency.signatoryTitle || 'CEO & Founder',
    '{{HR_EMAIL}}': agency.hrEmail || 'hr@apxio.in',
    '{{FULL_NAME}}': member.fullName || '—',
    '{{EMP_CODE}}': member.empCode || member.applicationRef || 'CORE',
    '{{APP_REF}}': member.applicationRef || member.empCode || 'CORE-APP',
    '{{ROLE}}': member.role || 'Executive',
    '{{DEPARTMENT}}': member.department || 'Core Operations',
    '{{REPORTING_MANAGER}}': member.clientManager || 'Smith Dhavan (CEO & Founder — Super Admin)',
    '{{OFFICE_LOCATION}}': member.location || `${agency.city || 'Mumbai'} HQ`,
    '{{STATE}}': member.state || agency.state,
    '{{ADDRESS}}': member.residentialAddress || `${member.location}, ${member.state}`,
    '{{MOBILE}}': member.mobileNumber || '—',
    '{{EMAIL}}': member.email || '—',
    '{{PAN}}': member.panNumber || '—',
    '{{DOJ}}': member.joiningDate || getTodayIso(),
    '{{LWD}}': fnf?.lastWorkingDay || getTodayIso(),
    '{{MONTHLY_GROSS}}': inr(member.monthlyGross),
    '{{MONTHLY_GROSS_WORDS}}': inrToWords(member.monthlyGross),
    '{{SALARY_TABLE}}': salaryTable,
  };

  let out = template;
  for (const [token, value] of Object.entries(tokenMap)) {
    out = out.split(token).join(value);
  }
  // Also run standard auto-fill pass for any standard tokens an admin may type
  return renderAutoFilledLetter(
    out,
    member,
    [internalClient],
    fnfs,
    cycle,
    minWagesTable,
    agency
  );
};
