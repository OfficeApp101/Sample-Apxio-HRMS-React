// ============================================================================
// Apxio HRMS — Multi-File Principal Employer Compliance Audit Pack (.zip)
// Zero-dependency browser-side ZIP generator (CRC-32 + PKZIP STORE format).
// Bundles Cover Sheet (Printable PDF HTML), Form B Wage Register, Attendance
// Muster Roll, Filtered EPFO ECR v2.0, ESIC 6-Col, State PT, LWF/TDS Summary,
// Challan Proof Vault Index, and Form XX Leave with Wages into one .zip file.
// ============================================================================

import type {
  AgencyProfile,
  Associate,
  ClientAccount,
  ComplianceFiling,
  PayrollCycle,
  PayrollCycleStatus,
  PayrollRow,
} from '../types/hrms.types';
import {
  buildEpfoEcrV2,
  buildEsicPortalCsv,
  buildStatePtCsv,
  buildTds24QCsv,
} from './exporters.engine';
import {
  buildFormXxCsv,
  computeOshLeaveWithWages,
} from './attendanceAndLeave.engine';
import { parseCycle, getTodayIso } from '../config/statutory.config';
import { buildZipBlobFromTextEntries, downloadBlobFile } from './zipUtils';
import { csvEsc, escHtml as esc } from './formatters';
import { storageRepo } from '../services/storageRepository';

export interface ZipFileEntry {
  filename: string;
  content: string;
}

// ---------------- Shared PKZIP (STORE) Wrapper ----------------

export { downloadBlobFile };

/** Builds a valid PKZIP archive Blob in-browser with zero external dependencies */
export const buildZipBlob = (entries: ZipFileEntry[]): Blob =>
  buildZipBlobFromTextEntries(entries.map((e) => ({ name: e.filename, content: e.content })));

// ---------------- CSV & HTML Helpers ----------------


