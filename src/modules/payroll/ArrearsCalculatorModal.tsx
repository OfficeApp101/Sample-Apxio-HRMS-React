import React, { useMemo, useState } from 'react';
import { Calculator, CheckCircle2, Download, Sparkles } from 'lucide-react';
import type { Associate, CycleAssociateOverride, CycleOverridesMap, PayrollCycle } from '../../types/hrms.types';
import {
  DEFAULT_MIN_WAGES_TABLE,
  getMandatoryHra,
  getPreviousCycle,
  getSurroundingCycles,
  getTodayIso,
} from '../../config/statutory.config';
import { downloadFile, inr } from '../../engine/formatters';
import { getInvoiceWorkflowStage } from '../../engine/billing.engine';
import { calcSuggestedBillRate, computePayroll, resolveCycleAssociate } from '../../engine/payroll.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';
import { SearchableSelect } from '../../components/ui/SearchableSelect';

interface ArrearsCalculatorModalProps {
  dark: boolean;
  onClose: () => void;
  membersOverride?: Associate[];
  cycleOverridesOverride?: CycleOverridesMap;
  fnfLwdMapOverride?: Map<string, string>;
  onPatchOverride?: (ascId: string, patch: Partial<CycleAssociateOverride>) => void;
  isInternal?: boolean;
}

type ArrearsInputMode = 'percent' | 'flat_gross' | 'manual_components';

interface MonthDiffRow {
  cycle: PayrollCycle;
  payableDays: number;
  totalDays: number;
  oldGross: number;
  newGross: number;
  grossDiff: number;
  eeEpfDiff: number;
  erEpfDiff: number;
  eeEsicDiff: number;
  erEsicDiff: number;
  ptDiff: number;
  netDiff: number;
  ctcDiff: number;
  billDiff: number;
  epfCeiling: number;
}

