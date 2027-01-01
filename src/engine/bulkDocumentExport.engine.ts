// ============================================================================
// Apxio HRMS — Universal Bulk Document Export & 3-Sheet Dispatch Audit Engine
// Pure TypeScript (Zero React imports — directly reusable in Node/Backend)
// ============================================================================

import type { MultiSheetInput } from './attendanceExport.engine';
import { downloadMultiSheetXlsx } from './attendanceExport.engine';
import { buildDocDispatchLogFilename } from './fileNaming';
import type { LetterWorkflowRecord } from '../services/letterWorkflow.store';
import type { InternalLetterRelease } from '../services/internalStaff.store';
import {
  buildZipBlobFromBinaryEntries,
  buildZipUint8Array,
  downloadBlobFile,
  type ZipBinaryEntry,
  type ZipTextEntry,
} from './zipUtils';

export interface UnifiedDispatchRecord {
  workforceType: 'Associate' | 'Core Team';
  personId: string;
  empCodeOrRef: string;
  fullName: string;
  clientOrDept: string;
  letterKey: string;
  documentType: string;
  instanceNo: number;
  versionNo: number;
  status: string;
  issuedBy: string;
  issuedOn: string;
  respondedOn: string;
  notes: string;
  history: Array<{
    version: number;
    instanceNo: number;
    action: string;
    actor: string;
    timestamp: string;
    note: string;
  }>;
}

export const buildUnifiedDispatchRecords = (params: {
  associateWorkflows: LetterWorkflowRecord[];
  coreReleases: InternalLetterRelease[];
  coreStaffMeta: Map<string, { empCode: string; fullName: string; department: string }>;
}): UnifiedDispatchRecord[] => {
  const { associateWorkflows, coreReleases, coreStaffMeta } = params;
  const out: UnifiedDispatchRecord[] = [];

  associateWorkflows.forEach((wf) => {
    out.push({
      workforceType: 'Associate',
      personId: wf.associateId,
      empCodeOrRef: wf.empCodeOrRef,
      fullName: wf.associateName,
      clientOrDept: wf.clientName,
      letterKey: wf.letterKey,
      documentType: wf.letterTitle,
      instanceNo: wf.occurrenceNo ?? 1,
      versionNo: wf.version ?? 1,
      status: wf.status,
      issuedBy: wf.issuedBy || wf.requestedBy || '—',
      issuedOn: wf.issuedOn || wf.requestedOn || '—',
      respondedOn: wf.respondedOn || '—',
      notes: wf.associateNote || wf.requestNote || wf.clientReviewNote || '',
      history: (wf.history ?? []).map((h) => ({
        version: h.version,
        instanceNo: h.occurrenceNo ?? wf.occurrenceNo ?? 1,
        action: h.action,
        actor: h.actor,
        timestamp: h.timestampIso,
        note: h.note || '',
      })),
    });
  });

  const coreByStaffKeyInst = new Map<string, InternalLetterRelease[]>();
  coreReleases.forEach((rel) => {
    const inst = rel.occurrenceNo ?? 1;
    const k = `${rel.staffId}::${rel.letterKey}::${inst}`;
    const arr = coreByStaffKeyInst.get(k) ?? [];
    arr.push(rel);
    coreByStaffKeyInst.set(k, arr);
  });

  coreByStaffKeyInst.forEach((rels) => {
    const sorted = [...rels].sort((a, b) => a.version - b.version);
    const latest = sorted[sorted.length - 1];
    if (!latest) return;
    const meta = coreStaffMeta.get(latest.staffId);
    out.push({
      workforceType: 'Core Team',
      personId: latest.staffId,
      empCodeOrRef: meta?.empCode || latest.empCode || latest.staffId,
      fullName: meta?.fullName || latest.staffName || 'Core Team Member',
      clientOrDept: meta?.department || 'Core Team',
      letterKey: latest.letterKey,
      documentType: latest.title,
      instanceNo: latest.occurrenceNo ?? 1,
      versionNo: latest.version,
      status: latest.status,
      issuedBy: latest.releasedBy || 'HR Ops',
      issuedOn: latest.releasedOn || '—',
      respondedOn: latest.respondedOn || '—',
      notes: latest.associateNote || '',
      history: sorted.map((r) => ({
        version: r.version,
        instanceNo: r.occurrenceNo ?? 1,
        action: `Issued / ${r.status}`,
        actor: r.releasedBy || 'HR Ops',
        timestamp: r.releasedOn || '',
        note: r.associateNote || '',
      })),
    });
  });

  return out;
};

