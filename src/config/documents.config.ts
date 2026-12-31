// ============================================================================
// Apxio HRMS — Official Joining Kit & 12-Letter HR Lifecycle Config (v42)
// Removed: Probation Extension, Probation Confirmation, Resignation Acceptance
// Added/Updated: Offer Letter, Appointment Letter (12 Clauses + Annexures A/B/C),
//   Contract Extension Letter (7–15d Deemed Acceptance), Transfer (5 WD Deemed Acceptance),
//   Formal Warning Letter, 1st Show-Cause Notice (Day 3), 2nd Show-Cause Notice (Day 7),
//   Termination Without Cause (Clause 10.1), Termination For Cause (Clause 10.3 / 4.2)
// Supports inline formatting: **bold**, *italic*, __underline__, > callout, | tables |
// ============================================================================

import type { JoiningKitDocKey, LetterTemplateKey } from '../types/hrms.types';

export interface LetterMetaItem {
  key: LetterTemplateKey;
  code: string;
  title: string;
  subtitle: string;
  bannerSubtitle: string;
  idPolicy: 'application' | 'associate';
  requiresAcceptanceBlock: boolean;
}

export interface JoiningKitMetaItem {
  key: JoiningKitDocKey;
  code: string;
  title: string;
  subtitle: string;
}

export const JOINING_KIT_META: JoiningKitMetaItem[] = [
  {
    key: 'form2',
    code: 'EPF2',
    title: 'EPF e-Nomination Schedule (Para 44)',
    subtitle: 'EPF Scheme 2026 — Family & nominee share checklist',
  },
  {
    key: 'form11',
    code: 'EPF11',
    title: 'EPF Form 11 & Tax Form 122/124',
    subtitle: 'Joining KYC, UAN declaration & IT Rules 2026 regime summary',
  },
  {
    key: 'formF',
    code: 'GRT3',
    title: 'Form III — Gratuity Nomination',
    subtitle: 'Social Security Code 2020 (Rule 32) — replaces legacy Form F',
  },
  {
    key: 'esicForm1',
    code: 'ESI1',
    title: 'ESIC Form 1 & Form 1C Nomination',
    subtitle: 'ESIC (General) Regulations 2026 family & IP declaration',
  },
  {
    key: 'ndaBgv',
    code: 'NDA',
    title: 'DPDP Privacy, NDA, BGV & POSH',
    subtitle: 'DPDP Act 2023 Sec 7(i) notice, IT confidentiality & POSH policy',
  },
];

export const LETTER_META: LetterMetaItem[] = [
  {
    key: 'offer',
    code: 'OFR',
    title: 'Offer Letter',
    subtitle: 'Pre-joining conditional offer, CTC breakup & onboarding checklist (No probation)',
    bannerSubtitle: 'PRIVATE & CONFIDENTIAL  •  PRE-JOINING OFFER RECORD  •  NOT A CONTRACT OF EMPLOYMENT',
    idPolicy: 'application',
    requiresAcceptanceBlock: true,
  },
  {
    key: 'appointment',
    code: 'APT',
    title: 'Appointment Letter',
    subtitle: 'Binding 12-clause employment contract, Annexures A–C & 15-day deemed acceptance',
    bannerSubtitle: 'PRIVATE & CONFIDENTIAL  •  BINDING EMPLOYMENT CONTRACT  •  ASSOCIATE ID RECORD',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
  },
  {
    key: 'extension',
    code: 'EXT',
    title: 'Contract Extension Letter',
    subtitle: 'Fixed-term contract renewal & 7–15 day deemed acceptance addendum',
    bannerSubtitle: 'FIXED-TERM CONTRACT EXTENSION & RENEWAL  •  ASSOCIATE ID RECORD',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
  },
  {
    key: 'appraisal',
    code: 'APR',
    title: 'Appraisal & Compensation Revision Letter',
    subtitle: 'Annual/mid-term revision with dynamic Annexure A & 15-day deemed acceptance',
    bannerSubtitle: 'PRIVATE & CONFIDENTIAL  •  COMPENSATION REVISION ADDENDUM',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
  },
  {
    key: 'transfer',
    code: 'TRF',
    title: 'Transfer & Deployment Letter',
    subtitle: 'Relocation / client site deployment order (5 working days deemed acceptance)',
    bannerSubtitle: 'TRANSFER, RELOCATION & CLIENT DEPLOYMENT ORDER  •  ASSOCIATE ID RECORD',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
  },
  {
    key: 'warning',
    code: 'WRN',
    title: 'Warning Letter',
    subtitle: 'Formal written warning (First / Final) with 30/60-day corrective review period',
    bannerSubtitle: 'STRICTLY CONFIDENTIAL  •  CORRECTIVE DISCIPLINARY RECORD  •  ASSOCIATE ID',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
  },
  {
    key: 'showCause',
    code: 'SCN1',
    title: '1st Show-Cause Notice',
    subtitle: 'Stage 1 disciplinary / unauthorized absence notice (Day 3 trigger, reply before Day 7)',
    bannerSubtitle: 'STRICTLY CONFIDENTIAL  •  DISCIPLINARY & NATURAL JUSTICE RECORD (STAGE 1)',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
  },
  {
    key: 'secondShowCause',
    code: 'SCN2',
    title: '2nd Show-Cause Notice',
    subtitle: 'Stage 2 final notice (Day 7, 48-hour window before Day 9 ex-parte termination)',
    bannerSubtitle: 'STRICTLY CONFIDENTIAL  •  FINAL NATURAL JUSTICE OPPORTUNITY (STAGE 2 — DAY 7)',
    idPolicy: 'associate',
    requiresAcceptanceBlock: true,
  },
  {
    key: 'termination',
    code: 'TRM',
    title: 'Termination Letter (Without Cause)',
    subtitle: 'No-fault separation under Clause 10.1 (notice / pay in lieu / Garden Leave)',
    bannerSubtitle: 'STRICTLY PRIVATE & CONFIDENTIAL  •  NO-FAULT SEPARATION  •  ASSOCIATE ID RECORD',
    idPolicy: 'associate',
    requiresAcceptanceBlock: false,
  },
  {
    key: 'terminationForCause',
    code: 'TFC',
    title: 'Termination Letter (For Cause)',
    subtitle: 'Disciplinary / Day 9 abandonment separation under Clause 10.3 & Clause 4.2',
    bannerSubtitle: 'STRICTLY PRIVATE & CONFIDENTIAL  •  DISCIPLINARY / ABANDONMENT SEPARATION',
    idPolicy: 'associate',
    requiresAcceptanceBlock: false,
  },
  {
    key: 'relieving',
    code: 'REL',
    title: 'Relieving & Experience Certificate',
    subtitle: 'Clean separation confirmation & service tenure certificate (post-NOC)',
    bannerSubtitle: 'TO WHOMSOEVER IT MAY CONCERN  •  SERVICE & RELEASE RECORD',
    idPolicy: 'associate',
    requiresAcceptanceBlock: false,
  },
  {
    key: 'verificationNoc',
    code: 'NOC',
    title: 'Employment Verification & NOC',
    subtitle: 'Official bonafide employment verification for bank, visa or housing purposes',
    bannerSubtitle: 'OFFICIAL VERIFICATION & NO-OBJECTION CERTIFICATE',
    idPolicy: 'associate',
    requiresAcceptanceBlock: false,
  },
];

