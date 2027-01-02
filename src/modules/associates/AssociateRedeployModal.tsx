import React, { useMemo, useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import type { Associate, ClientAccount, IndianState } from '../../types/hrms.types';
import { getCurrentCycle, getCycleMeta, getTodayIso } from '../../config/statutory.config';
import { inr } from '../../engine/formatters';
import { computeMidMonthTransferProRation } from '../../engine/midMonthTransfer.engine';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';
export interface AssociateRedeployPayload {
  associateId: string;
  toClientId: string;
  toLocation: string;
  toState: IndianState;
  toPoNumber: string;
  effectiveDate: string;
  revisedBillRate: number;
  notes: string;
}
export interface AssociateRedeployModalProps {
  dark: boolean;
  associate: Associate;
  clients: ClientAccount[];
  onClose: () => void;
  onConfirm: (payload: AssociateRedeployPayload) => void;
}
export const AssociateRedeployModal: React.FC<AssociateRedeployModalProps> = ({
  dark,
  associate,
  clients,
  onClose,
  onConfirm,
}) => {
  const { bdr, inp } = getThemeClasses(dark);
  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  const defaultClient = clients.find((c) => c.id !== associate.clientId) ?? clients[0];
  const defaultLoc = defaultClient?.workLocations[0];
  const initialForm = useMemo(
    () => ({
      toClientId: defaultClient?.id ?? '',
      toLocation: defaultLoc?.label ?? 'Main Site',
      toState: (defaultLoc?.state ?? defaultClient?.state ?? associate.state) as IndianState,
      toPoNumber: defaultLoc?.pos[0]?.poNumber ?? '',
      effectiveDate: getTodayIso(),
      revisedBillRate: associate.monthlyBillRate,
      notes: '',
    }),
    [defaultClient, defaultLoc, associate.state, associate.monthlyBillRate]
  );
  const [form, setForm] = useState(initialForm);
  const isDirty =
    form.toClientId !== initialForm.toClientId ||
    form.toLocation !== initialForm.toLocation ||
    form.toPoNumber !== initialForm.toPoNumber ||
    form.effectiveDate !== initialForm.effectiveDate ||
    form.revisedBillRate !== initialForm.revisedBillRate ||
    form.notes.trim().length > 0;
  useUnsavedChangesGuard(isDirty);
  const destCli = clients.find((c) => c.id === form.toClientId) ?? clients[0];
  const destLocs = destCli?.workLocations ?? [];
  const activeLoc = destLocs.find((l) => l.label === form.toLocation) ?? destLocs[0];
  const destPos = activeLoc?.pos ?? [];
  return (
    <Modal
      title={`Redeploy Associate (Zero F&F) — ${associate.fullName}`}
      subtitle={`Moves from ${associate.clientName} while preserving Associate ID ${associate.empCode}, UAN, Continuity DOJ & Leave Balance`}
      onClose={onClose}
      dark={dark}
      maxW="max-w-lg"
      isDirty={isDirty}
    >
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className={fieldLabelCls}>Destination Client *</label>
            <select
              value={form.toClientId}
              onChange={(e) => {
                const c = clients.find((x) => x.id === e.target.value) ?? clients[0];
                const l0 = c.workLocations[0];
                setForm({
                  ...form,
                  toClientId: c.id,
                  toLocation: l0?.label ?? 'Main Site',
                  toState: l0?.state ?? c.state,
                  toPoNumber: l0?.pos[0]?.poNumber ?? '',
                });
              }}
              className={`w-full rounded-xl border px-3 py-2 ${inp}`}
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.state})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={fieldLabelCls}>Destination Work Location</label>
            <select
              value={form.toLocation}
              onChange={(e) => {
                const l = destLocs.find((x) => x.label === e.target.value) ?? destLocs[0];
                setForm({
                  ...form,
                  toLocation: l?.label ?? 'Main Site',
                  toState: l?.state ?? destCli.state,
                  toPoNumber: l?.pos[0]?.poNumber ?? '',
                });
              }}
              className={`w-full rounded-xl border px-3 py-2 ${inp}`}
            >
              {destLocs.map((l) => (
                <option key={l.id} value={l.label}>
                  {l.label} ({l.state})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={fieldLabelCls}>Destination PO / SOW</label>
            <select
              value={form.toPoNumber}
              onChange={(e) => setForm({ ...form, toPoNumber: e.target.value })}
              className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
            >
              {destPos.length === 0 ? (
                <option value="">No PO Mapped</option>
              ) : (
                destPos.map((po) => (
                  <option key={po.id} value={po.poNumber}>
                    {po.poNumber}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className={fieldLabelCls}>Effective Deployment Date *</label>
            <DatePicker
              value={form.effectiveDate}
              onChange={(iso) => setForm({ ...form, effectiveDate: iso })}
              dark={dark}
            />
          </div>
          <div>
            <label className={fieldLabelCls}>Revised Client Bill Rate (₹/mo)</label>
            <NumberInput
              min={0}
              value={form.revisedBillRate}
              onValueChange={(v) => setForm({ ...form, revisedBillRate: Math.max(0, v || 0) })}
              className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={fieldLabelCls}>Redeployment Notes (Optional)</label>
            <input
              placeholder="e.g. Project completed at previous client; seamless transfer"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={`w-full rounded-xl border px-3 py-2 ${inp}`}
            />
          </div>
        </div>
        {(() => {
          const srcCli = clients.find((c) => c.id === associate.clientId);
          if (!srcCli || !destCli || srcCli.id === destCli.id) return null;
          const effDate = new Date(`${form.effectiveDate}T00:00:00`);
          const dayOfMonth = Number.isNaN(effDate.getTime()) ? 16 : effDate.getDate();
          const cycle = getCurrentCycle();
          const totalDays = getCycleMeta(cycle).daysInMonth;
          if (dayOfMonth <= 1 || dayOfMonth > totalDays) return null;
          const segADays = Math.max(1, dayOfMonth - 1);
          const segBDays = Math.max(1, totalDays - segADays);
          const preview = computeMidMonthTransferProRation({
            associate,
            cycle,
            segmentA: {
              client: srcCli,
              location: associate.location,
              state: associate.state,
              payableDays: segADays,
              billableDays: segADays,
              monthlyBillRate: associate.monthlyBillRate,
            },
            segmentB: {
              client: destCli,
              location: form.toLocation,
              state: form.toState,
              payableDays: segBDays,
              billableDays: segBDays,
              monthlyBillRate: form.revisedBillRate,
            },
          });
          return (
            <div className={`rounded-xl border border-cyan-500/35 bg-cyan-500/10 p-3 space-y-1.5 text-[11px]`}>
              <div className="font-extrabold text-cyan-300 flex items-center justify-between gap-2">
                <span>Mid-Month Transfer Pro-Ration Preview ({cycle})</span>
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] text-emerald-300">
                  Single ₹25k EPF Cap Preserved
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                <div className={`rounded-lg border p-2 ${bdr}`}>
                  <div className="font-sans font-bold truncate">{preview.segmentA.clientName} ({preview.segmentA.state})</div>
                  <div>{preview.segmentA.payableDays}d • Bill {inr(preview.segmentA.billAmount)}</div>
                </div>
                <div className={`rounded-lg border p-2 ${bdr}`}>
                  <div className="font-sans font-bold truncate">{preview.segmentB.clientName} ({preview.segmentB.state})</div>
                  <div>{preview.segmentB.payableDays}d • Bill {inr(preview.segmentB.billAmount)}</div>
                </div>
              </div>
              <div className="text-[10px] font-mono text-slate-300">
                Combined EPF (EE): {inr(preview.combinedEpfEmployee)} • Combined PT: {inr(preview.combinedProfessionalTax)} • Split Total Bill: {inr(preview.totalBillAmount)}
              </div>
            </div>
          );
        })()}
        <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
          <button
            type="button"
            onClick={onClose}
            className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              onConfirm({
                associateId: associate.id,
                ...form,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
          >
            <ArrowRightLeft className="w-4 h-4" /> Confirm Redeployment
          </button>
        </div>
      </div>
    </Modal>
  );
};