export const buildDocumentDispatchExcelSheets = (
  records: UnifiedDispatchRecord[]
): MultiSheetInput[] => {
  const summaryMap = new Map<
    string,
    {
      workforceType: string;
      empCodeOrRef: string;
      fullName: string;
      clientOrDept: string;
      documentType: string;
      instances: Set<number>;
      totalVersions: number;
      latestVersion: number;
      latestStatus: string;
      firstIssuedOn: string;
      latestIssuedOn: string;
      lastRespondedOn: string;
    }
  >();

  records.forEach((r) => {
    const key = `${r.workforceType}::${r.personId}::${r.letterKey}`;
    const cur = summaryMap.get(key);
    const vCount = Math.max(1, r.versionNo, r.history.length);
    if (!cur) {
      summaryMap.set(key, {
        workforceType: r.workforceType,
        empCodeOrRef: r.empCodeOrRef,
        fullName: r.fullName,
        clientOrDept: r.clientOrDept,
        documentType: r.documentType,
        instances: new Set([r.instanceNo]),
        totalVersions: vCount,
        latestVersion: r.versionNo,
        latestStatus: r.status,
        firstIssuedOn: r.issuedOn,
        latestIssuedOn: r.issuedOn,
        lastRespondedOn: r.respondedOn,
      });
    } else {
      cur.instances.add(r.instanceNo);
      cur.totalVersions += vCount;
      if (r.versionNo >= cur.latestVersion) {
        cur.latestVersion = r.versionNo;
        cur.latestStatus = r.status;
      }
      if (r.issuedOn && r.issuedOn !== '—' && (cur.firstIssuedOn === '—' || r.issuedOn < cur.firstIssuedOn)) {
        cur.firstIssuedOn = r.issuedOn;
      }
      if (r.issuedOn && r.issuedOn !== '—' && (cur.latestIssuedOn === '—' || r.issuedOn > cur.latestIssuedOn)) {
        cur.latestIssuedOn = r.issuedOn;
      }
      if (r.respondedOn && r.respondedOn !== '—' && (cur.lastRespondedOn === '—' || r.respondedOn > cur.lastRespondedOn)) {
        cur.lastRespondedOn = r.respondedOn;
      }
    }
  });

  const summarySheet: MultiSheetInput = {
    name: 'Dispatch_Summary',
    headers: [
      'WorkforceType',
      'EmpCodeOrRef',
      'FullName',
      'ClientOrDept',
      'DocumentType',
      'TotalInstancesSent',
      'TotalVersionsIssued',
      'LatestVersion',
      'LatestStatus',
      'FirstIssuedOn',
      'LatestIssuedOn',
      'LastRespondedOn',
    ],
    rows: Array.from(summaryMap.values()).map((s) => [
      s.workforceType,
      s.empCodeOrRef,
      s.fullName,
      s.clientOrDept,
      s.documentType,
      s.instances.size,
      s.totalVersions,
      `v${s.latestVersion}`,
      s.latestStatus,
      s.firstIssuedOn,
      s.latestIssuedOn,
      s.lastRespondedOn,
    ]),
  };

  const instanceSheet: MultiSheetInput = {
    name: 'Instance_Ledger',
    headers: [
      'WorkforceType',
      'EmpCodeOrRef',
      'FullName',
      'ClientOrDept',
      'DocumentType',
      'InstanceNo',
      'CurrentVersion',
      'Status',
      'IssuedBy',
      'IssuedOn',
      'RespondedOn',
      'Notes',
    ],
    rows: records.map((r) => [
      r.workforceType,
      r.empCodeOrRef,
      r.fullName,
      r.clientOrDept,
      r.documentType,
      r.instanceNo,
      `v${r.versionNo}`,
      r.status,
      r.issuedBy,
      r.issuedOn,
      r.respondedOn,
      r.notes,
    ]),
  };

  const historyRows: Array<Array<string | number>> = [];
  records.forEach((r) => {
    if (r.history.length === 0) {
      historyRows.push([
        r.workforceType,
        r.empCodeOrRef,
        r.fullName,
        r.documentType,
        r.instanceNo,
        `v${r.versionNo}`,
        r.status,
        r.issuedBy,
        r.issuedOn,
        r.notes,
      ]);
    } else {
      r.history.forEach((h) => {
        historyRows.push([
          r.workforceType,
          r.empCodeOrRef,
          r.fullName,
          r.documentType,
          h.instanceNo,
          `v${h.version}`,
          h.action,
          h.actor,
          h.timestamp,
          h.note,
        ]);
      });
    }
  });

  const historySheet: MultiSheetInput = {
    name: 'Version_History_Log',
    headers: [
      'WorkforceType',
      'EmpCodeOrRef',
      'FullName',
      'DocumentType',
      'InstanceNo',
      'VersionNo',
      'Action',
      'Actor',
      'Timestamp',
      'Note',
    ],
    rows: historyRows,
  };

  return [summarySheet, instanceSheet, historySheet];
};

