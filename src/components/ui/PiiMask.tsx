import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { maskBankAccount, maskMobile, maskPan, maskUan } from '../../engine/validators.engine';

interface PiiValueProps {
  value?: string;
  fallbackLast4?: string;
  kind: 'pan' | 'uan' | 'bank' | 'mobile';
  className?: string;
  /** Optional callback fired only when user explicitly clicks Reveal (e.g. DPDP audit log) */
  onReveal?: () => void;
}

/**
 * Default-masked PII display with accessible Eye-Reveal toggle for DPDP Act 2023 compliance.
 */
export const PiiValue: React.FC<PiiValueProps> = ({
  value,
  fallbackLast4,
  kind,
  className = '',
  onReveal,
}) => {
  const [revealed, setRevealed] = useState(false);

  const raw = (value ?? '').trim();
  const masked =
    kind === 'pan'
      ? maskPan(raw)
      : kind === 'uan'
      ? maskUan(raw)
      : kind === 'mobile'
      ? maskMobile(raw)
      : maskBankAccount(raw, fallbackLast4);

  const displayRaw =
    kind === 'mobile' && raw.replace(/\D/g, '').length >= 10
      ? `+91 ${raw.replace(/\D/g, '').slice(-10)}`
      : raw || masked;

  const canReveal = Boolean(raw && raw !== '—');
  const labelKind =
    kind === 'pan'
      ? 'PAN'
      : kind === 'uan'
      ? 'UAN'
      : kind === 'mobile'
      ? 'mobile number'
      : 'bank account number';

  return (
    <span className={`inline-flex items-center gap-1 font-mono ${className}`}>
      <span>{revealed && canReveal ? displayRaw : masked}</span>
      {canReveal && (
        <button
          type="button"
          aria-label={revealed ? `Hide ${labelKind}` : `Reveal ${labelKind}`}
          title={revealed ? `Hide ${labelKind}` : `Reveal ${labelKind}`}
          onClick={(e) => {
            e.stopPropagation();
            const next = !revealed;
            setRevealed(next);
            if (next && onReveal) onReveal();
          }}
          className="rounded p-0.5 text-slate-400 hover:text-indigo-400 hover:bg-indigo-500/10 cursor-pointer"
        >
          {revealed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
        </button>
      )}
    </span>
  );
};
