// ============================================================================
// ApexWork — Joining Kit Forms, Editable Staffing Letters & Payslip Engine
// ============================================================================
import type {
  AgencyProfile,
  Associate,
  AssociateLeaveRecord,
  ClientAccount,
  FnfRecord,
  JoiningKitDocKey,
  MinWagesTable,
  PayrollCycle,
  PayrollRow,
} from '../types/hrms.types';
import { AGENCY_PROFILE, CYCLE_META, DEFAULT_MIN_WAGES_TABLE, getEpfoCeiling, getTodayIso } from '../config/statutory.config';
import { addMonths, getEsicLockLabel, inr, inrToWords, sumStructure } from './formatters';
import { computePayroll } from './payroll.engine';
import { normalizeInsuranceTagLabel, resolveAssociateLeaveBalances } from './leavePolicyLink.engine';
export { inrToWords } from './formatters';
const addCalendarDaysIso = (iso: string, daysToAdd: number): string => {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() + daysToAdd);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const buildSalaryTableText = (
  asc: Associate,
  cycle: PayrollCycle,
  fnfLwd?: string,
  minWagesTable: MinWagesTable = DEFAULT_MIN_WAGES_TABLE
): string => {
  const days = CYCLE_META[cycle].daysInMonth;
  const pr = computePayroll(
    { ...asc, payableDays: days, billableDays: days, totalDays: days, overtimeHours: 0, arrearsAmount: 0 },
    cycle,
    fnfLwd,
    minWagesTable
  );
  const fullStruct = asc.salaryStructure;
  const gross = sumStructure(fullStruct) || asc.monthlyGross;
  const erStat =
    pr.epfEmployer +
    pr.edliAndAdmin +
    pr.esicEmployer +
    pr.lwfEmployer +
    pr.bonusProvision +
    pr.gratuityProvision;
  const totalCtc = gross + erStat + asc.insuranceMonthlyCost;
  const pad = (lbl: string, m: number): string =>
    `${lbl.padEnd(36, ' ')} | ${inr(m).padStart(12, ' ')} | ${inr(m * 12).padStart(14, ' ')}`;
  const lines = [
    `Component                            | Monthly (₹)  | Annual (₹)`,
    `-------------------------------------+--------------+---------------`,
    pad('Basic Salary + DA', fullStruct.basic),
    ...(fullStruct.hra > 0 ? [pad('House Rent Allowance (HRA)', fullStruct.hra)] : []),
    ...(fullStruct.specialAllowance > 0 ? [pad('Special Allowance', fullStruct.specialAllowance)] : []),
    ...fullStruct.customComponents.filter((c) => c.amount > 0).map((c) => pad(c.name, c.amount)),
    `-------------------------------------+--------------+---------------`,
    pad('SUB-TOTAL (A) — MONTHLY GROSS', gross),
    ...(pr.epfEmployer > 0 ? [pad('Employer EPF (12%)', pr.epfEmployer)] : []),
    ...(pr.edliAndAdmin > 0 ? [pad('Employer EDLI & Admin (1%)', pr.edliAndAdmin)] : []),
    ...(pr.esicEmployer > 0 ? [pad('Employer ESIC (3.25%)', pr.esicEmployer)] : []),
    ...(pr.lwfEmployer > 0 ? [pad('Employer LWF Contribution', pr.lwfEmployer)] : []),
    ...(pr.bonusProvision > 0 ? [pad(pr.bonusLabel ?? 'Statutory Bonus (8.33%)', pr.bonusProvision)] : []),
    ...(pr.gratuityProvision > 0 ? [pad('Gratuity Accrual (4.81%)', pr.gratuityProvision)] : []),
    ...(asc.insuranceMonthlyCost > 0
      ? [pad(`Group Insurance (${asc.insuranceTags.map(normalizeInsuranceTagLabel).join('/') || 'GMC/GPA'})`, asc.insuranceMonthlyCost)]
      : []),
    `-------------------------------------+--------------+---------------`,
    pad('TOTAL COST TO COMPANY (A + B)', totalCtc),
    `-------------------------------------+--------------+---------------`,
    ...(pr.epfEmployee > 0 ? [pad('Less: Employee EPF (12%)', pr.epfEmployee)] : []),
    ...((pr.vpfEmployee ?? 0) > 0 ? [pad('Less: Voluntary PF (VPF)', pr.vpfEmployee ?? 0)] : []),
    ...(pr.esicEmployee > 0 ? [pad('Less: Employee ESIC (0.75%)', pr.esicEmployee)] : []),
    ...(pr.professionalTax > 0 ? [pad('Less: State Professional Tax (PT)', pr.professionalTax)] : []),
    ...(pr.lwfEmployee > 0 ? [pad('Less: Employee LWF', pr.lwfEmployee)] : []),
    ...(pr.tdsEstimated > 0 ? [pad('Less: Est. Income Tax TDS', pr.tdsEstimated)] : []),
    pad('EST. EMPLOYEE DEDUCTIONS (C)', pr.totalDeductions),
    pad('ESTIMATED NET TAKE-HOME (A - C)', pr.netTakeHome),
  ];
  return lines.join('\n');
};
export const renderAutoFilledLetter = (
  template: string,
  asc: Associate,
  clients: ClientAccount[],
  fnfs: FnfRecord[],
  cycle: PayrollCycle,
  minWagesTable: MinWagesTable = DEFAULT_MIN_WAGES_TABLE,
  agency: AgencyProfile = AGENCY_PROFILE,
  customOverrides?: Record<string, string>
): string => {
  const cli = clients.find((c) => c.id === asc.clientId) ?? clients[0];
  const fnfRec = fnfs.find((f) => f.associateId === asc.id);
  const nomineesText =
    asc.familyMembers.length > 0
      ? asc.familyMembers
          .map(
            (f) =>
              `• ${f.name} (${f.relationship}, DOB: ${f.dob}) — ${
                f.isNominee ? `Nominee ${f.nomineePercent}%` : 'Dependent'
              }`
          )
          .join('\n')
      : '• To be updated by associate in Form 2';
  const displayId =
    asc.status === 'Pre-Joining' || !asc.empCode
      ? asc.applicationRef || 'PENDING-DAY1'
      : asc.empCode;
  const leavePol = cli?.leavePolicy;
  const days = CYCLE_META[cycle].daysInMonth;
  const fullPr = computePayroll(
    { ...asc, payableDays: days, billableDays: days, totalDays: days, overtimeHours: 0, arrearsAmount: 0 },
    cycle,
    fnfRec?.lastWorkingDay,
    minWagesTable
  );
  const fullStruct = asc.salaryStructure;
  const monthlyGrossNum = sumStructure(fullStruct) || asc.monthlyGross;
  const erStat =
    fullPr.epfEmployer +
    fullPr.edliAndAdmin +
    fullPr.esicEmployer +
    fullPr.lwfEmployer +
    fullPr.bonusProvision +
    fullPr.gratuityProvision;
  const monthlyCtc = monthlyGrossNum + erStat + asc.insuranceMonthlyCost;
  const annualCtc = monthlyCtc * 12;
  const firstName = asc.fullName.trim().split(/\s+/)[0] || asc.fullName;
  const todayIso = getTodayIso();
  const offerValid = addCalendarDaysIso(todayIso, 5);
  const responseDeadline = addCalendarDaysIso(todayIso, 3);
  const day7Date = addCalendarDaysIso(todayIso, 7);
  const day9Date = addCalendarDaysIso(todayIso, 9);
  const probationEnd = addMonths(asc.joiningDate, 6);
  const replacements: Record<string, string> = {
    '{{AGENCY_NAME}}': agency.legalName,
    '{{AGENCY_NAME_UPPER}}': agency.legalName.toUpperCase(),
    '{{AGENCY_CIN}}': agency.cin,
    '{{AGENCY_ADDRESS}}': (agency.registeredOfficeAddress?.trim() || [agency.address1, agency.city, agency.pincode].filter(Boolean).join(', ')).trim() || `${agency.city || 'Mumbai'}`,
    '{{REGISTERED_OFFICE}}': agency.registeredOfficeAddress?.trim() || [agency.address1, agency.city, agency.pincode].filter(Boolean).join(', ') || 'Registered Office (Pending Finalization)',
    '{{EPF_EST_CODE}}': agency.epfEstCode || '—',
    '{{ESIC_CODE}}': agency.esicCode || '—',
    '{{PT_REG_NO}}': agency.ptRegNumber || '—',
    '{{LWF_NO}}': agency.lwfNumber || '—',
    '{{WWF_NO}}': agency.wwfNumber || '—',
    '{{AGENCY_BANK_NAME}}': agency.bankName || '—',
    '{{AGENCY_BANK_AC}}': agency.bankAccountNumber || '—',
    '{{AGENCY_IFSC}}': agency.bankIfsc || '—',
    '{{DEPARTMENT}}': asc.department || asc.category || 'Operations',
    '{{PF_MEMBER_ID}}': asc.pfMemberId || asc.uanNumber || 'Pending Allotment',
    '{{ENCASHMENT_MODE}}': leavePol?.encashmentMode === 'JANUARY_PAYROLL' ? 'Yearly (January Payroll — Fully Taxable)' : 'At Exit Only (F&F)',
    '{{SIGNATORY_NAME}}': agency.signatoryName,
    '{{SIGNATORY_TITLE}}': agency.signatoryTitle,
    '{{HR_EMAIL}}': agency.hrEmail,
    '{{TODAY_DATE}}': getTodayIso(),
    '{{FIRST_NAME}}': firstName,
    '{{EMAIL}}': asc.email || 'Not Provided',
    '{{RESIDENTIAL_ADDRESS}}': asc.residentialAddress || `${asc.location}, ${asc.state}`,
    '{{STATUS}}': asc.status,
    '{{ANNUAL_CTC}}': `${inr(annualCtc)}/-`,
    '{{ANNUAL_CTC_WORDS}}': inrToWords(annualCtc),
    '{{OFFER_VALID_UNTIL}}': `${offerValid}, 05:00 PM IST`,
    '{{PROBATION_END}}': probationEnd,
    '{{EMP_CODE}}': displayId,
    '{{APPLICATION_REF}}': asc.applicationRef || displayId,
    '{{MOBILE_NUMBER}}': asc.mobileNumber || 'Not Provided',
    '{{FULL_NAME}}': asc.fullName,
    '{{ROLE}}': asc.role,
    '{{CATEGORY}}': asc.category,
    '{{SKILL_LEVEL}}': asc.skillLevel,
    '{{ENGAGEMENT_TYPE}}': asc.engagementType,
    '{{CLIENT_NAME}}': asc.clientName,
    '{{LOCATION}}': asc.location,
    '{{STATE}}': asc.state,
    '{{PO_NUMBER}}': asc.poNumber || 'N/A',
    '{{CLIENT_MANAGER}}': asc.clientManager,
    '{{JOINING_DATE}}': asc.joiningDate,
    '{{CONTRACT_END_DATE}}': asc.contractEndDate,
    '{{EXIT_DATE}}': fnfRec?.lastWorkingDay ?? asc.contractEndDate,
    '{{MONTHLY_GROSS}}': inr(sumStructure(asc.salaryStructure)),
    '{{SALARY_TABLE}}': buildSalaryTableText(asc, cycle, fnfRec?.lastWorkingDay, minWagesTable),
    '{{INSURANCE_TAGS}}': asc.insuranceTags.map(normalizeInsuranceTagLabel).join(', ') || 'Standard Policy',
    '{{INSURANCE_COST}}': inr(asc.insuranceMonthlyCost),
    '{{LEAVE_POLICY}}': leavePol
      ? `${leavePol.mode} (${leavePol.casualLeaves} CL / ${leavePol.sickLeaves} SL / ${leavePol.earnedLeaves} EL)`
      : 'State S&E Act (8 CL / 7 SL / 15 EL)',
    '{{PAN}}': asc.panNumber,
    '{{UAN}}': asc.uanNumber,
    '{{ESIC}}': asc.esicNumber ?? 'Not Applicable',
    '{{BANK_LAST4}}': asc.bankAccountLast4,
    '{{IFSC}}': asc.ifscCode,
    '{{NOMINEES_LIST}}': nomineesText,
    '{{FATHER_NAME}}': asc.fatherOrSpouseName || 'Not Provided',
    '{{DOB}}': asc.dob || 'Not Provided',
    '{{GENDER}}': asc.gender || 'Not Specified',
    '{{GROSS_MONTHLY}}': inr(monthlyGrossNum),
    '{{ANNUAL_GROSS}}': inr(monthlyGrossNum * 12),
    '{{MONTHLY_CTC}}': inr(monthlyCtc),
    '{{NET_TAKE_HOME}}': inr(fullPr.netTakeHome),
    '{{BASIC}}': inr(fullStruct.basic),
    '{{HRA}}': inr(fullStruct.hra),
    '{{SPECIAL_ALLOWANCE}}': inr(fullStruct.specialAllowance),
    '{{NOTICE_DAYS}}': String(Math.max(0, Math.round(asc.noticePeriodDays ?? 30))),
    '{{REVIEW_DAYS}}': '30',
    '{{WARNING_LEVEL}}': 'First Written Warning',
    '{{RESPONSE_DEADLINE}}': responseDeadline,
    '{{DAY_7_DATE}}': day7Date,
    '{{DAY_9_DATE}}': day9Date,
    '{{EFFECTIVE_DATE}}': asc.joiningDate || todayIso,
    '{{PREVIOUS_GROSS}}': inr(monthlyGrossNum),
    '{{REVISED_GROSS}}': inr(monthlyGrossNum),
    '{{INCIDENT_DATE}}': todayIso,
    '{{CLAUSE_VIOLATED}}': 'Clause 4.2 Voluntary Abandonment / Clause 8 Code of Conduct',
    '{{FACTS_SUMMARY}}': 'Documented lapse / continuous unapproved absence per HR & Client Manager record.',
    '{{FIRST_SCN_DATE}}': addCalendarDaysIso(todayIso, -4),
    '{{CUSTOM_REMARK}}': 'As per operational and HR policy requirements.',
  };
  if (customOverrides) {
    Object.entries(customOverrides).forEach(([key, val]) => {
      const tok = key.startsWith('{{') ? key : `{{${key}}}`;
      if (val !== undefined && val.trim() !== '') {
        replacements[tok] = val;
      }
    });
  }
  return Object.entries(replacements).reduce((acc, [k, v]) => acc.split(k).join(v), template);
};
export const buildJoiningKitDocument = (
  docKey: JoiningKitDocKey,
  asc: Associate,
  clients: ClientAccount[],
  agency: AgencyProfile = AGENCY_PROFILE
): string => {
  const cli = clients.find((c) => c.id === asc.clientId) ?? clients[0];
  const today = getTodayIso();
  const epfCap = getEpfoCeiling();
  const clientTitle = cli?.name ?? asc.clientName ?? 'Client Organization';
  const nominees =
    asc.familyMembers.length > 0
      ? asc.familyMembers
          .map(
            (f, i) =>
              `  ${i + 1}. ${f.name} | Relation: ${f.relationship} | DOB: ${f.dob} | Nominee Share: ${
                f.isNominee ? `${f.nomineePercent}%` : '0%'
              }`
          )
          .join('\n')
      : '  [No family nominees added yet — update Family & Nominee tab]';
  if (docKey === 'form2') {
    return [
      `EPF SCHEME, 2026 (PARAGRAPH 44) — EPFO E-NOMINATION RECORD & CHECKLIST`,
      `Supersedes Legacy Paper EPF Form 2 (EPF Scheme, 1952 / EPS, 1995)`,
      `====================================================================`,
      `1. Name of Member (Associate) : ${asc.fullName}`,
      `2. Employee Code / UAN        : ${asc.empCode} / ${asc.uanNumber || 'Pending UAN Activation'}`,
      `3. Date of Joining            : ${asc.joiningDate}`,
      `4. Principal Employer / Site  : ${asc.clientName} — ${asc.location} (${asc.state})`,
      `5. PAN / Masked Aadhaar       : ${asc.panNumber} / ${asc.aadhaarMasked}`,
      `--------------------------------------------------------------------`,
      `DECLARED FAMILY & NOMINEE SCHEDULE (FOR PORTAL E-NOMINATION):`,
      nominees,
      `--------------------------------------------------------------------`,
      `MANDATORY EPFO MEMBER PORTAL E-NOMINATION STEPS (NO EMPLOYER APPROVAL NEEDED):`,
      `  1. Log in to EPFO Unified Member Portal (UAN + Password + OTP).`,
      `  2. Ensure Name, DOB, Gender & Bank/IFSC match Aadhaar KYC exactly.`,
      `  3. Go to Manage -> E-Nomination -> Declare Family Status & Add Nominees (Total = 100%).`,
      `  4. Complete Aadhaar OTP e-Sign and download the e-Signed Nomination PDF for your records.`,
      `  5. Statutory Note: Any nomination made before acquiring a family becomes invalid upon marriage/adoption; file a fresh e-Nomination immediately.`,
      `--------------------------------------------------------------------`,
      `Associate Acknowledgement: ______________________   Date: ${today}`,
    ].join('\n');
  }
  if (docKey === 'form11') {
    return [
      `EPF JOINING PARTICULARS (PARA 25, EPF SCHEME 2026) & TAX DECLARATION (FORM 122 / 124)`,
      `Supersedes Legacy EPF Form 11, Form 12B/12BAA & Form 12BB`,
      `====================================================================`,
      `PART A — EPF SCHEME, 2026 (PARAGRAPH 25) JOINING & KYC DECLARATION`,
      `Associate Full Name  : ${asc.fullName} (${asc.empCode})`,
      `Date of Joining      : ${asc.joiningDate}`,
      `UAN Number           : ${asc.uanNumber || 'Fresh Enrolment / Pending Generation'}`,
      `PF Wage Ceiling      : ${asc.pfOnActuals ? 'Actual PF Wages (Voluntary)' : `Statutory Ceiling ${inr(epfCap)} (S.O. 5109(E) ₹25,000/mo)`}`,
      `EPS 8.33% Eligible   : ${asc.epsEligible ? 'Yes' : 'No (Excluded / Age ≥ 58)'}`,
      `PAN / Masked Aadhaar : ${asc.panNumber} / ${asc.aadhaarMasked}`,
      `Bank A/C & IFSC      : XXXX-XXXX-${asc.bankAccountLast4} | ${asc.ifscCode}`,
      `Client Deputation    : ${asc.clientName} (${asc.poNumber})`,
      `--------------------------------------------------------------------`,
      `PART B — INCOME-TAX ACT, 2025 & INCOME-TAX RULES, 2026 (TAX YEAR 2026–27)`,
      `[ ] Tax Regime Choice : Default New Regime (₹75,000 Std. Deduction) / Opt-in Old Regime`,
      `[ ] Form 122 (Replaces Form 12B / 12BAA): Mid-year joiners must submit previous employer salary & TDS details.`,
      `[ ] Form 124 (Replaces Form 12BB — Rule 205): Submit investment & HRA proofs if opting into Old Regime`,
      `    (Must disclose relationship with landlord for HRA; Landlord PAN mandatory if annual rent > ₹1,00,000;`,
      `    50% HRA applies across Mumbai, Delhi, Kolkata, Chennai, Bengaluru, Hyderabad, Pune & Ahmedabad).`,
      `--------------------------------------------------------------------`,
      `UNDERTAKING: I confirm the above KYC, UAN, Bank & Tax declarations are true and accurate.`,
      `Signature of Associate: ______________________   Date: ${today}`,
    ].join('\n');
  }
  if (docKey === 'formF') {
    return [
      `CODE ON SOCIAL SECURITY, 2020 (SEC 55) — FORM III GRATUITY NOMINATION`,
      `Under Rule 32 of the Social Security (Central) Rules, 2026 (Replaces Legacy Form 'F')`,
      `====================================================================`,
      `To: ${agency.legalName} (${agency.city} HQ)`,
      `Employee Name : ${asc.fullName} (${asc.empCode})`,
      `Designation   : ${asc.role} | Type: ${asc.category} (${asc.engagementType})`,
      `Deployed At   : ${asc.clientName}, ${asc.location} (${asc.state})`,
      `Date of Join  : ${asc.joiningDate}${
        asc.continuityDoj ? ` (Continuity DOJ: ${asc.continuityDoj})` : ''
      } | PAN: ${asc.panNumber}`,
      `--------------------------------------------------------------------`,
      `FORM III NOMINEE SCHEDULE (TOTAL SHARE MUST EQUAL 100%):`,
      nominees,
      `--------------------------------------------------------------------`,
      `STATUTORY DECLARATIONS (RULE 32, SOCIAL SECURITY CENTRAL RULES 2026):`,
      `• Fixed-Term Employees (FTE) are eligible for pro-rata gratuity upon completing 1 year of continuous service.`,
      `• If nominating while having no family, a fresh Form III must be submitted within 90 days of acquiring a family.`,
      `• Electronic submission is permitted; Employer shall verify and return an attested duplicate within 30 days.`,
      `--------------------------------------------------------------------`,
      `Associate Signature / Thumb Impression: ___________________   Date: ${today}`,
      `Witness 1 (if thumb impression): ___________________   Witness 2: ___________________`,
      `Employer Verification & Attestation (${agency.signatoryName}): ___________________`,
    ].join('\n');
  }
  if (docKey === 'esicForm1') {
    return [
      `ESIC (GENERAL) REGULATIONS, 2026 — FORM 1 (DECLARATION) & FORM 1C (NOMINATION)`,
      `Under Code on Social Security, 2020 (Supersedes 1950 Regulations; Notified Nov 2026)`,
      `====================================================================`,
      `PART 1 — FORM 1 EMPLOYEE DECLARATION (FOR ELECTRONIC IP CARD — FORM 1A)`,
      `Insured Person (IP) Name : ${asc.fullName} (${asc.empCode})`,
      `ESIC IP Number           : ${asc.esicNumber ?? 'Not Applicable (Gross > ₹21,000 / ₹25,000 PwD)'}`,
      `Contribution Period Lock : ${getEsicLockLabel(asc.esicLockedUntil)}`,
      `Monthly Gross Salary     : ${inr(sumStructure(asc.salaryStructure))}`,
      `Deployment Location      : ${asc.clientName} — ${asc.location}, ${asc.state}`,
      `--------------------------------------------------------------------`,
      `PART 2 — MANDATORY FORM 1C NOMINATION & FAMILY PARTICULARS (REGULATION 78)`,
      nominees,
      `--------------------------------------------------------------------`,
      `STATUTORY NOTES (ESIC GENERAL REGULATIONS, 2026):`,
      `• Written nomination in Form 1C is mandatory at registration and must be updated within 90 days of acquiring a family.`,
      `• Any change in family particulars must be intimated promptly for portal update via Form 1B.`,
      `--------------------------------------------------------------------`,
      `Associate Signature: ______________________   Date: ${today}`,
    ].join('\n');
  }
  return [
    `${agency.tradeName.toUpperCase()} — DPDP PRIVACY NOTICE (SEC 7(i)), NDA, BGV & POSH`,
    `Aligned with Digital Personal Data Protection Act, 2023 & DPDP Rules, 2025 (Rule 3)`,
    `====================================================================`,
    `Associate Name     : ${asc.fullName} (${asc.empCode})`,
    `Role & Category    : ${asc.role} (${asc.category} — ${asc.engagementType})`,
    `Client & Work Site : ${clientTitle} — ${asc.location} (${asc.state})`,
    `PAN / Masked ID    : ${asc.panNumber} / ${asc.aadhaarMasked}`,
    `--------------------------------------------------------------------`,
    `1. EMPLOYEE PRIVACY NOTICE (DPDP ACT 2023 — SECTION 7(i) LEGITIMATE EMPLOYMENT USE):`,
    `   ${agency.legalName} (Data Fiduciary) processes your identity, bank, statutory (EPF/ESIC/PT/LWF/TDS),`,
    `   attendance, insurance, BGV, and client-deployment records strictly for employment & legal compliance.`,
    `   Data Protection / Grievance Contact: ${agency.hrEmail}.`,
    `2. SEPARATE OPTIONAL OPT-IN CONSENT (DPDP ACT 2023 — SECTION 6):`,
    `   [ ] I voluntarily consent to optional non-essential processing (e.g., internal newsletters/wellness apps).`,
    `   (Declining or withdrawing this optional consent does not affect your employment or payroll.)`,
    `3. CONFIDENTIALITY & NON-DISCLOSURE (NDA — IT ACT SEC 43A / 72A):`,
    `   I agree to safeguard all proprietary data, client systems, and credentials of ${clientTitle} & ${agency.legalName}.`,
    `4. BGV AUTHORIZATION & POSH ACKNOWLEDGEMENT:`,
    `   I authorize background verification of identity, education, prior employment & court records, and`,
    `   acknowledge receipt of the Zero-Tolerance POSH & Workplace Safety Policy.`,
    `--------------------------------------------------------------------`,
    `Signed by Associate: ______________________   Date: ${today}`,
  ].join('\n');
};
export const buildPayslipText = (
  asc: Associate,
  pr: PayrollRow,
  cycle: PayrollCycle,
  leavesMap: Record<string, AssociateLeaveRecord>,
  clients: ClientAccount[],
  agency: AgencyProfile = AGENCY_PROFILE
): string => {
  const lv = leavesMap[asc.id] ?? {
    clUsed: 0,
    slUsed: 0,
    elUsed: 0,
    pendingRequests: 0,
    lastLeaveDate: '—',
  };
  const cli = clients.find((c) => c.id === asc.clientId);
  const lvSnap = resolveAssociateLeaveBalances({ associate: asc, clientPolicy: cli?.leavePolicy, leaveRecord: lv });
  const clBal = lvSnap.clBal;
  const slBal = lvSnap.slBal;
  const elBal = lvSnap.elBal;
  return [
    `${agency.legalName.toUpperCase()} — PAYSLIP (${cycle})`,
    `====================================================================`,
    `Associate : ${asc.fullName} (${asc.empCode}) | Type: ${asc.engagementType} | Role: ${asc.role}`,
    `Client    : ${asc.clientName} — ${asc.location} (${asc.state}) | PO: ${asc.poNumber}`,
    `PAN: ${asc.panNumber} | UAN: ${asc.uanNumber} | ESIC: ${asc.esicNumber ?? 'N/A'} | Bank: XXXX${asc.bankAccountLast4} (${asc.ifscCode})`,
    `Paid Days: ${pr.payableDays}/${pr.totalDays} | LOP: ${pr.totalDays - pr.payableDays}d | Leave Bal: CL ${clBal} / SL ${slBal} / EL ${elBal}`,
    `--------------------------------------------------------------------`,
    `EARNINGS: Basic ${inr(pr.basic)} | HRA ${inr(pr.hra)} | Special ${inr(pr.specialAllowance)} | Custom ${inr(pr.customComponents.reduce((s, c) => s + c.amount, 0))} | OT ${inr(pr.overtimePay)} | Var ${inr(pr.variableIncentive)} | Arrears ${inr(pr.arrearsAmount)} => GROSS: ${inr(pr.earnedGross)}${(pr.leaveEncashmentAmount ?? 0) > 0 ? ` (+ Taxable EL Encash ${inr(pr.leaveEncashmentAmount ?? 0)})` : ''}${pr.reimbursementPayout > 0 ? ` (+ Reimb ${inr(pr.reimbursementPayout)})` : ''}`,
    `DEDUCTIONS: EPF (SC Wage ${inr(pr.pfWage)}) ${inr(pr.epfEmployee)}${(pr.vpfEmployee ?? 0) > 0 ? ` | VPF ${inr(pr.vpfEmployee ?? 0)}` : ''} | ESIC (Wage ${inr(pr.esicWage)}) ${inr(pr.esicEmployee)} | PT ${inr(pr.professionalTax)}${pr.ptNote ? ` (${pr.ptNote})` : ''} | LWF ₹${pr.lwfEmployee} (${pr.lwfNote}) | Income Tax TDS (FY26-27 u/s 115BAC) ${inr(pr.tdsEstimated)}${pr.advanceRecovery > 0 ? ` | Adv EMI ${inr(pr.advanceRecovery)}` : ''}${pr.adhocRecovery > 0 ? ` | Ad-Hoc Rec ${inr(pr.adhocRecovery)}` : ''} => TOTAL: ${inr(pr.totalDeductions)}`,
    `--------------------------------------------------------------------`,
    `NET TAKE-HOME PAY: ${inr(pr.netTakeHome)} ${pr.salaryHold ? `(ON HOLD — ${asc.salaryHoldReason})` : ''}`,
    `EMPLOYER CTC: ${inr(pr.totalEmployerCTC)} (ER EPF ${inr(pr.epfEmployer)} [EPS ${inr(pr.epsEmployer)} + Diff ${inr(pr.epfDiffEmployer)}] + EDLI ${inr(pr.edliAndAdmin)} + ER ESIC ${inr(pr.esicEmployer)} + ER LWF ₹${pr.lwfEmployer} + Insurance ${inr(pr.insuranceCost)})`,
  ].join('\n');
};