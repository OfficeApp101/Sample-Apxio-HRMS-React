import React, { useState } from 'react';
import type { Associate, MinWagesTable } from '../../types/hrms.types';
import { DEFAULT_MIN_WAGES_TABLE, getMandatoryHra, getTodayIso } from '../../config/statutory.config';
import { readMasterRules, useMasterRules } from '../../services/masterRules.store';
import { inr, sumStructure } from '../../engine/formatters';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { DatePicker } from '../ui/DatePicker';
import { Modal } from '../ui/Modal';
import { NumberInput } from '../ui/NumberInput';

export type BulkRevisionMode = 'percent' | 'detailed' | 'vda_snap';

export interface BulkRevisionComponentAdjustments {
  basicMode: 'pct' | 'flat';
  basicDelta: number;
  hraMode: 'pct' | 'flat';
  hraDelta: number;
  specialMode: 'pct' | 'flat';
  specialDelta: number;
  customName: string;
  customAmount: number;
  billRateHikePct: number;
}

export interface BulkRevisionSubmission {
  selectedIds: string[];
  mode: BulkRevisionMode;
  hikePercent: number;
  basicPctOfCtc: number;
  effectiveDate: string;
  reason: string;
  componentAdjustments: BulkRevisionComponentAdjustments;
  routeToClient: boolean;
}

export interface BulkSalaryRevisionModalProps {
  dark: boolean;
  /** Full pool of eligible members (used for preview & optional multi-select) */
  members: Associate[];
  initialSelectedIds: string[];
  minWagesTable: MinWagesTable;
  /** Show inline member multi-select checkboxes (Core Team uses true; Associate pre-selects from table) */
  allowMemberSelection?: boolean;
  /** Show Client Bill Rate Hike % and Client Portal routing checkbox (Associates use true) */
  showClientBillingOptions?: boolean;
  initialMode?: BulkRevisionMode;
  initialReason?: string;
  entityNoun?: string;
  onClose: () => void;
  onSubmit: (payload: BulkRevisionSubmission) => void;
}

export const computePreviewRevision = (
  member: Associate,
  mode: BulkRevisionMode,
  hikePercent: number,
  basicPctOfCtc: number,
  detail: BulkRevisionComponentAdjustments,
  minWagesTable: MinWagesTable
) => {
  const curBasic = member.salaryStructure.basic;
  const curHra = member.salaryStructure.hra;
  const curSpecial = member.salaryStructure.specialAllowance;
  const curCustom = member.salaryStructure.customComponents ?? [];
  const curCustomSum = curCustom.reduce((s, c) => s + (Number(c.amount) || 0), 0);
  const curGross = sumStructure(member.salaryStructure) || member.monthlyGross;

  let newBasic = curBasic;
  let newHra = curHra;
  let newSpecial = curSpecial;
  let addCustom = 0;

  const rules = readMasterRules();
  const basicFloorPct = Math.max(50, rules.statutory.basicPctOfCtcFloor || 51);
  if (mode === 'percent') {
    const mult = 1 + (hikePercent || 0) / 100;
    const targetGross = Math.max(0, Math.round(curGross * mult));
    const EPF_EMPLOYER_STATUTORY_PCT = 12;
    const employerOnCostMult = 1 + (rules.statutory.gratuityMonthlyRatePct + EPF_EMPLOYER_STATUTORY_PCT) / 100;
    const estCtc = Math.round(targetGross * employerOnCostMult);
    newBasic = Math.max(
      0,
      Math.round((estCtc * Math.max(basicFloorPct, Math.min(100, basicPctOfCtc || basicFloorPct))) / 100)
    );
    newHra = Math.max(getMandatoryHra(member.state, newBasic), Math.round(newBasic * 0.4));
    if (newBasic + newHra + curCustomSum > targetGross) {
      newHra = Math.max(0, targetGross - newBasic - curCustomSum);
    }
    newSpecial = Math.max(0, targetGross - newBasic - newHra - curCustomSum);
  } else if (mode === 'vda_snap') {
    const stTable = minWagesTable[member.state] ?? DEFAULT_MIN_WAGES_TABLE[member.state];
    const mwFloor = stTable[member.skillLevel];
    newBasic = Math.max(curBasic, mwFloor);
    newHra = Math.max(curHra, getMandatoryHra(member.state, newBasic));
    newSpecial = curSpecial;
  } else {
    newBasic = Math.max(
      0,
      Math.round(
        detail.basicMode === 'pct'
          ? curBasic * (1 + (detail.basicDelta || 0) / 100)
          : curBasic + (detail.basicDelta || 0)
      )
    );
    newHra = Math.max(
      0,
      Math.round(
        detail.hraMode === 'pct'
          ? curHra * (1 + (detail.hraDelta || 0) / 100)
          : curHra + (detail.hraDelta || 0)
      )
    );
    newSpecial = Math.max(
      0,
      Math.round(
        detail.specialMode === 'pct'
          ? curSpecial * (1 + (detail.specialDelta || 0) / 100)
          : curSpecial + (detail.specialDelta || 0)
      )
    );
    if (detail.customName.trim() && detail.customAmount > 0) {
      addCustom = Math.round(detail.customAmount);
    }
  }

  const newGross = newBasic + newHra + newSpecial + curCustomSum + addCustom;
  const hikePct = curGross > 0 ? Number((((newGross - curGross) / curGross) * 100).toFixed(1)) : 0;

  return {
    curBasic,
    curHra,
    curSpecial,
    curGross,
    newBasic,
    newHra,
    newSpecial,
    addCustom,
    newGross,
    hikePct,
  };
};

