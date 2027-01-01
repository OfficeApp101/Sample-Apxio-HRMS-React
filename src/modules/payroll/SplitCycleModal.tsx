import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Download,
} from 'lucide-react';
import type { Associate, CycleAssociateOverride, IndianState } from '../../types/hrms.types';
import { STATES, getCycleMeta } from '../../config/statutory.config';
import { defaultStructure, downloadFile, inr } from '../../engine/formatters';
import { computePayroll } from '../../engine/payroll.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';

export const SplitCycleModal: React.FC<{
  dark: boolean;
  onClose: () => void;
  membersOverride?: Associate[];
  onPatchOverride?: (ascId: string, patch: Partial<CycleAssociateOverride>) => void;
  isInternal?: boolean;
}> = ({ dark, onClose, membersOverride, onPatchOverride }) => {
  const {
    activeCycle,
    clients,
    resolvedAssociates: wsResolvedAssociates,
    minWagesConfig,
    patchCycleOverride: wsPatchCycleOverride,
    activeUser,
    logAudit,
    toast,
  } = useWorkspace();
  const resolvedAssociates = membersOverride ?? wsResolvedAssociates;
  const patchCycleOverride = onPatchOverride ?? wsPatchCycleOverride;
  const { bdr, muted, inp } = getThemeClasses(dark);

  const meta = getCycleMeta(activeCycle);
  const totalDays = meta.daysInMonth;

  const [associateId, setAssociateId] = useState<string>(resolvedAssociates[0]?.id ?? '');
  const asc =
    resolvedAssociates.find((a) => a.id === associateId) ?? resolvedAssociates[0] ?? null;

  const [splitDay, setSplitDay] = useState<number>(Math.floor(totalDays / 2));
  const [seg2Gross, setSeg2Gross] = useState<number>(
    asc ? Math.round(asc.monthlyGross * 1.1) : 35_000
  );
  const [seg2BillRate, setSeg2BillRate] = useState<number>(
    asc ? Math.round(asc.monthlyBillRate * 1.1) : 42_000
  );
  const [seg2ClientId, setSeg2ClientId] = useState<string>(asc?.clientId ?? clients[0]?.id ?? '');
  const [seg2State, setSeg2State] = useState<IndianState>(asc?.state ?? 'Maharashtra');

  const handleSelectAssociate = (nextId: string): void => {
    setAssociateId(nextId);
    const nextAsc = resolvedAssociates.find((a) => a.id === nextId);
    if (nextAsc) {
      setSeg2Gross(Math.round(nextAsc.monthlyGross * 1.1));
      setSeg2BillRate(Math.round(nextAsc.monthlyBillRate * 1.1));
      setSeg2ClientId(nextAsc.clientId);
      setSeg2State(nextAsc.state);
    }
  };

  const splitResult = useMemo(() => {
    if (!asc) return null;
    const d1 = Math.min(totalDays - 1, Math.max(1, splitDay));
    const d2 = totalDays - d1;
    const seg2Cli = clients.find((c) => c.id === seg2ClientId);

    const seg1Row = computePayroll(
      {
        ...asc,
        payableDays: d1,
        billableDays: d1,
        totalDays,
        overtimeHours: 0,
        arrearsAmount: 0,
        variableIncentive: 0,
      },
      activeCycle,
      undefined,
      minWagesConfig.table
    );

    const seg2Row = computePayroll(
      {
        ...asc,
        clientId: seg2Cli?.id ?? asc.clientId,
        clientName: seg2Cli?.name ?? asc.clientName,
        state: seg2State,
        monthlyGross: seg2Gross,
        monthlyBillRate: seg2BillRate,
        salaryStructure: defaultStructure(seg2Gross, seg2State),
        payableDays: d2,
        billableDays: d2,
        totalDays,
        overtimeHours: 0,
        arrearsAmount: 0,
        variableIncentive: 0,
      },
      activeCycle,
      undefined,
      minWagesConfig.table
    );

    const baseFullMonth = computePayroll(
      { ...asc, payableDays: totalDays, billableDays: totalDays, totalDays },
      activeCycle,
      undefined,
      minWagesConfig.table
    );

    const combinedGross = seg1Row.earnedGross + seg2Row.earnedGross;
    const combinedBill = seg1Row.billAmount + seg2Row.billAmount;
    const grossDifferential = Math.max(0, combinedGross - baseFullMonth.earnedGross);

    // Phase F1: Cumulative monthly statutory cap reconciliation across Seg 1 + Seg 2
    // Prevents double-applying EPF ceiling, ESIC threshold, or Professional Tax in the same cycle.
    const monthlyPfCeiling = Math.max(seg1Row.pfCeilingApplied, seg2Row.pfCeilingApplied);
    const seg2PfHeadroom = asc.pfOnActuals
      ? seg2Row.pfWage
      : Math.max(0, monthlyPfCeiling - seg1Row.pfWage);
    const adjSeg2PfWage = Math.min(seg2Row.pfWage, seg2PfHeadroom);
    const adjSeg2EpfEe = Math.round(adjSeg2PfWage * 0.12);
    const adjSeg2EpfEr = Math.round(adjSeg2PfWage * 0.12);
    const adjSeg2Edli = Math.round(adjSeg2PfWage * 0.01);

    // Cumulative PT: if same state, deduct only the incremental slab delta; if inter-state, keep Seg 2 state PT
    const combinedSameStatePt =
      seg2State === asc.state
        ? computePayroll(
            {
              ...asc,
              monthlyGross: combinedGross,
              salaryStructure: defaultStructure(combinedGross, asc.state),
              payableDays: totalDays,
              billableDays: totalDays,
              totalDays,
            },
            activeCycle,
            undefined,
            minWagesConfig.table
          ).professionalTax
        : seg1Row.professionalTax + seg2Row.professionalTax;
    const adjSeg2Pt = Math.max(0, combinedSameStatePt - seg1Row.professionalTax);

    // Cumulative ESIC: if combined monthly gross exceeds ESIC threshold and associate is not ESIC-locked, Seg 2 ESIC = 0
    const esicThreshold = asc.isPwd ? 25_000 : 21_000;
    const isEsicLocked = seg1Row.esicLocked || seg2Row.esicLocked;
    const adjSeg2EsicEe =
      !isEsicLocked && combinedGross > esicThreshold ? 0 : seg2Row.esicEmployee;
    const adjSeg2EsicEr =
      !isEsicLocked && combinedGross > esicThreshold ? 0 : seg2Row.esicEmployer;

    const seg2EeDelta =
      (seg2Row.epfEmployee - adjSeg2EpfEe) +
      (seg2Row.professionalTax - adjSeg2Pt) +
      (seg2Row.esicEmployee - adjSeg2EsicEe);
    const seg2ErDelta =
      (seg2Row.epfEmployer - adjSeg2EpfEr) +
      (seg2Row.edliAndAdmin - adjSeg2Edli) +
      (seg2Row.esicEmployer - adjSeg2EsicEr);

    const reconciledSeg2Row = {
      ...seg2Row,
      pfWage: adjSeg2PfWage,
      epfEmployee: adjSeg2EpfEe,
      epfEmployer: adjSeg2EpfEr,
      edliAndAdmin: adjSeg2Edli,
      esicEmployee: adjSeg2EsicEe,
      esicEmployer: adjSeg2EsicEr,
      professionalTax: adjSeg2Pt,
      netTakeHome: Math.max(0, seg2Row.netTakeHome + seg2EeDelta),
      totalEmployerCTC: Math.max(0, seg2Row.totalEmployerCTC - seg2ErDelta),
    };

    const combinedNet = seg1Row.netTakeHome + reconciledSeg2Row.netTakeHome;
    const combinedCtc = seg1Row.totalEmployerCTC + reconciledSeg2Row.totalEmployerCTC;

    return {
      d1,
      d2,
      seg1Row,
      seg2Row: reconciledSeg2Row,
      combinedGross,
      combinedNet,
      combinedCtc,
      combinedBill,
      grossDifferential,
    };
  }, [asc, splitDay, totalDays, clients, seg2ClientId, seg2State, seg2Gross, seg2BillRate, activeCycle, minWagesConfig.table]);

  const exportSplitCsv = (): void => {
    if (!asc || !splitResult) return;
    const header =
      'Segment,EmpCode,AssociateName,ClientName,State,Days,MonthlyGrossBase,ProratedGrossINR,EPF_EE,ESIC_EE,PT,NetPayINR,EmployerCTCINR,ClientBillINR';
    const toRow = (label: string, r: typeof splitResult.seg1Row, baseG: number) =>
      [
        `"${label}"`,
        asc.empCode,
        `"${asc.fullName}"`,
        `"${r.clientName}"`,
        `"${r.state}"`,
        r.payableDays,
        baseG,
        r.earnedGross,
        r.epfEmployee,
        r.esicEmployee,
        r.professionalTax,
        r.netTakeHome,
        r.totalEmployerCTC,
        r.billAmount,
      ].join(',');

    const content = [
      header,
      toRow(`Seg 1 (Days 1-${splitResult.d1})`, splitResult.seg1Row, asc.monthlyGross),
      toRow(`Seg 2 (Days ${splitResult.d1 + 1}-${totalDays})`, splitResult.seg2Row, seg2Gross),
    ].join('\n');

    downloadFile(
      `Apxio_MidMonth_Split_${asc.empCode}_${activeCycle.replace(/\s+/g, '_')}.csv`,
      content,
      'text/csv'
    );
    toast('Split-Cycle CSV Exported', `Downloaded 2-segment breakdown for ${asc.fullName}.`);
  };

  const applyDifferentialToPayroll = (): void => {
    if (!asc || !splitResult) return;
    patchCycleOverride(asc.id, {
      arrearsAmount: splitResult.grossDifferential,
      arrearsReason: `Mid-Month Split Differential (Days ${splitResult.d1 + 1}-${totalDays} @ ${inr(seg2Gross)})`,
    });
    logAudit(
      activeUser.fullName,
      `Applied Mid-Month Split differential (+${inr(splitResult.grossDifferential)}) for ${asc.fullName} in ${activeCycle}`
    );
    toast(
      'Differential Applied to Payroll',
      `Added +${inr(splitResult.grossDifferential)} to ${asc.fullName}'s ${activeCycle} payroll.`
    );
    onClose();
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <Modal
      title={`Mid-Month Split-Cycle Calculator (${activeCycle} — ${totalDays} Days)`}
      subtitle="Prorates mid-month increments OR inter-state / client-to-client transfers into 2 exact statutory segments"
      onClose={onClose}
      dark={dark}
      maxW="max-w-3xl"
    >
      {!asc || !splitResult ? (
        <div className={`py-8 text-center text-xs ${muted}`}>
          Confirm at least one associate in Associate 360° to run Mid-Month Split-Cycle calculations.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={fieldLabelCls}>Select Associate *</label>
              <select
                value={asc.id}
                onChange={(e) => handleSelectAssociate(e.target.value)}
                className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
              >
                {resolvedAssociates.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName} ({a.empCode}) — {a.clientName} ({a.state})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={fieldLabelCls}>
                Segment 1 Days (1 to {totalDays - 1}) • Split: {splitResult.d1}d / {splitResult.d2}d
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={1}
                  max={totalDays - 1}
                  value={splitDay}
                  onChange={(e) => setSplitDay(Number(e.target.value))}
                  className="flex-1 cursor-pointer"
                />
                <span className="font-mono font-bold text-indigo-400 w-16 text-right">
                  {splitResult.d1}d / {splitResult.d2}d
                </span>
              </div>
            </div>
          </div>

          {/* Segment 2 Revised Terms */}
          <div className={`rounded-xl border p-3.5 space-y-3 ${bdr}`}>
            <div className="text-xs font-extrabold text-cyan-400 flex items-center gap-1.5">
              <ArrowRightLeft className="w-4 h-4" /> Segment 2 Terms (Days {splitResult.d1 + 1}–{totalDays})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className={fieldLabelCls}>Seg 2 Monthly Gross (₹)</label>
                <NumberInput
                  min={0}
                  step={500}
                  value={seg2Gross}
                  onValueChange={(__num) => setSeg2Gross(Math.max(0, __num || 0))}
                  className={`w-full rounded-xl border px-2.5 py-1.5 font-mono font-bold ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Seg 2 Bill Rate (₹)</label>
                <NumberInput
                  min={0}
                  step={500}
                  value={seg2BillRate}
                  onValueChange={(__num) => setSeg2BillRate(Math.max(0, __num || 0))}
                  className={`w-full rounded-xl border px-2.5 py-1.5 font-mono font-bold ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Seg 2 Client</label>
                <select
                  value={seg2ClientId}
                  onChange={(e) => setSeg2ClientId(e.target.value)}
                  className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>Seg 2 State (PT/LWF)</label>
                <select
                  value={seg2State}
                  onChange={(e) => setSeg2State(e.target.value as IndianState)}
                  className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
                >
                  {STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* 2-Segment Comparison Table */}
          <div className={`rounded-xl border overflow-hidden ${bdr}`}>
            <table className="w-full text-left text-xs font-mono">
              <thead className={`border-b font-sans ${bdr} ${muted}`}>
                <tr>
                  <th className="px-3.5 py-2.5">Segment &amp; Client / State</th>
                  <th className="px-2.5 py-2.5 text-center">Days</th>
                  <th className="px-2.5 py-2.5 text-right">Prorated Gross</th>
                  <th className="px-2.5 py-2.5 text-right">EPF / PT</th>
                  <th className="px-2.5 py-2.5 text-right">Net Pay</th>
                  <th className="px-3.5 py-2.5 text-right">Client Bill</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40">
                <tr>
                  <td className="px-3.5 py-2.5 font-sans">
                    <div className="font-bold">Segment 1 (Days 1–{splitResult.d1})</div>
                    <div className={`text-[10px] ${muted}`}>
                      {splitResult.seg1Row.clientName} ({splitResult.seg1Row.state}) • Base {inr(asc.monthlyGross)}
                    </div>
                  </td>
                  <td className="px-2.5 py-2.5 text-center">{splitResult.d1}d</td>
                  <td className="px-2.5 py-2.5 text-right">{inr(splitResult.seg1Row.earnedGross)}</td>
                  <td className="px-2.5 py-2.5 text-right text-rose-300">
                    -{inr(splitResult.seg1Row.epfEmployee + splitResult.seg1Row.professionalTax)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right text-emerald-400 font-bold">
                    {inr(splitResult.seg1Row.netTakeHome)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right text-indigo-400 font-bold">
                    {inr(splitResult.seg1Row.billAmount)}
                  </td>
                </tr>
                <tr>
                  <td className="px-3.5 py-2.5 font-sans">
                    <div className="font-bold">Segment 2 (Days {splitResult.d1 + 1}–{totalDays})</div>
                    <div className={`text-[10px] ${muted}`}>
                      {splitResult.seg2Row.clientName} ({splitResult.seg2Row.state}) • Base {inr(seg2Gross)}
                    </div>
                  </td>
                  <td className="px-2.5 py-2.5 text-center">{splitResult.d2}d</td>
                  <td className="px-2.5 py-2.5 text-right">{inr(splitResult.seg2Row.earnedGross)}</td>
                  <td className="px-2.5 py-2.5 text-right text-rose-300">
                    -{inr(splitResult.seg2Row.epfEmployee + splitResult.seg2Row.professionalTax)}
                  </td>
                  <td className="px-2.5 py-2.5 text-right text-emerald-400 font-bold">
                    {inr(splitResult.seg2Row.netTakeHome)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right text-indigo-400 font-bold">
                    {inr(splitResult.seg2Row.billAmount)}
                  </td>
                </tr>
                <tr className="bg-indigo-500/10 font-extrabold">
                  <td className="px-3.5 py-2.5 font-sans">Combined Cycle Total ({activeCycle})</td>
                  <td className="px-2.5 py-2.5 text-center">{totalDays}d</td>
                  <td className="px-2.5 py-2.5 text-right">{inr(splitResult.combinedGross)}</td>
                  <td className="px-2.5 py-2.5 text-right">—</td>
                  <td className="px-2.5 py-2.5 text-right text-emerald-400">
                    {inr(splitResult.combinedNet)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right text-indigo-400">
                    {inr(splitResult.combinedBill)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-inherit">
            <button
              type="button"
              onClick={exportSplitCsv}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr}`}
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" /> Export Split CSV
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Close
              </button>
              {splitResult.grossDifferential > 0 && (
                <button
                  type="button"
                  onClick={applyDifferentialToPayroll}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 font-bold text-white cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" /> Apply +{inr(splitResult.grossDifferential)} to Payroll
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};