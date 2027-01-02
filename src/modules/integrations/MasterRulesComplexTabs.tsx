import React, { useMemo, useState } from 'react';
import {
  Activity,
  GitBranch,
  Layers,
  ListChecks,
  Plus,
  Sparkles,
} from 'lucide-react';
import { STATES, getTodayIso } from '../../config/statutory.config';
import { inr } from '../../engine/formatters';
import { mintId } from '../../engine/idGenerator';
import { simulateMasterRulesImpact } from '../../engine/payroll.engine';
import {
  type CustomFieldEntity,
  type FormulaConditionOp,
  type MasterCustomFieldDef,
  type MasterFormulaCondition,
  type MasterFormulaRule,
  type MasterRuleOverride,
  type MasterRulesConfig,
  type MasterSlabRow,
  type MasterSlabTable,
  type MasterTimeSeriesVariable,
  type MasterVariableCategory,
  type OverrideScope,
} from '../../services/masterRules.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { NumberInput } from '../../components/ui/NumberInput';
import { SuperAdminDeleteButton } from '../../components/shared/SuperAdminDeleteButton';
export interface MasterRulesComplexTabProps {
  dark: boolean;
  canEdit: boolean;
  activeTab: 'timeseries_slabs' | 'formulas' | 'schema_overrides' | 'simulator';
  currentSavedRules: MasterRulesConfig;
  draft: MasterRulesConfig;
  setDraft: React.Dispatch<React.SetStateAction<MasterRulesConfig>>;
}
const STATUTORY_OVERRIDE_KEYS: Array<{
  key: keyof MasterRulesConfig['statutory'];
  label: string;
}> = [
  { key: 'epfCeilingSep2026', label: 'EPF Monthly Ceiling (₹)' },
  { key: 'esicGeneralCeiling', label: 'ESIC General Ceiling (₹)' },
  { key: 'esicPwdCeiling', label: 'ESIC PwD Ceiling (₹)' },
  { key: 'overtimeMultiplier', label: 'Overtime Multiplier (×)' },
  { key: 'bonusEligibilityWage', label: 'Bonus Eligibility Ceiling (₹)' },
  { key: 'bonusMinRatePct', label: 'Statutory Bonus Rate (%)' },
  { key: 'gratuityMonthlyRatePct', label: 'Gratuity Monthly Rate (%)' },
  { key: 'basicPctOfCtcFloor', label: 'Basic % of CTC Floor (%)' },
];
export const MasterRulesComplexTabs: React.FC<MasterRulesComplexTabProps> = ({
  dark,
  canEdit,
  activeTab,
  currentSavedRules,
  draft,
  setDraft,
}) => {
  const { activeCycle, associates, clients, minWagesConfig, activeUser, toast } = useWorkspace();
  const { bdr, muted, inp } = getThemeClasses(dark);
  const [formulaUnlocked, setFormulaUnlocked] = useState(false);
  const labelCls = `block text-[10px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  // ---- Time Series Form ----
  const [tsForm, setTsForm] = useState<{
    key: string;
    label: string;
    category: MasterVariableCategory;
    unit: MasterTimeSeriesVariable['unit'];
    effectiveFrom: string;
    value: number;
    gazetteRef: string;
  }>({
    key: '',
    label: '',
    category: 'Statutory',
    unit: 'INR',
    effectiveFrom: getTodayIso(),
    value: 0,
    gazetteRef: '',
  });
  // ---- Slab Form ----
  const [slabForm, setSlabForm] = useState<{
    key: string;
    label: string;
    category: MasterVariableCategory;
    basisField: MasterSlabTable['basisField'];
    min: number;
    max: number;
    flatValue: number;
    ratePct: number;
  }>({
    key: '',
    label: '',
    category: 'Commercial',
    basisField: 'earnedGross',
    min: 0,
    max: 50_000,
    flatValue: 0,
    ratePct: 5,
  });
  // ---- Formula Rule Form ----
  const [fForm, setFForm] = useState<{
    key: string;
    label: string;
    target: MasterFormulaRule['target'];
    condField: MasterFormulaCondition['field'];
    condOp: FormulaConditionOp;
    condValue: string;
    baseField: MasterFormulaRule['action']['baseField'];
    pct: number;
    flat: number;
    cap: number;
    notes: string;
  }>({
    key: '',
    label: '',
    target: 'earning',
    condField: 'state',
    condOp: '==',
    condValue: 'Maharashtra',
    baseField: 'basic',
    pct: 10,
    flat: 0,
    cap: 3500,
    notes: '',
  });
  // ---- Dynamic Enum & Custom Field & Override Forms ----
  const [enumForm, setEnumForm] = useState({ key: '', label: '', itemsCsv: '' });
  const [cfForm, setCfForm] = useState<{
    entity: CustomFieldEntity;
    key: string;
    label: string;
    fieldType: MasterCustomFieldDef['fieldType'];
    optionsCsv: string;
    required: boolean;
    showOnPayslip: boolean;
    showOnInvoice: boolean;
  }>({
    entity: 'associate',
    key: '',
    label: '',
    fieldType: 'text',
    optionsCsv: '',
    required: false,
    showOnPayslip: false,
    showOnInvoice: false,
  });
  const [ovForm, setOvForm] = useState<{
    scope: OverrideScope;
    scopeRef: string;
    rulePath: keyof MasterRulesConfig['statutory'];
    value: number;
    expiresOn: string;
    notes: string;
  }>({
    scope: 'State',
    scopeRef: 'Maharashtra',
    rulePath: 'overtimeMultiplier',
    value: 2,
    expiresOn: '',
    notes: '',
  });
  // ---- Live What-If Impact Simulation ----
  const impactReport = useMemo(() => {
    if (activeTab !== 'simulator') return null;
    return simulateMasterRulesImpact({
      associates,
      clients,
      cycle: activeCycle,
      minWagesTable: minWagesConfig.table,
      currentRules: currentSavedRules,
      candidateRules: draft,
    });
  }, [activeTab, associates, clients, activeCycle, minWagesConfig.table, currentSavedRules, draft]);
  // ---------------- TAB A: EFFECTIVE-DATED TIME SERIES & PROGRESSIVE SLABS ----------------
  if (activeTab === 'timeseries_slabs') {
    const addTimeSeriesEntry = () => {
      const cleanKey = tsForm.key.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      if (!cleanKey) {
        toast('Key Required', 'Enter a variable key (e.g. EPF_WAGE_CEILING or VDA_BONUS_CAP).', 'warning');
        return;
      }
      setDraft((prev) => {
        const exists = prev.timeSeriesVariables.find((t) => t.key === cleanKey);
        const newEntry = {
          effectiveFrom: tsForm.effectiveFrom || getTodayIso(),
          value: tsForm.value,
          gazetteRef: tsForm.gazetteRef.trim() || undefined,
        };
        if (exists) {
          return {
            ...prev,
            timeSeriesVariables: prev.timeSeriesVariables.map((t) =>
              t.key === cleanKey
                ? {
                    ...t,
                    entries: [...t.entries, newEntry].sort((a, b) =>
                      a.effectiveFrom.localeCompare(b.effectiveFrom)
                    ),
                  }
                : t
            ),
          };
        }
        return {
          ...prev,
          timeSeriesVariables: [
            ...prev.timeSeriesVariables,
            {
              id: mintId('ts'),
              key: cleanKey,
              label: tsForm.label.trim() || cleanKey,
              category: tsForm.category,
              unit: tsForm.unit,
              entries: [newEntry],
            },
          ],
        };
      });
      toast('Time-Series Entry Staged', `${cleanKey} w.e.f ${tsForm.effectiveFrom} added (click Save Ruleset).`);
      setTsForm((p) => ({ ...p, gazetteRef: '' }));
    };
    const addSlabEntry = () => {
      const cleanKey = slabForm.key.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      if (!cleanKey) {
        toast('Slab Table Key Required', 'Enter a slab table key (e.g. CLIENT_VOLUME_MARKUP).', 'warning');
        return;
      }
      const newSlab: MasterSlabRow = {
        min: Math.max(0, slabForm.min),
        max: slabForm.max > 0 ? slabForm.max : null,
        flatValue: Math.max(0, slabForm.flatValue),
        ratePct: Math.max(0, slabForm.ratePct),
        gender: 'ALL',
      };
      setDraft((prev) => {
        const exists = prev.slabTables.find((s) => s.key === cleanKey);
        if (exists) {
          return {
            ...prev,
            slabTables: prev.slabTables.map((s) =>
              s.key === cleanKey
                ? { ...s, slabs: [...s.slabs, newSlab].sort((a, b) => a.min - b.min) }
                : s
            ),
          };
        }
        return {
          ...prev,
          slabTables: [
            ...prev.slabTables,
            {
              id: mintId('slab'),
              key: cleanKey,
              label: slabForm.label.trim() || cleanKey,
              category: slabForm.category,
              basisField: slabForm.basisField,
              slabs: [newSlab],
            },
          ],
        };
      });
      toast('Slab Row Staged', `Added slab to ${cleanKey} (click Save Ruleset).`);
    };
    return (
      <div className="space-y-5">
        {/* Effective-Dated Time Series */}
        <div className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
          <div className="font-extrabold text-xs text-cyan-400 flex items-center gap-1.5">
            <Layers className="w-4 h-4" /> Effective-Dated Time Series ({draft.timeSeriesVariables.length})
          </div>
          <p className={`text-[11px] ${muted}`}>
            Running payroll for any historical or future cycle automatically picks the value effective on that cycle date.
          </p>
          {canEdit && (
            <div className="grid gap-2.5 sm:grid-cols-6 items-end">
              <div>
                <label className={labelCls}>Series Key *</label>
                <input
                  value={tsForm.key}
                  onChange={(e) => setTsForm({ ...tsForm, key: e.target.value })}
                  placeholder="EPF_WAGE_CEILING"
                  className={`w-full rounded-xl border px-2.5 py-2 font-mono uppercase ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Label</label>
                <input
                  value={tsForm.label}
                  onChange={(e) => setTsForm({ ...tsForm, label: e.target.value })}
                  placeholder="Display title"
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Effective From *</label>
                <DatePicker
                  value={tsForm.effectiveFrom}
                  onChange={(iso) => setTsForm({ ...tsForm, effectiveFrom: iso })}
                  dark={dark}
                />
              </div>
              <div>
                <label className={labelCls}>Value *</label>
                <NumberInput
                  value={tsForm.value}
                  onValueChange={(v) => setTsForm({ ...tsForm, value: v })}
                  className={`w-full rounded-xl border px-2.5 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Gazette / Circular Ref</label>
                <input
                  value={tsForm.gazetteRef}
                  onChange={(e) => setTsForm({ ...tsForm, gazetteRef: e.target.value })}
                  placeholder="S.O. / Notification #"
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                />
              </div>
              <button
                type="button"
                onClick={addTimeSeriesEntry}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-2 font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Entry
              </button>
            </div>
          )}
          <div className="space-y-2">
            {draft.timeSeriesVariables.map((ts) => (
              <div key={ts.id} className={`rounded-xl border p-3 space-y-1.5 ${bdr}`}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-indigo-400">{ts.key}</span>{' '}
                    <span className={`text-[11px] ${muted}`}>• {ts.label} ({ts.unit})</span>
                  </div>
                  <SuperAdminDeleteButton
                    title={`Delete time series ${ts.key}`}
                    onConfirmDelete={() =>
                      setDraft((prev) => ({
                        ...prev,
                        timeSeriesVariables: prev.timeSeriesVariables.filter((x) => x.id !== ts.id),
                      }))
                    }
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {ts.entries.map((en, idx) => (
                    <span
                      key={`${ts.id}-${idx}`}
                      className={`rounded-lg border px-2.5 py-1 font-mono text-[10px] ${bdr}`}
                    >
                      {en.effectiveFrom}
                      {en.effectiveTo ? ` → ${en.effectiveTo}` : '+'}:{' '}
                      <strong className="text-emerald-400">{en.value.toLocaleString('en-IN')}</strong>
                      {en.gazetteRef ? <span className={`ml-1 ${muted}`}>({en.gazetteRef})</span> : null}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        {/* Progressive Slab Tables */}
        <div className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
          <div className="font-extrabold text-xs text-violet-400 flex items-center gap-1.5">
            <Layers className="w-4 h-4" /> Progressive &amp; Tiered Slab Tables ({draft.slabTables.length})
          </div>
          {canEdit && (
            <div className="grid gap-2.5 sm:grid-cols-7 items-end">
              <div>
                <label className={labelCls}>Table Key *</label>
                <input
                  value={slabForm.key}
                  onChange={(e) => setSlabForm({ ...slabForm, key: e.target.value })}
                  placeholder="CLIENT_VOLUME_MARKUP"
                  className={`w-full rounded-xl border px-2 py-2 font-mono uppercase ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Basis</label>
                <select
                  value={slabForm.basisField}
                  onChange={(e) =>
                    setSlabForm({ ...slabForm, basisField: e.target.value as MasterSlabTable['basisField'] })
                  }
                  className={`w-full rounded-xl border px-2 py-2 ${inp}`}
                >
                  <option value="earnedGross">Earned Gross</option>
                  <option value="basic">Basic + DA</option>
                  <option value="codeWages">Code Wages</option>
                  <option value="headcount">Headcount</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Min</label>
                <NumberInput
                  value={slabForm.min}
                  onValueChange={(v) => setSlabForm({ ...slabForm, min: Math.max(0, v) })}
                  className={`w-full rounded-xl border px-2 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Max (0=∞)</label>
                <NumberInput
                  value={slabForm.max}
                  onValueChange={(v) => setSlabForm({ ...slabForm, max: Math.max(0, v) })}
                  className={`w-full rounded-xl border px-2 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Flat (₹)</label>
                <NumberInput
                  value={slabForm.flatValue}
                  onValueChange={(v) => setSlabForm({ ...slabForm, flatValue: Math.max(0, v) })}
                  className={`w-full rounded-xl border px-2 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Rate (%)</label>
                <NumberInput
                  step={0.5}
                  allowDecimal
                  value={slabForm.ratePct}
                  onValueChange={(v) => setSlabForm({ ...slabForm, ratePct: Math.max(0, v) })}
                  className={`w-full rounded-xl border px-2 py-2 font-mono ${inp}`}
                />
              </div>
              <button
                type="button"
                onClick={addSlabEntry}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-2 font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Slab
              </button>
            </div>
          )}
          <div className="space-y-2">
            {draft.slabTables.map((st) => (
              <div key={st.id} className={`rounded-xl border p-3 space-y-1.5 ${bdr}`}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-violet-300">{st.key}</span>{' '}
                    <span className={`text-[11px] ${muted}`}>• {st.label} (Basis: {st.basisField})</span>
                  </div>
                  <SuperAdminDeleteButton
                    title={`Delete slab table ${st.key}`}
                    onConfirmDelete={() =>
                      setDraft((prev) => ({
                        ...prev,
                        slabTables: prev.slabTables.filter((x) => x.id !== st.id),
                      }))
                    }
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {st.slabs.map((r, i) => (
                    <span key={`${st.id}-s-${i}`} className={`rounded-lg border px-2.5 py-1 font-mono text-[10px] ${bdr}`}>
                      {r.min.toLocaleString('en-IN')} – {r.max === null ? '∞' : r.max.toLocaleString('en-IN')} →{' '}
                      <strong className="text-emerald-400">
                        {r.flatValue > 0 ? inr(r.flatValue) : ''}
                        {r.flatValue > 0 && (r.ratePct ?? 0) > 0 ? ' + ' : ''}
                        {(r.ratePct ?? 0) > 0 ? `${r.ratePct}%` : r.flatValue === 0 ? '₹0' : ''}
                      </strong>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }
  // ---------------- TAB B: SAFE CONDITION / FORMULA AST BUILDER ----------------
  if (activeTab === 'formulas') {
    const addFormula = () => {
      const cleanKey = fForm.key.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      if (!cleanKey || !fForm.condValue.trim()) {
        toast('Missing Fields', 'Enter a rule key and condition value.', 'warning');
        return;
      }
      const nextRule: MasterFormulaRule = {
        id: mintId('fml'),
        key: cleanKey,
        label: fForm.label.trim() || cleanKey,
        category: 'Payroll',
        enabled: true,
        target: fForm.target,
        conditions: [{ field: fForm.condField, op: fForm.condOp, value: fForm.condValue.trim() }],
        action: {
          baseField: fForm.baseField,
          pct: Math.max(0, fForm.pct),
          flat: Math.max(0, fForm.flat),
          cap: fForm.cap > 0 ? fForm.cap : undefined,
        },
        notes: fForm.notes.trim() || undefined,
      };
      setDraft((prev) => ({ ...prev, formulaRules: [nextRule, ...prev.formulaRules] }));
      toast('Formula Rule Added', `Staged ${cleanKey} (zero-eval AST). Click Save Ruleset.`);
      setFForm((p) => ({ ...p, key: '', label: '', notes: '' }));
    };
    return (
      <div className="space-y-4">
        <div className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-extrabold text-xs text-emerald-400 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" /> Safe No-Code Condition / Formula Builder (Zero eval())
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => setFormulaUnlocked((v) => !v)}
                className={`rounded-lg px-2.5 py-1 text-[10px] font-bold cursor-pointer ${
                  formulaUnlocked
                    ? 'bg-amber-600 text-white'
                    : `border ${bdr} text-amber-300 hover:border-amber-500`
                }`}
              >
                {formulaUnlocked ? 'Lock Formula Editor' : 'Unlock Formula Editor (Super Admin Guard)'}
              </button>
            )}
          </div>
          {canEdit && !formulaUnlocked && (
            <div className={`rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200`}>
              Formula AST creation is locked by default to prevent accidental statutory payroll overrides. Click <strong>Unlock Formula Editor</strong> above to stage a new rule.
            </div>
          )}
          {canEdit && formulaUnlocked && (
            <div className="grid gap-2.5 sm:grid-cols-4 items-end">
              <div>
                <label className={labelCls}>Rule Key *</label>
                <input
                  value={fForm.key}
                  onChange={(e) => setFForm({ ...fForm, key: e.target.value })}
                  placeholder="MH_NIGHT_SHIFT_ALLOWANCE"
                  className={`w-full rounded-xl border px-2.5 py-2 font-mono uppercase ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Display Label</label>
                <input
                  value={fForm.label}
                  onChange={(e) => setFForm({ ...fForm, label: e.target.value })}
                  placeholder="MH Night Shift Bonus"
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Target Bucket</label>
                <select
                  value={fForm.target}
                  onChange={(e) => setFForm({ ...fForm, target: e.target.value as MasterFormulaRule['target'] })}
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                >
                  <option value="earning">Earning / Allowance</option>
                  <option value="deduction">Deduction</option>
                  <option value="provision">Employer Provision</option>
                  <option value="markup">Commercial Markup</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>IF Field / Op / Value</label>
                <div className="flex gap-1">
                  <select
                    value={fForm.condField}
                    onChange={(e) => setFForm({ ...fForm, condField: e.target.value as MasterFormulaCondition['field'] })}
                    className={`rounded-lg border px-1.5 py-2 text-[11px] ${inp}`}
                  >
                    <option value="state">state</option>
                    <option value="category">category</option>
                    <option value="skillLevel">skillLevel</option>
                    <option value="gender">gender</option>
                    <option value="basic">basic</option>
                    <option value="monthlyGross">monthlyGross</option>
                  </select>
                  <select
                    value={fForm.condOp}
                    onChange={(e) => setFForm({ ...fForm, condOp: e.target.value as FormulaConditionOp })}
                    className={`rounded-lg border px-1 py-2 font-mono text-[11px] ${inp}`}
                  >
                    <option value="==">==</option>
                    <option value="!=">!=</option>
                    <option value=">">&gt;</option>
                    <option value=">=">&gt;=</option>
                    <option value="<">&lt;</option>
                    <option value="contains">contains</option>
                  </select>
                  <input
                    value={fForm.condValue}
                    onChange={(e) => setFForm({ ...fForm, condValue: e.target.value })}
                    className={`w-full min-w-[70px] rounded-lg border px-2 py-2 ${inp}`}
                  />
                </div>
              </div>
              <div>
                <label className={labelCls}>THEN Base Field</label>
                <select
                  value={fForm.baseField}
                  onChange={(e) =>
                    setFForm({ ...fForm, baseField: e.target.value as MasterFormulaRule['action']['baseField'] })
                  }
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                >
                  <option value="basic">Basic + DA</option>
                  <option value="monthlyGross">Monthly Gross</option>
                  <option value="earnedGross">Earned Gross</option>
                  <option value="codeWages">Code Wages</option>
                  <option value="fixed">Fixed Flat Only</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>% of Base + Flat (₹)</label>
                <div className="flex gap-1.5">
                  <NumberInput
                    allowDecimal
                    value={fForm.pct}
                    onValueChange={(v) => setFForm({ ...fForm, pct: Math.max(0, v) })}
                    className={`w-1/2 rounded-xl border px-2 py-2 font-mono ${inp}`}
                  />
                  <NumberInput
                    value={fForm.flat}
                    onValueChange={(v) => setFForm({ ...fForm, flat: Math.max(0, v) })}
                    className={`w-1/2 rounded-xl border px-2 py-2 font-mono ${inp}`}
                  />
                </div>
              </div>
              <div>
                <label className={labelCls}>Cap ₹ (0 = No Cap)</label>
                <NumberInput
                  value={fForm.cap}
                  onValueChange={(v) => setFForm({ ...fForm, cap: Math.max(0, v) })}
                  className={`w-full rounded-xl border px-2.5 py-2 font-mono ${inp}`}
                />
              </div>
              <button
                type="button"
                onClick={addFormula}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-2 font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Rule
              </button>
            </div>
          )}
          <div className="space-y-2">
            {draft.formulaRules.length === 0 ? (
              <div className={`rounded-xl border border-dashed p-6 text-center ${bdr} ${muted}`}>
                No custom formula rules configured yet. Build declarative IF/THEN rules above (e.g., State Night-Shift Cap or Attendance Bonus).
              </div>
            ) : (
              draft.formulaRules.map((r) => (
                <div key={r.id} className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                  <div>
                    <div className="font-bold flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-emerald-400">{r.key}</span>
                      <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] uppercase text-indigo-300">{r.target}</span>
                      <span>{r.label}</span>
                    </div>
                    <div className={`font-mono text-[10px] mt-0.5 ${muted}`}>
                      IF {r.conditions.map((c) => `${c.field} ${c.op} "${c.value}"`).join(' AND ')} THEN{' '}
                      {r.action.pct > 0 ? `${r.action.pct}% of ${r.action.baseField}` : ''}
                      {r.action.pct > 0 && r.action.flat > 0 ? ' + ' : ''}
                      {r.action.flat > 0 ? inr(r.action.flat) : ''}
                      {r.action.cap ? ` (Cap ${inr(r.action.cap)})` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={r.enabled}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            formulaRules: prev.formulaRules.map((x) =>
                              x.id === r.id ? { ...x, enabled: e.target.checked } : x
                            ),
                          }))
                        }
                      />
                      Active
                    </label>
                    <SuperAdminDeleteButton
                      title={`Delete formula rule ${r.key}`}
                      onConfirmDelete={() =>
                        setDraft((prev) => ({
                          ...prev,
                          formulaRules: prev.formulaRules.filter((x) => x.id !== r.id),
                        }))
                      }
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }
  // ---------------- TAB C: DYNAMIC ENUMS, CUSTOM PROFILE FIELDS & 4-TIER OVERRIDES ----------------
  if (activeTab === 'schema_overrides') {
    const addDynamicEnum = () => {
      const cleanKey = enumForm.key.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      const items = enumForm.itemsCsv
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((v) => ({ value: v, label: v, active: true }));
      if (!cleanKey || items.length === 0) {
        toast('Missing Enum', 'Enter an enum key and comma-separated dropdown options.', 'warning');
        return;
      }
      setDraft((prev) => ({
        ...prev,
        dynamicEnums: [
          ...prev.dynamicEnums.filter((e) => e.key !== cleanKey),
          { id: mintId('enum'), key: cleanKey, label: enumForm.label.trim() || cleanKey, items },
        ],
      }));
      toast('Enum Catalog Updated', `${cleanKey} (${items.length} options) staged.`);
      setEnumForm({ key: '', label: '', itemsCsv: '' });
    };
    const addCustomField = () => {
      const cleanKey = cfForm.key.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      if (!cleanKey || !cfForm.label.trim()) {
        toast('Missing Field Details', 'Enter field key & label.', 'warning');
        return;
      }
      const def: MasterCustomFieldDef = {
        id: mintId('cf'),
        entity: cfForm.entity,
        key: cleanKey,
        label: cfForm.label.trim(),
        fieldType: cfForm.fieldType,
        options:
          cfForm.fieldType === 'select'
            ? cfForm.optionsCsv.split(',').map((s) => s.trim()).filter(Boolean)
            : undefined,
        required: cfForm.required,
        showOnPayslip: cfForm.showOnPayslip,
        showOnInvoice: cfForm.showOnInvoice,
      };
      setDraft((prev) => ({ ...prev, customFields: [def, ...prev.customFields] }));
      toast('Custom Field Added', `${cfForm.entity}.${cleanKey} staged (available as {{CUSTOM_${cleanKey}}}).`);
      setCfForm((p) => ({ ...p, key: '', label: '', optionsCsv: '' }));
    };
    const addOverride = () => {
      if (!ovForm.scopeRef.trim()) {
        toast('Target Required', 'Enter State name, Client ID, or Associate EmpCode.', 'warning');
        return;
      }
      const ov: MasterRuleOverride = {
        id: mintId('ov'),
        scope: ovForm.scope,
        scopeRef: ovForm.scopeRef.trim(),
        scopeLabel:
          ovForm.scope === 'Client'
            ? clients.find((c) => c.id === ovForm.scopeRef)?.name || ovForm.scopeRef
            : ovForm.scopeRef.trim(),
        rulePath: ovForm.rulePath,
        value: ovForm.value,
        expiresOn: ovForm.expiresOn || undefined,
        approvedBy: `${activeUser.fullName} (${activeUser.role})`,
        notes: ovForm.notes.trim() || undefined,
      };
      setDraft((prev) => ({ ...prev, overrides: [ov, ...prev.overrides] }));
      toast('Override Staged', `${ov.scope} override on ${ov.rulePath} → ${ov.value} staged.`);
    };
    return (
      <div className="space-y-5">
        {/* 4-Tier Inheritance Cascade Overrides */}
        <div className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
          <div className="font-extrabold text-xs text-amber-400 flex items-center gap-1.5">
            <GitBranch className="w-4 h-4" /> 4-Tier Inheritance Overrides (Global → State → Client → Individual)
          </div>
          {canEdit && (
            <div className="grid gap-2.5 sm:grid-cols-6 items-end">
              <div>
                <label className={labelCls}>Override Tier</label>
                <select
                  value={ovForm.scope}
                  onChange={(e) => {
                    const sc = e.target.value as OverrideScope;
                    setOvForm({
                      ...ovForm,
                      scope: sc,
                      scopeRef:
                        sc === 'State' ? 'Maharashtra' : sc === 'Client' ? clients[0]?.id ?? '' : '',
                    });
                  }}
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                >
                  <option value="State">State Override</option>
                  <option value="Client">Client Override</option>
                  <option value="Individual">Individual Exception</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Target ({ovForm.scope}) *</label>
                {ovForm.scope === 'State' ? (
                  <select
                    value={ovForm.scopeRef}
                    onChange={(e) => setOvForm({ ...ovForm, scopeRef: e.target.value })}
                    className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                  >
                    {STATES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                ) : ovForm.scope === 'Client' ? (
                  <select
                    value={ovForm.scopeRef}
                    onChange={(e) => setOvForm({ ...ovForm, scopeRef: e.target.value })}
                    className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                  >
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={ovForm.scopeRef}
                    onChange={(e) => setOvForm({ ...ovForm, scopeRef: e.target.value })}
                    placeholder="EmpCode e.g. 1000001"
                    className={`w-full rounded-xl border px-2.5 py-2 font-mono ${inp}`}
                  />
                )}
              </div>
              <div>
                <label className={labelCls}>Statutory Rule</label>
                <select
                  value={ovForm.rulePath}
                  onChange={(e) =>
                    setOvForm({ ...ovForm, rulePath: e.target.value as keyof MasterRulesConfig['statutory'] })
                  }
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                >
                  {STATUTORY_OVERRIDE_KEYS.map((k) => (
                    <option key={k.key} value={k.key}>{k.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Override Value</label>
                <NumberInput
                  allowDecimal
                  value={ovForm.value}
                  onValueChange={(v) => setOvForm({ ...ovForm, value: v })}
                  className={`w-full rounded-xl border px-2.5 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Expires On (Opt)</label>
                <DatePicker
                  value={ovForm.expiresOn}
                  onChange={(iso) => setOvForm({ ...ovForm, expiresOn: iso })}
                  dark={dark}
                  placeholder="Optional..."
                  clearable
                />
              </div>
              <button
                type="button"
                onClick={addOverride}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-amber-600 hover:bg-amber-500 px-3 py-2 font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Override
              </button>
            </div>
          )}
          <div className="space-y-1.5">
            {draft.overrides.map((ov) => (
              <div key={ov.id} className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                <div>
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300 mr-1.5">
                    {ov.scope.toUpperCase()}
                  </span>
                  <strong>{ov.scopeLabel}</strong> • <span className="font-mono text-indigo-300">{ov.rulePath}</span> ={' '}
                  <strong className="font-mono text-emerald-400">{ov.value}</strong>
                  {ov.expiresOn ? <span className={`ml-2 text-[10px] ${muted}`}>Exp: {ov.expiresOn}</span> : null}
                </div>
                <SuperAdminDeleteButton
                  title="Delete override"
                  onConfirmDelete={() =>
                    setDraft((prev) => ({ ...prev, overrides: prev.overrides.filter((x) => x.id !== ov.id) }))
                  }
                />
              </div>
            ))}
            {draft.overrides.length === 0 && (
              <div className={`text-[11px] ${muted}`}>No State/Client/Individual overrides configured — all calculations inherit Global defaults.</div>
            )}
          </div>
        </div>
        {/* Dynamic Dropdown Enums */}
        <div className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
          <div className="font-extrabold text-xs text-indigo-400 flex items-center gap-1.5">
            <ListChecks className="w-4 h-4" /> Dynamic Dropdown Catalogs ({draft.dynamicEnums.length})
          </div>
          {canEdit && (
            <div className="grid gap-2 sm:grid-cols-4 items-end">
              <div>
                <label className={labelCls}>Catalog Key *</label>
                <input
                  value={enumForm.key}
                  onChange={(e) => setEnumForm({ ...enumForm, key: e.target.value })}
                  placeholder="EXPENSE_CATEGORIES"
                  className={`w-full rounded-xl border px-2.5 py-2 font-mono uppercase ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Label</label>
                <input
                  value={enumForm.label}
                  onChange={(e) => setEnumForm({ ...enumForm, label: e.target.value })}
                  placeholder="Expense Categories"
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Comma-Separated Options *</label>
                <input
                  value={enumForm.itemsCsv}
                  onChange={(e) => setEnumForm({ ...enumForm, itemsCsv: e.target.value })}
                  placeholder="Travel, Meals, Broadband, Uniform"
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                />
              </div>
              <button
                type="button"
                onClick={addDynamicEnum}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-2 font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Save Catalog
              </button>
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            {draft.dynamicEnums.map((en) => (
              <div key={en.id} className={`rounded-xl border p-2.5 space-y-1 ${bdr}`}>
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-indigo-400 text-[11px]">{en.key}</span>
                  <SuperAdminDeleteButton
                    title={`Delete enum ${en.key}`}
                    onConfirmDelete={() =>
                      setDraft((prev) => ({
                        ...prev,
                        dynamicEnums: prev.dynamicEnums.filter((x) => x.id !== en.id),
                      }))
                    }
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {en.items.map((it) => (
                    <span key={it.value} className={`rounded border px-1.5 py-0.5 text-[10px] ${bdr}`}>
                      {it.value}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        {/* Custom Profile Field Schema Builder */}
        <div className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
          <div className="font-extrabold text-xs text-cyan-400 flex items-center gap-1.5">
            <ListChecks className="w-4 h-4" /> Custom Profile Field Schema Builder ({draft.customFields.length})
          </div>
          {canEdit && (
            <div className="grid gap-2 sm:grid-cols-5 items-end">
              <div>
                <label className={labelCls}>Target Entity</label>
                <select
                  value={cfForm.entity}
                  onChange={(e) => setCfForm({ ...cfForm, entity: e.target.value as CustomFieldEntity })}
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                >
                  <option value="associate">Associate 360°</option>
                  <option value="client">Client 360°</option>
                  <option value="coreTeam">Core Team</option>
                  <option value="advisor">Advisor</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Field Key *</label>
                <input
                  value={cfForm.key}
                  onChange={(e) => setCfForm({ ...cfForm, key: e.target.value })}
                  placeholder="SAP_VENDOR_ID"
                  className={`w-full rounded-xl border px-2.5 py-2 font-mono uppercase ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Display Label *</label>
                <input
                  value={cfForm.label}
                  onChange={(e) => setCfForm({ ...cfForm, label: e.target.value })}
                  placeholder="SAP Vendor / Badge ID"
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                />
              </div>
              <div>
                <label className={labelCls}>Type</label>
                <select
                  value={cfForm.fieldType}
                  onChange={(e) =>
                    setCfForm({ ...cfForm, fieldType: e.target.value as MasterCustomFieldDef['fieldType'] })
                  }
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="date">Date</option>
                  <option value="select">Dropdown</option>
                  <option value="boolean">Yes/No</option>
                </select>
              </div>
              <button
                type="button"
                onClick={addCustomField}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-2 font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Field
              </button>
            </div>
          )}
          <div className="space-y-1.5">
            {draft.customFields.map((cf) => (
              <div key={cf.id} className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${bdr}`}>
                <div>
                  <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-cyan-300 mr-1.5">
                    {cf.entity}
                  </span>
                  <strong className="font-mono text-indigo-300">{cf.key}</strong> — {cf.label} ({cf.fieldType})
                  <span className={`ml-2 font-mono text-[10px] ${muted}`}>Token: {`{{CUSTOM_${cf.key}}}`}</span>
                </div>
                <SuperAdminDeleteButton
                  title={`Delete custom field ${cf.key}`}
                  onConfirmDelete={() =>
                    setDraft((prev) => ({
                      ...prev,
                      customFields: prev.customFields.filter((x) => x.id !== cf.id),
                    }))
                  }
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }
  // ---------------- TAB D: LIVE WHAT-IF IMPACT SIMULATOR ----------------
  return (
    <div className="space-y-4">
      <div className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-extrabold text-xs text-emerald-400 flex items-center gap-1.5">
              <Activity className="w-4 h-4" /> Live What-If Payroll Impact Simulator ({activeCycle})
            </div>
            <p className={`text-[11px] mt-0.5 ${muted}`}>
              Compares your unsaved Master Rules draft against the currently saved ruleset (v{currentSavedRules.version}) across all active deployed associates before you publish.
            </p>
          </div>
        </div>
        {impactReport && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 font-mono">
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <div className={`font-sans text-[10px] ${muted}`}>Affected Associates</div>
                <div className="text-lg font-extrabold text-indigo-400 mt-0.5">
                  {impactReport.affectedCount} / {impactReport.totalEvaluated}
                </div>
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <div className={`font-sans text-[10px] ${muted}`}>Monthly Employer CTC Delta</div>
                <div
                  className={`text-lg font-extrabold mt-0.5 ${
                    impactReport.totalCtcDelta === 0
                      ? muted
                      : impactReport.totalCtcDelta > 0
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                  }`}
                >
                  {impactReport.totalCtcDelta >= 0 ? '+' : ''}
                  {inr(impactReport.totalCtcDelta)}
                </div>
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <div className={`font-sans text-[10px] ${muted}`}>Monthly Net Take-Home Delta</div>
                <div
                  className={`text-lg font-extrabold mt-0.5 ${
                    impactReport.totalNetDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {impactReport.totalNetDelta >= 0 ? '+' : ''}
                  {inr(impactReport.totalNetDelta)}
                </div>
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <div className={`font-sans text-[10px] ${muted}`}>ESIC Covered Headcount Delta</div>
                <div className="text-lg font-extrabold text-cyan-400 mt-0.5">
                  {impactReport.esicHeadcountDelta >= 0 ? '+' : ''}
                  {impactReport.esicHeadcountDelta}
                </div>
              </div>
            </div>
            {impactReport.sampleDiffs.length === 0 ? (
              <div className={`rounded-xl border border-dashed p-6 text-center ${bdr} ${muted}`}>
                Zero payroll variance detected between your current draft and saved v{currentSavedRules.version}. Modify any statutory ceiling, rate, or override in the tabs above to preview live financial impact here.
              </div>
            ) : (
              <div className={`rounded-xl border overflow-x-auto ${bdr}`}>
                <table className="w-full text-left text-xs">
                  <thead className={`border-b text-[10px] uppercase ${bdr} ${muted}`}>
                    <tr>
                      <th className="p-2.5">Associate</th>
                      <th className="p-2.5">Client</th>
                      <th className="p-2.5 text-right">CTC Delta</th>
                      <th className="p-2.5 text-right">Net Pay Delta</th>
                      <th className="p-2.5 text-right">ESIC Trigger</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                    {impactReport.sampleDiffs.map((d) => (
                      <tr key={d.associateId}>
                        <td className="p-2.5 font-bold">
                          {d.fullName} <span className="font-mono text-indigo-400">({d.empCode})</span>
                        </td>
                        <td className="p-2.5">{d.clientName}</td>
                        <td className={`p-2.5 text-right font-mono font-bold ${d.ctcDelta > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                          {d.ctcDelta >= 0 ? '+' : ''}{inr(d.ctcDelta)}
                        </td>
                        <td className={`p-2.5 text-right font-mono font-bold ${d.netDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {d.netDelta >= 0 ? '+' : ''}{inr(d.netDelta)}
                        </td>
                        <td className="p-2.5 text-right">
                          {d.esicStatusChanged ? (
                            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                              Changed
                            </span>
                          ) : (
                            <span className={muted}>—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};