export const downloadDocumentDispatchExcel = (
  records: UnifiedDispatchRecord[],
  todayIso: string
): { filename: string; summaryCount: number; instanceCount: number } => {
  const sheets = buildDocumentDispatchExcelSheets(records);
  const filename = buildDocDispatchLogFilename(todayIso);
  downloadMultiSheetXlsx(filename, sheets);
  return {
    filename,
    summaryCount: sheets[0]?.rows.length ?? 0,
    instanceCount: sheets[1]?.rows.length ?? 0,
  };
};

export const downloadBulkDocumentsZip = (
  zipFilename: string,
  entries: ZipTextEntry[]
): void => {
  const bytes = buildZipUint8Array(entries);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
  downloadBlobFile(zipFilename.endsWith('.zip') ? zipFilename : `${zipFilename}.zip`, blob);
};

/** Downloads a ZIP archive containing real binary `.pdf` files */
export const downloadBulkBinaryZip = (
  zipFilename: string,
  entries: ZipBinaryEntry[]
): void => {
  const blob = buildZipBlobFromBinaryEntries(entries);
  downloadBlobFile(zipFilename.endsWith('.zip') ? zipFilename : `${zipFilename}.zip`, blob);
};

export const combineHtmlDocsForPrint = (bundleTitle: string, htmlDocs: string[]): string => {
  const styles: string[] = [];
  const bodies: string[] = [];

  htmlDocs.forEach((doc, idx) => {
    if (idx === 0) {
      const styleMatches = doc.match(/<style[^>]*>[\s\S]*?<\/style>/gi) ?? [];
      styles.push(...styleMatches);
    }
    const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(doc);
    let inner = bodyMatch ? bodyMatch[1] : doc;
    inner = inner
      .replace(/<div class="(?:print-bar|no-print-bar|toolbar)"[\s\S]*?<\/div>/gi, '')
      .trim();
    bodies.push(
      `<section class="apx-bulk-page" style="${idx > 0 ? 'page-break-before:always;break-before:page;' : ''}">${inner}</section>`
    );
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${bundleTitle.replace(/</g, '&lt;')}</title>
  ${styles.join('\n')}
  <style>
    .apx-bulk-bar{position:sticky;top:0;z-index:99;background:#0f172a;color:#f8fafc;padding:10px 18px;display:flex;align-items:center;justify-content:space-between;font-family:system-ui,sans-serif;font-size:12px;border-bottom:1px solid #334155}
    .apx-bulk-btn{background:#4f46e5;color:#fff;border:0;border-radius:8px;padding:7px 14px;font-weight:700;cursor:pointer}
    @media print{.apx-bulk-bar{display:none!important}}
  </style>
</head>
<body>
  <div class="apx-bulk-bar">
    <strong>${bundleTitle.replace(/</g, '&lt;')} (${htmlDocs.length} document${htmlDocs.length === 1 ? '' : 's'})</strong>
    <button type="button" class="apx-bulk-btn" onclick="window.print()">Print / Save All as PDF</button>
  </div>
  ${bodies.join('\n')}
</body>
</html>`;
};

export const resolveFyFromDateOrCycle = (dateOrCycle?: string): string => {
  const raw = String(dateOrCycle ?? '').trim();
  const iso = /^(\d{4})-(\d{2})/.exec(raw);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const startY = m >= 4 ? y : y - 1;
    return `FY ${startY}-${String(startY + 1).slice(2)}`;
  }
  const cyc = /^([A-Za-z]{3})[a-z]*\s+(\d{4})$/.exec(raw);
  if (cyc) {
    const monMap: Record<string, number> = {
      jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
      jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
    };
    const m = monMap[cyc[1].toLowerCase()] ?? 4;
    const y = Number(cyc[2]);
    const startY = m >= 4 ? y : y - 1;
    return `FY ${startY}-${String(startY + 1).slice(2)}`;
  }
  return 'FY 2026-27';
};
