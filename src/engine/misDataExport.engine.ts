// ============================================================================
// Apxio HRMS — Master MIS Data Export & Client FY Compliance ZIP Engine
// Zero external dependencies: builds RFC-4180 CSVs & standard STORE .zip files
// ============================================================================
import type {
  Associate,
  AssociateLeaveRecord,
  AtsCandidate,
  AuditLogEntry,
  ClientAccount,
  ClientInvoice,
  ComplianceFiling,
  CreditDebitNote,
  DnrBlacklistEntry,
  ExtensionRecord,
  FnfRecord,
  PayrollCycle,
  PayrollRow,
  RedeploymentRecord,
  ReimbursementClaim,
  SalaryAdvance,
  SalaryRevisionRecord,
  SupportFlag,
} from '../types/hrms.types';
import type { ClientRequisition } from '../services/requisitions.store';
import { buildZipBlobFromTextEntries, downloadBlobFile } from './zipUtils';
import { csvEsc } from './formatters';
import { getCycleMeta, getTodayIso } from '../config/statutory.config';
import type { DailyAttendanceRecordMap } from './attendanceAndLeave.engine';
export interface CsvExportResult {
  filename: string;
  content: string;
  rowCount: number;
}
export interface ZipEntryInput {
  name: string;
  content: string;
}
const toCsv = (headers: string[], rows: unknown[][]): string => {
  const lines = [headers.map(csvEsc).join(',')];
  rows.forEach((r) => lines.push(r.map(csvEsc).join(',')));
  return lines.join('\r\n');
};
// Shared PKZIP (STORE) Wrappers (delegated to ./zipUtils)
export const buildTextZipBlob = (entries: ZipEntryInput[]): Blob =>
  buildZipBlobFromTextEntries(entries);
