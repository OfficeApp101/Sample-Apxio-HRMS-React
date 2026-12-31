import React, { useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import type { ReimbursementClaim } from '../../types/hrms.types';
import { POLICY_CAPS } from '../../config/statutory.config';
import { inr } from '../../engine/formatters';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';

const CATEGORIES = Object.keys(POLICY_CAPS) as ReimbursementClaim['category'][];

export const ClientCapsModal: React.FC<{ dark: boolean; onClose: () => void }> = ({
  dark,
  onClose,
}) => {
  const { clients, setClients, toast } = useWorkspace();
  const { bdr, muted, inp } = getThemeClasses(dark);

  const [clientId, setClientId] = useState<string>(clients[0]?.id ?? '');
  const selectedClient = clients.find((c) => c.id === clientId) ?? clients[0];

  const buildCapsForClient = (cli: typeof selectedClient | undefined): Record<ReimbursementClaim['category'], number> => {
    const existing = cli?.customPolicyCaps ?? {};
    return CATEGORIES.reduce((acc, cat) => {
      acc[cat] = existing[cat] ?? POLICY_CAPS[cat];
      return acc;
    }, {} as Record<ReimbursementClaim['category'], number>);
  };

  const [draftCaps, setDraftCaps] = useState<Record<ReimbursementClaim['category'], number>>(() =>
    buildCapsForClient(selectedClient)
  );

  const baselineCaps = useMemo(() => buildCapsForClient(selectedClient), [selectedClient]);
  const isDirty = CATEGORIES.some((cat) => draftCaps[cat] !== baselineCaps[cat]);

  const switchClient = (nextId: string): void => {
    setClientId(nextId);
    const cli = clients.find((c) => c.id === nextId);
    setDraftCaps(buildCapsForClient(cli));
  };

  const handleSave = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!selectedClient) return;
    setClients((prev) =>
      prev.map((c) => (c.id === selectedClient.id ? { ...c, customPolicyCaps: { ...draftCaps } } : c))
    );
    toast(
      'Client Policy Caps Saved',
      `Updated reimbursement limits for ${selectedClient.name}.`
    );
    onClose();
  };

  return (
    <Modal
      title="Client Expense Policy Caps"
      subtitle="Overrides default global limits per client account"
      onClose={onClose}
      dark={dark}
      maxW="max-w-md"
      isDirty={isDirty}
    >
      {clients.length === 0 ? (
        <div className={`py-6 text-center text-xs ${muted}`}>
          Onboard a client in Client 360° first to customize expense caps.
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-3.5">
          <div>
            <label className="block text-[11px] font-bold mb-1">Client Account</label>
            <select
              value={selectedClient?.id ?? ''}
              onChange={(e) => switchClient(e.target.value)}
              className={`w-full rounded-xl border px-3 py-2 text-xs font-bold ${inp}`}
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            {CATEGORIES.map((cat) => (
              <div
                key={cat}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${bdr}`}
              >
                <div>
                  <div className="font-bold">{cat}</div>
                  <div className={`text-[10px] ${muted}`}>Default: {inr(POLICY_CAPS[cat])}</div>
                </div>
                <NumberInput
                  min={0}
                  step={500}
                  value={draftCaps[cat]}
                  onValueChange={(num) =>
                    setDraftCaps((p) => ({ ...p, [cat]: Math.max(0, num || 0) }))
                  }
                  className={`w-28 rounded-lg border px-2.5 py-1.5 font-mono font-bold text-right ${inp}`}
                />
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
            <button
              type="button"
              onClick={onClose}
              className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> Save Caps
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};
