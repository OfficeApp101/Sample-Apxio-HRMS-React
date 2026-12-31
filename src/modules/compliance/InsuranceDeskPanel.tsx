import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  HeartPulse,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { getTodayIso } from '../../config/statutory.config';
import { downloadMultiSheetXlsx } from '../../engine/attendanceExport.engine';
import { downloadFile, inr } from '../../engine/formatters';
import { buildTpaInsuranceEndorsementCsv } from '../../engine/misReports.engine';
import { notifyAuxStoreChanged } from '../../services/auxiliaryStore';
import { storageRepo } from '../../services/storageRepository';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';

const TPA_DEL_DONE_KEY = 'apxio_tpa_deletions_done_v1';

const loadTpaDeletionsDone = (): Record<string, string> => {
  try {
    const raw = storageRepo.getItem(TPA_DEL_DONE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const InsuranceDeskPanel: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    activeUser,
    associates,
    clients,
    fnfs,
    logAudit,
    toast,
  } = useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [queueTab, setQueueTab] = useState<'all' | 'additions' | 'deletions' | 'active'>('all');
  const [clientFilter, setClientFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [tpaDeletedMap, setTpaDeletedMap] = useState<Record<string, string>>(loadTpaDeletionsDone);

  const fnfByAsc = useMemo(() => {
    const m = new Map<string, string>();
    fnfs.forEach((f) => {
      if (f.lastWorkingDay) m.set(f.associateId, f.lastWorkingDay);
    });
    return m;
  }, [fnfs]);

  const insuredActive = useMemo(
    () => associates.filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited' && a.insuranceMonthlyCost > 0),
    [associates]
  );

  const pendingDeletions = useMemo(
    () =>
      associates.filter(
        (a) => a.status === 'Exited' && a.insuranceMonthlyCost > 0 && !tpaDeletedMap[a.id]
      ),
    [associates, tpaDeletedMap]
  );

  const recentJoiners = useMemo(() => {
    const now = new Date();
    const cutoff = new Date(now.getTime() - 45 * 86400_000).toISOString().slice(0, 10);
    return insuredActive.filter((a) => a.joiningDate >= cutoff);
  }, [insuredActive]);

  const monthlyPremiumTotal = useMemo(
    () => insuredActive.reduce((s, a) => s + a.insuranceMonthlyCost, 0),
    [insuredActive]
  );

  const leakageMonthly = useMemo(
    () => pendingDeletions.reduce((s, a) => s + a.insuranceMonthlyCost, 0),
    [pendingDeletions]
  );

  const tableRows = useMemo(() => {
    const base =
      queueTab === 'additions'
        ? recentJoiners
        : queueTab === 'deletions'
        ? pendingDeletions
        : queueTab === 'active'
        ? insuredActive
        : [...pendingDeletions, ...recentJoiners, ...insuredActive.filter((a) => !recentJoiners.some((r) => r.id === a.id))];

    const q = search.trim().toLowerCase();
    return base.filter((a) => {
      if (clientFilter !== 'ALL' && a.clientId !== clientFilter) return false;
      if (!q) return true;
      return `${a.empCode} ${a.fullName} ${a.clientName} ${a.state}`.toLowerCase().includes(q);
    });
  }, [queueTab, recentJoiners, pendingDeletions, insuredActive, clientFilter, search]);

  const markDeletionSubmitted = (ids: string[]): void => {
    if (ids.length === 0) return;
    const today = getTodayIso();
    const next = { ...tpaDeletedMap };
    ids.forEach((id) => {
      next[id] = today;
    });
    setTpaDeletedMap(next);
    storageRepo.setItem(TPA_DEL_DONE_KEY, JSON.stringify(next));
    notifyAuxStoreChanged(TPA_DEL_DONE_KEY);
    logAudit(activeUser.fullName, `Marked ${ids.length} exited associate(s) as TPA Insurance Deletion Submitted`);
    toast('TPA Deletions Updated', `Stamped TPA deletion submitted date (${today}) for ${ids.length} record(s).`);
  };

  const handleExportTpaCsv = (mode: 'additions' | 'deletions'): void => {
    const res = buildTpaInsuranceEndorsementCsv(mode, activeCycle, associates, clients, fnfs);
    if (res.rowCount === 0) {
      toast('No Endorsement Rows', `No matching ${mode} rows found for ${activeCycle}.`, 'warning');
      return;
    }
    downloadFile(res.filename, res.content, 'text/csv;charset=utf-8');
    logAudit(activeUser.fullName, `Exported TPA Insurance ${mode} CSV (${res.rowCount} rows)`);
    toast(`TPA ${mode === 'additions' ? 'Additions' : 'Deletions'} Exported`, `Downloaded ${res.rowCount} row(s).`);
  };

  const handleExportRosterExcel = (): void => {
    downloadMultiSheetXlsx(`Apxio_Insurance_Desk_${activeCycle.replace(/\s+/g, '_')}.xlsx`, [
      {
        name: 'Active_GMC_Roster',
        headers: ['EmpCode', 'FullName', 'Client', 'State', 'DOJ', 'MonthlyPremiumINR', 'Dependents', 'Status'],
        rows: insuredActive.map((a) => [
          a.empCode,
          a.fullName,
          a.clientName,
          a.state,
          a.joiningDate,
          a.insuranceMonthlyCost,
          a.familyMembers?.length ?? 0,
          a.status,
        ]),
      },
      {
        name: 'Pending_Exit_Deletions',
        headers: ['EmpCode', 'FullName', 'Client', 'LastWorkingDay', 'MonthlyPremiumLeakageINR', 'TpaDeletionStatus'],
        rows: pendingDeletions.map((a) => [
          a.empCode,
          a.fullName,
          a.clientName,
          fnfByAsc.get(a.id) || a.contractEndDate || '—',
          a.insuranceMonthlyCost,
          'Pending Deletion',
        ]),
      },
    ]);
    logAudit(activeUser.fullName, `Exported Insurance Desk Workbook (${activeCycle})`);
    toast('Insurance Roster Exported', 'Downloaded Active GMC Roster & Pending Deletions Excel workbook.');
  };

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`rounded-2xl border p-4 ${card}`}>
          <div className={`text-[11px] font-bold ${muted}`}>Active Covered Staff</div>
          <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-emerald-400">
            {insuredActive.length}
          </div>
          <div className={`text-[11px] mt-1 ${muted}`}>GMC / GPA / EC / GTL enrolled</div>
        </div>
        <div className={`rounded-2xl border p-4 ${card}`}>
          <div className={`text-[11px] font-bold ${muted}`}>Monthly Active Premium</div>
          <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-indigo-400">
            {inr(monthlyPremiumTotal)}
          </div>
          <div className={`text-[11px] mt-1 ${muted}`}>Billed / absorbed per policy</div>
        </div>
        <div className={`rounded-2xl border p-4 ${card}`}>
          <div className={`text-[11px] font-bold ${muted}`}>Recent Joiner Additions</div>
          <div className="mt-1 text-2xl font-extrabold font-mono tabular-nums text-cyan-400">
            {recentJoiners.length}
          </div>
          <div className={`text-[11px] mt-1 ${muted}`}>Joined in last 45 days</div>
        </div>
        <div className={`rounded-2xl border p-4 ${card}`}>
          <div className={`text-[11px] font-bold ${muted}`}>Pending Exit Deletions</div>
          <div
            className={`mt-1 text-2xl font-extrabold font-mono tabular-nums ${
              pendingDeletions.length > 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {pendingDeletions.length}
          </div>
          <div className={`text-[11px] mt-1 ${pendingDeletions.length > 0 ? 'text-rose-400 font-bold' : muted}`}>
            {pendingDeletions.length > 0 ? `Leakage Risk: ${inr(leakageMonthly)}/mo` : 'Zero premium leakage'}
          </div>
        </div>
      </div>

      {/* Action Bar */}
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${card}`}>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', 'All Endorsements'],
              ['deletions', `Exit Deletions (${pendingDeletions.length})`],
              ['additions', `New Joiners (${recentJoiners.length})`],
              ['active', `Active Roster (${insuredActive.length})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setQueueTab(k)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                queueTab === k ? 'bg-indigo-600 text-white shadow' : `border ${bdr} ${muted}`
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pendingDeletions.length > 0 && (
            <button
              type="button"
              onClick={() => markDeletionSubmitted(pendingDeletions.map((d) => d.id))}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Mark All Deletions Submitted ({pendingDeletions.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => handleExportTpaCsv('additions')}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" /> TPA Additions (.csv)
          </button>
          <button
            type="button"
            onClick={() => handleExportTpaCsv('deletions')}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
          >
            <Download className="w-3.5 h-3.5 text-rose-400" /> TPA Deletions (.csv)
          </button>
          <button
            type="button"
            onClick={handleExportRosterExcel}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Roster (.xlsx)
          </button>
        </div>
      </div>

      {/* Filter & Queue Table */}
      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className={`p-3.5 border-b flex flex-wrap items-center gap-3 ${bdr}`}>
          <div className="relative flex-1 min-w-[200px]">
            <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee, EmpCode, client, or state..."
              className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs ${inp}`}
            />
          </div>
          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${inp}`}
          >
            <option value="ALL">All Clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className={`border-b text-[11px] uppercase ${bdr} ${muted}`}>
              <tr>
                <th className="px-4 py-3">Associate</th>
                <th className="px-4 py-3">Client &amp; State</th>
                <th className="px-4 py-3">Endorsement Queue</th>
                <th className="px-4 py-3">DOJ / LWD</th>
                <th className="px-4 py-3 text-right">Monthly Premium</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/60' : 'divide-slate-200'}`}>
              {tableRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className={`px-4 py-10 text-center ${muted}`}>
                    <HeartPulse className="w-6 h-6 mx-auto mb-2 opacity-40" />
                    No insurance endorsement records in this filter.
                  </td>
                </tr>
              ) : (
                tableRows.map((a) => {
                  const isDel = a.status === 'Exited' && !tpaDeletedMap[a.id];
                  const isAdd = !isDel && recentJoiners.some((r) => r.id === a.id);
                  return (
                    <tr key={a.id} className={dark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                      <td className="px-4 py-2.5">
                        <div className="font-bold">{a.fullName}</div>
                        <div className={`font-mono text-[10px] ${muted}`}>{a.empCode}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{a.clientName}</div>
                        <div className={`text-[10px] ${muted}`}>{a.state}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        {isDel ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-400">
                            <AlertTriangle className="w-3 h-3" /> Pending Exit Deletion
                          </span>
                        ) : isAdd ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 px-2 py-0.5 text-[10px] font-bold text-cyan-400">
                            <HeartPulse className="w-3 h-3" /> New Joiner Addition
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                            <ShieldCheck className="w-3 h-3" /> Active Cover
                          </span>
                        )}
                      </td>
                      <td className={`px-4 py-2.5 font-mono text-[11px] ${muted}`}>
                        {isDel ? `LWD: ${fnfByAsc.get(a.id) || a.contractEndDate || '—'}` : `DOJ: ${a.joiningDate}`}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold">
                        {inr(a.insuranceMonthlyCost)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {isDel ? (
                          <button
                            type="button"
                            onClick={() => markDeletionSubmitted([a.id])}
                            className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Mark Deleted
                          </button>
                        ) : (
                          <span className={`text-[10px] ${muted}`}>
                            {tpaDeletedMap[a.id] ? `Deleted ${tpaDeletedMap[a.id]}` : 'Synced'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