export const triggerZipDownload = (filename: string, entries: ZipEntryInput[]): void => {
  downloadBlobFile(filename, buildTextZipBlob(entries), 60_000);
};
const safeTag = (v: string): string => v.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
// ============================================================================
// INDIVIDUAL DATASET CSV BUILDERS
// ============================================================================
export const buildClientsMasterCsv = (
  clients: ClientAccount[],
  associates: Associate[],
  scopeTag: string
): CsvExportResult => {
  const headers = [
    'ClientCode',
    'ClientName',
    'Status',
    'Industry',
    'GSTIN',
    'PAN',
    'State',
    'OnboardingDate',
    'AttendanceCycleStartDay',
    'PaymentTermsDays',
    'TDSSection',
    'TDSRatePct',
    'ServiceFeeType',
    'SourcingMarkupPct',
    'TransferMarkupPct',
    'ContactName',
    'ContactEmail',
    'LocationsCount',
    'TotalPOs',
    'ActiveAssociates',
    'ExitDate',
    'ExitReason',
  ];
  const rows = clients.map((c) => {
    const activeCnt = associates.filter(
      (a) => a.clientId === c.id && a.status !== 'Pre-Joining' && a.status !== 'Exited'
    ).length;
    const poCnt = c.workLocations.reduce((s, l) => s + l.pos.length, 0);
    return [
      c.clientCode ?? '',
      c.name,
      c.status ?? 'Active',
      c.industry,
      c.gstin,
      c.panNumber,
      c.state,
      c.onboardingDate ?? '',
      c.attendanceCycleStartDay ?? 1,
      c.paymentTermsDays,
      c.tdsSection,
      c.tdsRate,
      c.serviceFeeType,
      c.markupPercent,
      c.transferMarkupPercent,
      c.contactName,
      c.contactEmail,
      c.workLocations.length,
      poCnt,
      activeCnt,
      c.exitDate ?? '',
      c.exitReason ?? '',
    ];
  });
  return {
    filename: `Apxio_MIS_Clients_Master_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildClientPosRegisterCsv = (
  clients: ClientAccount[],
  scopeTag: string
): CsvExportResult => {
  const headers = [
    'ClientCode',
    'ClientName',
    'Location',
    'City',
    'State',
    'SEZ_LUT',
    'POType',
    'PONumber',
    'ExpiryDate',
    'POBudgetINR',
    'POUtilizedINR',
    'BurnPct',
  ];
  const rows: unknown[][] = [];
  clients.forEach((c) => {
    c.workLocations.forEach((loc) => {
      loc.pos.forEach((po) => {
        const burn = po.poBudget > 0 ? Math.round((po.poUtilized / po.poBudget) * 100) : 0;
        rows.push([
          c.clientCode ?? '',
          c.name,
          loc.label,
          loc.city,
          loc.state,
          loc.isSezLut ? 'Yes' : 'No',
          po.poType,
          po.poNumber,
          po.poExpiryDate,
          po.poBudget,
          po.poUtilized,
          `${burn}%`,
        ]);
      });
    });
  });
  return {
    filename: `Apxio_MIS_Client_Sites_POs_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildAssociatesMasterCsv = (
  associates: Associate[],
  mode: 'confirmed' | 'prejoining',
  scopeTag: string
): CsvExportResult => {
  const pool = associates.filter((a) =>
    mode === 'prejoining' ? a.status === 'Pre-Joining' : a.status !== 'Pre-Joining'
  );
  const headers = [
    'EmpCode',
    'ApplicationRef',
    'FullName',
    'Status',
    'Gender',
    'DOB',
    'Mobile',
    'Email',
    'ClientName',
    'Location',
    'State',
    'PONumber',
    'Role',
    'Category',
    'SkillLevel',
    'EngagementType',
    'DOJ',
    'ContractEndDate',
    'Basic',
    'HRA',
    'SpecialAllowance',
    'MonthlyGross',
    'MonthlyBillRate',
    'PAN',
    'UAN',
    'ESICNo',
    'BankAccountLast4',
    'IFSC',
    'BGVCleared',
    'Recruiter',
  ];
  const rows = pool.map((a) => [
    a.empCode,
    a.applicationRef ?? '',
    a.fullName,
    a.status,
    a.gender,
    a.dob ?? '',
    a.mobileNumber ?? '',
    a.email ?? '',
    a.clientName,
    a.location,
    a.state,
    a.poNumber,
    a.role,
    a.category,
    a.skillLevel,
    a.engagementType,
    a.joiningDate,
    a.contractEndDate,
    a.salaryStructure.basic,
    a.salaryStructure.hra,
    a.salaryStructure.specialAllowance,
    a.monthlyGross,
    a.monthlyBillRate,
    a.panNumber,
    a.uanNumber,
    a.esicNumber ?? '',
    a.bankAccountLast4,
    a.ifscCode,
    a.docs.bgvCleared ? 'Yes' : 'No',
    a.recruiterName ?? '',
  ]);
  return {
    filename: `Apxio_MIS_${mode === 'prejoining' ? 'PreJoiners' : 'Associates_Master'}_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildPayrollRegisterCsv = (
  payrollRows: PayrollRow[],
  cycle: PayrollCycle,
  scopeTag: string
): CsvExportResult => {
  const headers = [
    'Cycle',
    'EmpCode',
    'FullName',
    'ClientName',
    'State',
    'PayableDays',
    'TotalDays',
    'Basic',
    'HRA',
    'SpecialAllowance',
    'OvertimePay',
    'Arrears',
    'EarnedGross',
    'EE_EPF',
    'EE_ESIC',
    'PT',
    'LWF_EE',
    'TDS',
    'AdvanceRecovery',
    'TotalDeductions',
    'NetTakeHome',
    'ER_EPF_Total',
    'ER_ESIC',
    'InsuranceCost',
    'TotalEmployerCTC',
    'BillAmount',
    'MarginINR',
  ];
  const rows = payrollRows.map((r) => [
    cycle,
    r.empCode,
    r.fullName,
    r.clientName,
    r.state,
    r.payableDays,
    r.totalDays,
    r.basic,
    r.hra,
    r.specialAllowance,
    r.overtimePay,
    r.arrearsAmount,
    r.earnedGross,
    r.epfEmployee,
    r.esicEmployee,
    r.professionalTax,
    r.lwfEmployee,
    r.tdsEstimated,
    r.advanceRecovery,
    r.totalDeductions,
    r.netTakeHome,
    r.epfEmployer + r.edliAndAdmin,
    r.esicEmployer,
    r.insuranceCost,
    r.totalEmployerCTC,
    r.billAmount,
    r.billAmount - r.totalEmployerCTC,
  ]);
  return {
    filename: `Apxio_MIS_Payroll_${safeTag(cycle)}_${safeTag(scopeTag)}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildLeavesRegisterCsv = (
  associates: Associate[],
  leavesMap: Record<string, AssociateLeaveRecord>,
  scopeTag: string
): CsvExportResult => {
  const pool = associates.filter((a) => a.status !== 'Pre-Joining');
  const headers = ['EmpCode', 'FullName', 'ClientName', 'CL_Used', 'SL_Used', 'EL_Used', 'PendingRequests', 'LastLeaveDate'];
  const rows = pool.map((a) => {
    const lv = leavesMap[a.id];
    return [
      a.empCode,
      a.fullName,
      a.clientName,
      lv?.clUsed ?? 0,
      lv?.slUsed ?? 0,
      lv?.elUsed ?? 0,
      lv?.pendingRequests ?? 0,
      lv?.lastLeaveDate ?? '—',
    ];
  });
  return {
    filename: `Apxio_MIS_Leaves_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildClaimsRegisterCsv = (
  claims: ReimbursementClaim[],
  scopeTag: string
): CsvExportResult => {
  const headers = ['ClaimId', 'AssociateName', 'ClientName', 'Category', 'BillDate', 'Amount', 'GSTAmount', 'Total', 'BillableToClient', 'PayoutMode', 'Status', 'ReceiptRef', 'Notes'];
  const rows = claims.map((c) => [
    c.id,
    c.associateName,
    c.clientName,
    c.category === 'Other' && c.customCategory ? `Other - ${c.customCategory}` : c.category,
    c.billDate,
    c.amount,
    c.gstAmount,
    c.amount + c.gstAmount,
    c.billableToClient ? 'Yes' : 'No',
    c.payoutMode,
    c.status,
    c.receiptRef,
    c.notes ?? '',
  ]);
  return {
    filename: `Apxio_MIS_Reimbursements_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildAdvancesRegisterCsv = (
  advances: SalaryAdvance[],
  scopeTag: string
): CsvExportResult => {
  const headers = ['AdvanceId', 'EmpCode', 'AssociateName', 'ClientName', 'Type', 'IssueDate', 'Principal', 'MonthlyEMI', 'Recovered', 'Balance', 'Status', 'Reason'];
  const rows = advances.map((a) => [
    a.id,
    a.empCode,
    a.associateName,
    a.clientName,
    a.type,
    a.issueDate,
    a.principalAmount,
    a.monthlyEmi,
    a.recoveredAmount,
    Math.max(0, a.principalAmount - a.recoveredAmount),
    a.status,
    a.reason,
  ]);
  return {
    filename: `Apxio_MIS_Advances_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildFnfRegisterCsv = (fnfs: FnfRecord[], scopeTag: string): CsvExportResult => {
  const headers = ['FnfId', 'EmpCode', 'FullName', 'ClientName', 'ExitReason', 'ExitMode', 'LWD', 'WorkedDays', 'UnavailedEL', 'NoticeShortfall', 'BonusAmount', 'PendingReimb', 'Status'];
  const rows = fnfs.map((f) => [
    f.id,
    f.empCode,
    f.fullName,
    f.clientName,
    f.exitReason,
    f.exitMode ?? 'Clean Exit',
    f.lastWorkingDay,
    f.workedDaysInExitMonth,
    f.unavailedLeaveDays,
    f.noticeShortfallDays,
    f.bonusAmount,
    f.pendingReimbursements,
    f.status,
  ]);
  return {
    filename: `Apxio_MIS_FnF_Settlements_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildExtensionsRegisterCsv = (
  extensions: ExtensionRecord[],
  scopeTag: string
): CsvExportResult => {
  const headers = ['ExtensionId', 'EmpCode', 'AssociateName', 'ClientName', 'PreviousEndDate', 'NewEndDate', 'POReference', 'ApprovedOn'];
  const rows = extensions.map((e) => [
    e.id,
    e.empCode,
    e.associateName,
    e.clientName,
    e.previousEndDate,
    e.newEndDate,
    e.poReference,
    e.approvedOn,
  ]);
  return {
    filename: `Apxio_MIS_Contract_Extensions_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildRevisionsRegisterCsv = (
  revisions: SalaryRevisionRecord[],
  scopeTag: string
): CsvExportResult => {
  const headers = ['RevisionId', 'EmpCode', 'AssociateName', 'ClientName', 'EffectiveDate', 'PrevGross', 'RevisedGross', 'PrevCTC', 'RevisedCTC', 'RevisedBillRate', 'HikePct', 'Reason', 'ApprovedOn'];
  const rows = revisions.map((r) => [
    r.id,
    r.empCode,
    r.associateName,
    r.clientName,
    r.effectiveDate,
    r.previousGross,
    r.revisedGross,
    r.previousCtc,
    r.revisedCtc,
    r.revisedBillRate,
    `${r.hikePercent}%`,
    r.reason,
    r.approvedOn,
  ]);
  return {
    filename: `Apxio_MIS_Salary_Revisions_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildRedeploymentsRegisterCsv = (
  redeployments: RedeploymentRecord[],
  scopeTag: string
): CsvExportResult => {
  const headers = ['RedeploymentId', 'EmpCode', 'AssociateName', 'FromClient', 'FromLocation', 'ToClient', 'ToLocation', 'ToState', 'ToPO', 'EffectiveDate', 'RevisedBillRate', 'Notes'];
  const rows = redeployments.map((r) => [
    r.id,
    r.empCode,
    r.associateName,
    r.fromClientName,
    r.fromLocation,
    r.toClientName,
    r.toLocation,
    r.toState,
    r.toPoNumber,
    r.effectiveDate,
    r.revisedBillRate,
    r.notes,
  ]);
  return {
    filename: `Apxio_MIS_Redeployments_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildRequisitionsRegisterCsv = (
  requisitions: ClientRequisition[],
  scopeTag: string
): CsvExportResult => {
  const headers = ['ReqCode', 'ClientName', 'RoleTitle', 'Location', 'Openings', 'BudgetCTC', 'Priority', 'TargetDate', 'Status', 'AssignedRecruiter', 'AssignedHROps', 'RequestedByClient', 'Notes'];
  const rows = requisitions.map((r) => [
    r.reqCode,
    r.clientName,
    r.roleTitle,
    r.location,
    r.openings,
    r.budgetMonthlyCtc,
    r.priority,
    r.targetDate,
    r.status,
    r.assignedRecruiter ?? '',
    r.assignedHrOps ?? '',
    r.requestedByClient ? 'Yes' : 'No',
    r.budgetNote ?? '',
  ]);
  return {
    filename: `Apxio_MIS_Hiring_Requests_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildAtsCandidatesCsv = (
  candidates: AtsCandidate[],
  scopeTag: string
): CsvExportResult => {
  const headers = ['ApplicationRef', 'ReqCode', 'FullName', 'Mobile', 'Email', 'ClientName', 'Role', 'Location', 'State', 'Stage', 'Recruiter', 'OfferedSalary', 'SalaryMode', 'ExpectedDOJ', 'DropReason'];
  const rows = candidates.map((c) => [
    c.applicationRef,
    c.requisitionCode ?? '',
    c.fullName,
    c.mobileNumber,
    c.email ?? '',
    c.clientName,
    c.role,
    c.location ?? '',
    c.state,
    c.stage,
    c.recruiterName,
    c.offeredSalaryAmount ?? c.expectedMonthlyGross,
    c.salaryMode ?? 'gross',
    c.expectedDoj ?? '',
    c.dropReason ?? '',
  ]);
  return {
    filename: `Apxio_MIS_ATS_Candidates_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildInvoicesRegisterCsv = (
  invoices: ClientInvoice[],
  scopeTag: string
): CsvExportResult => {
  const headers = ['InvoiceNo', 'ClientName', 'Category', 'BillingMonth', 'IssueDate', 'DueDate', 'PONumber', 'TaxableValue', 'GSTType', 'GSTAmount', 'TotalAmount', 'PaidPlusTDS', 'Outstanding', 'WorkflowStage', 'IRNStatus'];
  const rows = invoices.map((inv) => {
    const settled = inv.payments.reduce((s, p) => s + p.amount + p.tdsDeducted, 0);
    return [
      inv.invoiceNo,
      inv.clientName,
      inv.category,
      inv.billingMonth,
      inv.issueDate,
      inv.dueDate,
      inv.poNumber ?? '',
      inv.taxableValue,
      inv.gstType,
      inv.gstAmount,
      inv.totalAmount,
      settled,
      Math.max(0, inv.totalAmount - settled),
      inv.workflowStage ?? 'Final IRN',
      inv.irnStatus,
    ];
  });
  return {
    filename: `Apxio_MIS_Client_Invoices_AR_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildNotesRegisterCsv = (
  notes: CreditDebitNote[],
  scopeTag: string
): CsvExportResult => {
  const headers = ['NoteNo', 'Type', 'InvoiceNo', 'ClientName', 'Category', 'IssueDate', 'TaxableAmount', 'GSTAmount', 'TotalAmount', 'Reason', 'IRNStatus'];
  const rows = notes.map((n) => [
    n.noteNo,
    n.type,
    n.invoiceNo,
    n.clientName,
    n.category,
    n.issueDate,
    n.taxableAmount,
    n.gstAmount,
    n.totalAmount,
    n.reason,
    n.irnStatus,
  ]);
  return {
    filename: `Apxio_MIS_Credit_Debit_Notes_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildComplianceRegisterCsv = (
  compliance: ComplianceFiling[],
  scopeTag: string
): CsvExportResult => {
  const headers = ['FilingId', 'ActAndPeriod', 'Jurisdiction', 'DueDate', 'AmountINR', 'Status', 'ChallanTRRNRef'];
  const rows = compliance.map((c) => [
    c.id,
    c.act,
    c.jurisdiction,
    c.dueDate,
    c.amount,
    c.status,
    c.challanRef,
  ]);
  return {
    filename: `Apxio_MIS_Compliance_Filings_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildFlagsRegisterCsv = (flags: SupportFlag[], scopeTag: string): CsvExportResult => {
  const headers = ['TicketNo', 'Channel', 'Category', 'Priority', 'Status', 'Title', 'ClientName', 'RaisedBy', 'AssignedRole', 'CreatedAt'];
  const rows = flags.map((f) => [
    f.ticketNo,
    f.channel,
    f.category,
    f.priority,
    f.status,
    f.title,
    f.clientName ?? '',
    f.raisedByName,
    f.assignedToRole,
    f.createdAt,
  ]);
  return {
    filename: `Apxio_MIS_Support_Flags_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildDnrWatchlistCsv = (
  dnrList: DnrBlacklistEntry[],
  scopeTag: string
): CsvExportResult => {
  const headers = ['EmpCode', 'FullName', 'PAN', 'Mobile', 'Reason', 'FlaggedOn', 'FlaggedBy'];
  const rows = dnrList.map((d) => [
    d.empCode,
    d.fullName,
    d.panNumber,
    d.mobileNumber,
    d.reason,
    d.flaggedOn,
    d.flaggedBy,
  ]);
  return {
    filename: `Apxio_MIS_DNR_Watchlist_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildAuditLogsCsv = (auditLogs: AuditLogEntry[], scopeTag: string): CsvExportResult => {
  const headers = ['Timestamp', 'Cycle', 'Actor', 'Action'];
  const rows = auditLogs.map((a) => [a.timestamp, a.cycle, a.actor, a.action]);
  return {
    filename: `Apxio_MIS_Audit_Logs_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildCoreTeamMasterCsv = (
  coreStaff: Associate[],
  scopeTag: string
): CsvExportResult => {
  const headers = [
    'EmpCode',
    'ApplicationRef',
    'FullName',
    'Status',
    'Gender',
    'DOB',
    'Mobile',
    'Email',
    'Department',
    'Role',
    'Location',
    'State',
    'DOJ',
    'Basic',
    'HRA',
    'SpecialAllowance',
    'MonthlyGross',
    'PAN',
    'UAN',
    'ESICNo',
    'BankAccountLast4',
    'IFSC',
  ];
  const rows = coreStaff.map((s) => [
    s.empCode,
    s.applicationRef ?? '',
    s.fullName,
    s.status,
    s.gender,
    s.dob ?? '',
    s.mobileNumber ?? '',
    s.email ?? '',
    s.department || 'Core Team',
    s.role,
    s.location,
    s.state,
    s.joiningDate,
    s.salaryStructure.basic,
    s.salaryStructure.hra,
    s.salaryStructure.specialAllowance,
    s.monthlyGross,
    s.panNumber,
    s.uanNumber,
    s.esicNumber ?? '',
    s.bankAccountLast4,
    s.ifscCode,
  ]);
  return {
    filename: `Apxio_MIS_CoreTeam_Master_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export const buildAdvisorsPayoutMisCsv = (
  advisors: Associate[],
  scopeTag: string
): CsvExportResult => {
  const headers = [
    'AdvisorCode',
    'FullName',
    'Role',
    'MappedClient',
    'State',
    'MonthlyRetainerINR',
    'GSTRegistered',
    'TDS194JRatePct',
    'PAN',
    'ContractEndDate',
    'Status',
  ];
  const rows = advisors.map((a) => [
    a.empCode,
    a.fullName,
    a.role,
    a.clientName || 'Internal Advisory',
    a.state,
    a.monthlyRetainerFee ?? a.monthlyGross,
    a.consultantGstRegistered ? 'Yes' : 'No',
    a.tds194jRate ?? 10,
    a.panNumber,
    a.contractEndDate,
    a.status,
  ]);
  return {
    filename: `Apxio_MIS_Advisors_194J_${safeTag(scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export type WorkforceKind = 'Core Team' | 'Associate';
export interface UnifiedAttendanceRow {
  workforceType: WorkforceKind;
  cycle: PayrollCycle;
  empCode: string;
  fullName: string;
  status: string;
  clientOrEntity: string;
  departmentOrCategory: string;
  role: string;
  location: string;
  state: string;
  joiningDate: string;
  mobile: string;
  email: string;
  totalDays: number;
  payableDays: number;
  billableDays: number;
  lopDays: number;
  overtimeHours: number;
  presentDaysGrid: number;
  halfDaysGrid: number;
  leaveDaysGrid: number;
  absentDaysGrid: number;
  weeklyOffDaysGrid: number;
  holidayDaysGrid: number;
  workedHolidaysGrid: number;
  workedWeeklyOffsGrid: number;
  nightShiftDaysGrid: number;
  eveningShiftDaysGrid: number;
  compOffEarnedGrid: number;
  punchInDaysGrid: number;
  totalWorkedHoursGrid: number;
  timesheetStatus: string;
  dailyStatusLog: string;
}
export const buildUnifiedAttendanceRows = (params: {
  activeCycle: PayrollCycle;
  associates: Associate[];
  coreStaff: Associate[];
  dailyAttendanceMap?: DailyAttendanceRecordMap;
  workforceFilter?: 'ALL' | WorkforceKind;
}): UnifiedAttendanceRow[] => {
  const { activeCycle, associates, coreStaff, dailyAttendanceMap, workforceFilter = 'ALL' } = params;
  const cycleDays = getCycleMeta(activeCycle).daysInMonth;
  const cycleGrid = dailyAttendanceMap?.[activeCycle] ?? {};
  const toRow = (m: Associate, kind: WorkforceKind): UnifiedAttendanceRow => {
    const grid = cycleGrid[m.id] ?? {};
    let presentDaysGrid = 0;
    let halfDaysGrid = 0;
    let leaveDaysGrid = 0;
    let absentDaysGrid = 0;
    let weeklyOffDaysGrid = 0;
    let holidayDaysGrid = 0;
    let workedHolidaysGrid = 0;
    let workedWeeklyOffsGrid = 0;
    let nightShiftDaysGrid = 0;
    let eveningShiftDaysGrid = 0;
    let compOffEarnedGrid = 0;
    let punchInDaysGrid = 0;
    let totalWorkedMinutes = 0;
    let gridOtHours = 0;
    const sortedDates = Object.keys(grid).sort();
    const dayLogs: string[] = [];
    sortedDates.forEach((iso) => {
      const entry = grid[iso];
      if (!entry) return;
      if (entry.status === 'P' || entry.status === 'OT') presentDaysGrid += 1;
      else if (entry.status === 'HD') halfDaysGrid += 1;
      else if (entry.status === 'L') leaveDaysGrid += 1;
      else if (entry.status === 'A') absentDaysGrid += 1;
      else if (entry.status === 'WO') {
        weeklyOffDaysGrid += 1;
        if (entry.workedOnHoliday) workedWeeklyOffsGrid += 1;
      } else if (entry.status === 'H') {
        holidayDaysGrid += 1;
        if (entry.workedOnHoliday) workedHolidaysGrid += 1;
      }
      if (entry.shiftType === 'Night') nightShiftDaysGrid += 1;
      else if (entry.shiftType === 'Evening') eveningShiftDaysGrid += 1;
      if (entry.compOffEarned) compOffEarnedGrid += 1;
      if (entry.punchInTime) punchInDaysGrid += 1;
      if (entry.workedMinutes) totalWorkedMinutes += Number(entry.workedMinutes) || 0;
      if (entry.otHours) gridOtHours += Number(entry.otHours) || 0;
      const dayNum = iso.slice(-2);
      const punch =
        entry.punchInTime || entry.punchOutTime
          ? `(${entry.punchInTime || '--'}-${entry.punchOutTime || '--'})`
          : '';
      const ot = entry.otHours ? `+${entry.otHours}h` : '';
      const mode = entry.workMode ? `[${entry.workMode}]` : '';
      dayLogs.push(`${dayNum}:${entry.status}${punch}${ot}${mode}`);
    });
    const totalDays = m.totalDays || cycleDays;
    const payableDays = Math.min(totalDays, Math.max(0, m.payableDays ?? totalDays));
    const billableDays =
      kind === 'Core Team'
        ? payableDays
        : Math.min(totalDays, Math.max(0, m.billableDays ?? payableDays));
    const lopDays = Math.max(0, Number((totalDays - payableDays).toFixed(2)));
    const overtimeHours = Math.max(Number(m.overtimeHours) || 0, gridOtHours);
    return {
      workforceType: kind,
      cycle: activeCycle,
      empCode: m.empCode || m.applicationRef || 'DRAFT',
      fullName: m.fullName,
      status: m.status,
      clientOrEntity: kind === 'Core Team' ? 'Apxio Internal (Core Team)' : m.clientName || 'Unassigned',
      departmentOrCategory: kind === 'Core Team' ? m.department || 'Core Team' : m.category || 'General Staffing',
      role: m.role || '',
      location: m.location || '',
      state: m.state || '',
      joiningDate: m.joiningDate || '',
      mobile: m.mobileNumber || '',
      email: m.email || '',
      totalDays,
      payableDays,
      billableDays,
      lopDays,
      overtimeHours,
      presentDaysGrid,
      halfDaysGrid,
      leaveDaysGrid,
      absentDaysGrid,
      weeklyOffDaysGrid,
      holidayDaysGrid,
      workedHolidaysGrid,
      workedWeeklyOffsGrid,
      nightShiftDaysGrid,
      eveningShiftDaysGrid,
      compOffEarnedGrid,
      punchInDaysGrid,
      totalWorkedHoursGrid: Number((totalWorkedMinutes / 60).toFixed(2)),
      timesheetStatus: m.timesheetStatus || 'Approved',
      dailyStatusLog: dayLogs.join(' | '),
    };
  };
  const rows: UnifiedAttendanceRow[] = [];
  if (workforceFilter === 'ALL' || workforceFilter === 'Core Team') {
    coreStaff
      .filter((s) => s.status !== 'Pre-Joining')
      .forEach((s) => rows.push(toRow(s, 'Core Team')));
  }
  if (workforceFilter === 'ALL' || workforceFilter === 'Associate') {
    associates
      .filter((a) => a.status !== 'Pre-Joining')
      .forEach((a) => rows.push(toRow(a, 'Associate')));
  }
  return rows;
};
export const buildUnifiedAttendanceRegisterCsv = (params: {
  activeCycle: PayrollCycle;
  associates: Associate[];
  coreStaff: Associate[];
  dailyAttendanceMap?: DailyAttendanceRecordMap;
  scopeTag: string;
  workforceFilter?: 'ALL' | WorkforceKind;
}): CsvExportResult => {
  const unifiedRows = buildUnifiedAttendanceRows(params);
  const headers = [
    'WorkforceType',
    'Cycle',
    'EmpCode',
    'FullName',
    'Status',
    'ClientOrEntity',
    'DepartmentOrCategory',
    'Role',
    'Location',
    'State',
    'DOJ',
    'Mobile',
    'Email',
    'TotalDays',
    'PayableDays',
    'BillableDays',
    'LOPDays',
    'OvertimeHours',
    'PresentDays_Grid',
    'HalfDays_Grid',
    'LeaveDays_Grid',
    'AbsentDays_Grid',
    'WeeklyOffDays_Grid',
    'HolidayDays_Grid',
    'WorkedHolidays_Grid',
    'WorkedWeeklyOffs_Grid',
    'NightShiftDays_Grid',
    'EveningShiftDays_Grid',
    'CompOffEarned_Grid',
    'PunchInDays_Grid',
    'TotalWorkedHours_Grid',
    'TimesheetStatus',
    'DailyStatusLog',
  ];
  const rows = unifiedRows.map((r) => [
    r.workforceType,
    r.cycle,
    r.empCode,
    r.fullName,
    r.status,
    r.clientOrEntity,
    r.departmentOrCategory,
    r.role,
    r.location,
    r.state,
    r.joiningDate,
    r.mobile,
    r.email,
    r.totalDays,
    r.payableDays,
    r.billableDays,
    r.lopDays,
    r.overtimeHours,
    r.presentDaysGrid,
    r.halfDaysGrid,
    r.leaveDaysGrid,
    r.absentDaysGrid,
    r.weeklyOffDaysGrid,
    r.holidayDaysGrid,
    r.workedHolidaysGrid,
    r.workedWeeklyOffsGrid,
    r.nightShiftDaysGrid,
    r.eveningShiftDaysGrid,
    r.compOffEarnedGrid,
    r.punchInDaysGrid,
    r.totalWorkedHoursGrid,
    r.timesheetStatus,
    r.dailyStatusLog,
  ]);
  const wfTag =
    params.workforceFilter && params.workforceFilter !== 'ALL'
      ? `_${safeTag(params.workforceFilter)}`
      : '_CoreTeam_And_Associates';
  return {
    filename: `Apxio_MIS_Attendance${wfTag}_${safeTag(params.activeCycle)}_${safeTag(params.scopeTag)}_${getTodayIso()}.csv`,
    content: toCsv(headers, rows),
    rowCount: rows.length,
  };
};
export interface FullMisPackParams {
  activeCycle: PayrollCycle;
  scopeLabel: string;
  clients: ClientAccount[];
  associates: Associate[];
  payrollRows: PayrollRow[];
  leavesMap: Record<string, AssociateLeaveRecord>;
  claims: ReimbursementClaim[];
  advances: SalaryAdvance[];
  fnfs: FnfRecord[];
  extensions: ExtensionRecord[];
  salaryRevisions: SalaryRevisionRecord[];
  redeployments: RedeploymentRecord[];
  requisitions: ClientRequisition[];
  candidates: AtsCandidate[];
  invoices: ClientInvoice[];
  notes: CreditDebitNote[];
  compliance: ComplianceFiling[];
  flags: SupportFlag[];
  dnrList: DnrBlacklistEntry[];
  auditLogs: AuditLogEntry[];
  advisors?: Associate[];
  coreStaff?: Associate[];
  dailyAttendanceMap?: DailyAttendanceRecordMap;
  workforceFilter?: 'ALL' | 'Associate' | 'Core Team' | 'Advisor';
}
export const downloadFullMisDataPackZip = (
  params: FullMisPackParams
): { filename: string; fileCount: number } => {
  const wf = params.workforceFilter ?? 'ALL';
  const tag = safeTag(wf === 'ALL' ? params.scopeLabel : `${params.scopeLabel}_${wf}`);
  const includeAsc = wf === 'ALL' || wf === 'Associate';
  const includeCore = wf === 'ALL' || wf === 'Core Team';
  const includeAdv = wf === 'ALL' || wf === 'Advisor';
  const datasets: { folder: string; res: CsvExportResult }[] = [
    ...(includeAsc ? [{ folder: '01_Masters', res: buildClientsMasterCsv(params.clients, params.associates, tag) }] : []),
    ...(includeAsc ? [{ folder: '01_Masters', res: buildClientPosRegisterCsv(params.clients, tag) }] : []),
    ...(includeAsc ? [{ folder: '01_Masters', res: buildAssociatesMasterCsv(params.associates, 'confirmed', tag) }] : []),
    ...(includeAsc ? [{ folder: '01_Masters', res: buildAssociatesMasterCsv(params.associates, 'prejoining', tag) }] : []),
    ...(includeCore && params.coreStaff && params.coreStaff.length > 0 ? [{ folder: '01_Masters', res: buildCoreTeamMasterCsv(params.coreStaff, tag) }] : []),
    ...(includeAdv && params.advisors && params.advisors.length > 0 ? [{ folder: '01_Masters', res: buildAdvisorsPayoutMisCsv(params.advisors, tag) }] : []),
    ...(includeAsc ? [{ folder: '02_Operations', res: buildPayrollRegisterCsv(params.payrollRows, params.activeCycle, tag) }] : []),
    ...(includeAsc || includeCore
      ? [
          {
            folder: '02_Operations',
            res: buildUnifiedAttendanceRegisterCsv({
              activeCycle: params.activeCycle,
              associates: includeAsc ? params.associates : [],
              coreStaff: includeCore ? (params.coreStaff ?? []) : [],
              dailyAttendanceMap: params.dailyAttendanceMap,
              scopeTag: tag,
              workforceFilter: wf === 'Core Team' ? 'Core Team' : wf === 'Associate' ? 'Associate' : 'ALL',
            }),
          },
        ]
      : []),
    ...(includeAsc ? [{ folder: '02_Operations', res: buildLeavesRegisterCsv(params.associates, params.leavesMap, tag) }] : []),
    ...(includeAsc ? [{ folder: '02_Operations', res: buildClaimsRegisterCsv(params.claims, tag) }] : []),
    ...(includeAsc ? [{ folder: '02_Operations', res: buildAdvancesRegisterCsv(params.advances, tag) }] : []),
    ...(includeAsc ? [{ folder: '03_Lifecycle_Hiring', res: buildFnfRegisterCsv(params.fnfs, tag) }] : []),
    ...(includeAsc ? [{ folder: '03_Lifecycle_Hiring', res: buildExtensionsRegisterCsv(params.extensions, tag) }] : []),
    ...(includeAsc ? [{ folder: '03_Lifecycle_Hiring', res: buildRevisionsRegisterCsv(params.salaryRevisions, tag) }] : []),
    ...(includeAsc ? [{ folder: '03_Lifecycle_Hiring', res: buildRedeploymentsRegisterCsv(params.redeployments, tag) }] : []),
    ...(includeAsc ? [{ folder: '03_Lifecycle_Hiring', res: buildRequisitionsRegisterCsv(params.requisitions, tag) }] : []),
    ...(includeAsc ? [{ folder: '03_Lifecycle_Hiring', res: buildAtsCandidatesCsv(params.candidates, tag) }] : []),
    { folder: '04_Finance_Governance', res: buildInvoicesRegisterCsv(params.invoices, tag) },
    { folder: '04_Finance_Governance', res: buildNotesRegisterCsv(params.notes, tag) },
    { folder: '04_Finance_Governance', res: buildComplianceRegisterCsv(params.compliance, tag) },
    { folder: '04_Finance_Governance', res: buildFlagsRegisterCsv(params.flags, tag) },
    { folder: '04_Finance_Governance', res: buildDnrWatchlistCsv(params.dnrList, tag) },
    { folder: '04_Finance_Governance', res: buildAuditLogsCsv(params.auditLogs, tag) },
  ];
  const entries: ZipEntryInput[] = [];
  const summaryLines = [
    '====================================================================',
    'APXIO HRMS — COMPLETE MIS DATA EXPORT PACK',
    '====================================================================',
    `Export Date   : ${getTodayIso()}`,
    `Active Cycle  : ${params.activeCycle}`,
    `Client Scope  : ${params.scopeLabel}`,
    '--------------------------------------------------------------------',
    'INCLUDED DATASETS:',
  ];
  datasets.forEach(({ folder, res }) => {
    summaryLines.push(`  • ${folder}/${res.filename} (${res.rowCount} rows)`);
    if (res.rowCount > 0) {
      entries.push({ name: `${folder}/${res.filename}`, content: res.content });
    }
  });
  entries.unshift({
    name: '00_Apxio_MIS_Export_Summary.txt',
    content: summaryLines.join('\r\n'),
  });
  const filename = `Apxio_Full_MIS_Data_Pack_${tag}_${safeTag(params.activeCycle)}_${getTodayIso()}.zip`;
  triggerZipDownload(filename, entries);
  return { filename, fileCount: entries.length };
};
