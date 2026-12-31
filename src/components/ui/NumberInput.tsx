import React, { useEffect, useRef, useState } from 'react';

export interface NumberInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'min' | 'max'
  > {
  value: number;
  onValueChange: (val: number) => void;
  min?: number;
  max?: number;
  emptyValue?: number;
  allowDecimal?: boolean;
}

const clamp = (n: number, min?: number, max?: number): number => {
  let out = n;
  if (min !== undefined && out < min) out = min;
  if (max !== undefined && out > max) out = max;
  return out;
};

/**
 * Controlled numeric input that eliminates the sticky `0` / `010` bug:
 *  - Lets users delete `0` cleanly down to empty `""`
 *  - Strips leading zeros automatically when typing digits (e.g., `0` -> `10`)
 *  - Emits clamped numbers safely while preserving decimals when allowed
 */
export const NumberInput: React.FC<NumberInputProps> = ({
  value,
  onValueChange,
  min,
  max,
  emptyValue = 0,
  allowDecimal = true,
  step: _step,
  onFocus,
  onBlur,
  ...rest
}) => {
  const focusedRef = useRef(false);
  const [draft, setDraft] = useState<string>(() =>
    Number.isFinite(value) ? String(value) : ''
  );

  // Sync external updates (presets, switching associates/tabs) only when not actively typing
  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(Number.isFinite(value) ? String(value) : '');
    }
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    let raw = e.target.value;

    if (raw === '') {
      setDraft('');
      onValueChange(emptyValue);
      return;
    }

    const allowNeg = min !== undefined && min < 0;
    raw = raw.replace(
      allowDecimal
        ? allowNeg
          ? /[^0-9.-]/g
          : /[^0-9.]/g
        : allowNeg
        ? /[^0-9-]/g
        : /[^0-9]/g,
      ''
    );

    // Strip leading zeros on integer prefix: "010" -> "10", "-010" -> "-10"
    raw = raw.replace(/^0+(?=\d)/, '').replace(/^-0+(?=\d)/, '-');

    // Keep at most one decimal dot
    if (allowDecimal) {
      const firstDot = raw.indexOf('.');
      if (firstDot !== -1) {
        raw = raw.slice(0, firstDot + 1) + raw.slice(firstDot + 1).replace(/\./g, '');
      }
    }

    // Keep at most one leading minus
    if (allowNeg) {
      const isNeg = raw.startsWith('-');
      raw = (isNeg ? '-' : '') + raw.replace(/-/g, '');
    }

    setDraft(raw);

    if (raw === '-' || raw === '.' || raw === '-.') {
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      onValueChange(max !== undefined && parsed > max ? max : parsed);
    }
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      value={draft}
      onFocus={(e) => {
        focusedRef.current = true;
        onFocus?.(e);
      }}
      onBlur={(e) => {
        focusedRef.current = false;
        const parsed = Number(draft);
        const safe =
          draft.trim() === '' || !Number.isFinite(parsed)
            ? clamp(emptyValue, min, max)
            : clamp(parsed, min, max);
        setDraft(String(safe));
        if (safe !== value) {
          onValueChange(safe);
        }
        onBlur?.(e);
      }}
      onChange={handleChange}
    />
  );
};
