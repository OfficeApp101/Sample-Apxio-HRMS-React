import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, Download, MapPin, Radar } from 'lucide-react';
import type { Associate, ComplianceFiling, PayrollRow } from '../../types/hrms.types';
import { downloadFile, inr } from '../../engine/formatters';
import {
  buildChallanAssociateTraceabilityCsv,
  evaluateGazetteImpact,
  getActiveDeploymentStates,
  reconcileChallansVsPayroll,
} from '../../engine/complianceTracker.engine';
import { getThemeClasses } from '../../store/WorkspaceContext';

export interface ComplianceRadarAndUpdatesPanelProps {
  dark: boolean;
  cycle: string;
  filings: ComplianceFiling[];
  associates: Associate[];
  payrollRows: PayrollRow[];
  onToast?: (title: string, desc: string) => void;
}

export const ComplianceRadarAndUpdatesPanel: React.FC<ComplianceRadarAndUpdatesPanelProps> = ({
  dark,
  cycle,
  filings,
  associates,
  payrollRows,
  onToast,
}) => {
  const { card, bdr, muted } = getThemeClasses(dark);

  const activeStates = useMemo(() => getActiveDeploymentStates(associates), [associates]);
  const varianceRows = useMemo(() => reconcileChallansVsPayroll(filings, payrollRows), [filings, payrollRows]);
  const gazetteImpacts = useMemo(() => evaluateGazetteImpact(associates), [associates]);
  const varianceAlerts = varianceRows.filter((r) => r.hasVariance).length;

  return (
    <div className={`rounded-2xl border p-4 space-y-4 text-xs ${card}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-extrabold text-cyan-400 flex items-center gap-1.5">
          <Radar className="w-4 h-4" />
          <span>Live Compliance Radar, Challan Variance &amp; Gazette Impact ({cycle})</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
              varianceAlerts === 0
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-amber-500/20 text-amber-300'
            }`}
          >
            {varianceAlerts === 0 ? '0 Challan Variances' : `${varianceAlerts} Challan Variance(s)`}
          </span>
          <button
            type="button"
            disabled={payrollRows.length === 0}
            onClick={() => {
              const csv = buildChallanAssociateTraceabilityCsv({
                cycle,
                challanRef: `TRACE-${cycle.replace(/\s+/g, '-')}`,
                payrollRows,
                associates,
              });
              downloadFile(`Challan_Associate_Traceability_${cycle.replace(/\s+/g, '_')}.csv`, csv, 'text/csv');
              onToast?.('Traceability Matrix Exported', `Exported ${payrollRows.length} worker statutory line(s).`);
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer disabled:opacity-40 ${bdr} text-emerald-400`}
          >
            <Download className="w-3 h-3" /> Challan-to-Associate Trace (.csv)
          </button>
        </div>
      </div>

      {activeStates.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className={`inline-flex items-center gap-1 font-bold ${muted}`}>
            <MapPin className="w-3 h-3 text-indigo-400" /> Active States Only ({activeStates.length}):
          </span>
          {activeStates.map((st) => (
            <span
              key={st.state}
              className={`rounded-full border px-2 py-0.5 font-mono font-bold ${bdr}`}
            >
              {st.state} ({st.count})
            </span>
          ))}
        </div>
      )}

      {varianceRows.length > 0 && (
        <div className={`rounded-xl border overflow-x-auto ${bdr}`}>
          <table className="w-full text-left text-[11px]">
            <thead className={`border-b ${bdr} ${muted}`}>
              <tr>
                <th className="px-3 py-2">Statutory Filing</th>
                <th className="px-2 py-2">Stage</th>
                <th className="px-2 py-2 text-right">Payroll Liability</th>
                <th className="px-2 py-2 text-right">Challan Amount</th>
                <th className="px-3 py-2 text-right">Variance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/40 font-mono">
              {varianceRows.slice(0, 6).map((row) => (
                <tr key={row.filingId}>
                  <td className="px-3 py-1.5 font-sans font-bold">{row.act}</td>
                  <td className="px-2 py-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 font-sans text-[10px] font-bold ${
                        row.stage === 'Paid'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : row.stage === 'Filed'
                          ? 'bg-cyan-500/15 text-cyan-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {row.stage}
                    </span>
                  </td>
                  <td className="px-2 py-1.5 text-right">{inr(row.computedPayrollAmount)}</td>
                  <td className="px-2 py-1.5 text-right">{inr(row.filedOrPaidAmount)}</td>
                  <td className={`px-3 py-1.5 text-right font-bold ${row.hasVariance ? 'text-amber-300' : 'text-emerald-400'}`}>
                    {row.hasVariance ? (
                      <span className="inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" /> {row.varianceInr > 0 ? '+' : ''}{inr(row.varianceInr)}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Matched
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
        {gazetteImpacts.map(({ update, impactedHeadcount, impactNote }) => (
          <div key={update.id} className={`rounded-xl border p-2.5 space-y-1 ${bdr}`}>
            <div className="flex items-start justify-between gap-2">
              <span className="font-bold leading-snug">{update.title}</span>
              <span className="shrink-0 rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-indigo-300">
                {update.effectiveDate}
              </span>
            </div>
            <div className={`text-[10px] ${muted}`}>{update.summary}</div>
            <div className="pt-1 flex items-center justify-between text-[10px]">
              <span className="font-bold text-emerald-400">{impactNote}</span>
              <span className="font-mono font-bold text-cyan-400">{impactedHeadcount} staff</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
