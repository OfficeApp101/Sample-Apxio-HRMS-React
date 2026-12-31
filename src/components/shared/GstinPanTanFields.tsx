import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { IndianState } from '../../types/hrms.types';
import { GST_CODE_TO_STATE, STATES, STATE_GST_CODES } from '../../config/statutory.config';
import { validateGstin, validatePan, validateTan } from '../../engine/validators.engine';
import { getThemeClasses } from '../../store/WorkspaceContext';

export interface GstinPanTanValue {
  gstin: string;
  pan: string;
  tanNumber?: string;
  state: IndianState;
  stateCode: string;
}

export interface GstinPanTanFieldsProps {
  dark: boolean;
  value: GstinPanTanValue;
  onChange: (patch: Partial<GstinPanTanValue>) => void;
  variant?: 'hq' | 'branch';
}

const isPlaceholder = (val?: string): boolean => !val || val.trim().startsWith('[');

export const applyGstinAutoFillPatch = (
  prev: GstinPanTanValue,
  rawInput: string
): Partial<GstinPanTanValue> => {
  const cleaned = rawInput.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 15);
  let nextState = prev.state;
  let nextStateCode = prev.stateCode;
  let nextPan = prev.pan;

  if (cleaned.length >= 2) {
    const prefix = cleaned.slice(0, 2);
    const derivedSt = GST_CODE_TO_STATE[prefix];
    if (derivedSt) {
      nextState = derivedSt;
      nextStateCode = prefix;
    }
  }
  if (cleaned.length >= 12) {
    const maybePan = cleaned.slice(2, 12);
    const prevDerivedPan = prev.gstin.length >= 12 ? prev.gstin.slice(2, 12).toUpperCase() : '';
    if (
      validatePan(maybePan, 'any').valid &&
      (!prev.pan.trim() || isPlaceholder(prev.pan) || prev.pan.trim().toUpperCase() === prevDerivedPan)
    ) {
      nextPan = maybePan;
    }
  }
  return {
    gstin: cleaned,
    pan: nextPan,
    state: nextState,
    stateCode: nextStateCode,
  };
};

