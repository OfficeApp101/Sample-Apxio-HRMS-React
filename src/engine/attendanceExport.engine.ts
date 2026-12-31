// ============================================================================
// Apxio HRMS — All-Staff Attendance Consolidation & Dual Export Engine
// Pure TypeScript (Zero React imports — directly reusable in Node/Backend)
// Supports:
//   • Monthly Grid View (Wide — 1 row / person / month, D1..D31 + totals + Payroll Status)
//   • Daily Log View (Long — 1 row / person / day, IN/OUT/Hours/OT/Status/Payroll Status)
//   • Multi-Sheet Excel (.xlsx) workbook generator (zero external dependencies)
// ============================================================================

import type {
  Associate,
  ClientAccount,
  FnfRecord,
  PayrollCycle,
  PayrollRow,
} from '../types/hrms.types';
import { getCycleMeta } from '../config/statutory.config';
import {
  getCycleDates,
  type DailyAttendanceEntry,
  type DailyAttendanceRecordMap,
} from './attendanceAndLeave.engine';
import { colIndexToLetter } from './excelWorkbook.engine';
import { csvQuote } from './formatters';
import type { BankReverseFeedRow } from './misReports.engine';
import { buildZipUint8Array } from './zipUtils';

export type PayrollProcessingStatus =
  | 'Not Started'
  | 'Draft'
  | 'In Review'
  | 'Pending Approval'
  | 'On Hold — Anomaly'
  | 'Locked'
  | 'Paid'
  | 'F&F Hold'
  | 'Excluded';

export type AllStaffWorkforceType = 'Associate' | 'Core Team';

export interface DailyPunchDetail {
  dateIso: string;
  dayNum: number;
  status: string;
  punchIn: string;
  punchOut: string;
  workedHours: number;
  otHours: number;
  shift: string;
  workMode: string;
  note: string;
  isRegularized: boolean;
}

export interface AllStaffAttendanceRecord {
  id: string;
  empCode: string;
  fullName: string;
  workforceType: AllStaffWorkforceType;
  clientId: string;
  clientOrDept: string;
  role: string;
  location: string;
  state: string;
  shift: string;
  status: string;
  cycle: PayrollCycle;
  totalDays: number;
  presentDays: number;
  halfDays: number;
  paidDays: number;
  lopDays: number;
  weeklyOffDays: number;
  holidayDays: number;
  leaveDays: number;
  totalWorkedHours: number;
  totalOtHours: number;
  pendingRegCount: number;
  payrollStatus: PayrollProcessingStatus;
  bankUtrStatus: string;
  daily: DailyPunchDetail[];
}

const xmlEsc = (val: string | number | boolean | null | undefined): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const sanitizeSheetName = (raw: string, idx: number): string => {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, '_').trim().slice(0, 31);
  return cleaned || `Sheet_${idx + 1}`;
};

const safeSpreadsheetCell = (val: string | number | boolean | null | undefined): string | number => {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
};

export interface MultiSheetInput {
  name: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
}