export const ArrearsCalculatorModal: React.FC<ArrearsCalculatorModalProps> = ({
  dark,
  onClose,
  membersOverride,
  cycleOverridesOverride,
  fnfLwdMapOverride,
  onPatchOverride,
  isInternal = false,
}) => {
  const {
    activeCycle,
    clients,
    associates: wsAssociates,
    cycleOverrides: wsCycleOverrides,
    fnfLwdMap: wsFnfLwdMap,
    minWagesConfig,
    patchCycleOverride: wsPatchCycleOverride,
    invoices,
    setNotes,
    mintNoteNo,
    activeUser,
    logAudit,
    toast,
  } = useWorkspace();
  const associates = membersOverride ?? wsAssociates;
  const cycleOverrides = cycleOverridesOverride ?? wsCycleOverrides;
  const fnfLwdMap = fnfLwdMapOverride ?? wsFnfLwdMap;
  const patchCycleOverride = onPatchOverride ?? wsPatchCycleOverride;
  const { bdr, muted, inp } = getThemeClasses(dark);

  const confirmedAssociates = useMemo(
    () => associates.filter((a) => a.status !== 'Pre-Joining'),
    [associates]
  );

  const cycleTimeline = useMemo(
    () => getSurroundingCycles(activeCycle, 11, 0),
    [activeCycle]
  );

  const defaultFromCycle = useMemo(
    () => cycleTimeline[Math.max(0, cycleTimeline.length - 4)] ?? getPreviousCycle(activeCycle, 3),
    [cycleTimeline, activeCycle]
  );
  const defaultToCycle = useMemo(
    () => getPreviousCycle(activeCycle, 1),
    [activeCycle]
  );

  const [selectedAscId, setSelectedAscId] = useState<string>(confirmedAssociates[0]?.id ?? '');
  const [fromCycle, setFromCycle] = useState<PayrollCycle>(defaultFromCycle);
  const [toCycle, setToCycle] = useState<PayrollCycle>(
    cycleTimeline.includes(defaultToCycle) ? defaultToCycle : activeCycle
  );
  const [inputMode, setInputMode] = useState<ArrearsInputMode>('percent');
  const [hikePercent, setHikePercent] = useState<number>(10);
  const [flatGrossAdd, setFlatGrossAdd] = useState<number>(3_000);
  const [manualBasic, setManualBasic] = useState<number>(0);
  const [manualHra, setManualHra] = useState<number>(0);
  const [manualSpecial, setManualSpecial] = useState<number>(0);
  const [narration, setNarration] = useState<string>('Retroactive Salary / VDA Arrears');
  const [autoRaiseDebitNote, setAutoRaiseDebitNote] = useState<boolean>(true);

  const activeAsc: Associate | null = useMemo(
    () => confirmedAssociates.find((a) => a.id === selectedAscId) ?? confirmedAssociates[0] ?? null,
    [confirmedAssociates, selectedAscId]
  );

  const selectAssociate = (id: string): void => {
    setSelectedAscId(id);
    const next = confirmedAssociates.find((a) => a.id === id);
    if (next) {
      setManualBasic(next.salaryStructure.basic);
      setManualHra(next.salaryStructure.hra);
      setManualSpecial(next.salaryStructure.specialAllowance);
    }
  };

  // Build revised associate structure
  const revisedAsc: Associate | null = useMemo(() => {
    if (!activeAsc) return null;
    const cli = clients.find((c) => c.id === activeAsc.clientId);
    const customComps = activeAsc.salaryStructure.customComponents ?? [];
    const customSum = customComps.reduce((s, c) => s + (c.amount || 0), 0);
    const mwFloor =
      (minWagesConfig.table[activeAsc.state] ?? DEFAULT_MIN_WAGES_TABLE[activeAsc.state])[
        activeAsc.skillLevel
      ];

    let nextBasic = activeAsc.salaryStructure.basic;
    let nextHra = activeAsc.salaryStructure.hra;
    let nextSpecial = activeAsc.salaryStructure.specialAllowance;

    if (inputMode === 'percent') {
      const mult = 1 + Math.max(0, hikePercent) / 100;
      nextBasic = Math.max(mwFloor, Math.round(activeAsc.salaryStructure.basic * mult));
      nextHra = Math.max(
        getMandatoryHra(activeAsc.state, nextBasic),
        Math.round(activeAsc.salaryStructure.hra * mult)
      );
      nextSpecial = Math.round(activeAsc.salaryStructure.specialAllowance * mult);
    } else if (inputMode === 'flat_gross') {
      const add = Math.max(0, Math.round(flatGrossAdd));
      const addBasic = Math.round(add * 0.55);
      const addHra = Math.round(add * 0.25);
      const addSp = Math.max(0, add - addBasic - addHra);
      nextBasic = Math.max(mwFloor, activeAsc.salaryStructure.basic + addBasic);
      nextHra = Math.max(
        getMandatoryHra(activeAsc.state, nextBasic),
        activeAsc.salaryStructure.hra + addHra
      );
      nextSpecial = activeAsc.salaryStructure.specialAllowance + addSp;
    } else {
      nextBasic = Math.max(0, Math.round(manualBasic || activeAsc.salaryStructure.basic));
      nextHra = Math.max(0, Math.round(manualHra || activeAsc.salaryStructure.hra));
      nextSpecial = Math.max(0, Math.round(manualSpecial || activeAsc.salaryStructure.specialAllowance));
    }

    const nextGross = nextBasic + nextHra + nextSpecial + customSum;
    const draft: Associate = {
      ...activeAsc,
      monthlyGross: nextGross,
      salaryStructure: {
        ...activeAsc.salaryStructure,
        basic: nextBasic,
        hra: nextHra,
        specialAllowance: nextSpecial,
      },
    };
    const nextBill = cli
      ? Math.max(
          activeAsc.monthlyBillRate,
          calcSuggestedBillRate(
            draft,
            cli,
            activeCycle,
            fnfLwdMap.get(activeAsc.id),
            minWagesConfig.table
          )
        )
      : activeAsc.monthlyBillRate;
    return { ...draft, monthlyBillRate: nextBill };
  }, [
    activeAsc,
    clients,
    inputMode,
    hikePercent,
    flatGrossAdd,
    manualBasic,
    manualHra,
    manualSpecial,
    minWagesConfig.table,
    activeCycle,
    fnfLwdMap,
  ]);

  // Month-by-Month Statutory Recalculation Engine
  const monthRows = useMemo<MonthDiffRow[]>(() => {
    if (!activeAsc || !revisedAsc) return [];
    const fromIdx = cycleTimeline.indexOf(fromCycle);
    const toIdx = cycleTimeline.indexOf(toCycle);
    if (fromIdx === -1 || toIdx === -1) return [];
    const start = Math.min(fromIdx, toIdx);
    const end = Math.max(fromIdx, toIdx);
    const spanCycles = cycleTimeline.slice(start, end + 1);
    const lwd = fnfLwdMap.get(activeAsc.id);

    return spanCycles.map((cyc) => {
      const oldResolved = resolveCycleAssociate(activeAsc, cyc, cycleOverrides, lwd);
      const newResolved = resolveCycleAssociate(revisedAsc, cyc, cycleOverrides, lwd);
      const oldPr = computePayroll(oldResolved, cyc, lwd, minWagesConfig.table, 0, 0);
      const newPr = computePayroll(newResolved, cyc, lwd, minWagesConfig.table, 0, 0);

      return {
        cycle: cyc,
        payableDays: oldPr.payableDays,
        totalDays: oldPr.totalDays,
        oldGross: oldPr.earnedGross,
        newGross: newPr.earnedGross,
        grossDiff: newPr.earnedGross - oldPr.earnedGross,
        eeEpfDiff: newPr.epfEmployee - oldPr.epfEmployee,
        erEpfDiff:
          newPr.epfEmployer + newPr.edliAndAdmin - (oldPr.epfEmployer + oldPr.edliAndAdmin),
        eeEsicDiff: newPr.esicEmployee - oldPr.esicEmployee,
        erEsicDiff: newPr.esicEmployer - oldPr.esicEmployer,
        ptDiff: newPr.professionalTax - oldPr.professionalTax,
        netDiff: newPr.netTakeHome - oldPr.netTakeHome,
        ctcDiff: newPr.totalEmployerCTC - oldPr.totalEmployerCTC,
        billDiff: newPr.billAmount - oldPr.billAmount,
        epfCeiling: newPr.pfCeilingApplied,
      };
    });
  }, [activeAsc, revisedAsc, cycleTimeline, fromCycle, toCycle, cycleOverrides, fnfLwdMap, minWagesConfig.table]);

  const totals = useMemo(
    () =>
      monthRows.reduce(
        (acc, r) => ({
          grossDiff: acc.grossDiff + r.grossDiff,
          eeEpfDiff: acc.eeEpfDiff + r.eeEpfDiff,
          erEpfDiff: acc.erEpfDiff + r.erEpfDiff,
          eeEsicDiff: acc.eeEsicDiff + r.eeEsicDiff,
          erEsicDiff: acc.erEsicDiff + r.erEsicDiff,
          ptDiff: acc.ptDiff + r.ptDiff,
          netDiff: acc.netDiff + r.netDiff,
          ctcDiff: acc.ctcDiff + r.ctcDiff,
          billDiff: acc.billDiff + r.billDiff,
        }),
        {
          grossDiff: 0,
          eeEpfDiff: 0,
          erEpfDiff: 0,
          eeEsicDiff: 0,
          erEsicDiff: 0,
          ptDiff: 0,
          netDiff: 0,
          ctcDiff: 0,
          billDiff: 0,
        }
      ),
    [monthRows]
  );

  const exportCsv = (): void => {
    if (!activeAsc || monthRows.length === 0) return;
    const header =
      'Cycle,PayableDays,TotalDays,EPFCeiling,OldGross,NewGross,GrossDiff,EE_EPF_Diff,ER_EPF_EDLI_Diff,EE_ESIC_Diff,ER_ESIC_Diff,PT_Diff,NetArrearsPayable,EmployerCTC_Diff,ClientBill_Diff';
    const body = monthRows.map((r) =>
      [
        r.cycle,
        r.payableDays,
        r.totalDays,
        r.epfCeiling,
        r.oldGross,
        r.newGross,
        r.grossDiff,
        r.eeEpfDiff,
        r.erEpfDiff,
        r.eeEsicDiff,
        r.erEsicDiff,
        r.ptDiff,
        r.netDiff,
        r.ctcDiff,
        r.billDiff,
      ].join(',')
    );
    const fn = `Apxio_Statutory_Arrears_${activeAsc.empCode}_${fromCycle.replace(/\s+/g, '')}_to_${toCycle.replace(/\s+/g, '')}.csv`;
    downloadFile(fn, [header, ...body].join('\r\n'), 'text/csv');
    toast('Arrears Sheet Exported', `Downloaded ${monthRows.length}-month statutory differential CSV.`);
  };

  const postArrearsToPayroll = (): void => {
    if (!activeAsc || totals.grossDiff <= 0) {
      toast('No Positive Arrears', 'Adjust the revision inputs so Gross Arrears > ₹0.', 'warning');
      return;
    }

    const detailSummary = `${narration.trim() || 'Retro Arrears'} (${fromCycle}–${toCycle}: Gross +${inr(totals.grossDiff)}, EE EPF ${inr(totals.eeEpfDiff)}, ESIC ${inr(totals.eeEsicDiff)}, PT ${inr(totals.ptDiff)})`;

    patchCycleOverride(activeAsc.id, {
      arrearsAmount: Math.round(totals.grossDiff),
      arrearsReason: detailSummary,
      arrearsEpfEeDiff: Math.round(totals.eeEpfDiff),
      arrearsEpfErDiff: Math.round(totals.erEpfDiff),
      arrearsEsicEeDiff: Math.round(totals.eeEsicDiff),
      arrearsEsicErDiff: Math.round(totals.erEsicDiff),
      arrearsPtDiff: Math.round(totals.ptDiff),
    });

    if (!isInternal && autoRaiseDebitNote && totals.billDiff > 0) {
      const cli = clients.find((c) => c.id === activeAsc.clientId);
      const targetInv =
        invoices.find(
          (i) =>
            i.clientId === activeAsc.clientId &&
            i.category === 'Payroll' &&
            i.billingMonth === activeCycle &&
            getInvoiceWorkflowStage(i) !== 'Cancelled'
        ) ??
        invoices.find(
          (i) =>
            i.clientId === activeAsc.clientId &&
            i.category === 'Payroll' &&
            getInvoiceWorkflowStage(i) !== 'Cancelled'
        );
      if (cli && !targetInv) {
        toast(
          'Debit Note Skipped — No Client Invoice',
          `Arrears posted to payroll, but no existing invoice was found for ${cli.name} to link a Debit Note.`,
          'warning'
        );
      } else if (cli && targetInv) {
        const taxable = Math.round(totals.billDiff);
        const isSez = targetInv.gstType === 'SEZ-LUT (0%)';
        const gstRate = isSez ? 0 : 18;
        const gstAmt = Math.round((taxable * gstRate) / 100);
        const noteNo = mintNoteNo('DN', activeCycle, cli.state || cli.gstin);
        setNotes((prev) => [
          {
            id: `dn-retro-${Date.now()}`,
            noteNo,
            type: 'DN',
            invoiceId: targetInv.id,
            invoiceNo: targetInv.invoiceNo,
            clientId: cli.id,
            clientName: cli.name,
            category: 'Payroll',
            issueDate: getTodayIso(),
            reason: `Retroactive Arrears (${fromCycle}–${toCycle}) — ${activeAsc.fullName} (${activeAsc.empCode})`,
            taxableAmount: taxable,
            gstType: targetInv.gstType,
            gstRate,
            gstAmount: gstAmt,
            totalAmount: taxable + gstAmt,
            irnStatus: 'Pending IRN',
            poNumber: targetInv.poNumber,
          },
          ...prev,
        ]);
      }
    }

    logAudit(
      activeUser.fullName,
      `Posted month-by-month Retro Arrears for ${activeAsc.fullName} (${activeAsc.empCode}) in ${activeCycle}: Gross +${inr(totals.grossDiff)}, Statutory Diff (EPF ${inr(totals.eeEpfDiff + totals.erEpfDiff)}, ESIC ${inr(totals.eeEsicDiff + totals.erEsicDiff)}, PT ${inr(totals.ptDiff)}), Bill +${inr(totals.billDiff)}`
    );
    toast(
      'Retroactive Arrears Posted',
      `Applied +${inr(totals.grossDiff)} arrears to ${activeAsc.fullName} in ${activeCycle}${autoRaiseDebitNote && totals.billDiff > 0 ? ' + Client Debit Note issued' : ''}.`
    );
    onClose();
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <Modal
      title="Retroactive Arrears & Month-by-Month Statutory Recalculator"
      subtitle={`Computes exact historical EPF, ESIC, PT, Employer CTC & Client Bill differentials per month using actual paid days`}
      onClose={onClose}
      dark={dark}
      maxW="max-w-5xl"
    >
      {!activeAsc || !revisedAsc ? (
        <div className={`py-8 text-center text-xs ${muted}`}>
          No confirmed associates available for retroactive arrears calculation.
        </div>
      ) : (
        <div className="space-y-4 text-xs">
          {/* Row 1: Associate + Cycle Span */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6">
              <label className={fieldLabelCls}>Select Associate *</label>
              <SearchableSelect
                ariaLabel="Select Associate for Retroactive Arrears"
                value={activeAsc.id}
                onChange={selectAssociate}
                dark={dark}
                searchPlaceholder="Search ID, name or client..."
                options={confirmedAssociates.map((a) => ({
                  value: a.id,
                  label: `${a.fullName} (${a.empCode})`,
                  sublabel: `${a.clientName} • ${a.state} • Gross ${inr(a.monthlyGross)}`,
                  badge: a.status,
                }))}
              />
            </div>

            <div className="md:col-span-3">
              <label className={fieldLabelCls}>Effective From Cycle</label>
              <select
                value={fromCycle}
                onChange={(e) => setFromCycle(e.target.value as PayrollCycle)}
                className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
              >
                {cycleTimeline.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className={fieldLabelCls}>Effective Through Cycle</label>
              <select
                value={toCycle}
                onChange={(e) => setToCycle(e.target.value as PayrollCycle)}
                className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
              >
                {cycleTimeline.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 2: Revision Input Mode */}
          <div className={`rounded-xl border p-3.5 space-y-3 ${bdr}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-extrabold text-indigo-400 flex items-center gap-1.5">
                <Calculator className="w-3.5 h-3.5" /> Revised Structure Basis
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['percent', '% Hike'],
                    ['flat_gross', 'Flat Gross Add (₹)'],
                    ['manual_components', 'Manual Basic / HRA / Special'],
                  ] as const
                ).map(([m, lbl]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setInputMode(m);
                      if (m === 'manual_components' && manualBasic === 0) {
                        setManualBasic(activeAsc.salaryStructure.basic);
                        setManualHra(activeAsc.salaryStructure.hra);
                        setManualSpecial(activeAsc.salaryStructure.specialAllowance);
                      }
                    }}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                      inputMode === m ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              {inputMode === 'percent' && (
                <div>
                  <label className={fieldLabelCls}>Increment Percentage (%)</label>
                  <NumberInput
                    min={0}
                    max={100}
                    step={0.5}
                    value={hikePercent}
                    onValueChange={(v) => setHikePercent(Math.max(0, v))}
                    className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                  />
                </div>
              )}
              {inputMode === 'flat_gross' && (
                <div>
                  <label className={fieldLabelCls}>Monthly Gross Increase (₹)</label>
                  <NumberInput
                    min={0}
                    step={500}
                    value={flatGrossAdd}
                    onValueChange={(v) => setFlatGrossAdd(Math.max(0, v))}
                    className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                  />
                </div>
              )}
              {inputMode === 'manual_components' && (
                <>
                  <div>
                    <label className={fieldLabelCls}>Revised Basic + DA (₹)</label>
                    <NumberInput
                      min={0}
                      step={100}
                      value={manualBasic}
                      onValueChange={(v) => setManualBasic(Math.max(0, v))}
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Revised HRA (₹)</label>
                    <NumberInput
                      min={0}
                      step={100}
                      value={manualHra}
                      onValueChange={(v) => setManualHra(Math.max(0, v))}
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Revised Special Allow. (₹)</label>
                    <NumberInput
                      min={0}
                      step={100}
                      value={manualSpecial}
                      onValueChange={(v) => setManualSpecial(Math.max(0, v))}
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                    />
                  </div>
                </>
              )}

              <div className={inputMode === 'manual_components' ? 'sm:col-span-3' : 'sm:col-span-2'}>
                <div className={`rounded-xl border px-3 py-2 font-mono text-[11px] flex flex-wrap justify-between gap-2 ${bdr}`}>
                  <span>
                    Old Gross: <strong>{inr(activeAsc.monthlyGross)}</strong> (Basic {inr(activeAsc.salaryStructure.basic)})
                  </span>
                  <span className="text-emerald-400">
                    New Gross: <strong>{inr(revisedAsc.monthlyGross)}</strong> (Basic {inr(revisedAsc.salaryStructure.basic)} • HRA {inr(revisedAsc.salaryStructure.hra)})
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Row 3: Totals KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono">
            <div className={`rounded-xl border p-3 ${bdr}`}>
              <div className={`font-sans text-[10px] ${muted}`}>Total Gross Arrears ({monthRows.length}m)</div>
              <div className="text-base font-extrabold text-indigo-400 mt-0.5">+{inr(totals.grossDiff)}</div>
            </div>
            <div className={`rounded-xl border p-3 ${bdr}`}>
              <div className={`font-sans text-[10px] ${muted}`}>Statutory Diff (EE + ER)</div>
              <div className="text-base font-extrabold text-amber-400 mt-0.5">
                +{inr(totals.eeEpfDiff + totals.erEpfDiff + totals.eeEsicDiff + totals.erEsicDiff + totals.ptDiff)}
              </div>
              <div className={`font-sans text-[9px] ${muted}`}>
                EPF {inr(totals.eeEpfDiff + totals.erEpfDiff)} • ESIC {inr(totals.eeEsicDiff + totals.erEsicDiff)} • PT {inr(totals.ptDiff)}
              </div>
            </div>
            <div className={`rounded-xl border p-3 ${bdr}`}>
              <div className={`font-sans text-[10px] ${muted}`}>Net Arrears In-Hand</div>
              <div className="text-base font-extrabold text-emerald-400 mt-0.5">+{inr(totals.netDiff)}</div>
            </div>
            <div className={`rounded-xl border p-3 ${bdr}`}>
              <div className={`font-sans text-[10px] ${muted}`}>Client Bill Diff (Pre-GST)</div>
              <div className="text-base font-extrabold text-cyan-400 mt-0.5">+{inr(totals.billDiff)}</div>
            </div>
          </div>

          {/* Row 4: Month-by-Month Breakdown Table */}
          <div className={`rounded-xl border overflow-hidden ${bdr}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className={`border-b font-sans ${bdr} ${muted}`}>
                  <tr>
                    <th className="px-3 py-2.5">Cycle</th>
                    <th className="px-2.5 py-2.5">Paid Days</th>
                    <th className="px-2.5 py-2.5 text-right">Gross Diff</th>
                    <th className="px-2.5 py-2.5 text-right">EE EPF Δ</th>
                    <th className="px-2.5 py-2.5 text-right">ER EPF/EDLI Δ</th>
                    <th className="px-2.5 py-2.5 text-right">ESIC (EE+ER) Δ</th>
                    <th className="px-2.5 py-2.5 text-right">PT Δ</th>
                    <th className="px-2.5 py-2.5 text-right">Net Arrears</th>
                    <th className="px-3 py-2.5 text-right">Bill Δ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40">
                  {monthRows.map((r) => (
                    <tr key={r.cycle} className="hover:bg-indigo-500/5">
                      <td className="px-3 py-2 font-sans font-bold">
                        {r.cycle}{' '}
                        <span className={`font-mono text-[9px] font-normal ${muted}`}>
                          (Cap {inr(r.epfCeiling)})
                        </span>
                      </td>
                      <td className="px-2.5 py-2">{r.payableDays}/{r.totalDays}d</td>
                      <td className="px-2.5 py-2 text-right font-bold text-indigo-300">+{inr(r.grossDiff)}</td>
                      <td className="px-2.5 py-2 text-right">{inr(r.eeEpfDiff)}</td>
                      <td className="px-2.5 py-2 text-right">{inr(r.erEpfDiff)}</td>
                      <td className="px-2.5 py-2 text-right">{inr(r.eeEsicDiff + r.erEsicDiff)}</td>
                      <td className="px-2.5 py-2 text-right">{inr(r.ptDiff)}</td>
                      <td className="px-2.5 py-2 text-right font-bold text-emerald-400">+{inr(r.netDiff)}</td>
                      <td className="px-3 py-2 text-right text-cyan-400">+{inr(r.billDiff)}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-800/30 font-extrabold">
                    <td colSpan={2} className="px-3 py-2.5 font-sans">TOTAL ({monthRows.length} Months)</td>
                    <td className="px-2.5 py-2.5 text-right text-indigo-400">+{inr(totals.grossDiff)}</td>
                    <td className="px-2.5 py-2.5 text-right">{inr(totals.eeEpfDiff)}</td>
                    <td className="px-2.5 py-2.5 text-right">{inr(totals.erEpfDiff)}</td>
                    <td className="px-2.5 py-2.5 text-right">{inr(totals.eeEsicDiff + totals.erEsicDiff)}</td>
                    <td className="px-2.5 py-2.5 text-right">{inr(totals.ptDiff)}</td>
                    <td className="px-2.5 py-2.5 text-right text-emerald-400">+{inr(totals.netDiff)}</td>
                    <td className="px-3 py-2.5 text-right text-cyan-400">+{inr(totals.billDiff)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Row 5: Narration + Debit Note Option + Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div>
              <label className={fieldLabelCls}>Payslip Arrears Narration</label>
              <input
                value={narration}
                onChange={(e) => setNarration(e.target.value)}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            {!isInternal && (
              <label className={`flex items-center gap-2 rounded-xl border p-3 cursor-pointer mt-4 sm:mt-0 ${bdr}`}>
                <input
                  type="checkbox"
                  checked={autoRaiseDebitNote}
                  onChange={(e) => setAutoRaiseDebitNote(e.target.checked)}
                />
                <span>
                  Auto-issue linked <strong>Client Debit Note</strong> for +{inr(totals.billDiff)} (+GST)
                </span>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-inherit">
            <button
              type="button"
              onClick={exportCsv}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr}`}
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" /> Export Statutory Arrears (.csv)
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Close
              </button>
              <button
                type="button"
                onClick={postArrearsToPayroll}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white shadow cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Post Arrears to {activeCycle}
                <CheckCircle2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};