const readChallanProofVault = (): Record<string, { challanRef?: string; paidDate?: string; amountPaid?: number; notes?: string }> => {
  try {
    const raw = storageRepo.getItem('apxio_challan_proof_vault_v1');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

// ---------------- Main Audit Pack ZIP Generator ----------------

export interface AuditPackZipParams {
  client: ClientAccount;
  resolvedAssociates: Associate[];
  payrollRows: PayrollRow[];
  compliance: ComplianceFiling[];
  cycle: PayrollCycle;
  cycleStatus: PayrollCycleStatus;
  agency: AgencyProfile;
  fnfLwdMap?: Map<string, string>;
}

export const downloadComplianceAuditPackZip = (
  params: AuditPackZipParams
): { filename: string; fileCount: number; associateCount: number } => {
  const {
    client,
    resolvedAssociates,
    payrollRows,
    compliance,
    cycle,
    cycleStatus,
    agency,
    fnfLwdMap,
  } = params;

  const cliAscs = resolvedAssociates.filter(
    (a) => a.clientId === client.id && a.status !== 'Pre-Joining'
  );
  const ascIdSet = new Set(cliAscs.map((a) => a.id));
  const cliPayroll = payrollRows.filter((r) => ascIdSet.has(r.associateId));
  const vault = readChallanProofVault();
  const calYear = parseCycle(cycle).year || 2026;
  const today = getTodayIso();

  // 01. Form B — Register of Wages (CSV)
  const formBHeader = [
    'EmpCode', 'FullName', 'Designation', 'State', 'PayableDays', 'TotalDays',
    'BasicDA', 'HRA', 'SpecialAllowance', 'OvertimePay', 'VariableIncentive',
    'Arrears', 'EarnedGross', 'EPF_Employee', 'VPF_Employee', 'ESIC_Employee',
    'ProfessionalTax', 'LWF_Employee', 'TDS_192', 'AdvanceRecovery',
    'AdhocRecovery', 'TotalDeductions', 'NetTakeHome', 'BankAccountLast4',
    'IFSC', 'SalaryHold', 'EPF_Employer', 'EPS_Employer', 'EDLI_Admin',
    'ESIC_Employer', 'LWF_Employer', 'TotalEmployerCTC',
  ].join(',');
  const formBRows = cliPayroll.map((r) => {
    const asc = cliAscs.find((a) => a.id === r.associateId);
    return [
      csvEsc(r.empCode), csvEsc(r.fullName), csvEsc(asc?.role ?? ''), csvEsc(r.state),
      r.payableDays, r.totalDays, r.basic, r.hra, r.specialAllowance, r.overtimePay,
      r.variableIncentive, r.arrearsAmount, r.earnedGross, r.epfEmployee, r.vpfEmployee ?? 0,
      r.esicEmployee, r.professionalTax, r.lwfEmployee, r.tdsEstimated, r.advanceRecovery,
      r.adhocRecovery, r.totalDeductions, r.netTakeHome, csvEsc(asc?.bankAccountLast4 ?? ''),
      csvEsc(asc?.ifscCode ?? ''), r.salaryHold ? 'HELD' : 'RELEASED',
      r.epfEmployer, r.epsEmployer, r.edliAndAdmin, r.esicEmployer, r.lwfEmployer,
      r.totalEmployerCTC,
    ].join(',');
  });

  // 02. Attendance Muster Roll (CSV)
  const musterHeader = [
    'EmpCode', 'FullName', 'SiteLocation', 'State', 'TotalDays',
    'PayableDays', 'BillableDays', 'LOP_Days', 'OvertimeHours', 'TimesheetStatus',
  ].join(',');
  const musterRows = cliPayroll.map((r) => {
    const asc = cliAscs.find((a) => a.id === r.associateId);
    const lop = Math.max(0, Number((r.totalDays - r.payableDays).toFixed(1)));
    return [
      csvEsc(r.empCode), csvEsc(r.fullName), csvEsc(asc?.location ?? ''), csvEsc(r.state),
      r.totalDays, r.payableDays, r.billableDays ?? r.payableDays, lop, asc?.overtimeHours ?? 0,
      csvEsc(asc?.timesheetStatus ?? 'Approved'),
    ].join(',');
  });

  // 03. Filtered EPFO ECR v2.0 (.txt)
  const epfoRes = buildEpfoEcrV2(cliPayroll, cliAscs, cycle);

  // 04. Filtered ESIC 6-Col Return (.csv)
  const esicRes = buildEsicPortalCsv(cliPayroll, cliAscs, cycle, fnfLwdMap ?? new Map<string, string>());

  // 05. State Professional Tax (.csv)
  const ptRes = buildStatePtCsv(cliPayroll, cliAscs, cycle);

  // 06. TDS Form 24Q Summary (.csv)
  const tdsRes = buildTds24QCsv(cliPayroll, cliAscs, cycle);

  // 07. LWF & Statutory Bonus Summary (.csv)
  const lwfBonusHeader = 'EmpCode,FullName,State,LWF_Employee,LWF_Employer,BonusLabel,MonthlyBonusProvision,GratuityProvision';
  const lwfBonusRows = cliPayroll.map((r) =>
    [
      csvEsc(r.empCode), csvEsc(r.fullName), csvEsc(r.state),
      r.lwfEmployee, r.lwfEmployer, csvEsc(r.bonusLabel ?? 'Statutory Bonus (8.33%)'),
      r.bonusProvision, r.gratuityProvision,
    ].join(',')
  );

  // 08. Challan Proof Vault Index (.csv)
  const challanHeader = 'Act,Jurisdiction,DueDate,ComputedOrPaidINR,Status,ChallanRef_TRRN_CRN_CIN,Notes';
  const challanRows = compliance.map((c) => {
    const v = vault[c.id];
    return [
      csvEsc(c.act), csvEsc(c.jurisdiction), csvEsc(c.dueDate),
      v?.amountPaid ?? c.amount, csvEsc(v ? 'Filed (Proof Vaulted)' : c.status),
      csvEsc(v?.challanRef ?? c.challanRef ?? ''), csvEsc(v?.notes ?? ''),
    ].join(',');
  });

  // 09. Form XX Leave with Wages Register (.csv)
  const oshRows = cliAscs.map((a) =>
    computeOshLeaveWithWages({
      associateId: a.id,
      empCode: a.empCode,
      fullName: a.fullName,
      clientName: a.clientName,
      role: a.role,
      joiningDate: a.joiningDate,
      calendarYear: calYear,
      basicPlusDaMonthly: a.salaryStructure.basic || Math.round(a.monthlyGross * 0.51),
      daysActuallyWorked: 260,
      previousYearNormalBalance: 0,
      refusedLeaveDays: 0,
      availedInYear: 0,
    })
  );
  const formXxRes = buildFormXxCsv(oshRows, agency, calYear);

  // 10. ESIC General Regulations, 2026 — Form 4 Contractor Employee Register (Reg 24(1A) / CoSS Sec 31(6))
  const form4Header = [
    'PrincipalEmployerName', 'PrincipalEmployerGSTIN', 'ContractorLegalName', 'ContractorESICCode',
    'Cycle', 'EmpCode', 'FullName', 'ESIC_IP_Number', 'SiteLocation', 'State',
    'JoiningDate', 'PayableDays', 'EarnedGrossINR', 'ESIC_Employee_075', 'ESIC_Employer_325',
    'TotalESICContributionINR', 'ExitDate_LWD',
  ].join(',');
  const form4Rows = cliPayroll
    .filter((r) => {
      const asc = cliAscs.find((a) => a.id === r.associateId);
      return Boolean(asc?.esicNumber) || r.esicEmployee > 0 || r.esicEmployer > 0;
    })
    .map((r) => {
      const asc = cliAscs.find((a) => a.id === r.associateId);
      const lwd = fnfLwdMap?.get(r.associateId) ?? '';
      return [
        csvEsc(client.name), csvEsc(client.gstin), csvEsc(agency.legalName), csvEsc(agency.esicCode),
        csvEsc(cycle), csvEsc(r.empCode), csvEsc(r.fullName), csvEsc(asc?.esicNumber ?? ''),
        csvEsc(asc?.location ?? ''), csvEsc(r.state), csvEsc(asc?.joiningDate ?? ''),
        r.payableDays, r.earnedGross, r.esicEmployee, r.esicEmployer,
        r.esicEmployee + r.esicEmployer, csvEsc(lwd),
      ].join(',');
    });

  // Totals for Cover Sheet
  const totGross = cliPayroll.reduce((s, r) => s + r.earnedGross, 0);
  const totNet = cliPayroll.reduce((s, r) => s + r.netTakeHome, 0);
  const totEpf = cliPayroll.reduce((s, r) => s + r.epfEmployee + (r.vpfEmployee ?? 0) + r.epfEmployer + r.epsEmployer + r.edliAndAdmin, 0);
  const totEsic = cliPayroll.reduce((s, r) => s + r.esicEmployee + r.esicEmployer, 0);
  const totPt = cliPayroll.reduce((s, r) => s + r.professionalTax, 0);
  const totLwf = cliPayroll.reduce((s, r) => s + r.lwfEmployee + r.lwfEmployer, 0);
  const totTds = cliPayroll.reduce((s, r) => s + r.tdsEstimated, 0);
  const fmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

  // 00. Printable Official Cover Sheet & Index (HTML -> Print/Save PDF)
  const coverHtml = `<!doctype html><html><head><title>Compliance Audit Pack — ${esc(client.name)} (${esc(cycle)})</title>
    <style>
      @page{size:A4 portrait;margin:14mm}
      body{font-family:Inter,system-ui,sans-serif;color:#0f172a;margin:0;padding:18px;font-size:11px;line-height:1.5}
      .ribbon{height:6px;background:linear-gradient(90deg,#4f46e5,#10b981);margin-bottom:14px;border-radius:4px}
      .hdr{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #4f46e5;padding-bottom:10px;margin-bottom:16px}
      h1{margin:0;font-size:17px;color:#1e1b4b}
      .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:16px}
      .card{border:1px solid #cbd5e1;border-radius:8px;padding:10px;background:#f8fafc}
      .lbl{font-size:9px;text-transform:uppercase;color:#64748b;font-weight:700}
      .val{font-size:15px;font-weight:800;font-family:ui-monospace,monospace;color:#0f172a}
      table{width:100%;border-collapse:collapse;margin-top:8px}
      th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;font-size:10px}
      th{background:#f1f5f9;text-transform:uppercase;font-size:9px;color:#334155}
      .ftr{margin-top:20px;padding-top:10px;border-top:1px solid #cbd5e1;display:flex;justify-content:space-between;font-size:9px;color:#64748b}
    </style></head><body>
    <div class="ribbon"></div>
    <div class="hdr">
      <div>
        <h1>PRINCIPAL EMPLOYER COMPLIANCE AUDIT PACK</h1>
        <div style="color:#475569;font-weight:600;margin-top:2px">${esc(client.name)} • Cycle: ${esc(cycle)} (${esc(cycleStatus)})</div>
        <div style="font-size:9.5px;color:#64748b">Client GSTIN: ${esc(client.gstin)} • State: ${esc(client.state)} • Generated: ${esc(today)}</div>
      </div>
      <div style="text-align:right;font-size:10px">
        <strong>${esc(agency.legalName)}</strong><br/>
        GSTIN: ${esc(agency.gstin)}<br/>
        EPF Code: ${esc(agency.epfEstCode)} | ESIC: ${esc(agency.esicCode)}
      </div>
    </div>
    <div class="grid">
      <div class="card"><div class="lbl">Headcount</div><div class="val">${cliPayroll.length}</div></div>
      <div class="card"><div class="lbl">Earned Gross</div><div class="val">${fmt(totGross)}</div></div>
      <div class="card"><div class="lbl">Net Wages Paid</div><div class="val" style="color:#059669">${fmt(totNet)}</div></div>
      <div class="card"><div class="lbl">EPFO (EE+VPF+ER+EDLI)</div><div class="val">${fmt(totEpf)}</div></div>
      <div class="card"><div class="lbl">ESIC (EE+ER 4.00%)</div><div class="val">${fmt(totEsic)}</div></div>
      <div class="card"><div class="lbl">PT / LWF / TDS</div><div class="val">${fmt(totPt)} / ${fmt(totLwf)} / ${fmt(totTds)}</div></div>
    </div>
    <h3 style="margin:12px 0 4px;font-size:12px;color:#1e1b4b">Package Contents (Included Inside This ZIP)</h3>
    <table>
      <thead><tr><th>File</th><th>Statutory Document / Register</th><th>Rows</th></tr></thead>
      <tbody>
        <tr><td>00_Cover_Sheet_and_Filing_Index.html</td><td>This Cover Sheet &amp; Statutory Summary (Print → Save as PDF)</td><td>Summary</td></tr>
        <tr><td>01_Form_B_Wage_Register.csv</td><td>Form B — Register of Wages (CoW / CLRA)</td><td>${formBRows.length}</td></tr>
        <tr><td>02_Attendance_Muster_Roll.csv</td><td>Attendance Muster Roll (Payable, Billable, LOP &amp; OT)</td><td>${musterRows.length}</td></tr>
        <tr><td>03_EPFO_ECR_v2_Filtered.txt</td><td>EPFO Unified Portal ECR v2.0 (11-column #~#)</td><td>${epfoRes.rowCount}</td></tr>
        <tr><td>04_ESIC_6Col_Return_Filtered.csv</td><td>ESIC Monthly 6-Column Return</td><td>${esicRes.rowCount}</td></tr>
        <tr><td>05_State_PT_Register.csv</td><td>State Professional Tax / PTRC Return</td><td>${ptRes.rowCount}</td></tr>
        <tr><td>06_TDS_Form_24Q_Summary.csv</td><td>TRACES TDS Form 24Q Salary Deduction Summary</td><td>${tdsRes.rowCount}</td></tr>
        <tr><td>07_LWF_and_Bonus_Summary.csv</td><td>State LWF, Statutory Bonus / Ex-Gratia &amp; Gratuity Provision</td><td>${lwfBonusRows.length}</td></tr>
        <tr><td>08_Challan_Proof_Vault_Index.csv</td><td>Recorded Challan Proofs (TRRN / CRN / CIN / BSR / Serial No.)</td><td>${challanRows.length}</td></tr>
        <tr><td>09_Form_XX_Leave_With_Wages.csv</td><td>OSH Code 2020 Sec 32 — Form XX Leave with Wages Register</td><td>${oshRows.length}</td></tr>
        <tr><td>10_ESIC_Form_4_Contractor_Register.csv</td><td>ESIC General Regulations, 2026 — Form 4 Contractor Employee Register (Reg 24(1A) / CoSS Sec 31(6))</td><td>${form4Rows.length}</td></tr>
      </tbody>
    </table>
    <p style="font-size:9.5px;color:#475569;margin-top:12px"><strong>Note:</strong> Attach government-stamped PDF payment receipts downloaded from EPFO, ESIC, State PT, and TRACES portals alongside this package when submitting for Principal Employer invoice clearance.</p>
    <div class="ftr">
      <span>Authorized Signatory: ${esc(agency.signatoryName)} (${esc(agency.signatoryTitle)})</span>
      <span>Verification: ${esc(agency.hrEmail)}</span>
    </div>
    </body></html>`;

  const entries: ZipFileEntry[] = [
    { filename: '00_Cover_Sheet_and_Filing_Index.html', content: coverHtml },
    { filename: '01_Form_B_Wage_Register.csv', content: [formBHeader, ...formBRows].join('\n') },
    { filename: '02_Attendance_Muster_Roll.csv', content: [musterHeader, ...musterRows].join('\n') },
    { filename: '03_EPFO_ECR_v2_Filtered.txt', content: epfoRes.content },
    { filename: '04_ESIC_6Col_Return_Filtered.csv', content: esicRes.content },
    { filename: '05_State_PT_Register.csv', content: ptRes.content },
    { filename: '06_TDS_Form_24Q_Summary.csv', content: tdsRes.content },
    { filename: '07_LWF_and_Bonus_Summary.csv', content: [lwfBonusHeader, ...lwfBonusRows].join('\n') },
    { filename: '08_Challan_Proof_Vault_Index.csv', content: [challanHeader, ...challanRows].join('\n') },
    { filename: '09_Form_XX_Leave_With_Wages.csv', content: formXxRes.content },
    { filename: '10_ESIC_Form_4_Contractor_Register.csv', content: [form4Header, ...form4Rows].join('\n') },
  ];

  const safeCli = client.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const safeCyc = cycle.replace(/\s+/g, '_');
  const filename = `Apxio_Compliance_Audit_Pack_${safeCli}_${safeCyc}.zip`;

  const blob = buildZipBlob(entries);
  downloadBlobFile(filename, blob);

  return { filename, fileCount: entries.length, associateCount: cliPayroll.length };
};