/** Pure-TS Multi-Sheet Excel (.xlsx) generator with styled header row and formula-injection protection */
export const buildMultiSheetXlsxBytes = (sheets: MultiSheetInput[]): Uint8Array => {
  const safeSheets = sheets.length > 0 ? sheets : [{ name: 'Data', headers: ['Empty'], rows: [] }];

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;

  const sheetFiles: Array<{ name: string; content: string }> = [];
  const wbSheetsXml: string[] = [];
  const wbRelsXml: string[] = [];
  const contentOverrides: string[] = [];

  safeSheets.forEach((sh, idx) => {
    const sIdx = idx + 1;
    const sName = sanitizeSheetName(sh.name, idx);
    wbSheetsXml.push(`<sheet name="${xmlEsc(sName)}" sheetId="${sIdx}" r:id="rId${sIdx}"/>`);
    wbRelsXml.push(
      `<Relationship Id="rId${sIdx}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sIdx}.xml"/>`
    );
    contentOverrides.push(
      `<Override PartName="/xl/worksheets/sheet${sIdx}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    );

    const rowXmlParts: string[] = [];
    const headerCells = sh.headers
      .map((h, ci) => {
        const ref = `${colIndexToLetter(ci)}1`;
        return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${xmlEsc(h)}</t></is></c>`;
      })
      .join('');
    rowXmlParts.push(`<row r="1">${headerCells}</row>`);

    sh.rows.forEach((r, ri) => {
      const rNum = ri + 2;
      const cells = r
        .map((cellVal, ci) => {
          const ref = `${colIndexToLetter(ci)}${rNum}`;
          const safe = safeSpreadsheetCell(cellVal);
          if (typeof safe === 'number') {
            return `<c r="${ref}" s="0"><v>${safe}</v></c>`;
          }
          if (!safe) return '';
          return `<c r="${ref}" t="inlineStr" s="0"><is><t xml:space="preserve">${xmlEsc(safe)}</t></is></c>`;
        })
        .filter(Boolean)
        .join('');
      rowXmlParts.push(`<row r="${rNum}">${cells}</row>`);
    });

    const colsXml = sh.headers
      .map((_, ci) => `<col min="${ci + 1}" max="${ci + 1}" width="18" customWidth="1"/>`)
      .join('');

    const wsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <cols>${colsXml}</cols>
  <sheetData>${rowXmlParts.join('')}</sheetData>
</worksheet>`;

    sheetFiles.push({ name: `xl/worksheets/sheet${sIdx}.xml`, content: wsXml });
  });

  const styleRelId = `rId${safeSheets.length + 1}`;
  wbRelsXml.push(
    `<Relationship Id="${styleRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
  );

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${wbSheetsXml.join('')}</sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRelsXml.join('')}
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${contentOverrides.join('')}
</Types>`;

  return buildZipUint8Array([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    ...sheetFiles,
  ]);
};

export const downloadMultiSheetXlsx = (filename: string, sheets: MultiSheetInput[]): void => {
  const bytes = buildMultiSheetXlsxBytes(sheets);
  const safeName = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const resolvePayrollProcessingStatus = (params: {
  member: Associate;
  payrollRow?: PayrollRow;
  isCycleLocked: boolean;
  isClientLocked: boolean;
  hasFnfInProgress: boolean;
  bankFeedRow?: BankReverseFeedRow;
  pendingRegCount: number;
}): { payrollStatus: PayrollProcessingStatus; bankUtrStatus: string } => {
  const {
    member,
    payrollRow,
    isCycleLocked,
    isClientLocked,
    hasFnfInProgress,
    bankFeedRow,
    pendingRegCount,
  } = params;

  if (member.status === 'Pre-Joining') {
    return { payrollStatus: 'Excluded', bankUtrStatus: 'Pre-Joining' };
  }
  if (hasFnfInProgress || member.status === 'Exited') {
    return {
      payrollStatus: 'F&F Hold',
      bankUtrStatus: bankFeedRow ? `${bankFeedRow.status} (${bankFeedRow.utrRef || '—'})` : 'F&F Track',
    };
  }
  if (member.salaryHold || payrollRow?.salaryHold) {
    return { payrollStatus: 'On Hold — Anomaly', bankUtrStatus: 'Salary Held' };
  }
  if (bankFeedRow?.status === 'Credited') {
    return { payrollStatus: 'Paid', bankUtrStatus: `Credited • ${bankFeedRow.utrRef || 'UTR'}` };
  }
  if (bankFeedRow?.status === 'Bounced') {
    return { payrollStatus: 'On Hold — Anomaly', bankUtrStatus: `Bounced • ${bankFeedRow.reason || 'NEFT Return'}` };
  }
  if (isCycleLocked || isClientLocked) {
    return { payrollStatus: 'Locked', bankUtrStatus: 'Awaiting Bank UTR' };
  }
  if (pendingRegCount > 0) {
    return { payrollStatus: 'Pending Approval', bankUtrStatus: 'Pending Regs' };
  }
  if (payrollRow && payrollRow.payableDays > 0) {
    return { payrollStatus: 'In Review', bankUtrStatus: 'Unlocked' };
  }
  return { payrollStatus: 'Draft', bankUtrStatus: 'Not Dispatched' };
};

export const buildAllStaffAttendanceRecords = (params: {
  cycle: PayrollCycle;
  associates: Associate[];
  coreStaff: Associate[];
  clients: ClientAccount[];
  payrollRows: PayrollRow[];
  corePayrollRows: PayrollRow[];
  dailyAttendanceMap: DailyAttendanceRecordMap;
  coreDailyAttendanceMap: Record<string, Record<string, Record<string, DailyAttendanceEntry>>>;
  isCycleLocked: boolean;
  lockedClientIds: Set<string>;
  coreCycleLocked: boolean;
  fnfs: FnfRecord[];
  bankFeedRows: BankReverseFeedRow[];
  pendingRegCountByPersonId: Map<string, number>;
}): AllStaffAttendanceRecord[] => {
  const {
    cycle,
    associates,
    coreStaff,
    clients,
    payrollRows,
    corePayrollRows,
    dailyAttendanceMap,
    coreDailyAttendanceMap,
    isCycleLocked,
    lockedClientIds,
    coreCycleLocked,
    fnfs,
    bankFeedRows,
    pendingRegCountByPersonId,
  } = params;

  const meta = getCycleMeta(cycle);
  const dates = getCycleDates(cycle, 1);
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const prMap = new Map<string, PayrollRow>();
  payrollRows.forEach((r) => prMap.set(r.associateId, r));
  corePayrollRows.forEach((r) => prMap.set(r.associateId, r));

  const fnfActiveSet = new Set(
    fnfs.filter((f) => f.status !== 'Settled').map((f) => f.associateId)
  );
  const bankByAsc = new Map<string, BankReverseFeedRow>();
  bankFeedRows.forEach((row) => {
    if (row.matchedAssociateId) bankByAsc.set(row.matchedAssociateId, row);
    if (row.empCode) bankByAsc.set(row.empCode.toLowerCase(), row);
  });

  const buildOne = (member: Associate, wfType: AllStaffWorkforceType): AllStaffAttendanceRecord => {
    const grid: Record<string, DailyAttendanceEntry> =
      wfType === 'Associate'
        ? dailyAttendanceMap[cycle]?.[member.id] ?? {}
        : coreDailyAttendanceMap[cycle]?.[member.id] ?? {};

    let presentDays = 0;
    let halfDays = 0;
    let weeklyOffDays = 0;
    let holidayDays = 0;
    let leaveDays = 0;
    let totalWorkedMins = 0;
    let totalOtHours = 0;

    const daily: DailyPunchDetail[] = dates.map((iso, i) => {
      const e = grid[iso];
      const d = new Date(`${iso}T00:00:00`);
      const isSun = d.getDay() === 0;
      const st = e?.status ?? (isSun ? 'WO' : member.status === 'Pre-Joining' ? 'A' : 'P');
      const workedMins =
        e?.workedMinutes ??
        (st === 'P' || st === 'OT' ? 480 : st === 'HD' ? 240 : 0);
      const otHrs = Number(e?.otHours ?? 0);

      if (st === 'P' || st === 'OT') presentDays += 1;
      else if (st === 'HD') halfDays += 1;
      else if (st === 'WO') weeklyOffDays += 1;
      else if (st === 'H') holidayDays += 1;
      else if (st === 'L') leaveDays += 1;

      totalWorkedMins += workedMins;
      totalOtHours += otHrs;

      return {
        dateIso: iso,
        dayNum: i + 1,
        status: st,
        punchIn: e?.punchInTime || (st === 'P' || st === 'OT' ? '09:30' : st === 'HD' ? '09:30' : '—'),
        punchOut: e?.punchOutTime || (st === 'P' || st === 'OT' ? '18:30' : st === 'HD' ? '13:30' : '—'),
        workedHours: Number((workedMins / 60).toFixed(2)),
        otHours: otHrs,
        shift: e?.shiftType || 'Day',
        workMode: e?.workMode || (wfType === 'Core Team' ? 'Office' : 'Client Site'),
        note: e?.note || '',
        isRegularized: Boolean(e?.note && /regularized/i.test(e.note)),
      };
    });

    const pr = prMap.get(member.id);
    const paidDays = pr ? pr.payableDays : Math.min(meta.daysInMonth, presentDays + halfDays * 0.5 + weeklyOffDays + holidayDays + leaveDays);
    const lopDays = Math.max(0, Number((meta.daysInMonth - paidDays).toFixed(2)));
    const pendingRegCount = pendingRegCountByPersonId.get(member.id) ?? 0;

    const bankFeedRow = bankByAsc.get(member.id) ?? (member.empCode ? bankByAsc.get(member.empCode.toLowerCase()) : undefined);
    const { payrollStatus, bankUtrStatus } = resolvePayrollProcessingStatus({
      member,
      payrollRow: pr,
      isCycleLocked: wfType === 'Associate' ? isCycleLocked : coreCycleLocked,
      isClientLocked: wfType === 'Associate' ? lockedClientIds.has(member.clientId) : coreCycleLocked,
      hasFnfInProgress: fnfActiveSet.has(member.id),
      bankFeedRow,
      pendingRegCount,
    });

    const clientName = clientMap.get(member.clientId)?.name || member.clientName || 'Internal HQ';

    return {
      id: member.id,
      empCode: member.empCode || member.applicationRef || member.id,
      fullName: member.fullName,
      workforceType: wfType,
      clientId: member.clientId,
      clientOrDept: wfType === 'Core Team' ? member.department || 'Core Team' : clientName,
      role: member.role,
      location: member.location,
      state: member.state,
      shift: 'Day',
      status: member.status,
      cycle,
      totalDays: meta.daysInMonth,
      presentDays,
      halfDays,
      paidDays,
      lopDays,
      weeklyOffDays,
      holidayDays,
      leaveDays,
      totalWorkedHours: Number((totalWorkedMins / 60).toFixed(1)),
      totalOtHours: Number(totalOtHours.toFixed(1)),
      pendingRegCount,
      payrollStatus,
      bankUtrStatus,
      daily,
    };
  };

  return [
    ...associates.map((a) => buildOne(a, 'Associate')),
    ...coreStaff.map((s) => buildOne(s, 'Core Team')),
  ];
};

export const buildAllStaffWideSheet = (
  records: AllStaffAttendanceRecord[],
  cycle: PayrollCycle
): MultiSheetInput => {
  const daysCount = getCycleMeta(cycle).daysInMonth;
  const dayHeaders = Array.from({ length: daysCount }, (_, i) => `D${i + 1}`);
  const headers = [
    'EmpCode',
    'FullName',
    'WorkforceType',
    'ClientOrDept',
    'Role',
    'Location',
    'State',
    'Status',
    ...dayHeaders,
    'PresentDays',
    'HalfDays',
    'PaidDays',
    'LOPDays',
    'WeeklyOffs',
    'Holidays',
    'Leaves',
    'TotalWorkedHrs',
    'TotalOTHrs',
    'PendingRegs',
    'PayrollMonth',
    'PayrollProcessingStatus',
    'BankUtrStatus',
  ];

  const rows = records.map((r) => {
    const dayCells = Array.from({ length: daysCount }, (_, idx) => {
      const d = r.daily[idx];
      if (!d) return '';
      const regTag = d.isRegularized ? ' [REG]' : '';
      const timeStr = d.punchIn !== '—' ? ` ${d.punchIn}-${d.punchOut} (${d.workedHours}h)` : '';
      return `${d.status}${timeStr}${regTag}`;
    });
    return [
      r.empCode,
      r.fullName,
      r.workforceType,
      r.clientOrDept,
      r.role,
      r.location,
      r.state,
      r.status,
      ...dayCells,
      r.presentDays,
      r.halfDays,
      r.paidDays,
      r.lopDays,
      r.weeklyOffDays,
      r.holidayDays,
      r.leaveDays,
      r.totalWorkedHours,
      r.totalOtHours,
      r.pendingRegCount,
      r.cycle,
      r.payrollStatus,
      r.bankUtrStatus,
    ];
  });

  return { name: 'Monthly_Grid', headers, rows };
};

export const buildAllStaffDailyLogSheet = (
  records: AllStaffAttendanceRecord[]
): MultiSheetInput => {
  const headers = [
    'DateISO',
    'EmpCode',
    'FullName',
    'WorkforceType',
    'ClientOrDept',
    'Location',
    'State',
    'Shift',
    'WorkMode',
    'PunchIn',
    'PunchOut',
    'WorkedHrs',
    'OTHrs',
    'DayStatus',
    'Regularized',
    'Remark',
    'PayrollMonth',
    'PayrollProcessingStatus',
    'BankUtrStatus',
  ];

  const rows: Array<Array<string | number>> = [];
  records.forEach((r) => {
    r.daily.forEach((d) => {
      rows.push([
        d.dateIso,
        r.empCode,
        r.fullName,
        r.workforceType,
        r.clientOrDept,
        r.location,
        r.state,
        d.shift,
        d.workMode,
        d.punchIn,
        d.punchOut,
        d.workedHours,
        d.otHours,
        d.status,
        d.isRegularized ? 'Yes' : 'No',
        d.note,
        r.cycle,
        r.payrollStatus,
        r.bankUtrStatus,
      ]);
    });
  });

  return { name: 'Daily_Punch_Log', headers, rows };
};

export const sheetToCsvString = (sheet: MultiSheetInput): string => {
  const lines = [
    sheet.headers.map(csvQuote).join(','),
    ...sheet.rows.map((row) => row.map((c) => csvQuote(c ?? '')).join(',')),
  ];
  return lines.join('\n');
};
