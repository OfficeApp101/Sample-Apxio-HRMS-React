import React, { useState } from 'react';
import { FileCheck2, Plus } from 'lucide-react';
import type { ComplianceFormTemplate, IndianState } from '../../types/hrms.types';
import { STATES, getTodayIso } from '../../config/statutory.config';
import {
  readComplianceFormTemplates,
  upsertComplianceFormTemplate,
} from '../../services/complianceFormTemplates.store';
import { getThemeClasses } from '../../store/WorkspaceContext';

export interface ComplianceFormTemplatesCardProps {
  dark: boolean;
  onToast?: (title: string, desc: string) => void;
}

/**
 * Interactive registry of law-prescribed 2026-2027 Indian statutory forms
 * (Code on Wages Form I/IV/IX, OSH Form XVII/XVIII/XX, Social Security Form III,
 * ITA 2025 Form 138) with zero-code state gazette override provisioning.
 */
export const ComplianceFormTemplatesCard: React.FC<ComplianceFormTemplatesCardProps> = ({
  dark,
  onToast,
}) => {
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const [templates, setTemplates] = useState<ComplianceFormTemplate[]>(() =>
    readComplianceFormTemplates()
  );
  const [overrideTarget, setOverrideTarget] = useState<ComplianceFormTemplate | null>(null);
  const [overrideState, setOverrideState] = useState<IndianState>('Maharashtra');
  const [overrideFrom, setOverrideFrom] = useState<string>(getTodayIso());

  const createStateOverride = (): void => {
    if (!overrideTarget) return;
    const nextTpl: ComplianceFormTemplate = {
      ...overrideTarget,
      id: `tpl-${overrideTarget.formCode.toLowerCase()}-${overrideState.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`,
      jurisdictionState: overrideState,
      effectiveFrom: overrideFrom || getTodayIso(),
      version: overrideTarget.version + 1,
      title: `${overrideTarget.title} (${overrideState} Gazette Override)`,
    };
    const updated = upsertComplianceFormTemplate(nextTpl);
    setTemplates(updated);
    setOverrideTarget(null);
    onToast?.(
      'State Form Override Saved',
      `${overrideTarget.formCode} now uses ${overrideState} v${nextTpl.version} effective ${nextTpl.effectiveFrom}.`
    );
  };

  return (
    <div className={`rounded-2xl border p-4 space-y-3 text-xs ${card}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-extrabold text-indigo-400 flex items-center gap-1.5">
          <FileCheck2 className="w-4 h-4" />
          <span>Law-Prescribed Statutory Form Templates ({templates.length})</span>
        </div>
        <span className={`text-[10px] ${muted}`}>
          Effective-dated Central Rules 2026 &amp; ITA 2025 formats • Zero-code State override support
        </span>
      </div>

      {overrideTarget && (
        <div className={`rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-3 flex flex-wrap items-center gap-2`}>
          <span className="font-bold text-indigo-300">
            Clone {overrideTarget.formCode} for State Override:
          </span>
          <select
            value={overrideState}
            onChange={(e) => setOverrideState(e.target.value as IndianState)}
            className={`rounded-lg border px-2.5 py-1 text-xs ${inp}`}
          >
            {STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={overrideFrom}
            onChange={(e) => setOverrideFrom(e.target.value)}
            className={`rounded-lg border px-2.5 py-1 font-mono text-xs ${inp}`}
          />
          <button
            type="button"
            onClick={createStateOverride}
            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1 font-bold text-white cursor-pointer"
          >
            Save Override
          </button>
          <button
            type="button"
            onClick={() => setOverrideTarget(null)}
            className={`rounded-lg border px-2.5 py-1 font-bold cursor-pointer ${bdr}`}
          >
            Cancel
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {templates.map((tpl) => (
          <div key={tpl.id} className={`rounded-xl border p-3 space-y-1.5 ${bdr}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold truncate">{tpl.title}</div>
                <div className={`text-[10px] ${muted}`}>
                  {tpl.governingAct} • Retain {tpl.retentionYears} yrs
                </div>
              </div>
              <span className="shrink-0 rounded-md bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
                {tpl.jurisdictionState} v{tpl.version}
              </span>
            </div>
            <div className={`text-[10px] ${muted}`}>
              <strong>Due / SLA:</strong> {tpl.filingDueRule} • <strong>Columns:</strong> {tpl.columns.length}
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className={`font-mono text-[10px] ${muted}`}>Effective: {tpl.effectiveFrom}</span>
              <button
                type="button"
                onClick={() => setOverrideTarget(tpl)}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 px-2 py-0.5 text-[10px] font-bold text-indigo-300 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add State Override
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
