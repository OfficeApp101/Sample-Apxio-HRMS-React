import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Download,
  Sparkles,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Upload,
} from 'lucide-react';
import { STATES, getTodayIso } from '../../config/statutory.config';
import type { IndianState } from '../../types/hrms.types';
import type { LwfJurisdictionRule, RuleStatusFlag } from '../../types/contracts.types';
import { SystemHealthInspectorPanel } from './SystemHealthInspectorPanel';
import { downloadFile } from '../../engine/formatters';
import { mintId } from '../../engine/idGenerator';
import {
  useMasterRules,
  type MasterCustomVariable,
  type MasterRulesConfig,
  type MasterVariableCategory,
  type MasterVariableValueType,
} from '../../services/masterRules.store';
import { DatePicker } from '../../components/ui/DatePicker';
import { NumberInput } from '../../components/ui/NumberInput';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { SuperAdminDeleteButton } from '../../components/shared/SuperAdminDeleteButton';
import { MasterRulesComplexTabs } from './MasterRulesComplexTabs';

interface MasterRulesRegistryPanelProps {
  dark: boolean;
}

type RulesSubTab = 'statutory' | 'lwf_nlc2026' | 'eligibility' | 'numbering' | 'variables' | 'timeseries_slabs' | 'formulas' | 'schema_overrides' | 'simulator' | 'health' | 'history';