export const BulkSalaryRevisionModal: React.FC<BulkSalaryRevisionModalProps> = ({
  dark,
  members,
  initialSelectedIds,
  minWagesTable,
  allowMemberSelection = false,
  showClientBillingOptions = false,
  initialMode = 'percent',
  initialReason = 'Annual Appraisal / Increment',
  entityNoun = 'Associate',
  onClose,
  onSubmit,
}) => {
  const { bdr, muted, inp } = getThemeClasses(dark);
  const { rules: masterRules } = useMasterRules();
  const basicFloorPct = Math.max(50, masterRules.statutory.basicPctOfCtcFloor || 51);
  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${muted}`;

  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);
  const [mode, setMode] = useState<BulkRevisionMode>(initialMode);
  const [hikePercent, setHikePercent] = useState<number>(8);
  const [basicPctOfCtc, setBasicPctOfCtc] = useState<number>(basicFloorPct);
  const [effectiveDate, setEffectiveDate] = useState<string>(getTodayIso());
  const [reason, setReason] = useState<string>(initialReason);
  const [routeToClient, setRouteToClient] = useState<boolean>(showClientBillingOptions);
  const [detail, setDetail] = useState<BulkRevisionComponentAdjustments>({
    basicMode: 'pct',
    basicDelta: 10,
    hraMode: 'pct',
    hraDelta: 10,
    specialMode: 'flat',
    specialDelta: 0,
    customName: '',
    customAmount: 0,
    billRateHikePct: 10,
  });

  const selectedMembers = members.filter((m) => selectedIds.includes(m.id));

  return (
    <Modal
      title={`Bulk Salary Revision (${selectedIds.length} ${entityNoun}${selectedIds.length === 1 ? '' : 's'})`}
      subtitle="Apply % CTC hike, State VDA Min-Wage snap, or component-wise Basic / HRA / Special / Custom adjustments"
      onClose={onClose}
      dark={dark}
      maxW="max-w-2xl"
      isDirty={selectedIds.length > 0}
    >
      <div className="space-y-3.5 text-xs">
        {/* 3 Mode Switcher */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setMode('percent')}
            className={`rounded-xl py-2 font-bold cursor-pointer ${
              mode === 'percent' ? 'bg-emerald-600 text-white' : `border ${bdr} ${muted}`
            }`}
          >
            % CTC Increment
          </button>
          <button
            type="button"
            onClick={() => setMode('detailed')}
            className={`rounded-xl py-2 font-bold cursor-pointer ${
              mode === 'detailed' ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
            }`}
          >
            Detailed Components
          </button>
          <button
            type="button"
            onClick={() => setMode('vda_snap')}
            className={`rounded-xl py-2 font-bold cursor-pointer ${
              mode === 'vda_snap' ? 'bg-amber-600 text-white' : `border ${bdr} ${muted}`
            }`}
          >
            State VDA Snap
          </button>
        </div>

        {/* Optional Member Multi-Select */}
        {allowMemberSelection && (
          <div className={`rounded-xl border p-2.5 space-y-1.5 max-h-28 overflow-y-auto ${bdr}`}>
            <div className="flex items-center justify-between text-[10px] font-bold">
              <span className={muted}>
                Select {entityNoun}s ({selectedIds.length}/{members.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(selectedIds.length === members.length ? [] : members.map((m) => m.id))
                }
                className="text-indigo-400 hover:underline cursor-pointer"
              >
                {selectedIds.length === members.length ? 'Clear All' : 'Select All'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {members.map((m) => {
                const checked = selectedIds.includes(m.id);
                return (
                  <label
                    key={m.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                      checked ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300 font-bold' : bdr
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedIds((p) => (e.target.checked ? [...p, m.id] : p.filter((x) => x !== m.id)))
                      }
                    />
                    <span>{m.fullName}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Mode Inputs */}
        {mode === 'detailed' ? (
          <div className={`rounded-xl border p-3 grid grid-cols-1 sm:grid-cols-3 gap-3 ${bdr}`}>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold">Basic + DA</label>
                <select
                  value={detail.basicMode}
                  onChange={(e) => setDetail({ ...detail, basicMode: e.target.value as 'pct' | 'flat' })}
                  className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${inp}`}
                >
                  <option value="pct">+ %</option>
                  <option value="flat">+ ₹ Flat</option>
                </select>
              </div>
              <NumberInput
                step={0.5}
                value={detail.basicDelta}
                onValueChange={(v) => setDetail({ ...detail, basicDelta: v || 0 })}
                className={`w-full rounded-xl border px-3 py-1.5 font-mono ${inp}`}
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold">HRA</label>
                <select
                  value={detail.hraMode}
                  onChange={(e) => setDetail({ ...detail, hraMode: e.target.value as 'pct' | 'flat' })}
                  className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${inp}`}
                >
                  <option value="pct">+ %</option>
                  <option value="flat">+ ₹ Flat</option>
                </select>
              </div>
              <NumberInput
                step={0.5}
                value={detail.hraDelta}
                onValueChange={(v) => setDetail({ ...detail, hraDelta: v || 0 })}
                className={`w-full rounded-xl border px-3 py-1.5 font-mono ${inp}`}
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold">Special Allowance</label>
                <select
                  value={detail.specialMode}
                  onChange={(e) => setDetail({ ...detail, specialMode: e.target.value as 'pct' | 'flat' })}
                  className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${inp}`}
                >
                  <option value="pct">+ %</option>
                  <option value="flat">+ ₹ Flat</option>
                </select>
              </div>
              <NumberInput
                step={0.5}
                value={detail.specialDelta}
                onValueChange={(v) => setDetail({ ...detail, specialDelta: v || 0 })}
                className={`w-full rounded-xl border px-3 py-1.5 font-mono ${inp}`}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={fieldLabelCls}>Optional Custom Allowance Name</label>
              <input
                placeholder="e.g. Conveyance / Skill Allowance"
                value={detail.customName}
                onChange={(e) => setDetail({ ...detail, customName: e.target.value })}
                className={`w-full rounded-xl border px-3 py-1.5 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Custom Add (₹/mo)</label>
              <NumberInput
                min={0}
                allowDecimal={false}
                value={detail.customAmount}
                onValueChange={(v) => setDetail({ ...detail, customAmount: Math.max(0, v || 0) })}
                className={`w-full rounded-xl border px-3 py-1.5 font-mono ${inp}`}
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {mode === 'percent' && (
              <div>
                <label className={fieldLabelCls}>CTC Hike Percentage (%)</label>
                <NumberInput
                  step={0.5}
                  value={hikePercent}
                  onValueChange={(v) => setHikePercent(v || 0)}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
            )}
            <div>
              <label className={fieldLabelCls}>Target Basic % of CTC ({basicFloorPct}–100%)</label>
              <NumberInput
                min={basicFloorPct}
                max={100}
                allowDecimal={false}
                value={basicPctOfCtc}
                onValueChange={(v) => setBasicPctOfCtc(Math.max(basicFloorPct, Math.min(100, v || basicFloorPct)))}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
          </div>
        )}

        {/* Effective Date, Bill Rate Hike (if Associates), Reason */}
        <div className={`grid grid-cols-1 ${showClientBillingOptions && mode === 'detailed' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3`}>
          {showClientBillingOptions && mode === 'detailed' && (
            <div>
              <label className={fieldLabelCls}>Client Bill Rate Hike (%)</label>
              <NumberInput
                step={0.5}
                value={detail.billRateHikePct}
                onValueChange={(v) => setDetail({ ...detail, billRateHikePct: v || 0 })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
          )}
          <div>
            <label className={fieldLabelCls}>Effective Date *</label>
            <DatePicker value={effectiveDate} onChange={setEffectiveDate} dark={dark} />
          </div>
          <div>
            <label className={fieldLabelCls}>Revision Reason</label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={`w-full rounded-xl border px-3 py-2 ${inp}`}
            />
          </div>
        </div>

        {/* Live Before vs After Preview Table */}
        {selectedMembers.length > 0 && (
          <div className={`rounded-xl border overflow-hidden max-h-36 overflow-y-auto ${bdr}`}>
            <table className="w-full text-left text-[11px] font-mono">
              <thead className={`border-b font-sans ${bdr} ${muted}`}>
                <tr>
                  <th className="px-3 py-1.5">{entityNoun}</th>
                  <th className="px-2 py-1.5 text-right">Old Gross</th>
                  <th className="px-2 py-1.5 text-right">New Basic</th>
                  <th className="px-2 py-1.5 text-right">New HRA</th>
                  <th className="px-2 py-1.5 text-right">New Spl</th>
                  <th className="px-3 py-1.5 text-right">New Gross</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {selectedMembers.slice(0, 8).map((m) => {
                  const calc = computePreviewRevision(m, mode, hikePercent, basicPctOfCtc, detail, minWagesTable);
                  return (
                    <tr key={m.id}>
                      <td className="px-3 py-1 font-sans font-bold truncate max-w-[130px]">{m.fullName}</td>
                      <td className="px-2 py-1 text-right">{inr(calc.curGross)}</td>
                      <td className="px-2 py-1 text-right">{inr(calc.newBasic)}</td>
                      <td className="px-2 py-1 text-right">{inr(calc.newHra)}</td>
                      <td className="px-2 py-1 text-right">{inr(calc.newSpecial)}</td>
                      <td className="px-3 py-1 text-right font-bold text-emerald-400">
                        {inr(calc.newGross)} ({calc.hikePct >= 0 ? '+' : ''}{calc.hikePct}%)
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {showClientBillingOptions && (
          <label className={`flex items-center gap-2 rounded-xl border p-2.5 text-xs cursor-pointer ${bdr}`}>
            <input
              type="checkbox"
              checked={routeToClient}
              onChange={(e) => setRouteToClient(e.target.checked)}
            />
            <span className="font-semibold text-cyan-400">
              Route bill-rate-increasing appraisals to Client Portal Approval Queue before applying live
            </span>
          </label>
        )}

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
            disabled={selectedIds.length === 0}
            onClick={() =>
              onSubmit({
                selectedIds,
                mode,
                hikePercent,
                basicPctOfCtc,
                effectiveDate,
                reason,
                componentAdjustments: detail,
                routeToClient,
              })
            }
            className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-5 py-2 font-bold text-white cursor-pointer"
          >
            {showClientBillingOptions
              ? routeToClient
                ? 'Submit / Route Revision'
                : 'Apply Revision'
              : `Submit / Route Revision (${selectedIds.length})`}
          </button>
        </div>
      </div>
    </Modal>
  );
};
