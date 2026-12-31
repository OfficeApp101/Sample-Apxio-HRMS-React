import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { canDeleteRecord } from '../../config/rbac.config';
import { useWorkspace } from '../../store/WorkspaceContext';

export interface SuperAdminDeleteButtonProps {
  onConfirmDelete: () => void;
  title?: string;
  label?: string;
  confirmLabel?: string;
  variant?: 'icon' | 'button';
  /** Set true if parent opens its own confirmation modal */
  skipInlineConfirm?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Single centralized Delete control across the entire HRMS.
 * Renders `null` for any role other than Super Admin.
 */
export const SuperAdminDeleteButton: React.FC<SuperAdminDeleteButtonProps> = ({
  onConfirmDelete,
  title = 'Delete entry (Super Admin only)',
  label = 'Delete',
  confirmLabel = 'Confirm?',
  variant = 'icon',
  skipInlineConfirm = false,
  disabled = false,
  className = '',
}) => {
  const { activeUser } = useWorkspace();
  const [armed, setArmed] = useState(false);

  if (!canDeleteRecord(activeUser)) return null;

  if (armed && !skipInlineConfirm) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setArmed(false);
          onConfirmDelete();
        }}
        onBlur={() => setArmed(false)}
        className={`inline-flex items-center rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-2 py-1 text-[10px] font-bold text-white cursor-pointer align-middle ${className}`}
      >
        {confirmLabel}
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      aria-label={title}
      onClick={() => {
        if (skipInlineConfirm) {
          onConfirmDelete();
        } else {
          setArmed(true);
        }
      }}
      className={
        variant === 'button'
          ? `inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-3 py-1.5 text-xs font-bold text-white cursor-pointer ${className}`
          : `inline-flex items-center rounded-lg bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-40 p-1.5 text-rose-400 cursor-pointer align-middle ${className}`
      }
    >
      <Trash2 className="w-3.5 h-3.5" />
      {variant === 'button' && <span>{label}</span>}
    </button>
  );
};
