import React, { useMemo } from 'react';
import { HelpCircle, ShieldCheck } from 'lucide-react';
import type { PayrollRow } from '../../types/hrms.types';
import { explainPayslipDelta } from '../../engine/payslipExplainer.engine';
import { getThemeClasses } from '../../store/WorkspaceContext';

export interface PayslipExplainerCardProps {
  dark: boolean;
  current: PayrollRow;
  previous?: PayrollRow | null;
}

/**
 * Plain-language payslip explainer rendered in ESS to deflect payday tickets
 * and surface Code on Wages Sec. 18(3) 50% max-deduction protection transparently.
 */
export const PayslipExplainerCard: React.FC<PayslipExplainerCardProps> = ({
  dark,
  current,
  previous,
}) => {
  const { bdr, muted } = getThemeClasses(dark);
  const result = useMemo(() => explainPayslipDelta(current, previous), [current, previous]);

  return (
    <div className={`rounded-xl border p-3.5 space-y-2 text-xs ${bdr}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-extrabold text-indigo-400 flex items-center gap-1.5">
          <HelpCircle className="w-3.5 h-3.5" />
          <span>Plain-Language Payslip Breakdown</span>
        </div>
        {current.sec18DeductionCapApplied && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
            <ShieldCheck className="w-3 h-3" /> 50% Deduction Cap Protected (Sec. 18(3))
          </span>
        )}
      </div>
      <div className="font-semibold">{result.headline}</div>
      {result.reasons.length > 0 ? (
        <ul className={`list-disc pl-4 space-y-1 text-[11px] ${muted}`}>
          {result.reasons.map((r, idx) => (
            <li key={`${r.category}-${idx}`}>
              <strong className={dark ? 'text-slate-200' : 'text-slate-800'}>{r.category}:</strong>{' '}
              {r.summary}
            </li>
          ))}
        </ul>
      ) : (
        <div className={`text-[11px] ${muted}`}>
          Standard monthly calculation with zero ad-hoc variances or statutory overrides.
        </div>
      )}
    </div>
  );
};
