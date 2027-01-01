import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  ChevronDown,
  Copy,
  Edit3,
  Lock,
  Plus,
  Printer,
  Scale,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  CustomComponent,
  EngagementType,
  Gender,
  IndianState,
  SkillLevel,
} from '../../types/hrms.types';
import {
  DEFAULT_MIN_WAGES_TABLE,
  MANDATORY_HRA_RULES,
  SKILL_LEVELS,
  STATES,
  getEpfoCeiling,
} from '../../config/statutory.config';
import {
  getInsuranceSummary,
  inr,
} from '../../engine/formatters';
import {
  buildBrandedSalaryQuoteHtml,
  openBrandedPrintWindow,
} from '../../engine/brandedPrint.engine';
import {
  DEFAULT_BENCHMARK_CLIENT,
  buildSalaryQuoteText,
  evaluateManualComponents,
  getMinCompliantGross,
  getMinFloorGrossWithMandatoryHra,
  solveSalaryCalculation,
  type BasicBasis,
  type SalaryCalcMode,
} from '../../engine/salaryCalculator.engine';
import { useMasterRules } from '../../services/masterRules.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { NumberInput } from './NumberInput';
export const SalaryCalculatorPanel: React.FC<{ dark: boolean; lockedClientId?: string }> = ({ dark, lockedClientId }) => {
  const {
    activeCycle,
    clients,
    minWagesConfig,
    agencyProfile,
    effectivePermissions,
    toast,
  } = useWorkspace();
  const { rules } = useMasterRules();
  const basicFloorPct = Math.max(50, rules.statutory.basicPctOfCtcFloor || 51);
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const canSeeMargins = effectivePermissions.viewCommercialMargins && !lockedClientId;
  // Bidirectional Salary Calculator State (0-Client Safe + >=51% of CTC Customizable Basic)
  const [calcClientId, setCalcClientId] = useState<string>(clients[0]?.id ?? '');
  const [calcState, setCalcState] = useState<IndianState>(
    clients[0]?.workLocations[0]?.state ?? 'Maharashtra'
  );
  const [calcSkill, setCalcSkill] = useState<SkillLevel>('Skilled');
  const [calcEngagement, setCalcEngagement] = useState<EngagementType>('Sourcing');
  const [calcGender, setCalcGender] = useState<Gender>('Male');
  const [calcMode, setCalcMode] = useState<SalaryCalcMode>('ctc');
  const [calcAmount, setCalcAmount] = useState<number>(38_000);
  const [calcBasicBasis, setCalcBasicBasis] = useState<BasicBasis>('ctc');
  const [calcBasicPct, setCalcBasicPct] = useState<number>(51);
  const [calcEnforceMwBasic, setCalcEnforceMwBasic] = useState<boolean>(true);
  const [calcEnforceMandatoryHra, setCalcEnforceMandatoryHra] = useState<boolean>(true);
  const [calcPfActuals, setCalcPfActuals] = useState<boolean>(false);
  const [calcEpsEligible, setCalcEpsEligible] = useState<boolean>(() => rules.eligibility.epsDefaultEligible ?? true);
  const [calcConveyanceExcl, setCalcConveyanceExcl] = useState<boolean>(false);
  const [calcIncludeBonus, setCalcIncludeBonus] = useState<boolean>(false);
  const [calcIncludeGratuity, setCalcIncludeGratuity] = useState<boolean>(false);
  const [calcIsPwd, setCalcIsPwd] = useState<boolean>(false);
  const [calcVpfPct, setCalcVpfPct] = useState<number>(0);
  const [calcIsIw, setCalcIsIw] = useState<boolean>(false);
  const [calcExGratia, setCalcExGratia] = useState<boolean>(false);
  const [manualCalcMode, setManualCalcMode] = useState<boolean>(false);
  const [manualBasic, setManualBasic] = useState<number>(19_800);
  const [manualHra, setManualHra] = useState<number>(9_900);
  const [manualSpecial, setManualSpecial] = useState<number>(5_300);
  const [manualCustom, setManualCustom] = useState<CustomComponent[]>([]);
  const [compareOpen, setCompareOpen] = useState<boolean>(false);
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);
  const [scenarioBMode, setScenarioBMode] = useState<SalaryCalcMode>('ctc');
  const [scenarioBAmount, setScenarioBAmount] = useState<number>(45_000);
  const effectiveClientId = lockedClientId || calcClientId;
  const selectedCalcClient =
    clients.find((c) => c.id === effectiveClientId) ?? clients[0] ?? DEFAULT_BENCHMARK_CLIENT;
  useEffect(() => {
    if (!lockedClientId) return;
    setCalcClientId(lockedClientId);
    const cli = clients.find((c) => c.id === lockedClientId);
    if (cli?.workLocations[0]?.state) {
      setCalcState(cli.workLocations[0].state);
    }
  }, [lockedClientId, clients]);
  const epfCeiling = getEpfoCeiling(activeCycle);
  const calcInput = useMemo(
    () => ({
      mode: calcMode,
      inputAmount: calcAmount,
      client: clients.length > 0 ? selectedCalcClient : null,
      state: calcState,
      skillLevel: calcSkill,
      engagementType: calcEngagement,
      gender: calcGender,
      pfOnActuals: calcPfActuals,
      epsEligible: calcEpsEligible,
      lwfApplicable: true,
      includeConveyanceExclusion: calcConveyanceExcl,
      basicBasis: calcBasicBasis,
      basicPercent: calcBasicPct,
      enforceMinWageOnBasic: calcEnforceMwBasic,
      enforceMandatoryHra: calcEnforceMandatoryHra,
      includeBonus833: calcIncludeBonus,
      includeGratuity481: calcIncludeGratuity,
      includeContractualExGratia: calcExGratia,
      vpfPercent: calcVpfPct,
      isInternationalWorker: calcIsIw,
      isPwd: calcIsPwd,
      cycle: activeCycle,
      minWagesTable: minWagesConfig.table,
      agencyState: agencyProfile.state,
    }),
    [
      calcMode,
      calcAmount,
      clients.length,
      selectedCalcClient,
      calcState,
      calcSkill,
      calcEngagement,
      calcGender,
      calcPfActuals,
      calcEpsEligible,
      calcConveyanceExcl,
      calcBasicBasis,
      calcBasicPct,
      calcEnforceMwBasic,
      calcEnforceMandatoryHra,
      calcIncludeBonus,
      calcIncludeGratuity,
      calcExGratia,
      calcVpfPct,
      calcIsIw,
      calcIsPwd,
      activeCycle,
      minWagesConfig.table,
      agencyProfile.state,
    ]
  );
  const autoCalcResult = useMemo(() => solveSalaryCalculation(calcInput), [calcInput]);
  const calcResult = useMemo(
    () =>
      manualCalcMode
        ? evaluateManualComponents(
            {
              basic: manualBasic,
              hra: manualHra,
              specialAllowance: manualSpecial,
              customComponents: manualCustom,
            },
            calcInput
          )
        : autoCalcResult,
    [manualCalcMode, manualBasic, manualHra, manualSpecial, manualCustom, calcInput, autoCalcResult]
  );
  /** Produces a Candidate-Safe quote (strips Agency Fee & Client Bill lines when margin-masked) */
  const getSafeQuoteText = (): string => {
    const full = buildSalaryQuoteText(calcInput, calcResult, agencyProfile);
    if (canSeeMargins) return full;
    const lines = full.split('\n');
    const ctcIdx = lines.findIndex((l) => l.includes('TOTAL EMPLOYER CTC (C)'));
    if (ctcIdx === -1) return full;
    return [
      ...lines.slice(0, ctcIdx + 1),
      '========================================================================',
    ].join('\n');
  };
  const scenarioBResult = useMemo(
    () =>
      compareOpen
        ? solveSalaryCalculation({
            ...calcInput,
            mode: scenarioBMode,
            inputAmount: Math.max(0, scenarioBAmount || 0),
          })
        : null,
    [compareOpen, calcInput, scenarioBMode, scenarioBAmount]
  );
  const openBrandedCalcPdf = (docKind: 'quote' | 'annexure'): void => {
    const html = buildBrandedSalaryQuoteHtml({
      docKind,
      agency: agencyProfile,
      clientName: selectedCalcClient.name,
      engagementType: calcEngagement,
      state: calcState,
      skillLevel: calcSkill,
      cycle: activeCycle,
      rulesVersion: rules.version,
      rulesEffectiveFrom: rules.effectiveFrom,
      rulesGazetteRef: rules.gazetteOrPolicyRef,
      basicPctCtc: calcResult.effectiveBasicPctCtc,
      basicPctGross: calcResult.effectiveBasicPctGross,
      minWageFloor: calcResult.minWageFloor,
      isMetroHra: calcResult.isMetroHraState,
      vpfPercent: calcVpfPct,
      epsRatePct: rules.statutory.epsRatePct,
      bonusRatePct: rules.statutory.bonusMinRatePct,
      gratuityRatePct: rules.statutory.gratuityMonthlyRatePct,
      showCommercialBilling: docKind === 'quote' && canSeeMargins,
      payroll: calcResult.payroll,
      insuranceTags: calcResult.insuranceTags,
      bonusProvision: calcResult.bonusProvision,
      gratuityProvision: calcResult.gratuityProvision,
      effectiveEmployerCtc: calcResult.effectiveEmployerCtc,
      serviceFeeLabel: calcResult.serviceFeeLabel,
      agencyServiceFee: calcResult.agencyServiceFee,
      clientBillPreGst: calcResult.clientBillPreGst,
      gstType: calcResult.gstType,
      gstAmount: calcResult.gstAmount,
      clientBillInclGst: calcResult.clientBillInclGst,
    });
    openBrandedPrintWindow(html);
    toast(
      docKind === 'annexure' ? 'Offer Annexure Ready' : 'Salary Quote PDF Ready',
      `Opened branded A4 PDF (Master Rules v${rules.version}) — click Print / Save PDF.`
    );
  };
  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
        const p = calcResult.payroll;
        const insSummary = getInsuranceSummary(selectedCalcClient.insurance);
        const minWageFloor = calcResult.minWageFloor;
        const stateHraAct = MANDATORY_HRA_RULES[calcState];
        const exactFloorGross = getMinFloorGrossWithMandatoryHra(minWageFloor, calcState);
        const grossFor51PctBasic = Math.max(exactFloorGross, getMinCompliantGross(minWageFloor, 51));
        const isBelow51Ctc =
          calcResult.effectiveEmployerCtc > 0 &&
          p.basic < Math.floor(calcResult.effectiveEmployerCtc * (basicFloorPct / 100));
        return (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* LEFT PANEL: INPUTS */}
            <div className={`xl:col-span-5 rounded-2xl border p-5 space-y-4 ${card}`}>
              <div className="flex items-center justify-between border-b border-inherit pb-2.5">
                <div>
                  <h2 className="text-sm font-extrabold flex items-center gap-1.5 text-indigo-400">
                    <Calculator className="w-4 h-4" /> 2026 Staffing Salary Calculator
                    <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] text-indigo-300">
                      Rules v{rules.version}
                    </span>
                  </h2>
                  <p className={`text-[11px] ${muted}`}>
                    ≥51% CTC Customizable • ₹{Math.round(epfCeiling * 0.12)} EPF Cap •{' '}
                    {calcResult.isMetroHraState ? '50% 8-Metro HRA' : '40% Non-Metro HRA'}
                  </p>
                </div>
              </div>
              {/* 3-Way Calculation Mode Switcher */}
              <div>
                <label className={fieldLabelCls}>Calculation Direction</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['ctc', 'CTC → Gross & Net'],
                      ['gross', 'Gross → Net & CTC'],
                      ['net', 'Net → Gross & CTC'],
                    ] as const
                  ).map(([m, lbl]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setManualCalcMode(false);
                        setCalcMode(m);
                        if (m === 'gross') setCalcAmount(calcResult.monthlyGross);
                        if (m === 'net') setCalcAmount(calcResult.payroll.netTakeHome);
                        if (m === 'ctc') setCalcAmount(calcResult.effectiveEmployerCtc);
                      }}
                      className={`rounded-xl px-2 py-2 text-[11px] font-bold cursor-pointer ${
                        calcMode === m
                          ? 'bg-indigo-600 text-white shadow'
                          : `border ${bdr} ${muted} hover:text-indigo-400`
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              {/* Target Amount + 2 Compliant Min Wage Snap Presets */}
              <div className="space-y-2">
                <label className="block text-[11px] font-bold text-emerald-400">
                  {calcMode === 'gross'
                    ? 'Target Monthly Gross Salary (₹)'
                    : calcMode === 'net'
                    ? 'Desired Monthly Net Take-Home (₹)'
                    : 'Fixed Monthly Employer CTC (₹)'}
                </label>
                <NumberInput
                  min={0}
                  step={500}
                  value={calcAmount}
                  onValueChange={(__num) => {
                    setManualCalcMode(false);
                    setCalcAmount(Math.max(0, __num || 0));
                  }}
                  className={`w-full rounded-xl border px-3.5 py-2.5 font-mono text-base font-extrabold outline-none ${inp}`}
                />
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className={`text-[10px] font-mono ${muted}`}>
                    Annual: {inr(calcAmount * 12)}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCalcMode('gross');
                        setCalcBasicBasis('gross');
                        setCalcEnforceMwBasic(true);
                        setCalcEnforceMandatoryHra(true);
                        setCalcBasicPct(100);
                        setCalcAmount(exactFloorGross);
                        toast(
                          'Snapped to Exact Statutory Floor',
                          stateHraAct
                            ? `Basic = ${inr(minWageFloor)} + Mandatory 5% HRA ${inr(exactFloorGross - minWageFloor)} = ${inr(exactFloorGross)} Gross.`
                            : `Basic+DA = ${inr(minWageFloor)} (${calcState} • ${calcSkill}).`
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-400 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />{' '}
                      {stateHraAct ? `MW + 5% HRA (${inr(exactFloorGross)})` : `Basic = MW (${inr(minWageFloor)})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCalcMode('gross');
                        setCalcBasicBasis('gross');
                        setCalcEnforceMwBasic(true);
                        setCalcBasicPct(51);
                        setCalcAmount(grossFor51PctBasic);
                        toast(
                          '51% Basic = Min Wage Applied',
                          `Gross = ${inr(grossFor51PctBasic)} → Basic+DA = ${inr(minWageFloor)} (≥51%) + HRA & Allowances.`
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2 py-0.5 text-[10px] font-bold text-indigo-300 cursor-pointer"
                    >
                      51% Basic = MW ({inr(grossFor51PctBasic)})
                    </button>
                  </div>
                </div>
              </div>
              {/* Client, State, Skill & Engagement */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className={fieldLabelCls}>Client Account (Auto-Loads Insurance &amp; Benefits)</label>
                  {clients.length === 0 ? (
                    <div className={`rounded-xl border px-3 py-2 text-xs ${bdr} ${muted}`}>
                      Using <strong>Standard Quote Benchmark</strong> (₹0 Insurance). Onboard a client in Client 360° to load custom benefits.
                    </div>
                  ) : lockedClientId ? (
                    <div className={`rounded-xl border px-3 py-2 text-xs font-bold flex items-center justify-between gap-2 ${bdr}`}>
                      <span className="truncate">
                        {selectedCalcClient.name} — Ins: {inr(getInsuranceSummary(selectedCalcClient.insurance).total)}/mo
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400 shrink-0">
                        <Lock className="w-3 h-3" /> Account Locked
                      </span>
                    </div>
                  ) : (
                    <select
                      value={selectedCalcClient.id}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setCalcClientId(nextId);
                        const cli = clients.find((c) => c.id === nextId);
                        if (cli?.workLocations[0]?.state) {
                          setCalcState(cli.workLocations[0].state);
                        }
                      }}
                      className={`w-full rounded-xl border px-3 py-2 text-xs font-semibold ${inp}`}
                    >
                      {clients.map((c) => {
                        const ci = getInsuranceSummary(c.insurance);
                        return (
                          <option key={c.id} value={c.id}>
                            {c.name} — Ins: {inr(ci.total)}/mo{canSeeMargins ? ` • ${c.serviceFeeType}` : ''}
                          </option>
                        );
                      })}
                    </select>
                  )}
                </div>
                <div>
                  <label className={fieldLabelCls}>Deployment State (PT / LWF / HRA / MW)</label>
                  <select
                    value={calcState}
                    onChange={(e) => setCalcState(e.target.value as IndianState)}
                    className={`w-full rounded-xl border px-3 py-2 text-xs ${inp}`}
                  >
                    {STATES.map((st) => (
                      <option key={st} value={st}>
                        {st} {MANDATORY_HRA_RULES[st] ? '(5% Min HRA)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>Skill Level (Basic+DA Min Wage)</label>
                  <select
                    value={calcSkill}
                    onChange={(e) => setCalcSkill(e.target.value as SkillLevel)}
                    className={`w-full rounded-xl border px-3 py-2 text-xs ${inp}`}
                  >
                    {SKILL_LEVELS.map((sk) => {
                      const w = (minWagesConfig.table[calcState] ?? DEFAULT_MIN_WAGES_TABLE[calcState])[sk];
                      return (
                        <option key={sk} value={sk}>
                          {sk} ({inr(w)})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>Engagement Model</label>
                  <select
                    value={calcEngagement}
                    onChange={(e) => setCalcEngagement(e.target.value as EngagementType)}
                    className={`w-full rounded-xl border px-3 py-2 text-xs font-bold ${inp}`}
                  >
                    <option value="Sourcing">Sourcing</option>
                    <option value="Transfer">Transfer / Payrolling</option>
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>Gender (MH Women PT ≤₹25k)</label>
                  <select
                    value={calcGender}
                    onChange={(e) => setCalcGender(e.target.value as Gender)}
                    className={`w-full rounded-xl border px-3 py-2 text-xs ${inp}`}
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>
              {/* Basic Basis (% of CTC vs % of Gross) + >=51% Customizable Slider & Number Input */}
              <div className={`rounded-xl border p-3.5 space-y-2.5 text-xs ${bdr}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">Basic+DA Calculation Basis</span>
                  <div className={`inline-flex rounded-lg border p-0.5 ${bdr}`}>
                    <button
                      type="button"
                      onClick={() => setCalcBasicBasis('ctc')}
                      className={`rounded-lg px-2.5 py-0.5 text-[10px] font-bold cursor-pointer ${
                        calcBasicBasis === 'ctc' ? 'bg-indigo-600 text-white' : muted
                      }`}
                    >
                      % of CTC
                    </button>
                    <button
                      type="button"
                      onClick={() => setCalcBasicBasis('gross')}
                      className={`rounded-lg px-2.5 py-0.5 text-[10px] font-bold cursor-pointer ${
                        calcBasicBasis === 'gross' ? 'bg-indigo-600 text-white' : muted
                      }`}
                    >
                      % of Gross
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className={muted}>
                    Target Basic: <strong className="font-mono text-indigo-400">{calcBasicPct}% of {calcBasicBasis.toUpperCase()}</strong>
                  </span>
                  <span className="font-mono text-[11px] font-bold text-emerald-400">
                    Actual: {calcResult.effectiveBasicPctCtc}% CTC / {calcResult.effectiveBasicPctGross}% Gross
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <input
                    type="range"
                    min={51}
                    max={100}
                    step={1}
                    value={calcBasicPct}
                    onChange={(e) =>
                      setCalcBasicPct(Math.max(51, Math.min(100, Number(e.target.value) || 51)))
                    }
                    className="flex-1 cursor-pointer"
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <NumberInput
                      min={51}
                      max={100}
                      value={calcBasicPct}
                      onValueChange={(__num) =>
                        setCalcBasicPct(Math.max(51, Math.min(100, __num || 51)))
                      }
                      className={`w-16 rounded-lg border px-2 py-1 font-mono text-xs font-bold text-center ${inp}`}
                    />
                    <span className="font-mono font-bold text-indigo-400">%</span>
                  </div>
                </div>
                <div className="space-y-1.5 pb-1.5 border-b border-inherit">
                  <label className="flex items-center gap-2 font-semibold text-emerald-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={calcEnforceMwBasic}
                      onChange={(e) => setCalcEnforceMwBasic(e.target.checked)}
                    />
                    Auto-Floor Basic+DA ≥ State Min Wage ({inr(minWageFloor)})
                  </label>
                  <label className="flex items-center gap-2 font-semibold text-cyan-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={calcEnforceMandatoryHra}
                      onChange={(e) => setCalcEnforceMandatoryHra(e.target.checked)}
                    />
                    Enforce Mandatory State HRA {stateHraAct ? `(${calcState}: 5% Min)` : '(N/A in State)'}
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2.5 pt-1">
                  <label className="flex items-start gap-2 cursor-pointer leading-snug">
                    <input
                      type="checkbox"
                      className="mt-0.5 shrink-0"
                      checked={calcPfActuals}
                      onChange={(e) => setCalcPfActuals(e.target.checked)}
                    />
                    <span>
                      PF on Actuals
                      <span className={`block text-[10px] ${muted}`}>Else ₹{Math.round(epfCeiling / 1000)}k wage cap</span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer leading-snug">
                    <input
                      type="checkbox"
                      className="mt-0.5 shrink-0"
                      checked={calcEpsEligible}
                      onChange={(e) => setCalcEpsEligible(e.target.checked)}
                    />
                    <span>
                      EPS {rules.statutory.epsRatePct}% Mandatory
                      <span className={`block text-[10px] ${muted}`}>Uncheck if exempt / age ≥ {rules.regulatoryOps.epsCutoffAge}</span>
                    </span>
                  </label>
                </div>
                {(() => {
                  const advActiveCount = [
                    calcConveyanceExcl,
                    calcIncludeBonus,
                    calcIncludeGratuity,
                    calcExGratia,
                    calcIsIw,
                    calcIsPwd,
                    calcVpfPct > 0,
                  ].filter(Boolean).length;
                  return (
                    <div className={`border-t pt-2.5 space-y-2.5 ${bdr}`}>
                      <button
                        type="button"
                        onClick={() => setAdvancedOpen((v) => !v)}
                        aria-expanded={advancedOpen}
                        className="w-full flex items-center justify-between gap-2 text-left text-[11px] font-bold text-indigo-400 hover:underline cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span>Advanced Statutory Options (Bonus, Gratuity, VPF, IW, PwD)</span>
                          {advActiveCount > 0 && (
                            <span className="rounded-full bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-indigo-300">
                              {advActiveCount} active
                            </span>
                          )}
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform ${advancedOpen ? 'rotate-180' : ''}`}
                        />
                      </button>
                      {advancedOpen && (
                        <div className="space-y-2.5 pt-1">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2.5">
                            <label className="flex items-start gap-2 cursor-pointer leading-snug">
                              <input
                                type="checkbox"
                                className="mt-0.5 shrink-0"
                                checked={calcConveyanceExcl}
                                onChange={(e) => setCalcConveyanceExcl(e.target.checked)}
                              />
                              <span>Conveyance ₹1,600 (ESIC Excl.)</span>
                            </label>
                            <label className="flex items-start gap-2 cursor-pointer leading-snug">
                              <input
                                type="checkbox"
                                className="mt-0.5 shrink-0"
                                checked={calcIncludeBonus}
                                onChange={(e) => setCalcIncludeBonus(e.target.checked)}
                              />
                              <span>+ Monthly Bonus ({rules.statutory.bonusMinRatePct}%)</span>
                            </label>
                            <label className="flex items-start gap-2 cursor-pointer leading-snug">
                              <input
                                type="checkbox"
                                className="mt-0.5 shrink-0"
                                checked={calcIncludeGratuity}
                                onChange={(e) => setCalcIncludeGratuity(e.target.checked)}
                              />
                              <span>+ Provisional Gratuity ({rules.statutory.gratuityMonthlyRatePct}%)</span>
                            </label>
                            <label className="flex items-start gap-2 cursor-pointer leading-snug">
                              <input
                                type="checkbox"
                                className="mt-0.5 shrink-0"
                                checked={calcExGratia}
                                onChange={(e) => setCalcExGratia(e.target.checked)}
                              />
                              <span>Ex-Gratia 8.33% (&gt;₹21k Basic)</span>
                            </label>
                            <label className="flex items-start gap-2 cursor-pointer leading-snug">
                              <input
                                type="checkbox"
                                className="mt-0.5 shrink-0"
                                checked={calcIsIw}
                                onChange={(e) => setCalcIsIw(e.target.checked)}
                              />
                              <span>Intl. Worker (Uncapped PF)</span>
                            </label>
                            <label className="flex items-start gap-2 cursor-pointer leading-snug">
                              <input
                                type="checkbox"
                                className="mt-0.5 shrink-0"
                                checked={calcIsPwd}
                                onChange={(e) => setCalcIsPwd(e.target.checked)}
                              />
                              <span>PwD (ESIC Cap ₹25,000)</span>
                            </label>
                          </div>
                          <div className={`flex items-center justify-between gap-2 border-t pt-2.5 ${bdr}`}>
                            <div>
                              <span className="font-bold">Voluntary PF (VPF %)</span>
                              <span className={`ml-1.5 text-[10px] ${muted}`}>Optional employee contribution (0–100%)</span>
                            </div>
                            <NumberInput
                              min={0}
                              max={100}
                              value={calcVpfPct}
                              onValueChange={(v) => setCalcVpfPct(Math.min(100, Math.max(0, v)))}
                              className={`w-20 rounded-lg border px-2 py-1 font-mono font-bold text-center apx-tabular ${inp}`}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
              <div className="rounded-xl border border-fuchsia-500/30 bg-fuchsia-500/10 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-fuchsia-300">
                    Client Insurance: {selectedCalcClient.name}
                  </div>
                  <div className={`text-[10px] ${muted}`}>
                    {insSummary.tags.join(' • ') || 'No insurance enabled'}
                  </div>
                </div>
                <span className="font-mono font-extrabold text-fuchsia-400">
                  {inr(insSummary.total)} / mo
                </span>
              </div>
            </div>
            {/* RIGHT PANEL: LIVE BREAKUP, GUARDRAILS & MARGIN-MASKED BILL RATE */}
            <div className="xl:col-span-7 space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className={`rounded-2xl border p-3.5 ${card}`}>
                  <div className={`text-[10px] font-bold uppercase ${muted}`}>Monthly Gross</div>
                  <div className="font-mono text-lg font-extrabold mt-0.5">{inr(p.earnedGross)}</div>
                  <div className={`text-[10px] font-mono ${muted}`}>
                    Basic: {inr(p.basic)} ({calcResult.effectiveBasicPctCtc}% CTC)
                  </div>
                </div>
                <div className={`rounded-2xl border p-3.5 ${card}`}>
                  <div className={`text-[10px] font-bold uppercase ${muted}`}>Net Take-Home</div>
                  <div className="font-mono text-lg font-extrabold text-emerald-400 mt-0.5">
                    {inr(p.netTakeHome)}
                  </div>
                  <div className={`text-[10px] font-mono ${muted}`}>{inr(p.netTakeHome * 12)}/yr</div>
                </div>
                <div className={`rounded-2xl border p-3.5 ${card}`}>
                  <div className={`text-[10px] font-bold uppercase ${muted}`}>Employer CTC</div>
                  <div className="font-mono text-lg font-extrabold text-cyan-400 mt-0.5">
                    {inr(calcResult.effectiveEmployerCtc)}
                  </div>
                  <div className={`text-[10px] font-mono ${muted}`}>
                    {inr(calcResult.effectiveEmployerCtc * 12)}/yr
                  </div>
                </div>
                {canSeeMargins ? (
                  <div className={`rounded-2xl border p-3.5 ${card}`}>
                    <div className={`text-[10px] font-bold uppercase ${muted}`}>Client Bill (Pre-GST)</div>
                    <div className="font-mono text-lg font-extrabold text-indigo-400 mt-0.5">
                      {inr(calcResult.clientBillPreGst)}
                    </div>
                    <div className={`text-[10px] font-mono ${muted}`}>
                      Incl. GST: {inr(calcResult.clientBillInclGst)}
                    </div>
                  </div>
                ) : (
                  <div className={`rounded-2xl border p-3.5 ${card}`}>
                    <div className={`text-[10px] font-bold uppercase ${muted}`}>Quote Privacy Mode</div>
                    <div className="font-mono text-sm font-extrabold text-amber-400 mt-1">
                      Candidate Safe
                    </div>
                    <div className={`text-[10px] ${muted}`}>Agency Margins Masked</div>
                  </div>
                )}
              </div>
              {calcResult.belowMinWage && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300 font-semibold flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    Code on Wages Violation: Basic+DA ({inr(p.basic)}) is below {calcState}{' '}
                    {calcSkill} Minimum Wage ({inr(minWageFloor)}) by {inr(minWageFloor - p.basic)}.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCalcMode('gross');
                      setCalcEnforceMwBasic(true);
                      setCalcEnforceMandatoryHra(true);
                      setCalcAmount(Math.max(calcAmount, exactFloorGross));
                    }}
                    className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Fix to {inr(exactFloorGross)}
                  </button>
                </div>
              )}
              {calcResult.belowMandatoryHra && stateHraAct && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300 font-semibold flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    Mandatory State HRA Violation ({stateHraAct.actName}): HRA ({inr(p.hra)}) is below required minimum {inr(calcResult.mandatoryHraRequired)}.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCalcEnforceMandatoryHra(true);
                      if (calcMode === 'gross' && calcAmount < exactFloorGross) {
                        setCalcAmount(exactFloorGross);
                      }
                    }}
                    className="rounded-lg bg-amber-500 hover:bg-amber-400 px-2.5 py-1 text-[11px] font-extrabold text-slate-950 cursor-pointer"
                  >
                    Enforce 5% HRA
                  </button>
                </div>
              )}
              {isBelow51Ctc && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300 font-semibold flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    Basic+DA is currently {calcResult.effectiveBasicPctCtc}% of CTC (Policy requires ≥51% of CTC).
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCalcBasicBasis('ctc');
                      setCalcBasicPct(51);
                    }}
                    className="rounded-lg bg-amber-500 hover:bg-amber-400 px-2.5 py-1 text-[11px] font-extrabold text-slate-950 cursor-pointer"
                  >
                    Lock to ≥51% CTC
                  </button>
                </div>
              )}
              {calcResult.cliffWarning && (
                <div className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 p-3 text-xs text-cyan-300 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-cyan-400 shrink-0" />
                  {calcResult.cliffWarning}
                </div>
              )}
              <div className={`rounded-2xl border overflow-hidden ${card}`}>
                <div className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b ${bdr}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-extrabold">
                      2026 Statutory Breakup ({calcState} • {calcSkill} • EPF Cap {inr(p.pfCeilingApplied)})
                    </span>
                    {manualCalcMode && (
                      <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                        Manual Edit Mode
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!manualCalcMode) {
                          setManualBasic(p.basic);
                          setManualHra(p.hra);
                          setManualSpecial(p.specialAllowance);
                          setManualCustom(p.customComponents.map((c) => ({ ...c })));
                          setManualCalcMode(true);
                        } else {
                          setManualCalcMode(false);
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                        manualCalcMode
                          ? 'border-amber-500/60 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                          : `${bdr} text-indigo-300 hover:bg-indigo-500/15`
                      }`}
                    >
                      <Edit3 className="w-3 h-3" />
                      {manualCalcMode ? 'Reset to Auto' : 'Edit Components'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(getSafeQuoteText());
                        toast(
                          'Quote Copied',
                          canSeeMargins
                            ? 'Formatted salary & billing breakup copied to clipboard.'
                            : 'Candidate-safe salary breakup copied (agency margins masked).'
                        );
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
                    >
                      <Copy className="w-3 h-3 text-cyan-400" /> Copy Quote
                    </button>
                    <button
                      type="button"
                      onClick={() => openBrandedCalcPdf('quote')}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                    >
                      <Printer className="w-3 h-3" /> Print / PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareOpen((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                        compareOpen ? 'border-cyan-500 bg-cyan-500/15 text-cyan-300' : `${bdr} ${muted} hover:text-cyan-400`
                      }`}
                    >
                      <Scale className="w-3 h-3" /> {compareOpen ? 'Hide Compare' : 'Compare A vs B'}
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono apx-tabular">
                    <thead className={`border-b font-sans ${bdr} ${muted}`}>
                      <tr>
                        <th className="px-4 py-2.5">Salary / Costing Component</th>
                        <th className="px-3 py-2.5 text-right">Monthly (₹)</th>
                        <th className="px-4 py-2.5 text-right">Annual (₹)</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                      <tr>
                        <td className="px-4 py-2 font-sans">
                          Basic Pay + DA / VDA ({calcResult.effectiveBasicPctCtc}% CTC / {calcResult.effectiveBasicPctGross}% Gross • MW {inr(minWageFloor)})
                        </td>
                        <td className="px-3 py-2 text-right font-bold">
                          {manualCalcMode ? (
                            <NumberInput
                              min={0}
                              step={100}
                              value={manualBasic}
                              onValueChange={(__num) => setManualBasic(Math.max(0, __num || 0))}
                              className={`w-28 rounded-lg border px-2 py-1 text-right font-mono font-bold ${inp}`}
                            />
                          ) : (
                            inr(p.basic)
                          )}
                        </td>
                        <td className="px-4 py-2 text-right">{inr(p.basic * 12)}</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 font-sans">
                          House Rent Allowance (HRA) • {calcResult.isMetroHraState ? '50% 8-Metro Tier' : '40% Tier'}
                          {calcResult.mandatoryHraRequired > 0 && (
                            <span className="ml-1.5 rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-bold text-cyan-400">
                              Min {inr(calcResult.mandatoryHraRequired)} Req.
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {manualCalcMode ? (
                            <NumberInput
                              min={0}
                              step={100}
                              value={manualHra}
                              onValueChange={(__num) => setManualHra(Math.max(0, __num || 0))}
                              className={`w-28 rounded-lg border px-2 py-1 text-right font-mono ${inp}`}
                            />
                          ) : (
                            inr(p.hra)
                          )}
                        </td>
                        <td className="px-4 py-2 text-right">{inr(p.hra * 12)}</td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 font-sans">Special Allowance</td>
                        <td className="px-3 py-2 text-right">
                          {manualCalcMode ? (
                            <NumberInput
                              min={0}
                              step={100}
                              value={manualSpecial}
                              onValueChange={(__num) => setManualSpecial(Math.max(0, __num || 0))}
                              className={`w-28 rounded-lg border px-2 py-1 text-right font-mono ${inp}`}
                            />
                          ) : (
                            inr(p.specialAllowance)
                          )}
                        </td>
                        <td className="px-4 py-2 text-right">{inr(p.specialAllowance * 12)}</td>
                      </tr>
                      {manualCalcMode ? (
                        <>
                          {manualCustom.map((cc) => (
                            <tr key={cc.id}>
                              <td className="px-4 py-1.5 font-sans">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    value={cc.name}
                                    onChange={(e) =>
                                      setManualCustom((prev) =>
                                        prev.map((x) => (x.id === cc.id ? { ...x, name: e.target.value } : x))
                                      )
                                    }
                                    className={`flex-1 rounded-lg border px-2 py-1 text-xs ${inp}`}
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setManualCustom((prev) => prev.filter((x) => x.id !== cc.id))
                                    }
                                    className="rounded p-1 text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                                    title="Remove component"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                              <td className="px-3 py-1.5 text-right">
                                <NumberInput
                                  min={0}
                                  step={100}
                                  value={cc.amount}
                                  onValueChange={(__num) =>
                                    setManualCustom((prev) =>
                                      prev.map((x) =>
                                        x.id === cc.id
                                          ? { ...x, amount: Math.max(0, __num || 0) }
                                          : x
                                      )
                                    )
                                  }
                                  className={`w-28 rounded-lg border px-2 py-1 text-right font-mono ${inp}`}
                                />
                              </td>
                              <td className="px-4 py-1.5 text-right">{inr(cc.amount * 12)}</td>
                            </tr>
                          ))}
                          <tr>
                            <td colSpan={3} className="px-4 py-1.5 font-sans">
                              <button
                                type="button"
                                onClick={() =>
                                  setManualCustom((prev) => [
                                    ...prev,
                                    { id: `mc-${Date.now()}`, name: 'Conveyance / Meal Allowance', amount: 1_600 },
                                  ])
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[11px] font-bold text-indigo-300 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" /> Add Custom Allowance
                              </button>
                            </td>
                          </tr>
                        </>
                      ) : (
                        p.customComponents.map((cc) => (
                          <tr key={cc.id}><td className="px-4 py-2 font-sans">{cc.name}</td><td className="px-3 py-2 text-right">{inr(cc.amount)}</td><td className="px-4 py-2 text-right">{inr(cc.amount * 12)}</td></tr>
                        ))
                      )}
                      <tr className={`${dark ? 'bg-slate-800/30' : 'bg-slate-100'} font-extrabold`}>
                        <td className="px-4 py-2.5 font-sans">Total Monthly Gross (A) • Statutory Wage u/s 2(y) incl. ER PF: {inr(p.statutoryWage)}</td>
                        <td className="px-3 py-2.5 text-right">{inr(p.earnedGross)}</td>
                        <td className="px-4 py-2.5 text-right">{inr(p.earnedGross * 12)}</td>
                      </tr>
                      <tr className="text-rose-300"><td className="px-4 py-2 font-sans">Less: Employee EPF (12% on {inr(p.pfWage)} • Cap {inr(p.pfCeilingApplied)})</td><td className="px-3 py-2 text-right">-{inr(p.epfEmployee)}</td><td className="px-4 py-2 text-right">-{inr(p.epfEmployee * 12)}</td></tr>
                      <tr className="text-rose-300"><td className="px-4 py-2 font-sans">Less: Voluntary PF (VPF {calcVpfPct}% on {inr(p.pfWage)})</td><td className="px-3 py-2 text-right">-{inr(p.vpfEmployee ?? 0)}</td><td className="px-4 py-2 text-right">-{inr((p.vpfEmployee ?? 0) * 12)}</td></tr>
                      <tr className="text-rose-300"><td className="px-4 py-2 font-sans">Less: Employee ESIC (0.75% on {inr(p.esicWage)}{p.esicEmployee === 0 ? ' — N/A' : ''})</td><td className="px-3 py-2 text-right">-{inr(p.esicEmployee)}</td><td className="px-4 py-2 text-right">-{inr(p.esicEmployee * 12)}</td></tr>
                      <tr className="text-rose-300"><td className="px-4 py-2 font-sans">Less: Professional Tax ({calcState}{p.ptNote ? ` — ${p.ptNote}` : ''})</td><td className="px-3 py-2 text-right">-{inr(p.professionalTax)}</td><td className="px-4 py-2 text-right">-{inr(p.professionalTax * 12)}</td></tr>
                      <tr className="text-rose-300"><td className="px-4 py-2 font-sans">Less: Employee LWF ({calcState} • {activeCycle})</td><td className="px-3 py-2 text-right">-{inr(p.lwfEmployee)}</td><td className="px-4 py-2 text-right">-{inr(p.lwfEmployee)}</td></tr>
                      <tr className="text-rose-300"><td className="px-4 py-2 font-sans">Less: Est. Income Tax TDS (FY26-27 115BAC)</td><td className="px-3 py-2 text-right">-{inr(p.tdsEstimated)}</td><td className="px-4 py-2 text-right">-{inr(p.tdsEstimated * 12)}</td></tr>
                      <tr className="bg-rose-500/10 text-rose-300 font-bold">
                        <td className="px-4 py-2 font-sans">Total Employee Deductions (B)</td>
                        <td className="px-3 py-2 text-right">-{inr(p.totalDeductions)}</td>
                        <td className="px-4 py-2 text-right">-{inr(p.totalDeductions * 12)}</td>
                      </tr>
                      <tr className="bg-emerald-500/10 text-emerald-400 font-extrabold">
                        <td className="px-4 py-2.5 font-sans">Net In-Hand Take-Home Pay (A − B)</td>
                        <td className="px-3 py-2.5 text-right">{inr(p.netTakeHome)}</td>
                        <td className="px-4 py-2.5 text-right">{inr(p.netTakeHome * 12)}</td>
                      </tr>
                      <tr><td className="px-4 py-2 font-sans">Employer EPS (Pension {rules.statutory.epsRatePct}% on {inr(p.epsWage)})</td><td className="px-3 py-2 text-right">{inr(p.epsEmployer)}</td><td className="px-4 py-2 text-right">{inr(p.epsEmployer * 12)}</td></tr>
                      <tr><td className="px-4 py-2 font-sans">Employer EPF Differential (Balance of 12% ER EPF)</td><td className="px-3 py-2 text-right">{inr(p.epfDiffEmployer)}</td><td className="px-4 py-2 text-right">{inr(p.epfDiffEmployer * 12)}</td></tr>
                      <tr><td className="px-4 py-2 font-sans">Employer EDLI &amp; Admin Charges (1% on {inr(p.edliWage)})</td><td className="px-3 py-2 text-right">{inr(p.edliAndAdmin)}</td><td className="px-4 py-2 text-right">{inr(p.edliAndAdmin * 12)}</td></tr>
                      <tr><td className="px-4 py-2 font-sans">Employer ESIC (3.25% on {inr(p.esicWage)}{p.esicEmployer === 0 ? ' — N/A' : ''})</td><td className="px-3 py-2 text-right">{inr(p.esicEmployer)}</td><td className="px-4 py-2 text-right">{inr(p.esicEmployer * 12)}</td></tr>
                      <tr><td className="px-4 py-2 font-sans">Employer LWF ({calcState} • {activeCycle})</td><td className="px-3 py-2 text-right">{inr(p.lwfEmployer)}</td><td className="px-4 py-2 text-right">{inr(p.lwfEmployer)}</td></tr>
                      <tr className="text-fuchsia-300"><td className="px-4 py-2 font-sans">Client Insurance ({calcResult.insuranceTags.join(', ') || 'None'})</td><td className="px-3 py-2 text-right">{inr(p.insuranceCost)}</td><td className="px-4 py-2 text-right">{inr(p.insuranceCost * 12)}</td></tr>
                      <tr><td className="px-4 py-2 font-sans">{p.bonusLabel ?? `Monthly Statutory Bonus / Ex-Gratia (${rules.statutory.bonusMinRatePct}%)`}</td><td className="px-3 py-2 text-right">{inr(calcResult.bonusProvision)}</td><td className="px-4 py-2 text-right">{inr(calcResult.bonusProvision * 12)}</td></tr>
                      <tr><td className="px-4 py-2 font-sans">Provisional Gratuity ({rules.statutory.gratuityMonthlyRatePct}% Employer Accrual)</td><td className="px-3 py-2 text-right">{inr(calcResult.gratuityProvision)}</td><td className="px-4 py-2 text-right">{inr(calcResult.gratuityProvision * 12)}</td></tr>
                      <tr className="bg-cyan-500/10 text-cyan-300 font-extrabold">
                        <td className="px-4 py-2.5 font-sans">Total Employer Cost to Company (CTC)</td>
                        <td className="px-3 py-2.5 text-right">{inr(calcResult.effectiveEmployerCtc)}</td>
                        <td className="px-4 py-2.5 text-right">{inr(calcResult.effectiveEmployerCtc * 12)}</td>
                      </tr>
                      {canSeeMargins && (
                        <>
                          <tr><td className="px-4 py-2 font-sans text-indigo-300">Agency Service Fee ({calcResult.serviceFeeLabel})</td><td className="px-3 py-2 text-right text-indigo-300">{inr(calcResult.agencyServiceFee)}</td><td className="px-4 py-2 text-right text-indigo-300">{inr(calcResult.agencyServiceFee * 12)}</td></tr>
                          <tr><td className="px-4 py-2 font-sans text-indigo-300 font-bold">Client Monthly Bill Rate (Pre-GST)</td><td className="px-3 py-2 text-right text-indigo-300 font-bold">{inr(calcResult.clientBillPreGst)}</td><td className="px-4 py-2 text-right text-indigo-300 font-bold">{inr(calcResult.clientBillPreGst * 12)}</td></tr>
                          <tr><td className="px-4 py-2 font-sans text-indigo-300">GST @ 18% ({calcResult.gstType})</td><td className="px-3 py-2 text-right text-indigo-300">{inr(calcResult.gstAmount)}</td><td className="px-4 py-2 text-right text-indigo-300">{inr(calcResult.gstAmount * 12)}</td></tr>
                          <tr className="bg-indigo-500/15 text-indigo-300 font-extrabold">
                            <td className="px-4 py-2.5 font-sans">Total Client Invoice (Incl. GST)</td>
                            <td className="px-3 py-2.5 text-right">{inr(calcResult.clientBillInclGst)}</td>
                            <td className="px-4 py-2.5 text-right">{inr(calcResult.clientBillInclGst * 12)}</td>
                          </tr>
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              {compareOpen && scenarioBResult && (
                <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-extrabold text-cyan-400 flex items-center gap-1.5">
                      <Scale className="w-3.5 h-3.5" /> Side-by-Side Scenario A (Current) vs. Scenario B
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className={muted}>Scenario B:</span>
                      <select
                        value={scenarioBMode}
                        onChange={(e) => setScenarioBMode(e.target.value as SalaryCalcMode)}
                        className={`rounded-lg border px-2 py-1 text-xs font-bold ${inp}`}
                      >
                        <option value="ctc">CTC</option>
                        <option value="gross">Gross</option>
                        <option value="net">Net</option>
                      </select>
                      <NumberInput
                        min={0}
                        step={500}
                        value={scenarioBAmount}
                        onValueChange={(v) => setScenarioBAmount(Math.max(0, v || 0))}
                        className={`w-28 rounded-lg border px-2 py-1 font-mono font-bold apx-tabular ${inp}`}
                      />
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs font-mono apx-tabular">
                      <thead className={`border-b font-sans ${bdr} ${muted}`}>
                        <tr>
                          <th className="py-2 pr-3">Metric</th>
                          <th className="py-2 px-3 text-right">Scenario A</th>
                          <th className="py-2 px-3 text-right">Scenario B</th>
                          <th className="py-2 pl-3 text-right">Delta (B − A)</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                        {(
                          [
                            ['Monthly Gross', calcResult.monthlyGross, scenarioBResult.monthlyGross],
                            ['Net Take-Home (NTH)', p.netTakeHome, scenarioBResult.payroll.netTakeHome],
                            ['Employer CTC', calcResult.effectiveEmployerCtc, scenarioBResult.effectiveEmployerCtc],
                            ...(canSeeMargins
                              ? [['Client Bill (Pre-GST)', calcResult.clientBillPreGst, scenarioBResult.clientBillPreGst]]
                              : []),
                          ] as Array<[string, number, number]>
                        ).map(([lbl, aVal, bVal]) => {
                          const diff = bVal - aVal;
                          return (
                            <tr key={lbl}>
                              <td className="py-2 pr-3 font-sans font-bold">{lbl}</td>
                              <td className="py-2 px-3 text-right">{inr(aVal)}</td>
                              <td className="py-2 px-3 text-right font-bold text-cyan-400">{inr(bVal)}</td>
                              <td className={`py-2 pl-3 text-right font-bold ${diff >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {diff >= 0 ? '+' : '-'}{inr(Math.abs(diff))}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
};
