import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileCheck,
  FileSpreadsheet,
  Printer,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { getFinancialYearLabel } from '../../config/statutory.config';
import { downloadFile, inr } from '../../engine/formatters';
import { computeFyYtdTaxSummary } from '../../engine/tax.engine';
import {
  buildAnnualBonusFormCCsv,
  buildForm16PartABHtml,
  buildQuarterly24QAnnexureIICsv,
  computeAnnualBonusFormC,
} from '../../engine/yearEndStatutory.engine';
import { AUX_UPDATED_EVENT, readTaxDeclarations } from '../../services/auxiliaryStore';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { NumberInput } from '../../components/ui/NumberInput';

export const YearEndStatutoryPanel: React.FC<{
  dark: boolean;
  clientFilter?: string;
}> = ({ dark, clientFilter = 'ALL' }) => {
  const {
    activeCycle,
    associates,
    cycleOverrides,
    fnfLwdMap,
    minWagesConfig,
    getClientBillingOffice,
    toast,
  } = useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [bonusRatePct, setBonusRatePct] = useState<number>(8.33);
  const [search, setSearch] = useState('');
  const [auxRev, setAuxRev] = useState(0);

  useEffect(() => {
    const onAux = (): void => setAuxRev((v) => v + 1);
    window.addEventListener(AUX_UPDATED_EVENT, onAux);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, onAux);
  }, []);

  const fyLabel = getFinancialYearLabel(activeCycle);

  const scopedAssociates = useMemo(
    () =>
      associates.filter(
        (a) =>
          a.status !== 'Pre-Joining' &&
          (clientFilter === 'ALL' || a.clientId === clientFilter)
      ),
    [associates, clientFilter]
  );

  const ytdRows = useMemo(() => {
    void auxRev;
    return computeFyYtdTaxSummary({
      associates: scopedAssociates,
      activeCycle,
      cycleOverrides,
      fnfLwdMap,
      minWagesTable: minWagesConfig.table,
      declarations: readTaxDeclarations(),
    });
  }, [scopedAssociates, activeCycle, cycleOverrides, fnfLwdMap, minWagesConfig.table, auxRev]);

  const bonusRows = useMemo(
    () =>
      computeAnnualBonusFormC({
        associates: scopedAssociates,
        ytdRows,
        minWagesTable: minWagesConfig.table,
        bonusRatePct,
      }),
    [scopedAssociates, ytdRows, minWagesConfig.table, bonusRatePct]
  );

  const bonusByAsc = useMemo(
    () => new Map(bonusRows.map((b) => [b.associateId, b])),
    [bonusRows]
  );

  const filteredYtd = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ytdRows;
    return ytdRows.filter((r) =>
      `${r.fullName} ${r.empCode} ${r.clientName}`.toLowerCase().includes(q)
    );
  }, [ytdRows, search]);

  const totalEligibleBonusCount = bonusRows.filter((b) => b.statutoryEligible).length;
  const totalNetBonusPayable = bonusRows.reduce((s, b) => s + b.netBonusPayable, 0);
  const totalAnnualTax = ytdRows.reduce((s, r) => s + r.tax.chosenAnnualTax, 0);

  const openForm16 = (associateId: string): void => {
    const row = ytdRows.find((r) => r.associateId === associateId);
    const asc = scopedAssociates.find((a) => a.id === associateId);
    if (!row || !asc) return;
    const html = buildForm16PartABHtml(row, asc, getClientBillingOffice(asc.clientId));
    const win = window.open('', '_blank', 'width=940,height=780');
    if (!win) return;
    win.document.write(html);
    win.document.close();
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={`rounded-2xl border p-5 space-y-3.5 ${card}`}>
          <div>
            <div className="text-sm font-extrabold text-indigo-400 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" /> TRACES Quarterly 24Q — Q4 Annexure II ({fyLabel})
            </div>
            <p className={`text-xs mt-1 ${muted}`}>
              Annual salary, regime, deductions &amp; net TDS across <strong>{ytdRows.length}</strong> associate(s) (Annual Tax:{' '}
              <strong className="font-mono text-amber-400">{inr(totalAnnualTax)}</strong>).
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (ytdRows.length === 0) {
                toast('No Associates', 'Confirm associates before exporting 24Q Annexure II.', 'warning');
                return;
              }
              const res = buildQuarterly24QAnnexureIICsv(ytdRows, scopedAssociates, activeCycle);
              downloadFile(res.filename, res.content, 'text/csv');
              toast('24Q Annexure II Exported', `Downloaded ${res.rowCount} row(s) (${res.filename}).`);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            <Download className="w-4 h-4" /> Export 24Q Annexure II (.csv)
          </button>
        </div>

        <div className={`rounded-2xl border p-5 space-y-3.5 ${card}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-sm font-extrabold text-emerald-400 flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4" /> Annual Statutory Bonus — Form C ({fyLabel})
              </div>
              <p className={`text-xs mt-1 ${muted}`}>
                <strong>{totalEligibleBonusCount}</strong> eligible (Wages ≤ ₹21k) • Net Payable:{' '}
                <strong className="font-mono text-emerald-400">{inr(totalNetBonusPayable)}</strong>
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs">
              <span className={muted}>Bonus %:</span>
              <NumberInput
                min={8.33}
                max={20}
                step={0.5}
                value={bonusRatePct}
                onValueChange={(num) =>
                  setBonusRatePct(Math.min(20, Math.max(8.33, num || 8.33)))
                }
                className={`w-16 rounded-lg border px-2 py-1 font-mono font-bold text-center ${inp}`}
              />
            </label>
          </div>
          <button
            type="button"
            onClick={() => {
              if (bonusRows.length === 0) {
                toast('No Associates', 'Confirm associates before exporting Bonus Form C.', 'warning');
                return;
              }
              const res = buildAnnualBonusFormCCsv(bonusRows, activeCycle);
              downloadFile(res.filename, res.content, 'text/csv');
              toast('Annual Bonus Form C Exported', `Downloaded ${res.rowCount} row(s) (${res.filename}).`);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            <Download className="w-4 h-4" /> Export Bonus Form C (.csv)
          </button>
        </div>
      </div>

      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className={`p-3.5 border-b flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
          <div className="text-xs font-extrabold flex items-center gap-1.5 text-cyan-400">
            <FileCheck className="w-4 h-4" /> Form 16 (Part A &amp; B) &amp; Annual Bonus Register ({fyLabel})
          </div>
          <div className="relative min-w-[200px]">
            <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search associate or code..."
              className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs outline-none ${inp}`}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className={`border-b ${bdr} ${muted}`}>
              <tr>
                <th className="px-4 py-3">Associate &amp; Regime</th>
                <th className="px-3 py-3 text-right">Projected Annual Gross</th>
                <th className="px-3 py-3 text-right">Annual Tax / YTD TDS</th>
                <th className="px-3 py-3 text-right">Statutory Bonus ({bonusRatePct}%)</th>
                <th className="px-4 py-3 text-right">Form 16 (Part A &amp; B)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/40 font-mono">
              {filteredYtd.length === 0 ? (
                <tr>
                  <td colSpan={5} className={`px-4 py-10 text-center font-sans ${muted}`}>
                    No confirmed associates for {fyLabel}.
                  </td>
                </tr>
              ) : (
                filteredYtd.map((r) => {
                  const bonus = bonusByAsc.get(r.associateId);
                  return (
                    <tr key={r.associateId} className="hover:bg-indigo-500/5">
                      <td className="px-4 py-3 font-sans">
                        <div className="font-bold">
                          {r.fullName}{' '}
                          <span className="font-mono font-normal text-indigo-400">({r.empCode})</span>
                        </div>
                        <div className={`text-[10px] ${muted}`}>
                          {r.clientName} • {r.declaration.regime === 'Old' ? 'Old Regime' : 'New (115BAC)'}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-bold">{inr(r.projectedAnnualGross)}</td>
                      <td className="px-3 py-3 text-right">
                        <div className="font-bold text-amber-400">{inr(r.tax.chosenAnnualTax)}</div>
                        <div className={`text-[10px] ${muted}`}>Paid: {inr(r.ytdTdsPaid)}</div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        {bonus?.statutoryEligible ? (
                          <>
                            <div className="font-bold text-emerald-400">{inr(bonus.netBonusPayable)}</div>
                            <div className={`font-sans text-[10px] ${muted}`}>
                              Base {inr(bonus.bonusCalcBase)} × {bonus.eligibleMonths}m
                            </div>
                          </>
                        ) : (
                          <span className={`font-sans text-[10px] ${muted}`}>N/A (&gt;₹21k)</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-sans">
                        <button
                          type="button"
                          onClick={() => openForm16(r.associateId)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" /> Form 16 PDF
                        </button>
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