export const MasterRulesRegistryPanel: React.FC<MasterRulesRegistryPanelProps> = ({ dark }) => {
  const { activeUser, logAudit, toast } = useWorkspace();
  const { rules, saveRules, resetToDefaults, rollbackToVersion } = useMasterRules();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const canEdit = activeUser.role === 'Super Admin' || activeUser.role === 'HR Head';

  const [subTab, setSubTab] = useState<RulesSubTab>('statutory');
  const [draft, setDraft] = useState<MasterRulesConfig>(() => rules);
  const [confirmReset, setConfirmReset] = useState(false);
  const [lwfForm, setLwfForm] = useState<{
    state: IndianState;
    cityOrZone: string;
    effectiveFrom: string;
    status: RuleStatusFlag;
    employeeAmountInr: number;
    employerAmountInr: number;
    frequency: LwfJurisdictionRule['frequency'];
    paymentDueRule: string;
    returnFormDueRule: string;
    gazetteRef: string;
  }>({
    state: 'Maharashtra',
    cityOrZone: 'ALL',
    effectiveFrom: getTodayIso(),
    status: 'ACTIVE',
    employeeAmountInr: 25,
    employerAmountInr: 75,
    frequency: 'Half-Yearly',
    paymentDueRule: 'Before 15 Jul & 15 Jan',
    returnFormDueRule: 'Form A-1 by 31 Jul & 31 Jan',
    gazetteRef: 'MLWF Update',
  });

  const [varForm, setVarForm] = useState<{
    key: string;
    label: string;
    entityScope: 'Global' | 'Client' | 'Associate' | 'Core Team' | 'Advisor';
    category: MasterVariableCategory;
    valueType: MasterVariableValueType;
    textVal: string;
    numVal: number;
    boolVal: boolean;
    effectiveDate: string;
    notes: string;
  }>({
    key: '',
    label: '',
    entityScope: 'Core Team',
    category: 'Eligibility',
    valueType: 'text',
    textVal: '',
    numVal: 0,
    boolVal: true,
    effectiveDate: getTodayIso(),
    notes: '',
  });
  const [bulkVarMode, setBulkVarMode] = useState(false);
  const [bulkVarText, setBulkVarText] = useState(
    'CORE_DEPARTMENTS | Core Team Departments List | Core Team | Eligibility | HR Ops, Payroll & Finance, Recruitment, Compliance & Legal, Client Servicing, IT & Product\nCORE_REPORTING_MANAGERS | Core Team Reporting Managers | Core Team | Eligibility | Smith Dhavan, Rahul Sharma, Neha Pradeep Kulkarni\nASSOC_DEPARTMENTS | Associate Departments | Associate | Eligibility | Operations, Field Sales, IT Delivery, Supply Chain, Customer Support\nADVISOR_ROLES | Advisor Advisory Roles | Advisor | Eligibility | Senior Banking Risk Advisor, Cloud Architecture Consultant, Compliance Advisor\nCLIENT_INDUSTRIES | Client Industry Options | Client | Commercial | BFSI, IT Services, Logistics, FMCG, Healthcare, Manufacturing'
  );

  useEffect(() => {
    setDraft(rules);
  }, [rules]);

  const labelCls = `block text-[10px] font-bold mb-1 ${muted}`;

  const handleSave = (): void => {
    if (!canEdit) {
      toast('Restricted', 'Only Super Admin or HR Head can modify Master Rules Registry.', 'warning');
      return;
    }
    const saved = saveRules(
      draft,
      `${activeUser.fullName} (${activeUser.role})`,
      `Updated Master Rules Registry (Ref: ${draft.gazetteOrPolicyRef || 'Policy Update'})`
    );
    logAudit(activeUser.fullName, `Saved Master Rules Registry v${saved.version} (${saved.gazetteOrPolicyRef})`);
    toast(
      `Master Rules v${saved.version} Saved`,
      'All statutory thresholds, eligibility flags & custom variables synced to backup vault.'
    );
  };

  const handleExportJson = (): void => {
    downloadFile(
      `Apxio_Master_Rules_v${draft.version}_${getTodayIso()}.json`,
      JSON.stringify(draft, null, 2),
      'application/json'
    );
    toast('Master Rules Exported', `Downloaded versioned ruleset v${draft.version}.`);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>): void => {
    if (!canEdit) return;
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as Partial<MasterRulesConfig>;
        if (!parsed || typeof parsed !== 'object' || !parsed.statutory) {
          toast('Invalid Rules File', 'JSON does not contain valid Master Rules Registry sections.', 'warning');
          return;
        }
        const merged: MasterRulesConfig = {
          ...draft,
          ...parsed,
          statutory: { ...draft.statutory, ...parsed.statutory },
          eligibility: { ...draft.eligibility, ...(parsed.eligibility ?? {}) },
          numbering: { ...draft.numbering, ...(parsed.numbering ?? {}) },
          customVariables: Array.isArray(parsed.customVariables)
            ? parsed.customVariables
            : draft.customVariables,
        };
        const saved = saveRules(
          merged,
          `${activeUser.fullName} (${activeUser.role})`,
          `Imported Master Rules JSON (${file.name})`
        );
        logAudit(activeUser.fullName, `Imported Master Rules Registry JSON (${file.name}) → v${saved.version}`);
        toast('Master Rules Imported', `Loaded "${file.name}" as v${saved.version}.`);
      } catch {
        toast('Import Failed', 'Could not parse JSON file.', 'warning');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const addCustomVariable = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!canEdit) return;
    const cleanKey = varForm.key
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]/g, '_');
    if (!cleanKey || !varForm.label.trim()) {
      toast('Missing Variable Fields', 'Enter both Variable Key (e.g. MAX_SHIFT_ALLOWANCE) and Label.', 'warning');
      return;
    }
    if (draft.customVariables.some((v) => v.key.toUpperCase() === cleanKey)) {
      toast('Duplicate Key', `Variable key "${cleanKey}" already exists.`, 'warning');
      return;
    }
    const val: string | number | boolean =
      varForm.valueType === 'number'
        ? varForm.numVal
        : varForm.valueType === 'boolean'
        ? varForm.boolVal
        : varForm.textVal.trim();

    const item: MasterCustomVariable = {
      id: mintId('mvar'),
      key: cleanKey,
      label: varForm.label.trim(),
      category: varForm.category,
      valueType: varForm.valueType,
      value: val,
      effectiveDate: varForm.effectiveDate,
      notes: `[Scope: ${varForm.entityScope}]${varForm.notes.trim() ? ` ${varForm.notes.trim()}` : ''}`,
    };
    const nextDraft: MasterRulesConfig = {
      ...draft,
      customVariables: [item, ...draft.customVariables],
    };
    setDraft(nextDraft);
    const saved = saveRules(
      nextDraft,
      `${activeUser.fullName} (${activeUser.role})`,
      `Added custom variable ${item.key} (${item.category})`
    );
    logAudit(activeUser.fullName, `Added Master Rule variable ${item.key} = ${String(item.value)} (v${saved.version})`);
    toast('Variable Added', `${item.key} saved to Master Rules Registry v${saved.version}.`);
    setVarForm((p) => ({ ...p, key: '', label: '', textVal: '', numVal: 0, notes: '' }));
  };

  const handleBulkAddVariables = (): void => {
    if (!canEdit) return;
    const lines = bulkVarText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    if (lines.length === 0) {
      toast('Nothing to Import', 'Enter one rule/variable per line using: KEY | Label | Scope | Category | Value', 'warning');
      return;
    }
    const existingKeys = new Set(draft.customVariables.map((v) => v.key.toUpperCase()));
    const validCats = new Set<MasterVariableCategory>(['Statutory', 'Eligibility', 'Commercial', 'Payroll', 'Leave']);
    const added: MasterCustomVariable[] = [];
    let skipped = 0;

    for (const line of lines) {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length < 3) {
        skipped += 1;
        continue;
      }
      const cleanKey = parts[0].toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      const label = parts[1] || cleanKey;
      const scopeRaw = parts.length >= 5 ? parts[2] : 'Global';
      const catRaw = (parts.length >= 5 ? parts[3] : 'Eligibility') as MasterVariableCategory;
      const rawVal = parts.length >= 5 ? parts.slice(4).join(' | ') : parts.slice(2).join(' | ');
      if (!cleanKey || existingKeys.has(cleanKey)) {
        skipped += 1;
        continue;
      }
      existingKeys.add(cleanKey);
      const isBool = rawVal.toLowerCase() === 'true' || rawVal.toLowerCase() === 'false';
      const isNum = !isBool && rawVal !== '' && !Number.isNaN(Number(rawVal)) && !rawVal.includes(',');
      const valueType: MasterVariableValueType = isBool ? 'boolean' : isNum ? 'number' : 'text';
      const value: string | number | boolean = isBool
        ? rawVal.toLowerCase() === 'true'
        : isNum
        ? Number(rawVal)
        : rawVal;
      added.push({
        id: mintId('mvar'),
        key: cleanKey,
        label,
        category: validCats.has(catRaw) ? catRaw : 'Eligibility',
        valueType,
        value,
        effectiveDate: getTodayIso(),
        notes: `[Scope: ${scopeRaw}] Bulk defined`,
      });
    }

    if (added.length === 0) {
      toast('No New Rules Added', `All ${skipped} line(s) were duplicates or malformed.`, 'warning');
      return;
    }
    const nextDraft: MasterRulesConfig = {
      ...draft,
      customVariables: [...added, ...draft.customVariables],
    };
    setDraft(nextDraft);
    const saved = saveRules(
      nextDraft,
      `${activeUser.fullName} (${activeUser.role})`,
      `Bulk defined ${added.length} Master Rule variable(s) / list(s)`
    );
    logAudit(activeUser.fullName, `Bulk defined ${added.length} Master Rule variable(s) (v${saved.version})`);
    toast(
      `Bulk Added ${added.length} Rule(s)`,
      `Saved to Master Rules v${saved.version}${skipped > 0 ? ` (${skipped} skipped)` : ''}.`
    );
    setBulkVarMode(false);
  };

  const removeCustomVariable = (id: string): void => {
    if (!canEdit) return;
    const target = draft.customVariables.find((v) => v.id === id);
    const nextDraft: MasterRulesConfig = {
      ...draft,
      customVariables: draft.customVariables.filter((v) => v.id !== id),
    };
    setDraft(nextDraft);
    saveRules(
      nextDraft,
      `${activeUser.fullName} (${activeUser.role})`,
      `Removed custom variable ${target?.key ?? id}`
    );
    toast('Variable Removed', `${target?.key ?? 'Variable'} deleted from Master Rules Registry.`, 'warning');
  };

  return (
    <div className={`rounded-2xl border p-5 space-y-4 text-xs ${card}`}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-inherit pb-3">
        <div>
          <h2 className="text-base font-extrabold flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-violet-400" />
            Master Rules &amp; Variables Registry (v{draft.version})
          </h2>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Centralized, versioned data registry for statutory ceilings, eligibility toggles, ID allotment prefixes &amp; future variables. Zero executable code — pure audited configuration.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${bdr}`}
          >
            <Download className="w-3.5 h-3.5" /> Export JSON
          </button>
          {canEdit && (
            <label className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${bdr}`}>
              <Upload className="w-3.5 h-3.5" /> Import JSON
              <input type="file" accept=".json,application/json" className="hidden" onChange={handleImportJson} />
            </label>
          )}
          {canEdit && (
            confirmReset ? (
              <button
                type="button"
                onClick={() => {
                  const rst = resetToDefaults(`${activeUser.fullName} (${activeUser.role})`);
                  setDraft(rst);
                  setConfirmReset(false);
                  logAudit(activeUser.fullName, `Reset Master Rules Registry to 2026 Gazette defaults (v${rst.version})`);
                  toast('Defaults Restored', `Reset to 2026 Gazette baselines (v${rst.version}).`, 'warning');
                }}
                onBlur={() => setConfirmReset(false)}
                className="rounded-xl bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
              >
                Confirm Reset?
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${bdr}`}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset 2026 Defaults
              </button>
            )
          )}
          <button
            type="button"
            disabled={!canEdit}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-40 px-4 py-1.5 text-[11px] font-bold text-white cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" /> Save Ruleset
          </button>
        </div>
      </div>

      {!canEdit && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            <strong>Read-Only View:</strong> Only <strong>Super Admin</strong> or <strong>HR Head</strong> can edit Master Rules Registry variables and thresholds.
          </span>
        </div>
      )}

      {/* Effective Date & Gazette Reference Strip */}
      <div className={`rounded-xl border p-3 grid grid-cols-1 sm:grid-cols-3 gap-3 ${bdr}`}>
        <div>
          <label className={labelCls}>Ruleset Effective Date</label>
          <DatePicker
            value={draft.effectiveFrom}
            onChange={(iso) => canEdit && setDraft({ ...draft, effectiveFrom: iso })}
            dark={dark}
          />
        </div>
        <div className="sm:col-span-2">
          <label className={labelCls}>Gazette / Internal Policy Reference</label>
          <input
            disabled={!canEdit}
            value={draft.gazetteOrPolicyRef}
            onChange={(e) => setDraft({ ...draft, gazetteOrPolicyRef: e.target.value })}
            placeholder="e.g. 2026 Labour Codes • S.O. 5109(E) & S.O. 6338(E)"
            className={`w-full rounded-xl border px-3 py-2 disabled:opacity-60 ${inp}`}
          />
        </div>
      </div>

      {/* Consolidated 5-Pillar Master Rules Navigation + Contextual Sub-Pills */}
      {(() => {
        const activeRulesPillar =
          subTab === 'statutory' || subTab === 'lwf_nlc2026' || subTab === 'eligibility' || subTab === 'numbering' || subTab === 'variables'
            ? 'everyday'
            : 'advanced';

        const advancedCount =
          draft.timeSeriesVariables.length +
          draft.slabTables.length +
          draft.formulaRules.length +
          draft.overrides.length +
          draft.customFields.length;

        const pillarItems = [
          { key: 'everyday', label: `1. Everyday Rules & Lists (${draft.customVariables.length})`, Icon: Sliders, defaultSub: 'statutory' as RulesSubTab },
          { key: 'advanced', label: `2. Advanced Rules & Simulator (${advancedCount})`, Icon: Sparkles, defaultSub: 'timeseries_slabs' as RulesSubTab },
        ];

        const subPills: Array<{ key: RulesSubTab; label: string }> =
          activeRulesPillar === 'everyday'
            ? [
                { key: 'statutory', label: 'Statutory Ceilings & Rates' },
                { key: 'lwf_nlc2026', label: `2026 Labour Codes & LWF (${draft.lwfJurisdictionRules.length})` },
                { key: 'variables', label: `Entity Lists & Variables (${draft.customVariables.length})` },
                { key: 'eligibility', label: 'Policy Toggles' },
                { key: 'numbering', label: 'ID & Numbering' },
              ]
            : [
                { key: 'timeseries_slabs', label: `Time Series & Slabs (${draft.timeSeriesVariables.length + draft.slabTables.length})` },
                { key: 'formulas', label: `Formula Builder (${draft.formulaRules.length})` },
                { key: 'schema_overrides', label: `Schema & Overrides (${draft.overrides.length + draft.customFields.length})` },
                { key: 'simulator', label: 'What-If Simulator' },
                { key: 'health', label: 'System Health Inspector' },
                { key: 'history', label: `Audit History (${draft.changeHistory.length})` },
              ];

        return (
          <div className="space-y-2">
            <div
              className={`flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar items-center gap-1.5 rounded-2xl border p-1.5 ${
                dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              {pillarItems.map(({ key, label, Icon, defaultSub }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSubTab(defaultSub)}
                  className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl px-3.5 py-2 font-bold cursor-pointer transition ${
                    activeRulesPillar === key
                      ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow'
                      : `${muted} hover:text-indigo-400`
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>
            {subPills.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {subPills.map((sp) => (
                  <button
                    key={sp.key}
                    type="button"
                    onClick={() => setSubTab(sp.key)}
                    className={`rounded-full px-3 py-1 text-[11px] font-bold transition cursor-pointer ${
                      subTab === sp.key
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : `border ${bdr} ${muted} hover:text-indigo-400`
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* SUB-TAB 1: STATUTORY CEILINGS & RATES */}
      {subTab === 'statutory' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(
            [
              ['epfCeilingPreSep2026', 'EPF Ceiling Pre-Sep 2026 (₹)', false],
              ['epfCeilingSep2026', 'EPF Ceiling Sep 2026+ (₹)', false],
              ['epsRatePct', 'EPS Pension Rate (%)', true],
              ['epsWageCeilingInr', 'EPS Wage Ceiling (₹, 0 = EPF Cap)', false],
              ['esicGeneralCeiling', 'ESIC General Ceiling (₹)', false],
              ['esicPwdCeiling', 'ESIC PwD Ceiling (₹)', false],
              ['esicDailyExemptWage', 'ESIC Daily EE Exempt Wage (₹)', false],
              ['overtimeMultiplier', 'Overtime Multiplier (×)', true],
              ['fteGratuityMinYears', 'FTE Gratuity Min Tenure (Yrs)', true],
              ['permGratuityMinYears', 'Permanent Gratuity Min Tenure (Yrs)', true],
              ['bonusEligibilityWage', 'Bonus Eligibility Wage Cap (₹)', false],
              ['bonusFloorBase', 'Bonus Statutory Floor Base (₹)', false],
              ['bonusMinRatePct', 'Statutory Bonus Min Rate (%)', true],
              ['gratuityMonthlyRatePct', 'Gratuity Monthly Accrual (%)', true],
              ['oshElEligibilityDays', 'OSH EL Eligibility (Working Days)', false],
              ['basicPctOfCtcFloor', 'Basic % of CTC Guardrail Floor (%)', false],
            ] as const
          ).map(([field, lbl, allowDec]) => (
            <div key={field} className={`rounded-xl border p-3 ${bdr}`}>
              <label className={labelCls}>{lbl}</label>
              <NumberInput
                disabled={!canEdit}
                allowDecimal={allowDec}
                min={0}
                value={draft.statutory[field]}
                onValueChange={(v) =>
                  setDraft({
                    ...draft,
                    statutory: { ...draft.statutory, [field]: Math.max(0, v || 0) },
                  })
                }
                className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-60 ${inp}`}
              />
            </div>
          ))}
          <div className={`rounded-xl border p-3 ${bdr}`}>
            <label className={labelCls}>EPS Exit Cutoff Age (Years)</label>
            <NumberInput
              disabled={!canEdit}
              allowDecimal={false}
              min={18}
              max={75}
              value={draft.regulatoryOps.epsCutoffAge}
              onValueChange={(v) =>
                setDraft({
                  ...draft,
                  regulatoryOps: {
                    ...draft.regulatoryOps,
                    epsCutoffAge: Math.min(75, Math.max(18, v || 58)),
                  },
                })
              }
              className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-60 ${inp}`}
            />
          </div>
        </div>
      )}

      {/* SUB-TAB 2: ELIGIBILITY & POLICY TOGGLES */}
      {subTab === 'eligibility' && (
        <div className="space-y-3">
          <div className={`rounded-xl border p-3.5 ${bdr}`}>
            <label className={labelCls}>Code on Wages Sec. 2(y) — Special Allowance Treatment</label>
            <select
              disabled={!canEdit}
              value={draft.eligibility.codeWageTreatSpecialAs}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  eligibility: {
                    ...draft.eligibility,
                    codeWageTreatSpecialAs: e.target.value as 'WAGES' | 'EXCLUDED_A_TO_I',
                  },
                })
              }
              className={`w-full sm:w-96 rounded-xl border px-3 py-2 font-bold disabled:opacity-60 ${inp}`}
            >
              <option value="WAGES">Include Special Allowance inside Basic/Wages (Default)</option>
              <option value="EXCLUDED_A_TO_I">Treat as Excluded Allowance (a)–(i) under 50% Cap</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                ['codeWageIncludeJKInCap', 'Include Gratuity / Retrenchment (j)–(k) in 50% Cap Denominator', 'Strict Code on Wages Sec. 2(y) cap denominator rule'],
                ['enforceMinWageOnBasic', 'Enforce State Minimum Wage Floor on Basic + DA', 'Flag & snap Basic+DA below State/Skill MW floor'],
                ['enforceMandatoryHra', 'Enforce Mandatory State HRA Floor (MH & WB 5%)', 'Validates Workmen HRA Acts automatically'],
                ['autoSuppressEcForEsic', 'Auto-Suppress EC/WC Insurance for ESIC-Covered Staff', 'Prevents double coverage & inflated Employer CTC'],
                ['napsApprenticeExemptStatutory', 'Exempt NAPS Apprentices from EPF, ESIC, PT, LWF & Bonus', 'Statutory stipend-only treatment'],
                ['iwUncappedPf', 'Enforce Uncapped 12% PF for International Workers (IW)', 'Overrides ₹25k statutory EPF ceiling for IW'],
                ['epsDefaultEligible', 'EPS Mandatory by Default for New Joiners (< Age Cutoff)', 'Auto-enables Employer EPS diversion unless employee is exempt or ≥ EPS cutoff age'],
                ['requireSuperAdminForVaultVerify', 'Require Super Admin Role to Verify Document Vault Files', 'Locks Document Vault verification to Super Admin'],
              ] as const
            ).map(([field, title, desc]) => (
              <label
                key={field}
                className={`rounded-xl border p-3 flex items-start gap-2.5 cursor-pointer ${
                  draft.eligibility[field] ? 'border-emerald-500/40 bg-emerald-500/5' : bdr
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={draft.eligibility[field]}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      eligibility: { ...draft.eligibility, [field]: e.target.checked },
                    })
                  }
                  className="mt-0.5"
                />
                <span>
                  <strong className="block">{title}</strong>
                  <span className={`text-[10px] ${muted}`}>{desc}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: ID & NUMBER ALLOTMENT */}
      {subTab === 'numbering' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className={`rounded-xl border p-3 ${bdr}`}>
            <label className={labelCls}>External Associate ID Starting Floor</label>
            <NumberInput
              disabled={!canEdit}
              allowDecimal={false}
              min={100_000}
              value={draft.numbering.associateIdStart}
              onValueChange={(v) =>
                setDraft({
                  ...draft,
                  numbering: { ...draft.numbering, associateIdStart: Math.max(100_000, v || 1_000_000) },
                })
              }
              className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-60 ${inp}`}
            />
          </div>
          <div className={`rounded-xl border p-3 ${bdr}`}>
            <label className={labelCls}>Core Team Employee ID Starting Floor</label>
            <NumberInput
              disabled={!canEdit}
              allowDecimal={false}
              min={100_000}
              value={draft.numbering.coreTeamIdStart}
              onValueChange={(v) =>
                setDraft({
                  ...draft,
                  numbering: { ...draft.numbering, coreTeamIdStart: Math.max(100_000, v || 900_000) },
                })
              }
              className={`w-full rounded-lg border px-2.5 py-1.5 font-mono disabled:opacity-60 ${inp}`}
            />
          </div>
          {(
            [
              ['applicationRefPrefix', 'Application Ref Prefix (e.g. APP)'],
              ['requisitionPrefix', 'Hiring Requisition Prefix (e.g. REQ)'],
              ['flagPrefix', 'Support / Escalation Flag Prefix (e.g. FLG)'],
              ['clientCodePrefix', 'Client Code Prefix (e.g. CLI)'],
            ] as const
          ).map(([field, lbl]) => (
            <div key={field} className={`rounded-xl border p-3 ${bdr}`}>
              <label className={labelCls}>{lbl}</label>
              <input
                disabled={!canEdit}
                maxLength={8}
                value={draft.numbering[field]}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    numbering: {
                      ...draft.numbering,
                      [field]: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8),
                    },
                  })
                }
                className={`w-full rounded-lg border px-2.5 py-1.5 font-mono uppercase disabled:opacity-60 ${inp}`}
              />
            </div>
          ))}
        </div>
      )}

      {/* SUB-TAB 4: ENTITY LISTS, CUSTOM VARIABLES & BULK RULES */}
      {subTab === 'variables' && (
        <div className="space-y-4">
          {canEdit && (
            <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-indigo-400">
                    Define Dropdown Lists &amp; Variables for Client / Associate / Core Team / Advisor
                  </div>
                  <div className={`text-[10px] ${muted}`}>
                    Use quick presets (Departments, Reporting Managers, Shifts, Industries) or paste multiple rules at once in Bulk Mode.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBulkVarMode((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${
                    bulkVarMode
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-300'
                      : `${bdr} hover:border-indigo-500/50`
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" /> {bulkVarMode ? 'Single Rule Form' : 'Bulk Define Rules'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`text-[10px] font-bold ${muted}`}>Quick Presets:</span>
                {(
                  [
                    ['CORE_DEPARTMENTS', 'Core Team Departments', 'Core Team', 'HR Ops, Payroll & Finance, Recruitment, Compliance & Legal, Client Servicing, IT & Product'],
                    ['CORE_REPORTING_MANAGERS', 'Core Team Reporting Managers', 'Core Team', 'Smith Dhavan, Rahul Sharma, Neha Pradeep Kulkarni'],
                    ['ASSOC_DESIGNATIONS', 'Associate Standard Roles', 'Associate', 'Field KYC Executive, Relationship Officer, Support Engineer, Warehouse Associate'],
                    ['ASSOC_DEPARTMENTS', 'Associate Departments', 'Associate', 'Operations, Field Sales, IT Delivery, Supply Chain, Customer Support, Quality'],
                    ['ADVISOR_ROLES', 'Advisor Advisory Roles', 'Advisor', 'Senior Banking Risk Advisor, Cloud Architecture Consultant, Industrial Logistics Advisor, Compliance & Legal Advisor'],
                    ['CLIENT_INDUSTRIES', 'Client Industry List', 'Client', 'BFSI, IT Services, Logistics, FMCG, Healthcare, Manufacturing'],
                  ] as const
                ).map(([k, lbl, sc, defVal]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setBulkVarMode(false);
                      setVarForm((p) => ({
                        ...p,
                        key: k,
                        label: lbl,
                        entityScope: sc,
                        category: sc === 'Client' ? 'Commercial' : 'Eligibility',
                        valueType: 'text',
                        textVal: defVal,
                        notes: 'Comma-separated dropdown options',
                      }));
                    }}
                    className={`rounded-full border px-2.5 py-1 text-[10px] font-bold cursor-pointer hover:border-indigo-500/50 ${bdr}`}
                  >
                    + {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}

          {canEdit && bulkVarMode && (
            <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
              <div className="text-[11px] font-bold text-cyan-400">
                Bulk Define Rules / Lists (1 per line: <code>KEY | Label | Scope (Client/Associate/Core Team/Global) | Category | Value or Comma-Separated List</code>)
              </div>
              <textarea
                rows={5}
                value={bulkVarText}
                onChange={(e) => setBulkVarText(e.target.value)}
                className={`w-full rounded-xl border p-3 font-mono text-[11px] outline-none ${inp}`}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBulkVarMode(false)}
                  className={`rounded-xl border px-3.5 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleBulkAddVariables}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Bulk Add All Rules
                </button>
              </div>
            </div>
          )}

          {canEdit && !bulkVarMode && (
            <form onSubmit={addCustomVariable} className={`rounded-xl border p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end ${bdr}`}>
              <div className="sm:col-span-3">
                <label className={labelCls}>Variable Key (UPPER_SNAKE) *</label>
                <input
                  required
                  placeholder="e.g. NIGHT_SHIFT_CAP_INR"
                  value={varForm.key}
                  onChange={(e) =>
                    setVarForm({
                      ...varForm,
                      key: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'),
                    })
                  }
                  className={`w-full rounded-xl border px-2.5 py-2 font-mono ${inp}`}
                />
              </div>
              <div className="sm:col-span-3">
                <label className={labelCls}>Human-Readable Label *</label>
                <input
                  required
                  placeholder="e.g. Max Night Shift Allowance"
                  value={varForm.label}
                  onChange={(e) => setVarForm({ ...varForm, label: e.target.value })}
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Applies To (Entity)</label>
                <select
                  value={varForm.entityScope}
                  onChange={(e) =>
                    setVarForm({ ...varForm, entityScope: e.target.value as 'Global' | 'Client' | 'Associate' | 'Core Team' | 'Advisor' })
                  }
                  className={`w-full rounded-xl border px-2 py-2 font-bold ${inp}`}
                >
                  <option value="Core Team">Core Team</option>
                  <option value="Associate">Associate</option>
                  <option value="Advisor">Advisor</option>
                  <option value="Client">Client</option>
                  <option value="Global">Global</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Category</label>
                <select
                  value={varForm.category}
                  onChange={(e) =>
                    setVarForm({ ...varForm, category: e.target.value as MasterVariableCategory })
                  }
                  className={`w-full rounded-xl border px-2 py-2 ${inp}`}
                >
                  {(['Statutory', 'Eligibility', 'Commercial', 'Payroll', 'Leave'] as const).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Type</label>
                <select
                  value={varForm.valueType}
                  onChange={(e) =>
                    setVarForm({ ...varForm, valueType: e.target.value as MasterVariableValueType })
                  }
                  className={`w-full rounded-xl border px-2 py-2 ${inp}`}
                >
                  <option value="number">Number</option>
                  <option value="boolean">Yes / No Flag</option>
                  <option value="text">Text</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Value</label>
                {varForm.valueType === 'number' ? (
                  <NumberInput
                    value={varForm.numVal}
                    onValueChange={(v) => setVarForm({ ...varForm, numVal: v || 0 })}
                    className={`w-full rounded-xl border px-2.5 py-2 font-mono ${inp}`}
                  />
                ) : varForm.valueType === 'boolean' ? (
                  <select
                    value={varForm.boolVal ? 'true' : 'false'}
                    onChange={(e) => setVarForm({ ...varForm, boolVal: e.target.value === 'true' })}
                    className={`w-full rounded-xl border px-2.5 py-2 font-bold ${inp}`}
                  >
                    <option value="true">Enabled (True)</option>
                    <option value="false">Disabled (False)</option>
                  </select>
                ) : (
                  <input
                    value={varForm.textVal}
                    onChange={(e) => setVarForm({ ...varForm, textVal: e.target.value })}
                    placeholder="Value..."
                    className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                  />
                )}
              </div>
              <div className="sm:col-span-3">
                <label className={labelCls}>Effective Date</label>
                <DatePicker
                  value={varForm.effectiveDate}
                  onChange={(iso) => setVarForm({ ...varForm, effectiveDate: iso })}
                  dark={dark}
                />
              </div>
              <div className="sm:col-span-7">
                <label className={labelCls}>Policy Note / Reference</label>
                <input
                  value={varForm.notes}
                  onChange={(e) => setVarForm({ ...varForm, notes: e.target.value })}
                  placeholder="Optional gazette circular or internal HR policy note..."
                  className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-2 font-bold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Rule
                </button>
              </div>
            </form>
          )}

          <div className={`rounded-2xl border overflow-x-auto ${bdr}`}>
            <table className="w-full text-left text-xs">
              <thead className={`border-b text-[10px] uppercase ${bdr} ${muted}`}>
                <tr>
                  <th className="p-3">Key &amp; Label</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Value</th>
                  <th className="p-3">Effective From</th>
                  <th className="p-3">Notes</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {draft.customVariables.map((v) => (
                  <tr key={v.id}>
                    <td className="p-3">
                      <div className="font-mono font-bold text-indigo-400">{v.key}</div>
                      <div className={`text-[10px] ${muted}`}>{v.label}</div>
                    </td>
                    <td className="p-3">
                      <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-300">
                        {v.category}
                      </span>
                    </td>
                    <td className="p-3 font-mono font-extrabold text-emerald-400">
                      {typeof v.value === 'boolean' ? (v.value ? 'TRUE' : 'FALSE') : String(v.value)}
                    </td>
                    <td className="p-3 font-mono">{v.effectiveDate}</td>
                    <td className={`p-3 ${muted}`}>{v.notes || '—'}</td>
                    <td className="p-3 text-right">
                      <SuperAdminDeleteButton
                        title={`Delete ${v.key} (Super Admin only)`}
                        onConfirmDelete={() => removeCustomVariable(v.id)}
                      />
                    </td>
                  </tr>
                ))}
                {draft.customVariables.length === 0 && (
                  <tr>
                    <td colSpan={6} className={`p-8 text-center ${muted}`}>
                      No custom variables added yet. Use the form above to add future statutory caps, shift allowances, or eligibility flags.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TABS 5–8: COMPLEX VARIABLES, FORMULAS, OVERRIDES & WHAT-IF SIMULATOR */}
      {(subTab === 'timeseries_slabs' ||
        subTab === 'formulas' ||
        subTab === 'schema_overrides' ||
        subTab === 'simulator') && (
        <MasterRulesComplexTabs
          dark={dark}
          canEdit={canEdit}
          activeTab={subTab}
          currentSavedRules={rules}
          draft={draft}
          setDraft={setDraft}
        />
      )}


      {/* SUB-TAB: 2026 INDIAN LABOUR CODES, OSH&WC DRAFT TOGGLES & UI-EDITABLE LWF */}
      {subTab === 'lwf_nlc2026' && (
        <div className="space-y-4">
          <div className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-extrabold text-xs text-emerald-400">
                  2026 Indian Labour Codes &amp; OSH&amp;WC Rule Toggles (Zero-Code)
                </div>
                <div className={`text-[10px] ${muted}`}>
                  Four Labour Codes (21 Nov 2025) • Central Rules (8–9 May 2026) • MH Code on Wages (5 Nov 2026) • MH OSH&amp;WC Rules Status: <strong className="font-mono">{draft.oshwcFlags.mhOshwcRulesStatus}</strong>
                </div>
              </div>
              <select
                disabled={!canEdit}
                value={draft.oshwcFlags.mhOshwcRulesStatus}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    oshwcFlags: {
                      ...draft.oshwcFlags,
                      mhOshwcRulesStatus: e.target.value as RuleStatusFlag,
                    },
                  })
                }
                className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-bold ${inp}`}
              >
                <option value="DRAFT_TOGGLE">MH OSH&amp;WC: DRAFT_TOGGLE</option>
                <option value="ACTIVE">MH OSH&amp;WC: ACTIVE</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {(
                [
                  ['enforceFiftyPercentWageAddBack', '50% Wage Rule Add-Back (PF/ESI/Gratuity/Bonus/OT/F&F)'],
                  ['enableFteOneYearProRataGratuity', 'FTE Pro-Rata Gratuity after 1 Year'],
                  ['enableForm6AppointmentLetter', 'Form 6 Statutory Appointment Letter (OSH&WC)'],
                  ['enableForm45AnnualHealthCheck40Plus', 'Form 4/5 Annual Health Checkup (Age 40+)'],
                  ['enableWomenNightShiftConsentAndTransport', 'Women Night-Shift Consent + Safety/Transport'],
                  ['enableInterstateMigrantTracking', 'Interstate Migrant & Journey Allowance Tracker'],
                  ['enableContractorUnifiedLicenseTracker', 'Contractor Unified License Expiry Tracker'],
                ] as const
              ).map(([field, lbl]) => (
                <label
                  key={field}
                  className={`rounded-xl border p-2.5 flex items-center gap-2 cursor-pointer ${
                    draft.oshwcFlags[field] ? 'border-emerald-500/40 bg-emerald-500/5' : bdr
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={draft.oshwcFlags[field]}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        oshwcFlags: { ...draft.oshwcFlags, [field]: e.target.checked },
                      })
                    }
                  />
                  <span className="font-semibold text-[11px]">{lbl}</span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <div className={`rounded-xl border p-2.5 ${bdr}`}>
                <label className={labelCls}>F&amp;F Wage Clock (Working Days)</label>
                <NumberInput
                  disabled={!canEdit}
                  min={1}
                  max={15}
                  allowDecimal={false}
                  value={draft.oshwcFlags.fnfWageClockWorkingDays}
                  onValueChange={(v) =>
                    setDraft({
                      ...draft,
                      oshwcFlags: { ...draft.oshwcFlags, fnfWageClockWorkingDays: Math.max(1, v || 2) },
                    })
                  }
                  className={`w-full rounded-lg border px-2 py-1 font-mono ${inp}`}
                />
              </div>
              <div className={`rounded-xl border p-2.5 ${bdr}`}>
                <label className={labelCls}>F&amp;F Gratuity Clock (Days)</label>
                <NumberInput
                  disabled={!canEdit}
                  min={1}
                  max={90}
                  allowDecimal={false}
                  value={draft.oshwcFlags.fnfGratuityClockCalendarDays}
                  onValueChange={(v) =>
                    setDraft({
                      ...draft,
                      oshwcFlags: { ...draft.oshwcFlags, fnfGratuityClockCalendarDays: Math.max(1, v || 30) },
                    })
                  }
                  className={`w-full rounded-lg border px-2 py-1 font-mono ${inp}`}
                />
              </div>
              <div className={`rounded-xl border p-2.5 ${bdr}`}>
                <label className={labelCls}>Standing Orders Threshold</label>
                <NumberInput
                  disabled={!canEdit}
                  min={50}
                  max={1000}
                  allowDecimal={false}
                  value={draft.oshwcFlags.standingOrderWorkerThreshold}
                  onValueChange={(v) =>
                    setDraft({
                      ...draft,
                      oshwcFlags: { ...draft.oshwcFlags, standingOrderWorkerThreshold: Math.max(50, v || 300) },
                    })
                  }
                  className={`w-full rounded-lg border px-2 py-1 font-mono ${inp}`}
                />
              </div>
              <div className={`rounded-xl border p-2.5 ${bdr}`}>
                <label className={labelCls}>Wage Payment Due Day (Sec 17(1))</label>
                <NumberInput
                  disabled={!canEdit}
                  min={1}
                  max={28}
                  allowDecimal={false}
                  value={draft.oshwcFlags.wagePaymentDueDayOfMonth}
                  onValueChange={(v) =>
                    setDraft({
                      ...draft,
                      oshwcFlags: { ...draft.oshwcFlags, wagePaymentDueDayOfMonth: Math.min(28, Math.max(1, v || 7)) },
                    })
                  }
                  className={`w-full rounded-lg border px-2 py-1 font-mono ${inp}`}
                />
              </div>
              <div className={`rounded-xl border p-2.5 ${bdr}`}>
                <label className={labelCls}>Max Consecutive Work Days</label>
                <NumberInput
                  disabled={!canEdit}
                  min={1}
                  max={31}
                  allowDecimal={false}
                  value={draft.oshwcFlags.maxConsecutiveWorkDays}
                  onValueChange={(v) =>
                    setDraft({
                      ...draft,
                      oshwcFlags: { ...draft.oshwcFlags, maxConsecutiveWorkDays: Math.min(31, Math.max(1, v || 10)) },
                    })
                  }
                  className={`w-full rounded-lg border px-2 py-1 font-mono ${inp}`}
                />
              </div>
              <div className={`rounded-xl border p-2.5 ${bdr}`}>
                <label className={labelCls}>ISMW Wage Cap / Journey Allow (₹)</label>
                <div className="flex gap-1.5">
                  <NumberInput
                    disabled={!canEdit}
                    min={0}
                    allowDecimal={false}
                    value={draft.oshwcFlags.ismwWageCeilingInr}
                    onValueChange={(v) =>
                      setDraft({
                        ...draft,
                        oshwcFlags: { ...draft.oshwcFlags, ismwWageCeilingInr: Math.max(0, v || 0) },
                      })
                    }
                    className={`w-1/2 rounded-lg border px-2 py-1 font-mono ${inp}`}
                  />
                  <NumberInput
                    disabled={!canEdit}
                    min={0}
                    allowDecimal={false}
                    value={draft.oshwcFlags.ismwJourneyAllowanceAnnualInr}
                    onValueChange={(v) =>
                      setDraft({
                        ...draft,
                        oshwcFlags: { ...draft.oshwcFlags, ismwJourneyAllowanceAnnualInr: Math.max(0, v || 0) },
                      })
                    }
                    className={`w-1/2 rounded-lg border px-2 py-1 font-mono ${inp}`}
                  />
                </div>
              </div>
              <div className={`rounded-xl border p-2.5 ${bdr}`}>
                <label className={labelCls}>IR Re-Skilling (Days / Deposit SLA)</label>
                <div className="flex gap-1.5">
                  <NumberInput
                    disabled={!canEdit}
                    min={0}
                    allowDecimal={false}
                    value={draft.oshwcFlags.reskillingFundDays}
                    onValueChange={(v) =>
                      setDraft({
                        ...draft,
                        oshwcFlags: { ...draft.oshwcFlags, reskillingFundDays: Math.max(0, v || 15) },
                      })
                    }
                    className={`w-1/2 rounded-lg border px-2 py-1 font-mono ${inp}`}
                  />
                  <NumberInput
                    disabled={!canEdit}
                    min={1}
                    allowDecimal={false}
                    value={draft.oshwcFlags.reskillingFundDepositDays}
                    onValueChange={(v) =>
                      setDraft({
                        ...draft,
                        oshwcFlags: { ...draft.oshwcFlags, reskillingFundDepositDays: Math.max(1, v || 45) },
                      })
                    }
                    className={`w-1/2 rounded-lg border px-2 py-1 font-mono ${inp}`}
                  />
                </div>
              </div>
              <div className={`rounded-xl border p-2.5 ${bdr}`}>
                <label className={labelCls}>Safety Committee (Gen / Haz)</label>
                <div className="flex gap-1.5">
                  <NumberInput
                    disabled={!canEdit}
                    min={10}
                    allowDecimal={false}
                    value={draft.oshwcFlags.safetyCommitteeWorkerThreshold}
                    onValueChange={(v) =>
                      setDraft({
                        ...draft,
                        oshwcFlags: { ...draft.oshwcFlags, safetyCommitteeWorkerThreshold: Math.max(10, v || 150) },
                      })
                    }
                    className={`w-1/2 rounded-lg border px-2 py-1 font-mono ${inp}`}
                  />
                  <NumberInput
                    disabled={!canEdit}
                    min={10}
                    allowDecimal={false}
                    value={draft.oshwcFlags.safetyCommitteeHazardousThreshold}
                    onValueChange={(v) =>
                      setDraft({
                        ...draft,
                        oshwcFlags: { ...draft.oshwcFlags, safetyCommitteeHazardousThreshold: Math.max(10, v || 50) },
                      })
                    }
                    className={`w-1/2 rounded-lg border px-2 py-1 font-mono ${inp}`}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
            <div className="font-extrabold text-xs text-cyan-400">
              UI-Editable LWF Rules by State / City / Zone &amp; Effective Date (Zero Code Edits)
            </div>
            {canEdit && (
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
                <div>
                  <label className={labelCls}>State</label>
                  <select
                    value={lwfForm.state}
                    onChange={(e) => setLwfForm({ ...lwfForm, state: e.target.value as IndianState })}
                    className={`w-full rounded-xl border px-2 py-1.5 ${inp}`}
                  >
                    {STATES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>City / Zone</label>
                  <input
                    value={lwfForm.cityOrZone}
                    onChange={(e) => setLwfForm({ ...lwfForm, cityOrZone: e.target.value })}
                    placeholder="ALL or Mumbai"
                    className={`w-full rounded-xl border px-2 py-1.5 ${inp}`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Effective From</label>
                  <DatePicker
                    value={lwfForm.effectiveFrom}
                    onChange={(iso) => setLwfForm({ ...lwfForm, effectiveFrom: iso })}
                    dark={dark}
                  />
                </div>
                <div>
                  <label className={labelCls}>EE / ER (₹)</label>
                  <div className="flex gap-1">
                    <NumberInput
                      min={0}
                      value={lwfForm.employeeAmountInr}
                      onValueChange={(v) => setLwfForm({ ...lwfForm, employeeAmountInr: Math.max(0, v) })}
                      className={`w-1/2 rounded-xl border px-2 py-1.5 font-mono ${inp}`}
                    />
                    <NumberInput
                      min={0}
                      value={lwfForm.employerAmountInr}
                      onValueChange={(v) => setLwfForm({ ...lwfForm, employerAmountInr: Math.max(0, v) })}
                      className={`w-1/2 rounded-xl border px-2 py-1.5 font-mono ${inp}`}
                    />
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Frequency</label>
                  <select
                    value={lwfForm.frequency}
                    onChange={(e) =>
                      setLwfForm({ ...lwfForm, frequency: e.target.value as LwfJurisdictionRule['frequency'] })
                    }
                    className={`w-full rounded-xl border px-2 py-1.5 ${inp}`}
                  >
                    <option value="Half-Yearly">Half-Yearly (Jun/Dec)</option>
                    <option value="Monthly">Monthly</option>
                    <option value="Annual">Annual (Dec)</option>
                    <option value="Not Applicable">Not Applicable</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nextRule: LwfJurisdictionRule = {
                      id: mintId('lwf'),
                      state: lwfForm.state,
                      cityOrZone: lwfForm.cityOrZone.trim() || 'ALL',
                      effectiveFrom: lwfForm.effectiveFrom || getTodayIso(),
                      status: lwfForm.status,
                      employeeAmountInr: lwfForm.employeeAmountInr,
                      employerAmountInr: lwfForm.employerAmountInr,
                      wageCeilingInr: null,
                      registerMonths:
                        lwfForm.frequency === 'Half-Yearly'
                          ? [6, 12]
                          : lwfForm.frequency === 'Annual'
                          ? [12]
                          : lwfForm.frequency === 'Monthly'
                          ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
                          : [],
                      frequency: lwfForm.frequency,
                      paymentDueRule: lwfForm.paymentDueRule,
                      returnFormDueRule: lwfForm.returnFormDueRule,
                      gazetteRef: lwfForm.gazetteRef || 'UI Master Rule Update',
                    };
                    setDraft((p) => ({
                      ...p,
                      lwfJurisdictionRules: [nextRule, ...p.lwfJurisdictionRules],
                    }));
                    toast('LWF Rule Staged', `${nextRule.state} (${nextRule.cityOrZone}) ₹${nextRule.employeeAmountInr}/₹${nextRule.employerAmountInr} staged — click Save Ruleset.`);
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add LWF
                </button>
              </div>
            )}

            <div className="space-y-1.5">
              {draft.lwfJurisdictionRules.map((lr) => (
                <div
                  key={lr.id}
                  className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${bdr}`}
                >
                  <div className="min-w-0">
                    <div className="font-bold flex flex-wrap items-center gap-1.5">
                      <span>{lr.state}</span>
                      <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                        {lr.cityOrZone}
                      </span>
                      <span className="font-mono text-emerald-400">
                        EE ₹{lr.employeeAmountInr} / ER ₹{lr.employerAmountInr}
                      </span>
                      <span className={`font-mono text-[10px] ${muted}`}>
                        w.e.f {lr.effectiveFrom} • {lr.frequency}
                      </span>
                    </div>
                    <div className={`text-[10px] ${muted}`}>
                      {lr.paymentDueRule} • {lr.returnFormDueRule} • {lr.gazetteRef}
                    </div>
                  </div>
                  <SuperAdminDeleteButton
                    title={`Delete LWF rule for ${lr.state}`}
                    onConfirmDelete={() =>
                      setDraft((p) => ({
                        ...p,
                        lwfJurisdictionRules: p.lwfJurisdictionRules.filter((x) => x.id !== lr.id),
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'health' && <SystemHealthInspectorPanel dark={dark} />}

      {/* SUB-TAB 9: VERSION HISTORY */}
      {subTab === 'history' && (
        <div className="space-y-2">
          {draft.changeHistory.length === 0 ? (
            <div className={`rounded-xl border border-dashed p-8 text-center ${bdr} ${muted}`}>
              No changes logged yet — currently running v{draft.version} ({draft.gazetteOrPolicyRef}).
            </div>
          ) : (
            draft.changeHistory.map((h) => (
              <div key={h.id} className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                <div>
                  <span className="rounded bg-violet-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-violet-300 mr-2">
                    v{h.version}
                  </span>
                  <strong className="text-xs">{h.summary}</strong>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-[10px] font-mono ${muted}`}>
                    {h.updatedAt} • {h.updatedBy}
                  </span>
                  {canEdit && h.snapshotJson && (
                    <button
                      type="button"
                      onClick={() => {
                        const restored = rollbackToVersion(h.version, `${activeUser.fullName} (${activeUser.role})`);
                        if (restored) {
                          setDraft(restored);
                          logAudit(activeUser.fullName, `Rolled back Master Rules to v${h.version} (now v${restored.version})`);
                          toast('Ruleset Rolled Back', `Restored snapshot from v${h.version} as v${restored.version}.`);
                        }
                      }}
                      className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-300 cursor-pointer"
                    >
                      Rollback
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
