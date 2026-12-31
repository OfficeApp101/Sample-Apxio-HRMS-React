import React, { useState } from 'react';
import type { Associate, DnrBlacklistEntry } from '../../types/hrms.types';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';

export interface AssociateDnrFlagModalProps {
  dark: boolean;
  associate: Associate;
  initialReason?: string;
  onClose: () => void;
  onConfirm: (associateId: string, reason: string) => void;
}

export const AssociateDnrFlagModal: React.FC<AssociateDnrFlagModalProps> = ({
  dark,
  associate,
  initialReason = 'Absconding / Integrity — Do Not Rehire',
  onClose,
  onConfirm,
}) => {
  const { bdr, inp } = getThemeClasses(dark);
  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  const [reason, setReason] = useState(initialReason);
  const isDirty = reason.trim() !== initialReason.trim();

  return (
    <Modal
      title={`Flag Do-Not-Rehire (DNR) — ${associate.fullName}`}
      subtitle="Adds PAN & Mobile Number to the agency-wide DNR watchlist to prevent accidental rehiring"
      onClose={onClose}
      dark={dark}
      maxW="max-w-md"
      isDirty={isDirty}
    >
      <div className="space-y-3">
        <div>
          <label className={fieldLabelCls}>DNR Reason (Audit Record) *</label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={`w-full rounded-xl border px-3 py-2 ${inp} ${
              reason.trim().length === 0 ? 'border-rose-500/70' : ''
            }`}
          />
          {reason.trim().length === 0 && (
            <div className="mt-1 text-[10px] font-semibold text-rose-400">
              A clear audit reason is required before flagging DNR.
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!reason.trim()}
            onClick={() => onConfirm(associate.id, reason.trim())}
            className="rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-4 py-2 font-bold text-white cursor-pointer"
          >
            Confirm DNR Flag
          </button>
        </div>
      </div>
    </Modal>
  );
};

export interface AssociateDnrWatchlistModalProps {
  dark: boolean;
  dnrList: DnrBlacklistEntry[];
  onClose: () => void;
  onRemove: (dnrId: string) => void;
}

export const AssociateDnrWatchlistModal: React.FC<AssociateDnrWatchlistModalProps> = ({
  dark,
  dnrList,
  onClose,
  onRemove,
}) => {
  const { bdr, muted } = getThemeClasses(dark);

  return (
    <Modal
      title={`Do-Not-Rehire (DNR) Watchlist (${dnrList.length})`}
      subtitle="Automatic PAN & Mobile Number screening during ATS Sourcing & Associate Onboarding"
      onClose={onClose}
      dark={dark}
      maxW="max-w-xl"
    >
      {dnrList.length === 0 ? (
        <div className={`py-8 text-center text-xs ${muted}`}>
          No associates are currently flagged on the Do-Not-Rehire watchlist.
        </div>
      ) : (
        <div className="space-y-2">
          {dnrList.map((d) => (
            <div
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2.5 text-xs"
            >
              <div>
                <div className="font-bold text-rose-300">
                  {d.fullName} {d.empCode ? `(${d.empCode})` : ''}
                </div>
                <div className={`font-mono text-[10px] ${muted}`}>
                  PAN: {d.panNumber || '—'} • Mobile: {d.mobileNumber || '—'} • Flagged {d.flaggedOn}
                </div>
                <div className="text-[11px] text-rose-200 mt-0.5">{d.reason}</div>
              </div>
              <button
                type="button"
                onClick={() => onRemove(d.id)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
};