export const DEFAULT_LETTER_TEMPLATES: Record<LetterTemplateKey, string> = {
  // --------------------------------------------------------------------------
  // 1. OFFER LETTER (Renamed from Conditional Offer Letter)
  // --------------------------------------------------------------------------
  offer: `OFFER LETTER
| Offer Reference No. | **{{APPLICATION_REF}}** |
| Date of Offer Issue | **{{TODAY_DATE}}** |
| Proposed Date of Joining (DOJ) | **{{JOINING_DATE}}** |
| Offer Valid Until | **{{OFFER_VALID_UNTIL}}** |

To,
**{{FULL_NAME}}**
{{RESIDENTIAL_ADDRESS}}
Email: {{EMAIL}}  |  Mobile: {{MOBILE_NUMBER}}

**Subject: Offer of Employment – {{ROLE}} (Offer Ref: {{APPLICATION_REF}})**

Dear **{{FIRST_NAME}}**,

Following our recent discussions and assessment, **{{AGENCY_NAME}}** (hereinafter referred to as the **"Company"**) is pleased to extend to you this **Offer of Employment** for the position of **{{ROLE}}** ({{CATEGORY}}) deployed for **{{CLIENT_NAME}}**, subject strictly to the terms, conditions, and pre-joining verifications set forth below.

1. POSITION, REPORTING, BASE LOCATION & DIRECT CONFIRMATION (NO PROBATION)
**1.1. Role & Base Location:** You are offered the role of **{{ROLE}}** reporting to **{{CLIENT_MANAGER}}**, initially based at **{{LOCATION}}, {{STATE}}, India** (or assigned client premises). Transferability, hybrid/remote work privileges, and client-deployment terms shall be governed by your formal Appointment Letter.
**1.2. Direct Confirmation (No Probation Period):** Upon joining and execution of the formal Appointment Letter, your appointment shall be on **confirmed regular rolls from the Effective Date of Joining (DOJ)**. **There shall be no probation period applicable to your employment.**

2. COMPENSATION STRUCTURE, APPLICABLE STATUTORY COMPLIANCE & VARIABLE PAY
**2.1. Annual CTC & Indicative NTH:** Your Total Annual Cost to Company (CTC) shall be **INR {{ANNUAL_CTC}}** ({{ANNUAL_CTC_WORDS}}), comprising Fixed Gross Monthly Salary of **INR {{MONTHLY_GROSS}}/-**, as detailed in **Annexure A**. Any Net Take Home (NTH) figure communicated or illustrated is **strictly indicative** and shall vary based on applicable statutory deductions, tax regime selection, and investment declarations. Salary is disbursed monthly via electronic bank transfer on or before the **7th** day of the succeeding month.
**2.2. Only Applicable Statutory Benefits & CTC Restructuring:** Your compensation shall be subject **only to applicable statutory deductions and contributions for which you are statutorily eligible** under prevailing Indian laws—including Income Tax (TDS), Employees' Provident Fund (EPF & MP Act, 1952), Employees' State Insurance (ESI Act, 1948, where eligible), applicable State Professional Tax (PT), Labour Welfare Fund (LWF), and the Code on Social Security, 2020 (as notified). Gratuity shall be payable strictly upon fulfilling statutory tenure eligibility under the Payment of Gratuity Act, 1972 / Code on Social Security, 2020. The Company reserves the right to unilaterally restructure CTC components—without reducing your overall Annual CTC—to maintain compliance with statutory wage definitions (including under the Code on Wages, 2019) or tax laws.
**2.3. Discretionary Variable Pay:** Any variable pay, incentive, or bonus mentioned in Annexure A is **purely ex-gratia, non-contractual, contingent on Company financial performance and individual KPIs**, and payable strictly if you are on the **active regular rolls of the Company** (and neither serving a notice period nor under disciplinary proceedings) on the actual date of disbursement.

3. PRE-JOINING CONDITIONS, BACKGROUND VERIFICATION (BGV) & RIGHT TO REVOKE
**3.1. Conditional Nature of Offer:** **This Offer Letter is strictly conditional and does not constitute a binding contract of employment** or create an employer-employee relationship until you: (a) report for duty on the Proposed Date of Joining (**{{JOINING_DATE}}**); (b) submit all mandatory pre-joining and statutory KYC documents listed in **Annexure B**; (c) successfully clear Background Verification (BGV), prior employment verification, and reference checks; and (d) execute the Company's formal **Letter of Appointment** along with its Annexures.
**3.2. Right to Withdraw, Defer, or Revoke Prior to Joining:** The Company reserves the unilateral right to **withdraw, defer, or revoke this offer at any time prior to your actual joining—without any financial liability, notice pay, or compensation**—in the event of: (i) any discrepancy, suppression, or falsification in your resume, disclosures, or documents; (ii) failure to obtain a clean relieving letter from your current employer; (iii) adverse BGV or reference check findings; (iv) client project cancellation, ramp-down, or business exigencies; or (v) failure to join on the stipulated DOJ without prior written extension from HR.

4. KEY POST-JOINING TERMS & SUPERSESSION BY APPOINTMENT LETTER
**4.1. Notice Period & Abandonment Protocol:** Upon joining, employment shall be subject to a notice period of **{{NOTICE_DAYS}} days** (with no probation period), strict full-time exclusivity (anti-moonlighting), perpetual confidentiality, IP assignment, POSH compliance, DPDP Act data consent, and the Company's **3-Day / 7th-Day / 9th-Day Voluntary Abandonment Protocol**.
**4.2. Supersession:** On your Date of Joining, you shall be issued the formal **Letter of Appointment**, which shall constitute the sole binding employment contract and supersede this Offer Letter and all prior oral or written communications.

5. STRICT CONFIDENTIALITY, OFFER VALIDITY & ACCEPTANCE PROCEDURE
**5.1. Confidentiality of Offer:** The contents of this Offer Letter and Annexure A are **strictly private and confidential**. You shall not disclose, forward, or share this offer or your compensation structure with any third party (including current employers, colleagues, or external recruiters). Breach of this obligation shall render this offer **void ab initio**.
> **Acceptance Deadline:** To accept this offer, please digitally accept via the Associate ESS Portal or return a signed copy to Human Resources at **{{HR_EMAIL}}** on or before **{{OFFER_VALID_UNTIL}}**. If acceptance is not received by the stipulated deadline, this offer shall automatically lapse and stand withdrawn without further notice.

ANNEXURE A — PROPOSED COMPENSATION & BENEFITS SCHEDULE
Candidate Name: **{{FULL_NAME}}**  |  Offer Ref: **{{APPLICATION_REF}}**  |  Proposed DOJ: **{{JOINING_DATE}}**
{{SALARY_TABLE}}

ANNEXURE B — MANDATORY PRE-JOINING & ONBOARDING DOCUMENTS CHECKLIST
[ ] **Statutory KYC & Tax Identity:** Self-attested PAN Card & masked Aadhaar / Officially Valid Document (for statutory EPF UAN / ESIC seeding and KYC compliance under prevailing law)
[ ] **Educational Credentials:** Mark sheets and degree/passing certificates (10th, 12th, Graduation, Post-Graduation, and relevant professional certifications)
[ ] **Prior Employment Verification:** Relieving Letters, Experience Certificates, Last 3 Months' Payslips, and Form 16 / Tax Computation Sheet
[ ] **Statutory & Payroll Declarations:** Signed EPF Form 11 Declaration, Gratuity Nomination Form III, ESIC Family Declaration (where eligible), Cancelled Cheque / Bank Passbook copy, and passport-size photographs
[ ] **Signed Offer Acceptance:** Accepted copy of this Offer Letter & Annexure A (Formal Appointment Letter, Confidentiality/IP Undertaking & POSH Acknowledgement shall be executed on DOJ)

> **Pre-Joining & Client-Mandated Documentation Authority:** The Company reserves the right to require submission of any additional statutory, BGV, medical fitness, police clearance, or client-specific compliance document prior to joining or during employment. **Failure to furnish genuine documentation within stipulated timelines—or discovery of any discrepancy, suppression, or falsification—shall entitle the Company to immediately revoke this Offer (or terminate employment for Cause post-joining) without notice or compensation.**`,

  // --------------------------------------------------------------------------
  // 2. APPOINTMENT LETTER (Full 12-Clause Binding Contract + Annexures A/B/C)
  // --------------------------------------------------------------------------
  appointment: `LETTER OF APPOINTMENT & TERMS OF EMPLOYMENT
| Associate ID | **{{EMP_CODE}}** |
| Date of Appointment | **{{TODAY_DATE}}** |
| Effective Date of Joining (DOJ) | **{{JOINING_DATE}}** |

To,
**{{FULL_NAME}}**
{{RESIDENTIAL_ADDRESS}}
Email: {{EMAIL}}  |  Mobile: {{MOBILE_NUMBER}}

**Subject: Letter of Appointment – {{ROLE}} (Associate ID: {{EMP_CODE}})**

Dear **{{FIRST_NAME}}**,

Welcome to **{{AGENCY_NAME}}** (hereinafter referred to as the **"Company"**). We are pleased to formally appoint you to the position of **{{ROLE}}** on the rolls of the Company, effective **{{JOINING_DATE}}**, under Associate ID: **{{EMP_CODE}}**. Your employment shall be governed strictly by the terms and conditions set forth in this Appointment Letter, its Annexures (A, B, and C), and the Company's HR Policies as amended from time to time.

CLAUSE 1: APPOINTMENT, DESIGNATION, DUTIES & FULL-TIME EXCLUSIVITY
**1.1. Role & Reporting:** You are appointed as **{{ROLE}}** ({{CATEGORY}} — {{ENGAGEMENT_TYPE}}) deployed at **{{CLIENT_NAME}}**, reporting to **{{CLIENT_MANAGER}}** or any other officer designated by the Company. You shall faithfully perform all duties ordinarily associated with your role as well as any lawful projects or client engagements assigned from time to time.
**1.2. Anti-Moonlighting & Exclusive Service:** During your employment with the Company, you shall devote your entire working time, skill, and attention exclusively to the business of the Company. **You shall not, directly or indirectly, engage in any other employment, consultancy, freelancing, gig work, advisory board, directorship, or commercial venture (paid or unpaid) without the prior written permission of the Company's Managing Director or Chief Human Resources Officer.** Breach of this clause constitutes gross misconduct warranting immediate termination without notice or pay.
**1.3. Direct Confirmation (No Probation Period):** Your appointment with the Company is on **confirmed regular rolls from the Effective Date of Joining (DOJ)**. **There shall be no probation period applicable to your employment**; accordingly, all terms governing separation, notice period, and disciplinary procedure under this Appointment Letter shall apply uniformly from your DOJ.

CLAUSE 2: PLACE OF WORK, TRANSFERABILITY & CLIENT DEPLOYMENT (STRATEGIC HRBP SAFEGUARD)
**2.1. Base Location & Transferability:** Your initial base location is **{{LOCATION}}, {{STATE}}, India**. The Company reserves the right to transfer, second, or assign you to any other office, branch, affiliate, subsidiary, or client premises anywhere in India or overseas, temporarily or permanently, based on business exigencies, without affecting your continuity of service.
**2.2. Hybrid / Remote Work Privilege:** Any remote or hybrid work arrangement granted by the Company is a **discretionary operational privilege and not a vested contractual right**; the Company may require on-site attendance at Company or client offices at any time upon reasonable notice.
**2.3. Client Deployment & Co-Employment Safeguard:** Where you are assigned to a client organization (**{{CLIENT_NAME}}**): (a) **you shall at all times remain exclusively an employee on the payroll and administrative control of {{AGENCY_NAME}}**, and nothing in such deployment shall create an employment, agency, or direct contractual relationship between you and the Client; (b) you shall strictly comply with the Client's workplace conduct, cybersecurity, physical access, safety, and confidentiality protocols; (c) you shall promptly report any workplace grievance, safety concern, or harassment incident at a client location to Company HR and the Company's Internal Committee (IC) immediately; and (d) you shall not discuss Company commercial billing rates with the Client or solicit direct employment/engagement from the Client in violation of the Company's Master Services Agreement.

CLAUSE 3: COMPENSATION, APPLICABLE STATUTORY BENEFITS & AUTHORIZED RECOVERY RIGHTS
**3.1. Compensation & Payroll:** Your Total Annual Cost to Company (CTC) is **INR {{ANNUAL_CTC}}** ({{ANNUAL_CTC_WORDS}}), comprising Fixed Gross Monthly Salary of **INR {{MONTHLY_GROSS}}/-**, as detailed in **Annexure A**. Any Net Take Home (NTH) figure communicated or illustrated is **strictly indicative** and shall vary based on applicable statutory deductions, tax regime selection, and investment declarations submitted by you. Salary shall be disbursed monthly via electronic bank transfer to your designated bank account (IFSC: {{IFSC}}, A/C ending {{BANK_LAST4}}) on or before the **7th** day of the succeeding month, in compliance with the Payment of Wages Act, 1936 / Code on Wages, 2019.
**3.2. Applicable Statutory Compliance & CTC Restructuring:** Your compensation is subject **only to applicable statutory deductions and contributions for which you are statutorily eligible** under prevailing Indian laws, including Income Tax (TDS under Section 192 of the Income-tax Act, 1961 / Income-tax Act, 2025), Employees' Provident Fund (EPF & MP Act, 1952), Employees' State Insurance (ESI Act, 1948, where eligible), applicable State Professional Tax (PT), Labour Welfare Fund (LWF), and the Code on Social Security, 2020 (as notified and enforced). Gratuity shall be payable strictly if and when you fulfill statutory continuous service eligibility under the Payment of Gratuity Act, 1972 / Code on Social Security, 2020. The Company reserves the right to unilaterally restructure the components of your CTC—without reducing your overall Annual CTC—to remain compliant with statutory wage definitions, tax laws, or regulatory notifications.
**3.3. Discretionary Variable Pay & Ex-Gratia Incentives:** Any performance-linked variable pay, incentive, or bonus is **purely ex-gratia, non-contractual, and does not form part of guaranteed wages** under applicable labour laws. Eligibility and quantum are determined at the Company's sole discretion based on Company financial performance, business-unit targets, and individual KPI achievement. Payout is strictly contingent upon you being on the active regular rolls of the Company—and neither having tendered resignation, serving a notice period, nor being under active disciplinary proceedings—on the actual date of disbursement. No pro-rata claim shall lie upon separation for any reason. All payouts are subject to applicable TDS.
**3.4. Authorized Recovery, Clawback & Salary Confidentiality:** To the extent permitted under Indian wage laws, the Company is authorized to recover from your salary or Full & Final (F&F) settlement: (a) salary advances or loans; (b) unserved notice period shortfall; (c) cost of unreturned or willfully damaged Company/Client assets; and (d) pro-rated joining bonus, relocation expense, or Company-sponsored certification fees if you resign or are terminated for cause within **12 (Twelve) Months** of joining or course completion. **Your individual compensation is strictly confidential.**

CLAUSE 4: WORKING HOURS, LEAVE & ABANDONMENT OF SERVICE
**4.1. Hours & Leave:** You shall observe the Company's (or assigned Client's) working hours and shift schedules, compliant with the applicable Act. You shall be eligible for Leave per the applicable policy: **{{LEAVE_POLICY}}**, plus Public Holidays and applicable statutory Maternity Benefit (under the Maternity Benefit Act, 1961, where eligible). All planned leaves require prior written approval.
**4.2. Voluntary Abandonment of Service (3-Day / 7th-Day / 9th-Day Protocol):** **Unapproved absence from duty for 3 (three) consecutive working days** without prior written sanction or medically substantiated intimation (supported by a registered medical practitioner's certificate submitted within 48 hours of absence) shall be treated as unauthorized absence. In adherence to Principles of Natural Justice, the Company shall issue a **First Show-Cause Notice** to your last registered email address and residential address (via Speed Post/RPAD) upon completion of **3 consecutive working days** of unapproved absence, directing you to resume duty or submit a satisfactory written explanation **prior to the 7th day**. In the event of non-response, failure to resume duty, or an unsatisfactory explanation, the Company shall issue a **Second & Final Show-Cause Notice on the 7th day** granting a final window of **48 hours** to report for duty or substantiate valid cause. Continued failure to report for duty or show satisfactory cause shall conclusively establish **voluntary abandonment of service (animus deserendi)** and automatic loss of lien on employment, entitling the Company to **terminate your employment immediately for Cause on the 9th day without notice or pay in lieu thereof**, and without prejudice to its right to recover unserved notice pay, advances, or Company/Client assets.

CLAUSE 5: PERPETUAL CONFIDENTIALITY, TRADE SECRETS & DATA PROTECTION
**5.1. Scope:** You shall maintain absolute confidentiality regarding all non-public information of the Company, its Apxio HRMS platform, and its Clients—including employee/candidate databases, payroll records, pricing, proposals, software code, workflows, algorithms, financial data, and HRBP strategies ("Confidential Information").
**5.2. IT Act & DPDP Act Safeguards:** You shall strictly comply with the Information Technology Act, 2000 (Sections 43A & 72A) and the Digital Personal Data Protection Act, 2023 (DPDP Act)—including **never copying or transferring Company or Client data to personal emails, USB drives, personal cloud storage, or unauthorized external AI tools**. This obligation is perpetual and survives separation indefinitely, as further detailed in **Annexure B**.

CLAUSE 6: INTELLECTUAL PROPERTY RIGHTS & WORK-FOR-HIRE ASSIGNMENT
All inventions, software code, HRMS configurations, HR frameworks, templates, SOPs, training decks, designs, reports, and works of authorship created, conceived, or developed by you (alone or jointly) during your employment or using Company/Client resources ("Company IP") shall constitute works made in the course of employment under **Section 17(c) of the Copyright Act, 1957** and applicable provisions of the Patents Act, 1970, and shall vest exclusively and worldwide in the Company. To the extent any rights do not vest automatically, you hereby irrevocably assign all worldwide right, title, and interest in such Company IP to the Company and waive moral rights to the fullest extent permitted by law.

CLAUSE 7: CONFLICT OF INTEREST, NON-SOLICITATION (SEC. 27 COMPLIANT) & NON-DISPARAGEMENT
**7.1. Conflict of Interest:** You shall avoid any actual or perceived conflict of interest, immediately disclose any financial or familial interest in any Company client, vendor, or staffing candidate, and shall not compete with the Company during the subsistence of your employment.
**7.2. Post-Termination Non-Solicitation & Non-Poaching:** Recognizing the legitimate proprietary interest of the Company in its client relationships and talent ecosystem (and without restricting your lawful right to pursue a profession under Section 27 of the Indian Contract Act, 1872), you agree that for **12 months** following separation for any reason, you shall not, directly or indirectly: (a) solicit, divert, induce, or entice away any Client or active prospective Client with whom you had material business dealings or confidential knowledge during the last 12 months of employment; or (b) solicit, recruit, poach, or induce any employee, Associate, contractor, or active candidate of the Company to terminate their engagement.
**7.3. Non-Disparagement:** During and after employment, you shall not make any false, defamatory, or disparaging statements (verbally, in writing, or on social/professional media) that harm the goodwill or reputation of the Company, its directors, employees, or Clients.

CLAUSE 8: CODE OF CONDUCT, POSH COMPLIANCE, ANTI-BRIBERY & IT MONITORING
**8.1. Zero-Tolerance POSH Policy:** You are strictly bound by the Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013 (POSH Act) and the Company's Anti-Harassment & Equal Opportunity Policy. Any substantiated violation following an Internal Committee (IC) inquiry will result in strict disciplinary action up to immediate dismissal.
**8.2. Anti-Bribery & Anti-Corruption:** You shall never offer, solicit, or accept any bribe, kickback, referral fee, or improper gift from any candidate, vendor, staffing sub-agency, client representative, or government official.
**8.3. IT, Cybersecurity & Monitoring Notice:** All Company laptops, accounts, email IDs, and HRMS systems remain Company property. You acknowledge that the Company reserves the right to audit, monitor, and inspect Company-owned devices and corporate accounts for security, legal compliance, and operational integrity with no expectation of personal privacy thereon.

CLAUSE 9: ONGOING BACKGROUND VERIFICATION & ACCURACY OF DISCLOSURES
Your continued employment remains subject to the ongoing accuracy of all credentials, documents, and declarations furnished by you. If any material falsification, suppression of facts, undisclosed criminal record, or adverse verification finding comes to light at any stage during your tenure, **the Company reserves the right to terminate your services immediately for cause without notice or compensation.**

CLAUSE 10: SEPARATION, NOTICE PERIOD, GARDEN LEAVE, TERMINATION FOR CAUSE & RETIREMENT
**10.1. Separation & Notice Period:** Either party may terminate this employment without cause by giving **{{NOTICE_DAYS}} days' prior written notice**. Where the Company elects to waive the notice period in whole or in part upon employer-initiated separation without cause, it shall pay Gross Salary (statutory wages) in lieu of the unserved notice period. Where you request an early release or fail to serve the stipulated notice period, waiver or buyout shall remain strictly at the Company's sole discretion to ensure smooth client and operational handover.
**10.2. Garden Leave:** During any notice period, the Company reserves the right to place you on **paid Garden Leave** (requiring you to stay away from Company/Client premises and suspend system access) while you remain bound by all exclusivity and confidentiality obligations.
**10.3. Termination for Cause:** The Company may terminate your employment **immediately without notice, pay in lieu of notice, or severance** (following due process/domestic inquiry where statutorily required) on grounds of: (i) fraud, theft, embezzlement, or willful falsification of records/timesheets; (ii) breach of Confidentiality, DPDP Act/IT Act data breach, or IP misappropriation; (iii) dual employment/moonlighting or undisclosed conflict of interest; (iv) substantiated sexual harassment (POSH violation), workplace violence, substance abuse on duty, or gross insubordination; (v) conviction of any criminal offence involving moral turpitude; (vi) material misrepresentation or adverse background verification under Clause 9; or (vii) **voluntary abandonment of service under Clause 4.2**.
**10.4. Retirement Age:** You shall automatically retire on the last day of the month in which you attain the age of **60 years**, based strictly on the Date of Birth recorded in your verified onboarding documents.
**10.5. Handover & Full and Final (F&F) Settlement:** Upon separation, you shall complete full knowledge transfer and return all Company and Client property in good condition. Subject to asset clearance and handover sign-off, F&F settlement of earned unpaid wages and only applicable statutory dues (if any, strictly as mandated under prevailing law and less authorized deductions) and Relieving Letter (for non-cause separations) shall be processed within applicable statutory timelines.

CLAUSE 11: EMPLOYEE DATA PRIVACY & CONSENT (DPDP ACT, 2023)
You expressly consent to **{{AGENCY_NAME}}** collecting, storing, processing, and sharing your personal, KYC, biometric/attendance, payroll, statutory (EPF/ESIC/Income Tax), insurance, and background verification data with authorized payroll processors, statutory authorities, insurance providers, auditors, and Clients strictly for legitimate employment, legal compliance, and client-deployment purposes in accordance with the Digital Personal Data Protection Act, 2023 (DPDP Act) and the Company Privacy Notice.

CLAUSE 12: INDEMNITY, ENTIRE AGREEMENT, GENERAL SAFEGUARDS & GOVERNING LAW
**12.1. Indemnity:** You agree to indemnify and hold harmless the Company, its directors, and Clients against any direct losses, statutory penalties, claims, or legal costs arising out of your willful misconduct, fraud, breach of confidentiality/data privacy, or third-party IP infringement.
**12.2. Entire Agreement & Supersession:** This Appointment Letter together with Annexures A, B, and C constitutes the entire agreement between you and the Company and supersedes the prior Offer Letter and all previous oral or written understandings. General HR and operational policies may be updated by the Company upon notification; material changes to contractual terms require mutual written consent.
**12.3. Severability, Waiver & Force Majeure:** If any provision is held invalid or unenforceable by a competent court or tribunal, the remaining provisions shall continue in full force and effect. Any delay or failure by the Company to enforce a right shall not operate as a waiver thereof. Neither party shall be liable for non-performance caused by Force Majeure events beyond reasonable control.
**12.4. Governing Law, Arbitration & Exclusive Jurisdiction:** This Appointment Letter shall be governed by and construed in accordance with the laws of India. Any dispute arising out of or in connection with this employment shall first be attempted to be resolved amicably in good faith within 30 days, failing which (except for statutory labour claims exclusively vested in statutory authorities/tribunals) it may be referred to sole arbitration in **Mumbai, Maharashtra** under the Arbitration and Conciliation Act, 1996 in the English language. Subject to the foregoing, the competent courts at **Mumbai, Maharashtra** shall have exclusive jurisdiction.
> **12.5. Deemed Acceptance by Conduct (15-Day Window):** You are required to sign and return a duplicate copy (or digitally accept via the Apxio HRMS portal / registered email) of this Appointment Letter along with Annexures A, B, and C within **15 (fifteen) calendar days** from the Date of Issue or Effective Date of Joining (DOJ), whichever is earlier. **Notwithstanding any delay or failure to return a physically or digitally signed copy, if you continue to report for duty, perform assigned responsibilities, access Company/Client systems, or draw/accept monthly remuneration without submitting a specific written objection to Human Resources at {{HR_EMAIL}} within the said 15 (fifteen) calendar days, you shall be conclusively deemed—by conduct and performance under Section 8 of the Indian Contract Act, 1872—to have unconditionally accepted and be legally bound by all terms, covenants, and Annexures of this Appointment Letter effective from your DOJ.**

ANNEXURE A — DETAILED COMPENSATION & BENEFITS SCHEDULE
Associate Name: **{{FULL_NAME}}**  |  Associate ID: **{{EMP_CODE}}**  |  DOJ: **{{JOINING_DATE}}**
{{SALARY_TABLE}}

ANNEXURE B — CONFIDENTIALITY, DATA PRIVACY & INTELLECTUAL PROPERTY UNDERTAKING
1. I, **{{FULL_NAME}}** (Associate ID: **{{EMP_CODE}}**), confirm that all Company and Client data, Apxio HRMS records, employee/candidate PII, business strategies, and software assets accessed by me are strictly Confidential Information.
2. I undertake **never to copy, export, screenshot, transmit to personal accounts/devices, or input Confidential Information into unauthorized public AI or cloud platforms**, and to return or permanently certify deletion of all copies immediately upon separation or Company demand.
3. I hereby assign to **{{AGENCY_NAME}}** all worldwide Intellectual Property rights in all deliverables created during my employment and confirm that I have disclosed all pre-existing personal inventions (if any) in writing prior to signing: [None / Attach Schedule].

ANNEXURE C — ONBOARDING & STATUTORY DOCUMENTS VERIFICATION CHECKLIST
[ ] **Statutory KYC & Tax Identity:** Self-attested PAN Card & masked Aadhaar / Officially Valid Document (for statutory EPF UAN / ESIC seeding and KYC compliance under prevailing law)
[ ] **Educational Credentials:** Mark sheets and degree/passing certificates (10th, 12th, Graduation, Post-Graduation, and relevant professional certifications)
[ ] **Prior Employment Verification:** Relieving Letters, Experience Certificates, Last 3 Months' Payslips, and Form 16 / Tax Computation Sheet
[ ] **Statutory & Payroll Declarations:** Signed EPF Form 11 Declaration, Gratuity Nomination Form III, ESIC Family Declaration (where eligible), Cancelled Cheque / Bank Passbook copy, and passport-size photographs
[ ] **Executed Contracts & Policies:** Signed Appointment Letter, Annexure A, Annexure B (Confidentiality & IP Undertaking), Code of Conduct, and POSH Policy Acknowledgement

> **Ongoing & Client-Mandated Documentation Authority:** The Company reserves the right to require submission of any additional statutory, background verification (BGV), medical fitness, police clearance, or client-specific compliance document at any stage during onboarding or employment based on strict employment, regulatory, or client-deployment requirements. Failure to furnish genuine documentation within stipulated timelines—or discovery of any discrepancy, suppression, or falsification—shall constitute material misrepresentation under **Clause 9**, warranting immediate termination for Cause without notice or compensation.`,

  // --------------------------------------------------------------------------
  // 3. CONTRACT EXTENSION LETTER (Renamed + 7–15 Day Deemed Acceptance)
  // --------------------------------------------------------------------------
  extension: `CONTRACT EXTENSION LETTER
| Associate ID | **{{EMP_CODE}}** |
| Date of Issue | **{{TODAY_DATE}}** |
| Client / Deployment Site | **{{CLIENT_NAME}}** — {{LOCATION}} ({{STATE}}) |
| PO / Work Order Reference | **{{PO_NUMBER}}** |
| Extended Contract End Date | **{{CONTRACT_END_DATE}}** |

To,
**{{FULL_NAME}}**
Designation: {{ROLE}}  |  Associate ID: **{{EMP_CODE}}**
Email: {{EMAIL}}

**Subject: Extension / Renewal of Fixed-Term Employment Contract – Associate ID: {{EMP_CODE}}**

Dear **{{FIRST_NAME}}**,

Further to your ongoing deployment at **{{CLIENT_NAME}}** ({{LOCATION}}, {{STATE}}) under Purchase Order **{{PO_NUMBER}}**, **{{AGENCY_NAME}}** is pleased to extend your Fixed-Term Employment Contract through **{{CONTRACT_END_DATE}}** (effective **{{EFFECTIVE_DATE}}**).

1. CONTINUITY OF SERVICE & UNCHANGED TERMS
**1.1. Fixed-Term Extension:** Your extended tenure remains strictly fixed-term in nature, aligned with client work order **{{PO_NUMBER}}**, and shall automatically conclude on **{{CONTRACT_END_DATE}}** unless further extended or renewed in writing prior to expiry.
**1.2. Existing Covenants Apply:** All other terms and conditions of your Appointment Letter—including **Direct Confirmation (No Probation)**, anti-moonlighting exclusivity, confidentiality, IP ownership, POSH compliance, notice period (**{{NOTICE_DAYS}} days**), **3-Day / 7th-Day / 9th-Day Voluntary Abandonment Protocol**, and statutory compliance—shall continue to apply in full force without interruption.
**1.3. Compensation Schedule:** Your monthly Gross Salary remains **INR {{MONTHLY_GROSS}}/-** (Annual CTC: **INR {{ANNUAL_CTC}}**), as summarized below (subject to statutory wage/tax revisions where applicable).

{{SALARY_TABLE}}

2. DEEMED ACCEPTANCE BY CONDUCT (7–15 CALENDAR DAYS / BEFORE EXPIRY)
> **Deemed Acceptance Window:** Please sign and return a duplicate copy (or digitally accept via the Apxio HRMS Associate ESS portal) within **7 to 15 calendar days** from the Date of Issue (and strictly **before your original contract expiry date**). **If you continue to render services, report for duty, or accept remuneration past the original contract end date without submitting a specific written objection to Human Resources at {{HR_EMAIL}} prior to expiry, you shall be conclusively deemed—by conduct under Section 8 of the Indian Contract Act, 1872—to have accepted this Fixed-Term Contract Extension strictly up to {{CONTRACT_END_DATE}}. For the avoidance of doubt, continuation of services under this extension shall not be construed as permanent, regular indefinite, or open-ended employment.**`,

  // --------------------------------------------------------------------------
  // 4. APPRAISAL & COMPENSATION REVISION LETTER
  // --------------------------------------------------------------------------
  appraisal: `APPRAISAL & COMPENSATION REVISION LETTER
| Associate ID | **{{EMP_CODE}}** |
| Date of Issue | **{{TODAY_DATE}}** |
| Effective Date | **{{EFFECTIVE_DATE}}** |
| Client / Work Site | **{{CLIENT_NAME}}** — {{LOCATION}} ({{STATE}}) |

To,
**{{FULL_NAME}}**
Designation: {{ROLE}}  |  Associate ID: **{{EMP_CODE}}**

**Subject: Appraisal & Revised Compensation Structure – Effective {{EFFECTIVE_DATE}}**

Dear **{{FIRST_NAME}}**,

In recognition of your performance and continued contribution during your deployment at **{{CLIENT_NAME}}**, **{{AGENCY_NAME}}** is pleased to revise your compensation structure effective **{{EFFECTIVE_DATE}}**.

1. REVISED COMPENSATION & DISCRETIONARY VARIABLE PAY
**1.1. Revised Gross & Annual CTC:** Your Fixed Gross Monthly Salary stands revised from **INR {{PREVIOUS_GROSS}}** to **INR {{REVISED_GROSS}}**, with Total Annual Cost to Company (CTC) of **INR {{ANNUAL_CTC}}** ({{ANNUAL_CTC_WORDS}}), detailed in **Annexure A** below. All Net Take Home figures remain strictly indicative and vary with applicable statutory deductions, tax regime, and investment declarations.
**1.2. Discretionary Variable Pay:** Any variable pay or performance incentive remains **purely ex-gratia, non-contractual, and contingent upon Company/client performance and your active regular rolls on the payout date**.
**1.3. Continuity of Appointment Terms:** All other terms and conditions of your Appointment Letter (including perpetual confidentiality, IP assignment, POSH, notice period, and disciplinary protocols) remain unchanged and strictly binding. **Your individual compensation is strictly confidential.**

ANNEXURE A — REVISED COMPENSATION & BENEFITS SCHEDULE
{{SALARY_TABLE}}

> **Deemed Acceptance by Conduct (15-Day Window):** Please acknowledge this letter via the Apxio HRMS Associate ESS portal or email **{{HR_EMAIL}}** within **15 (fifteen) calendar days** from the Date of Issue. Continuing to render services or accepting the revised remuneration without written objection within 15 calendar days shall constitute deemed acceptance under **Section 8 of the Indian Contract Act, 1872**.`,

  // --------------------------------------------------------------------------
  // 5. TRANSFER & DEPLOYMENT LETTER (5 Working Days Deemed Acceptance)
  // --------------------------------------------------------------------------
  transfer: `TRANSFER & CLIENT DEPLOYMENT LETTER
| Associate ID | **{{EMP_CODE}}** |
| Date of Issue | **{{TODAY_DATE}}** |
| Effective / Reporting Date | **{{EFFECTIVE_DATE}}** |
| New Client / Work Location | **{{CLIENT_NAME}}** — {{LOCATION}}, {{STATE}} |
| PO / Work Order Reference | **{{PO_NUMBER}}** |

To,
**{{FULL_NAME}}**
Designation: {{ROLE}}  |  Associate ID: **{{EMP_CODE}}**

**Subject: Transfer, Relocation & Client Deployment Order – Effective {{EFFECTIVE_DATE}}**

Dear **{{FIRST_NAME}}**,

Pursuant to **Clause 2.1 (Place of Work, Transferability & Client Deployment)** of your Appointment Letter and current operational requirements, you are hereby transferred and deployed to the following assignment effective **{{EFFECTIVE_DATE}}**:

| Field | Deployment Particulars |
| Client Organization | **{{CLIENT_NAME}}** |
| Work Location & State | **{{LOCATION}}, {{STATE}}** |
| Reporting Manager / SPOC | **{{CLIENT_MANAGER}}** |
| PO / Work Order Ref | **{{PO_NUMBER}}** |
| Reporting Date | **{{EFFECTIVE_DATE}}** |
| Remarks / Special Instructions | {{CUSTOM_REMARK}} |

1. TERMS OF TRANSFER & CO-EMPLOYMENT SAFEGUARD
**1.1. Continuity of Service:** This transfer shall not affect your continuity of service or existing employment tenure with **{{AGENCY_NAME}}**. You remain exclusively on the payroll and administrative control of **{{AGENCY_NAME}}**.
**1.2. Client Workplace Protocols:** You shall strictly adhere to the workplace conduct, shift timings, cybersecurity, safety, and confidentiality protocols of **{{CLIENT_NAME}}**. Applicable state statutory deductions (including Professional Tax and LWF) may adjust based on your new work state (**{{STATE}}**).

2. DEEMED ACCEPTANCE & REPORTING OBLIGATION (5 WORKING DAYS)
> **5 Working Days Acceptance & Reporting Window:** You are required to acknowledge this Transfer & Deployment Order via the Apxio HRMS portal (or email **{{HR_EMAIL}}**) within **5 (five) working days** of issue—and strictly **prior to your reporting date ({{EFFECTIVE_DATE}})**. **Reporting to the new location / client site (or continuing without submitting a written objection to HR within 5 working days) shall constitute deemed acceptance by conduct under Section 8 of the Indian Contract Act, 1872. Any unauthorized refusal or failure to report to the assigned location/client site on or after {{EFFECTIVE_DATE}} shall be treated as unauthorized absence / insubordination attracting Clause 4.2 (Voluntary Abandonment) and Clause 10.3 (Termination for Cause) of your Appointment Letter.**`,

  // --------------------------------------------------------------------------
  // 6. WARNING LETTER (Exact template from 07A_Apxio_Formal_Warning_Letter.docx)
  // --------------------------------------------------------------------------
  warning: `FORMAL WRITTEN WARNING LETTER
| Associate ID | **{{EMP_CODE}}** |
| Date of Issue | **{{TODAY_DATE}}** |
| Warning Level | **{{WARNING_LEVEL}}** |
| Corrective Review Period | **{{REVIEW_DAYS}} Calendar Days from Date of Issue** |

To,
**{{FULL_NAME}}**
Designation: {{ROLE}}  |  Location/Client Site: {{LOCATION}} ({{CLIENT_NAME}})
Last Registered Email: {{EMAIL}}

**Subject: Formal Written Warning regarding {{CLAUSE_VIOLATED}} – Associate ID: {{EMP_CODE}}**

Dear **{{FIRST_NAME}}**,

Following review of your conduct/performance record (and consideration of prior counselling / explanation, if applicable), the Management of **{{AGENCY_NAME}}** hereby issues this **Formal Written Warning** for the following substantiated lapse:

1. PARTICULARS OF SUBSTANTIATED LAPSE
| Field | Factual Particulars |
| Date(s) of Lapse / Incident | **{{INCIDENT_DATE}}** |
| Policy / Clause Violated | **{{CLAUSE_VIOLATED}}** |
| Detailed Description of Facts | {{FACTS_SUMMARY}} |
| Prior Verbal / Written Counselling | {{CUSTOM_REMARK}} |

2. REQUIRED CORRECTIVE ACTION & ESCALATION NOTICE
This letter serves as a formal disciplinary warning intended to give you a structured opportunity to correct the above lapse and maintain standards consistent with your Appointment Letter and Company policies.
**Expected Corrective Action:** Effective immediately, you are required to rectify the above lapse and demonstrate sustained compliance throughout the **{{REVIEW_DAYS}}-day review period**.
> **Consequence of Recurrence:** **Any recurrence of this lapse, failure to meet the above corrective expectations, or any other breach of Company policy will result in escalated disciplinary action—including issuance of a formal Show-Cause Notice and up to Termination of Employment for Cause without notice pay under Clause 10.3 of your Appointment Letter.**

A copy of this Formal Written Warning is being placed in your official personnel file. Should you require any clarification or support to meet these standards, please reach out to Human Resources at **{{HR_EMAIL}}**.`,

  // --------------------------------------------------------------------------
  // 7. 1st SHOW-CAUSE NOTICE (Exact from 07B_Apxio_First_Show_Cause_Notice.docx)
  // --------------------------------------------------------------------------
  showCause: `FIRST SHOW-CAUSE NOTICE
| Associate ID | **{{EMP_CODE}}** |
| Date of Issue | **{{TODAY_DATE}}** |
| Notice Category | **First Show-Cause Notice — Unauthorized Absence (3 Consecutive Working Days) / Policy Breach** |
| Response Deadline | **{{RESPONSE_DEADLINE}}, 05:00 PM IST (Prior to 7th Day / Within 3 Working Days)** |

To,
**{{FULL_NAME}}**
Designation: {{ROLE}}  |  Location/Client Site: {{LOCATION}} ({{CLIENT_NAME}})
Last Registered Email: {{EMAIL}}

**Subject: First Show-Cause Notice regarding {{CLAUSE_VIOLATED}} – Associate ID: {{EMP_CODE}}**

Dear **{{FIRST_NAME}}**,

It has been reported to the Management of **{{AGENCY_NAME}}** that you are allegedly in breach of Company Policy / the terms of your Appointment Letter (including, where applicable, **continuous unapproved absence from duty for 3 consecutive working days** without prior written sanction or medically substantiated intimation):

1. PARTICULARS OF ALLEGATION / UNAUTHORIZED ABSENCE
| Field | Factual Particulars |
| Date(s) of Incident / Absence | **{{INCIDENT_DATE}}** (3 consecutive working days unapproved absence / incident date) |
| Policy / Clause Violated | **{{CLAUSE_VIOLATED}}** |
| Detailed Description of Facts | {{FACTS_SUMMARY}} |
| Prior Verbal / Written Counselling | {{CUSTOM_REMARK}} |

2. FIRST OPPORTUNITY TO EXPLAIN (PRINCIPLES OF NATURAL JUSTICE)
In strict adherence to Principles of Natural Justice, you are hereby called upon to submit a **written explanation showing cause** as to why disciplinary action—up to and including **Termination of Employment for Cause without notice pay under Clause 10.3 / Clause 4.2 of your Appointment Letter**—should not be initiated against you.
**Submission / Resumption Deadline:** Your written explanation (along with any supporting documentary or registered medical evidence) must reach Human Resources at **{{HR_EMAIL}}**—and, in case of unauthorized absence, you must report for duty—on or before **{{RESPONSE_DEADLINE}}** (prior to the **7th day** of continuous unapproved absence).
> **Escalation on Non-Response:** **If you fail to submit a satisfactory written explanation or fail to resume duty within the stipulated timeline, the Company shall issue a Second & Final Show-Cause Notice on the 7th day (or initiate formal domestic inquiry / disciplinary proceedings) in accordance with Clause 4.2, Clause 10.3, and applicable law.**

This notice is dispatched via your last registered email address and residential address (**Speed Post/RPAD**). Pending review, you remain strictly bound by all confidentiality, data security, and conduct obligations. A copy is placed in your official personnel file.`,

  // --------------------------------------------------------------------------
  // 8. 2nd SHOW-CAUSE NOTICE (Exact from 07C_Apxio_Second_Final_Show_Cause_Notice.docx)
  // --------------------------------------------------------------------------
  secondShowCause: `SECOND & FINAL SHOW-CAUSE NOTICE
| Associate ID | **{{EMP_CODE}}** |
| Date of Issue | **{{TODAY_DATE}}** |
| Notice Category | **Second & Final Show-Cause Notice — 7th Day Continuous Unauthorized Absence / Unsatisfactory Reply** |
| Final Response Deadline | **{{RESPONSE_DEADLINE}}, 05:00 PM IST (Final 48 Hours — Prior to 9th Day Termination)** |

To,
**{{FULL_NAME}}**
Designation: {{ROLE}}  |  Location/Client Site: {{LOCATION}} ({{CLIENT_NAME}})
Last Registered Email: {{EMAIL}}

**Subject: SECOND & FINAL SHOW-CAUSE NOTICE – Non-Compliance / Unsatisfactory Response to First Show-Cause Notice dated {{FIRST_SCN_DATE}} – Associate ID: {{EMP_CODE}}**

Dear **{{FIRST_NAME}}**,

Reference is invited to our **First Show-Cause Notice dated {{FIRST_SCN_DATE}}** sent to your last registered email address ({{EMAIL}}) and residential address via **Speed Post/RPAD**. As of today (**the 7th day** of continuous unapproved absence / following review of your response), you have either failed to respond and resume duty, or your explanation has been found prima facie unsatisfactory:

1. CHRONOLOGY & PARTICULARS OF CONTINUED NON-COMPLIANCE
| Field | Factual Particulars |
| First Show-Cause Notice Reference | Issued on **{{FIRST_SCN_DATE}}** (Day 3) via Email & Speed Post/RPAD |
| Policy / Clause Violated | **{{CLAUSE_VIOLATED}}** (Clause 4.2 Voluntary Abandonment / Clause 10.3 For Cause) |
| Current Status (Day 7) | {{FACTS_SUMMARY}} |
| Proposed Action on Failure | **Immediate Ex-Parte Termination for Cause / Abandonment on the 9th Day without notice or pay in lieu thereof** |

2. FINAL OPPORTUNITY BEFORE TERMINATION (DAY 9 CUTOFF)
In final compliance with Principles of Natural Justice and **Clause 4.2 / Clause 10.3** of your Appointment Letter, you are hereby granted **one final opportunity of 48 hours** to report for duty and/or submit a compelling written explanation supported by verifiable documentary or medical proof showing cause why your employment should not be terminated immediately for Cause.
**Strict Final Deadline:** Your final written response (with supporting proof) must reach Human Resources at **{{HR_EMAIL}}**—and in case of unauthorized absence, you must report for duty—on or before **{{RESPONSE_DEADLINE}}**.
> **Automatic Termination on the 9th Day:** **Take formal notice that if you fail to resume duty or fail to furnish a satisfactory written explanation within this final window, the Company shall conclusively presume voluntary abandonment of service (animus deserendi) / inability to refute the charges and shall proceed ex-parte to terminate your employment for Cause effective on the 9th day ({{DAY_9_DATE}}) without any further notice, notice pay, or severance.**

This Second & Final Show-Cause Notice is being dispatched via email and Speed Post/RPAD to your last registered residential address. All confidentiality, IP, and asset-custody obligations remain strictly binding.`,

  // --------------------------------------------------------------------------
  // 9. TERMINATION LETTER (WITHOUT CAUSE — 11A)
  // --------------------------------------------------------------------------
  termination: `LETTER OF TERMINATION OF EMPLOYMENT (WITHOUT CAUSE)
| Associate ID | **{{EMP_CODE}}** |
| Date of Issue | **{{TODAY_DATE}}** |
| Effective Termination Date | **{{EXIT_DATE}}** |
| Termination Ground | **Termination Without Cause (Clause 10.1 — Notice / Pay in Lieu)** |

To,
**{{FULL_NAME}}**
Designation: {{ROLE}}  |  Client / Site: {{CLIENT_NAME}} — {{LOCATION}}
Last Registered Address & Email: {{RESIDENTIAL_ADDRESS}}  |  {{EMAIL}}

**Subject: Termination of Employment (Without Cause) – Associate ID: {{EMP_CODE}}**

Dear **{{FIRST_NAME}}**,

This letter serves as formal written notice that your employment with **{{AGENCY_NAME}}** is hereby terminated **without cause** effective **{{EXIT_DATE}}**, pursuant to **Clause 10.1** of your Appointment Letter.

1. BASIS OF SEPARATION & NOTICE PERIOD SETTLEMENT
**No-Fault Business Separation:** In accordance with Clause 10.1 of your Appointment Letter, your employment is being separated without cause due to **{{CUSTOM_REMARK}}** (role redundancy / client project ramp-down / business restructuring). **This separation is not attributable to any disciplinary misconduct on your part.**
**Notice Period / Pay in Lieu & Garden Leave:** You shall serve your notice period / be placed on paid Garden Leave until **{{EXIT_DATE}}**, OR be paid Gross Salary (statutory wages) in lieu of the unserved notice period, strictly in accordance with **Clause 10.1 and Clause 10.2** of your Appointment Letter.

2. HANDOVER, ASSET RETURN, APPLICABLE DUES & SURVIVING COVENANTS
**Knowledge Transfer & System Access:** You are requested to complete all assigned knowledge transfer and handover formalities by **{{EXIT_DATE}}**. Corporate email, Apxio HRMS, VPN, and Client system access shall be deactivated on your Last Working Day (or immediately upon commencement of Garden Leave).
**Mandatory Asset Return:** You are required to return all Company and Client property (laptop, charger, ID/access cards, SIMs, credentials, documents, and data) to HR/IT on or before **{{EXIT_DATE}}** in good working condition.
**Full & Final (F&F) Settlement, Relieving Letter & Surviving Obligations:** Subject to handover sign-off and asset clearance, your Full & Final Settlement—comprising earned unpaid wages, notice pay in lieu (if applicable), and **only applicable statutory dues, if any** (strictly as mandated under prevailing Indian labour laws, subject to statutory eligibility and less authorized deductions)—shall be processed within applicable statutory timelines, alongside issuance of your Relieving Letter and Experience Certificate. **Perpetual Confidentiality (Clause 5), IP Ownership (Clause 6), Post-Termination Non-Solicitation (Clause 7.2), and Non-Disparagement (Clause 7.3) remain strictly enforceable.**`,

  // --------------------------------------------------------------------------
  // 10. TERMINATION LETTER (FOR CAUSE — 11B)
  // --------------------------------------------------------------------------
  terminationForCause: `LETTER OF TERMINATION OF EMPLOYMENT (FOR CAUSE)
| Associate ID | **{{EMP_CODE}}** |
| Date of Issue | **{{TODAY_DATE}}** |
| Effective Termination Date | **{{EXIT_DATE}}** |
| Termination Ground | **Termination for Cause — Voluntary Abandonment (Day 9 — Clause 4.2) / Proven Misconduct (Clause 10.3)** |

To,
**{{FULL_NAME}}**
Designation: {{ROLE}}  |  Client / Site: {{CLIENT_NAME}} — {{LOCATION}}
Last Registered Address & Email: {{RESIDENTIAL_ADDRESS}}  |  {{EMAIL}}

**Subject: Immediate Termination of Employment for Cause – Associate ID: {{EMP_CODE}}**

Dear **{{FIRST_NAME}}**,

This letter serves as formal written notice that your employment with **{{AGENCY_NAME}}** is hereby **terminated immediately for Cause** effective **{{EXIT_DATE}}**, pursuant to **Clause 10.3 and/or Clause 4.2** of your Appointment Letter.

1. BASIS OF TERMINATION FOR CAUSE & NATURAL JUSTICE RECORD
**Due Process & Grounds:** Following our **First Show-Cause Notice dated {{FIRST_SCN_DATE}}** (issued upon completion of 3 consecutive working days of unapproved absence / initial allegation) and our **Second & Final Show-Cause Notice** (issued on the 7th day via email and Speed Post/RPAD), and upon review of {{FACTS_SUMMARY}}, your employment is **terminated immediately for Cause** on grounds of **{{CLAUSE_VIOLATED}}**.
> **No Notice Pay or Severance:** **In view of termination for Cause / voluntary abandonment of service, no notice period, pay in lieu of notice, variable pay/bonus, or severance compensation is payable.**

2. IMMEDIATE REVOCATION OF ACCESS, ASSET RETURN, APPLICABLE DUES & LEGAL REMEDIES
**Immediate Revocation of Access:** All corporate email, Apxio HRMS, VPN, and Client system access stands **revoked effective immediately**. You are strictly prohibited from representing yourself as an employee or representative of **{{AGENCY_NAME}}**.
**Mandatory Asset Return (Within 48 Hours):** You are directed to return all Company and Client property (laptop, charger, ID/access cards, SIMs, credentials, documents, and data) to HR/IT **within 48 hours** of receipt of this notice. Failure to return Company/Client assets shall entitle the Company to initiate civil/criminal recovery proceedings and adjust recoverable amounts to the extent permitted by law.
**Full & Final Settlement (Only Applicable Statutory Dues) & Surviving Covenants:** Earned unpaid wages up to your last active working day and **only applicable statutory dues, if any** (strictly as mandated by prevailing Indian labour laws, less authorized deductions and subject to statutory forfeiture provisions such as Section 4(6) of the Payment of Gratuity Act, 1972 where applicable), shall be processed subject to asset clearance. Issuance of a Relieving Letter is subject to complete asset return and clearance of dues. **Perpetual Confidentiality (Clause 5), IP Ownership (Clause 6), Post-Termination Non-Solicitation (Clause 7.2), and Non-Disparagement (Clause 7.3) remain strictly enforceable, without prejudice to the Company's legal remedies.**`,

  // --------------------------------------------------------------------------
  // 11. RELIEVING & EXPERIENCE CERTIFICATE
  // --------------------------------------------------------------------------
  relieving: `RELIEVING & EXPERIENCE CERTIFICATE
| Associate ID | **{{EMP_CODE}}** |
| Date of Issue | **{{TODAY_DATE}}** |
| Period of Service | **{{JOINING_DATE}} to {{EXIT_DATE}}** |

**TO WHOMSOEVER IT MAY CONCERN**

This is to certify that **{{FULL_NAME}}** (Associate ID: **{{EMP_CODE}}**) was employed on the regular rolls of **{{AGENCY_NAME}}** from **{{JOINING_DATE}}** to **{{EXIT_DATE}}**, holding the designation of **{{ROLE}}** ({{CATEGORY}}) and deployed at **{{CLIENT_NAME}}** ({{LOCATION}}, {{STATE}}).

**Relieving Confirmation:** **{{FULL_NAME}}** stands formally relieved from the services of **{{AGENCY_NAME}}** effective the close of business hours on **{{EXIT_DATE}}**, subject to completion of handover and clearance formalities. During this tenure, the associate performed assigned responsibilities diligently.

We remind **{{FIRST_NAME}}** that perpetual **Confidentiality (Clause 5)**, **IP Ownership (Clause 6)**, **Non-Solicitation (Clause 7.2)**, and **Non-Disparagement (Clause 7.3)** obligations continue to remain binding post-separation.

We wish **{{FIRST_NAME}}** every success in all future professional endeavours.

For verification inquiries, please contact Human Resources at **{{HR_EMAIL}}** quoting Associate ID **{{EMP_CODE}}**.`,

  // --------------------------------------------------------------------------
  // 12. EMPLOYMENT VERIFICATION & NOC
  // --------------------------------------------------------------------------
  verificationNoc: `EMPLOYMENT VERIFICATION & NO-OBJECTION CERTIFICATE
| Associate ID | **{{EMP_CODE}}** |
| Date of Issue | **{{TODAY_DATE}}** |
| Purpose | **{{CUSTOM_REMARK}}** |

**TO WHOMSOEVER IT MAY CONCERN**

This is to certify that **{{FULL_NAME}}** (Associate ID: **{{EMP_CODE}}**) is currently employed on the active rolls of **{{AGENCY_NAME}}** with effect from **{{JOINING_DATE}}**, currently designated as **{{ROLE}}** ({{CATEGORY}}) and deployed at **{{CLIENT_NAME}}**, **{{LOCATION}}, {{STATE}}**.

| Field | Verified Record |
| Associate Full Name | **{{FULL_NAME}}** |
| Associate ID | **{{EMP_CODE}}** |
| Date of Joining | **{{JOINING_DATE}}** |
| Current Designation | **{{ROLE}}** |
| Deployment Client & Location | **{{CLIENT_NAME}}** — {{LOCATION}}, {{STATE}} |
| Monthly Fixed Gross Salary | **INR {{MONTHLY_GROSS}}/-** (Annual CTC: **INR {{ANNUAL_CTC}}**) |
| Employment Status | **{{STATUS}}** |

This certificate is issued at the request of the associate strictly for **{{CUSTOM_REMARK}}** (address proof / bank / visa / housing verification) without any financial guarantee or liability on the part of **{{AGENCY_NAME}}**.

For independent verification, please write to **{{HR_EMAIL}}** quoting Associate ID **{{EMP_CODE}}**.`,
};