export const GstinPanTanFields: React.FC<GstinPanTanFieldsProps> = ({
  dark,
  value,
  onChange,
  variant = 'hq',
}) => {
  const { muted, inp } = getThemeClasses(dark);
  const isHq = variant === 'hq';
  const lblSize = isHq ? 'text-[11px]' : 'text-[10px]';
  const padCls = isHq ? 'px-3 py-2' : 'px-3 py-1.5';

  const gstinTrim = value.gstin.trim().toUpperCase();
  const panTrim = value.pan.trim().toUpperCase();
  const tanTrim = (value.tanNumber ?? '').trim().toUpperCase();

  const gstinCheck = validateGstin(gstinTrim, value.state, isPlaceholder(panTrim) ? '' : panTrim);
  const panCheck = validatePan(panTrim, 'corporate');
  const tanCheck = validateTan(tanTrim);

  const stateMismatch =
    !isPlaceholder(gstinTrim) &&
    gstinTrim.length >= 2 &&
    Boolean(GST_CODE_TO_STATE[gstinTrim.slice(0, 2)]) &&
    STATE_GST_CODES[value.state] !== gstinTrim.slice(0, 2);

  const panMismatch =
    gstinCheck.valid &&
    !isPlaceholder(panTrim) &&
    panTrim.length === 10 &&
    Boolean(gstinCheck.derivedPan) &&
    panTrim !== gstinCheck.derivedPan;

  return (
    <>
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className={`${lblSize} font-bold`}>
            {isHq ? 'Company GSTIN' : 'Branch GSTIN'}
          </label>
          <span className={`font-mono text-[10px] font-bold ${gstinCheck.valid ? 'text-emerald-400' : muted}`}>
            {isPlaceholder(gstinTrim) ? 'Pending' : `${gstinTrim.length}/15`}
          </span>
        </div>
        <input
          maxLength={15}
          placeholder={isHq ? '27AABCA9921K1Z5' : '29AABCA9921K1Z1'}
          value={value.gstin}
          onChange={(e) => onChange(applyGstinAutoFillPatch(value, e.target.value))}
          className={`w-full rounded-xl border ${padCls} font-mono ${inp} ${
            !isPlaceholder(gstinTrim) && !gstinCheck.valid ? 'border-rose-500/70' : ''
          }`}
        />
        {!isPlaceholder(gstinTrim) && !gstinCheck.valid && (
          <div className="mt-1 text-[10px] font-semibold text-rose-400">{gstinCheck.error}</div>
        )}
        {gstinCheck.valid && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="inline-flex items-center gap-1 font-bold text-emerald-400">
              <CheckCircle2 className="w-3 h-3" />
              State {gstinCheck.stateCode} ({gstinCheck.derivedState}) • PAN {gstinCheck.derivedPan}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono font-bold ${
                gstinCheck.checksumValid
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-amber-500/15 text-amber-400'
              }`}
            >
              {gstinCheck.checksumValid ? 'CBIC Checksum OK' : `Exp 15th: ${gstinCheck.expectedChecksum}`}
            </span>
          </div>
        )}
        {(stateMismatch || panMismatch) && (
          <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[10px] font-semibold text-amber-400">
            <span>
              {stateMismatch ? 'State differs from GSTIN prefix.' : 'PAN differs from GSTIN.'}
            </span>
            <button
              type="button"
              onClick={() =>
                onChange({
                  state: gstinCheck.derivedState ?? GST_CODE_TO_STATE[gstinTrim.slice(0, 2)] ?? value.state,
                  stateCode: gstinCheck.stateCode ?? gstinTrim.slice(0, 2),
                  pan: gstinCheck.derivedPan ?? value.pan,
                })
              }
              className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300 hover:bg-amber-500/30 cursor-pointer"
            >
              Sync State &amp; PAN
            </button>
          </div>
        )}
      </div>

      <div>
        <label className={`block ${lblSize} font-bold mb-1`}>
          {isHq ? 'Billing State' : 'State'} ({STATE_GST_CODES[value.state]})
        </label>
        <select
          value={value.state}
          onChange={(e) => {
            const st = e.target.value as IndianState;
            onChange({ state: st, stateCode: STATE_GST_CODES[st] ?? '27' });
          }}
          className={`w-full rounded-xl border ${padCls} ${inp} ${stateMismatch ? 'border-amber-500/70' : ''}`}
        >
          {STATES.map((st) => (
            <option key={st} value={st}>
              {STATE_GST_CODES[st]} — {st}
            </option>
          ))}
        </select>
        {stateMismatch && (
          <div className="mt-1 text-[10px] font-semibold text-amber-400">
            Selected State ({STATE_GST_CODES[value.state]}) differs from GSTIN code {gstinTrim.slice(0, 2)}.
          </div>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <label className={`${lblSize} font-bold`}>
            {isHq ? 'Company PAN' : 'Branch PAN'}
          </label>
          <span
            className={`font-mono text-[10px] font-bold ${
              !isPlaceholder(panTrim) && panCheck.valid ? 'text-emerald-400' : muted
            }`}
          >
            {isPlaceholder(panTrim) ? 'Pending' : `${panTrim.length}/10`}
          </span>
        </div>
        <input
          maxLength={10}
          placeholder="AABCA9921K"
          value={value.pan}
          onChange={(e) =>
            onChange({
              pan: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10),
            })
          }
          className={`w-full rounded-xl border ${padCls} font-mono ${inp} ${
            !isPlaceholder(panTrim) && (!panCheck.valid || panMismatch) ? 'border-rose-500/70' : ''
          }`}
        />
        {!isPlaceholder(panTrim) && !panCheck.valid && (
          <div className="mt-1 text-[10px] font-semibold text-rose-400">{panCheck.error}</div>
        )}
        {!isPlaceholder(panTrim) && panCheck.valid && panCheck.warning && (
          <div className="mt-1 text-[10px] font-semibold text-amber-400">{panCheck.warning}</div>
        )}
        {!isPlaceholder(panTrim) && panCheck.valid && !panCheck.warning && !panMismatch && (
          <div className="mt-1 text-[10px] font-semibold text-emerald-400 inline-flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" /> Valid Corporate PAN
          </div>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <label className={`${lblSize} font-bold`}>
            {isHq ? 'Employer TAN' : 'Branch TAN'}
          </label>
          <span
            className={`font-mono text-[10px] font-bold ${
              !isPlaceholder(tanTrim) && tanCheck.valid ? 'text-emerald-400' : muted
            }`}
          >
            {isPlaceholder(tanTrim) ? (isHq ? 'Pending' : 'Optional') : `${tanTrim.length}/10`}
          </span>
        </div>
        <input
          maxLength={10}
          placeholder={isHq ? 'MUMA12345B' : 'BLRA12345B'}
          value={value.tanNumber ?? ''}
          onChange={(e) =>
            onChange({
              tanNumber: e.target.value.startsWith('[')
                ? e.target.value
                : e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10),
            })
          }
          className={`w-full rounded-xl border ${padCls} font-mono ${inp} ${
            !isPlaceholder(tanTrim) && !tanCheck.valid ? 'border-rose-500/70' : ''
          }`}
        />
        {!isPlaceholder(tanTrim) && !tanCheck.valid && (
          <div className="mt-1 text-[10px] font-semibold text-rose-400">{tanCheck.error}</div>
        )}
      </div>
    </>
  );
};
