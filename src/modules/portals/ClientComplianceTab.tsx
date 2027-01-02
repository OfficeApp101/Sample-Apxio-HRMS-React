import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  FolderArchive,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type {
  Associate,
  ClientAccount,
  ComplianceFiling,
  FnfRecord,
  PayrollCycle,
  PayrollCycleStatus,
  PayrollRow,
} from '../../types/hrms.types';
import {
  getFinancialYearLabel,
  getSurroundingCycles,
  getTodayIso,
  parseCycle,
} from '../../config/statutory.config';
import { downloadFile } from '../../engine/formatters';
import { buildPrincipalEmployerAuditPack } from '../../engine/exporters.engine';
import type { ClraSiteMonitorRow } from '../../engine/compliance.engine';
import { computeClientComplianceHealthScore } from '../../engine/clientComplianceScore.engine';
import { downloadComplianceAuditPackZip } from '../../engine/complianceAuditPackZip.engine';
import {
  buildComplianceRegisterCsv,
  triggerZipDownload,
  type ZipEntryInput,
} from '../../engine/misDataExport.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
export interface ClientComplianceTabProps {
  dark: boolean;
  activeClient: ClientAccount;
  cliFnfs: FnfRecord[];
  isCycleLocked: boolean;
  currentCycleStatus: PayrollCycleStatus;
  resolvedAssociates: Associate[];
  payrollRows: PayrollRow[];
  compliance: ComplianceFiling[];
  cliClraSites: ClraSiteMonitorRow[];
  cycleStatusMap: Record<PayrollCycle, PayrollCycleStatus>;
  logClientAction: (action: string) => void;
}
const isFilingForCycle = (act: string, dueDate: string, cycle: string): boolean => {
  if (act.toLowerCase().includes(cycle.toLowerCase())) return true;
  const { monthIndex, year } = parseCycle(cycle);
  const dueMonth = monthIndex === 12 ? 1 : monthIndex + 1;
  const dueYear = monthIndex === 12 ? year + 1 : year;
  const expectedDuePrefix = `${dueYear}-${String(dueMonth).padStart(2, '0')}`;
  return Boolean(dueDate && dueDate.startsWith(expectedDuePrefix));
};
export const ClientComplianceTab: React.FC<ClientComplianceTabProps> = ({
  dark,
  activeClient,
  cliFnfs,
  isCycleLocked,
  currentCycleStatus,
  resolvedAssociates,
  payrollRows,
  compliance,
  cliClraSites,
  cycleStatusMap,
  logClientAction,
}) => {
  const { activeCycle, getClientBillingOffice, logAudit, toast } = useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const [selectedFy, setSelectedFy] = useState<string>(() => getFinancialYearLabel(activeCycle));
  useEffect(() => {
    setSelectedFy(getFinancialYearLabel(activeCycle));
  }, [activeCycle]);
  const [showFyChallans, setShowFyChallans] = useState(false);
  const [challanSearch, setChallanSearch] = useState('');
  const [challanStatusFilter, setChallanStatusFilter] = useState<'ALL' | 'Filed' | 'Due Soon' | 'Pending'>('ALL');
  const fyChoices = useMemo(() => {
    const set = new Set<string>([getFinancialYearLabel(activeCycle)]);
    getSurroundingCycles(activeCycle, 24, 12).forEach((c) => set.add(getFinancialYearLabel(c)));
    Object.keys(cycleStatusMap).forEach((c) => set.add(getFinancialYearLabel(c)));
    return Array.from(set).sort().reverse();
  }, [activeCycle, cycleStatusMap]);
  const monthFiledCompliance = compliance.filter(
    (c) => c.status === 'Filed' && isFilingForCycle(c.act, c.dueDate, activeCycle)
  );
  const fyCyclesInSelectedFy = useMemo(() => {
    const m = /^FY\s+(\d{4})-(\d{2})$/i.exec(selectedFy.trim());
    const startYear = m ? Number(m[1]) : parseCycle(activeCycle).year;
    const months = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
    return months.map((mon, idx) => `${mon} ${idx < 9 ? startYear : startYear + 1}`);
  }, [selectedFy, activeCycle]);
  const fyFiledCompliance = useMemo(
    () =>
      compliance.filter(
        (c) =>
          c.status === 'Filed' &&
          fyCyclesInSelectedFy.some((cyc) => isFilingForCycle(c.act, c.dueDate, cyc))
      ),
    [compliance, fyCyclesInSelectedFy]
  );
  const fyLockedCycles = useMemo(
    () => fyCyclesInSelectedFy.filter((cyc) => cycleStatusMap[cyc] === 'Locked'),
    [fyCyclesInSelectedFy, cycleStatusMap]
  );
  const cycleScopedFilings = useMemo(
    () => compliance.filter((c) => isFilingForCycle(c.act, c.dueDate, activeCycle)),
    [compliance, activeCycle]
  );
  const healthScore = useMemo(
    () =>
      computeClientComplianceHealthScore({
        isCycleLocked,
        cycleFilings: cycleScopedFilings,
        resolvedAssociates,
        clraSites: cliClraSites,
      }),
    [isCycleLocked, cycleScopedFilings, resolvedAssociates, cliClraSites]
  );
  return (
        <div className="space-y-4">
          {/* Principal-Employer Compliance Health Score Banner */}
          <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                <span>Principal-Employer Compliance Health Score ({activeCycle})</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-base font-black text-indigo-400">
                  {healthScore.score} / 100
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    healthScore.grade === 'Audit Ready'
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : healthScore.grade === 'Attention Needed'
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'bg-rose-500/15 text-rose-400'
                  }`}
                >
                  {healthScore.grade}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              {healthScore.buckets.map((b) => (
                <div key={b.label} className={`rounded-xl border p-2.5 ${bdr}`}>
                  <div className={`text-[10px] font-semibold ${muted}`}>{b.label}</div>
                  <div className="font-mono font-extrabold mt-0.5">
                    {b.earned}/{b.max} pts
                  </div>
                  <div className={`text-[10px] ${muted}`}>{b.detail}</div>
                </div>
              ))}
            </div>
          </div>
          <div className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 ${card}`}>
            <div>
              <div className="text-sm font-extrabold text-indigo-400 flex items-center gap-2">
                <FolderArchive className="w-4 h-4" /> Monthly Compliance Audit Pack ({activeCycle})
                {!isCycleLocked && (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                    Unlocks after Payroll Lock
                  </span>
                )}
              </div>
              <p className={`text-xs ${muted}`}>
                11-file Full Pack (.zip): Cover Sheet, Form B, Attendance Muster, EPFO ECR v2.0, ESIC, PT, TDS 24Q, LWF/Bonus, Challan Vault &amp; Form XX
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!isCycleLocked}
                title={isCycleLocked ? `Download 11-file Compliance Pack for ${activeClient.name} (${activeCycle})` : `Available once ${activeCycle} payroll is locked`}
                onClick={() => {
                  const fnfLwdMap = new Map(cliFnfs.map((f) => [f.associateId, f.lastWorkingDay]));
                  const res = downloadComplianceAuditPackZip({
                    client: activeClient,
                    resolvedAssociates,
                    payrollRows,
                    compliance,
                    cycle: activeCycle,
                    cycleStatus: currentCycleStatus,
                    agency: getClientBillingOffice(activeClient.id),
                    fnfLwdMap,
                  });
                  logAudit(
                    `${activeClient.contactName || activeClient.name} (Client)`,
                    `Downloaded 11-file Compliance Audit Pack ZIP (${activeCycle}: ${res.filename})`
                  );
                  toast(
                    'Compliance Pack Downloaded',
                    `${res.fileCount} files bundled for ${activeClient.name} (${res.associateCount} associates).`
                  );
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 disabled:opacity-45 disabled:cursor-not-allowed px-4 py-2.5 text-xs font-bold text-white shadow cursor-pointer"
              >
                <Download className="w-4 h-4" /> Download Compliance Pack (.zip)
              </button>
              <button
                type="button"
                disabled={!isCycleLocked}
                title={isCycleLocked ? 'Download lightweight single-file text summary' : `Available once ${activeCycle} payroll is locked`}
                onClick={() => {
                  const pack = buildPrincipalEmployerAuditPack(
                    activeClient,
                    resolvedAssociates,
                    payrollRows,
                    compliance,
                    activeCycle,
                    currentCycleStatus,
                    getClientBillingOffice(activeClient.id)
                  );
                  downloadFile(pack.filename, pack.content, pack.mimeType);
                  logAudit(
                    `${activeClient.contactName || activeClient.name} (Client)`,
                    `Downloaded Compliance Summary TXT (${activeCycle})`
                  );
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${bdr}`}
              >
                Summary (.txt)
              </button>
            </div>
          </div>
          {/* Strictly Selected-Month Filed Compliance Documents & Challans */}
          <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-emerald-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> Filed Statutory Challans &amp; Site Compliance — {activeCycle} Only ({monthFiledCompliance.length})
              </div>
              <span className={`text-[10px] ${muted}`}>
                Toggle the payroll period at the top to view another month&apos;s documents.
              </span>
            </div>
            {(() => {
              const q = challanSearch.trim().toLowerCase();
              const visibleChallans = monthFiledCompliance.filter((c) => {
                if (challanStatusFilter !== 'ALL' && c.status !== challanStatusFilter) return false;
                if (!q) return true;
                return `${c.act} ${c.challanRef} ${c.jurisdiction} ${c.dueDate}`.toLowerCase().includes(q);
              });
              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <div className="relative flex-1 min-w-[180px]">
                      <Search className={`w-3.5 h-3.5 absolute left-2.5 top-2 ${muted}`} />
                      <input
                        value={challanSearch}
                        onChange={(e) => setChallanSearch(e.target.value)}
                        placeholder="Search act, TRRN / challan ref, jurisdiction..."
                        className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs outline-none ${inp}`}
                      />
                    </div>
                    <select
                      value={challanStatusFilter}
                      onChange={(e) => setChallanStatusFilter(e.target.value as 'ALL' | 'Filed' | 'Due Soon' | 'Pending')}
                      className={`rounded-xl border px-2.5 py-1.5 text-xs ${inp}`}
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="Filed">Filed</option>
                      <option value="Due Soon">Due Soon</option>
                      <option value="Pending">Pending</option>
                    </select>
                    <button
                      type="button"
                      disabled={visibleChallans.length === 0}
                      onClick={() => {
                        const csv = buildComplianceRegisterCsv(visibleChallans, `${activeClient.clientCode ?? activeClient.id}_${activeCycle}`);
                        downloadFile(csv.filename, csv.content, 'text/csv');
                        toast('Challans Exported', `Exported ${visibleChallans.length} filtered challan(s).`);
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold cursor-pointer disabled:opacity-40 ${bdr}`}
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-400" /> Export (.csv)
                    </button>
                  </div>
            {visibleChallans.length === 0 ? (
              <div className={`rounded-xl border border-dashed p-5 text-center text-xs ${bdr} ${muted}`}>
                No filed statutory challans published for <strong>{activeCycle}</strong> yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {visibleChallans.map((c) => (
                  <div key={c.id} className={`rounded-xl border p-3.5 flex items-center justify-between gap-2 text-xs ${bdr}`}>
                    <div className="min-w-0">
                      <div className="font-bold truncate">{c.act}</div>
                      <div className="font-mono text-[11px] text-emerald-400 mt-0.5">
                        {c.challanRef || 'Filed'} • Due {c.dueDate}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const txt = [
                          `PRINCIPAL EMPLOYER COMPLIANCE CHALLAN RECEIPT — ${activeCycle}`,
                          `Client: ${activeClient.name} (GSTIN: ${activeClient.gstin})`,
                          `Contractor: ${getClientBillingOffice(activeClient.id).legalName}`,
                          `Statutory Act / Period: ${c.act}`,
                          `Jurisdiction: ${c.jurisdiction}`,
                          `Due Date: ${c.dueDate}`,
                          `Challan / TRRN Ref: ${c.challanRef || 'FILED'}`,
                          `Status: ${c.status}`,
                        ].join('\r\n');
                        downloadFile(
                          `Challan_${activeClient.clientCode ?? activeClient.id}_${activeCycle.replace(/\s+/g, '_')}_${c.id}.txt`,
                          txt,
                          'text/plain'
                        );
                        logClientAction(`Downloaded statutory challan receipt: ${c.act} (${activeCycle})`);
                          toast('Challan Receipt Downloaded', `${c.act} (${activeCycle}).`);
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-bold shrink-0 cursor-pointer ${bdr} hover:border-emerald-500 text-emerald-400`}
                    >
                      <Download className="w-3 h-3" /> Download
                    </button>
                  </div>
                ))}
              </div>
            )}
                </div>
              );
            })()}
            {cliClraSites.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-inherit">
                {cliClraSites.map((s) => (
                  <div key={s.key} className={`rounded-xl border p-3 text-xs ${bdr}`}>
                    <div className="font-bold">{s.locationLabel} ({s.state})</div>
                    <div className={`text-[11px] ${muted}`}>CLRA Headcount: {s.headcount} / {s.threshold} • {s.status}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {/* Separate Financial Year (FY) Compliance Archive Provision */}
          <div className={`rounded-2xl border p-5 space-y-4 ${card}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-extrabold text-cyan-400 flex items-center gap-2">
                  <FolderArchive className="w-4 h-4" /> Financial Year (FY) Compliance Archive
                </div>
                <p className={`text-xs mt-0.5 ${muted}`}>
                  Separate consolidated provision to download all filed statutory challans &amp; locked monthly audit summaries for an entire Financial Year.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Select Financial Year"
                  value={selectedFy}
                  onChange={(e) => setSelectedFy(e.target.value)}
                  className={`rounded-xl border px-3 py-2 text-xs font-mono font-bold outline-none ${inp}`}
                >
                  {fyChoices.map((fy) => (
                    <option key={fy} value={fy}>
                      {fy}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={fyFiledCompliance.length === 0 && fyLockedCycles.length === 0}
                  onClick={() => {
                    const entries: ZipEntryInput[] = [];
                    const office = getClientBillingOffice(activeClient.id);
                    const challanCsv = buildComplianceRegisterCsv(
                      fyFiledCompliance,
                      `${activeClient.clientCode ?? activeClient.id}_${selectedFy}`
                    );
                    if (challanCsv.rowCount > 0) {
                      entries.push({
                        name: `01_${selectedFy.replace(/\s+/g, '_')}_Filed_Challans.csv`,
                        content: challanCsv.content,
                      });
                    }
                    fyLockedCycles.forEach((cyc) => {
                      const pack = buildPrincipalEmployerAuditPack(
                        activeClient,
                        resolvedAssociates,
                        payrollRows,
                        compliance.filter((c) => isFilingForCycle(c.act, c.dueDate, cyc)),
                        cyc,
                        'Locked',
                        office
                      );
                      entries.push({
                        name: `Monthly_Summaries/${cyc.replace(/\s+/g, '_')}_Compliance_Summary.txt`,
                        content: pack.content,
                      });
                    });
                    entries.unshift({
                      name: `00_${selectedFy.replace(/\s+/g, '_')}_Compliance_Index.txt`,
                      content: [
                        `PRINCIPAL EMPLOYER FINANCIAL YEAR COMPLIANCE PACK — ${selectedFy}`,
                        `Client: ${activeClient.name} (GSTIN: ${activeClient.gstin})`,
                        `Contractor: ${office.legalName}`,
                        `Generated On: ${getTodayIso()}`,
                        `Locked Months Included (${fyLockedCycles.length}): ${fyLockedCycles.join(', ') || 'None'}`,
                        `Filed Challans Included: ${fyFiledCompliance.length}`,
                      ].join('\r\n'),
                    });
                    const zipName = `Apxio_FY_Compliance_${(activeClient.clientCode ?? activeClient.id)}_${selectedFy.replace(/\s+/g, '_')}.zip`;
                    triggerZipDownload(zipName, entries);
                    logAudit(
                      `${activeClient.contactName || activeClient.name} (Client)`,
                      `Downloaded ${selectedFy} Consolidated Compliance Pack (${zipName})`
                    );
                    toast('FY Compliance Pack Downloaded', `${selectedFy}: ${fyFiledCompliance.length} challans & ${fyLockedCycles.length} locked month(s).`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download {selectedFy} Pack (.zip)
                </button>
                <button
                  type="button"
                  disabled={fyFiledCompliance.length === 0}
                  onClick={() => {
                    const csv = buildComplianceRegisterCsv(
                      fyFiledCompliance,
                      `${activeClient.clientCode ?? activeClient.id}_${selectedFy}`
                    );
                    downloadFile(csv.filename, csv.content, 'text/csv');
                    logClientAction(`Exported ${selectedFy} Filed Challans CSV (${csv.rowCount} rows)`);
                        toast('FY Challans CSV Exported', `Downloaded ${csv.rowCount} filed challan(s) for ${selectedFy}.`);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${bdr}`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" /> Challans (.csv)
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className={muted}>
                <strong>{selectedFy}</strong>: <strong className="text-emerald-400">{fyLockedCycles.length}</strong> locked month(s) •{' '}
                <strong className="text-cyan-400">{fyFiledCompliance.length}</strong> filed statutory challan(s)
              </div>
              {fyFiledCompliance.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowFyChallans((v) => !v)}
                  className="text-[11px] font-bold text-indigo-400 hover:underline cursor-pointer"
                >
                  {showFyChallans ? `Hide ${selectedFy} Challans` : `View All ${fyFiledCompliance.length} Challans for ${selectedFy}`}
                </button>
              )}
            </div>
            {showFyChallans && fyFiledCompliance.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-inherit">
                {fyFiledCompliance.map((c) => (
                  <div key={c.id} className={`rounded-xl border px-3 py-2 text-xs flex justify-between gap-2 ${bdr}`}>
                    <div className="min-w-0">
                      <div className="font-bold truncate">{c.act}</div>
                      <div className={`font-mono text-[10px] ${muted}`}>Due {c.dueDate} • {c.jurisdiction}</div>
                    </div>
                    <div className="font-mono text-[11px] text-emerald-400 shrink-0">{c.challanRef || 'Filed'}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
  );
};