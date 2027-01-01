import React, { useCallback, useMemo, useState } from 'react';
import { CheckCircle2, Layers, Search, Upload } from 'lucide-react';
import type { Associate, PayrollCycle } from '../../types/hrms.types';
import { inr } from '../../engine/formatters';
import { readMasterRules } from '../../services/masterRules.store';
import { getThemeClasses } from '../../store/WorkspaceContext';
import { Modal } from '../ui/Modal';
import { NumberInput } from '../ui/NumberInput';

export interface BulkArrearsEntry {
  associateId: string;
  empCode: string;
  fullName: string;
  arrearsAmount: number;
  arrearsReason: string;
}

interface BulkArrearsModalProps {
  dark: boolean;
  cycle: PayrollCycle;
  scopeLabel: 'External Associates' | 'Core Team';
  members: Associate[];
  onClose: () => void;
  onApply: (entries: BulkArrearsEntry[], mode: 'add' | 'replace') => void;
}

type CalcBasis = 'flat' | 'pct_basic' | 'pct_gross';

export const BulkArrearsModal: React.FC<BulkArrearsModalProps> = ({
  dark,
  cycle,
  scopeLabel,
  members,
  onClose,
  onApply,
}) => {
  const { bdr, muted, inp } = getThemeClasses(dark);

  const [tab, setTab] = useState<'formula' | 'paste'>('formula');
  const [basis, setBasis] = useState<CalcBasis>('flat');
  const [amountOrPct, setAmountOrPct] = useState<number>(2_500);
  const [months, setMonths] = useState<number>(1);
  const [applyMode, setApplyMode] = useState<'add' | 'replace'>('add');
  const [reason, setReason] = useState<string>('Retroactive VDA / Salary Revision Arrears');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>(() => members.map((m) => m.id));
  const [pasteText, setPasteText] = useState<string>(() => {
    const sample = members[0];
    return sample
      ? `${sample.empCode || sample.id}, 2500, VDA Arrears (${cycle})`
      : `1000001, 2500, VDA Arrears (${cycle})`;
  });

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) =>
      `${m.fullName} ${m.empCode} ${m.clientName} ${m.department || ''} ${m.state}`
        .toLowerCase()
        .includes(q)
    );
  }, [members, search]);

  const computeAmount = useCallback(
    (m: Associate): number => {
      const safeMonths = Math.max(1, Math.round(months) || 1);
      if (basis === 'flat') return Math.max(0, Math.round(amountOrPct));
      if (basis === 'pct_basic') {
        const basicRatio = Math.max(0.5, (readMasterRules().statutory.basicPctOfCtcFloor || 51) / 100);
        const base = m.salaryStructure.basic || Math.round(m.monthlyGross * basicRatio);
        return Math.max(0, Math.round(((base * amountOrPct) / 100) * safeMonths));
      }
      return Math.max(0, Math.round(((m.monthlyGross * amountOrPct) / 100) * safeMonths));
    },
    [basis, amountOrPct, months]
  );

  const formulaEntries = useMemo<BulkArrearsEntry[]>(() => {
    const selSet = new Set(selectedIds);
    const cleanReason = reason.trim() || 'Bulk Arrears Adjustment';
    return members
      .filter((m) => selSet.has(m.id))
      .map((m) => ({
        associateId: m.id,
        empCode: m.empCode || m.applicationRef || m.id,
        fullName: m.fullName,
        arrearsAmount: computeAmount(m),
        arrearsReason: cleanReason,
      }))
      .filter((e) => e.arrearsAmount > 0);
  }, [members, selectedIds, computeAmount, reason]);

  const parsedPaste = useMemo(() => {
    const byCode = new Map<string, Associate>();
    members.forEach((m) => {
      if (m.empCode) byCode.set(m.empCode.trim().toLowerCase(), m);
      byCode.set(m.id.trim().toLowerCase(), m);
    });
    const matchedMap = new Map<string, BulkArrearsEntry>();
    const unmatched: string[] = [];
    let duplicatesMerged = 0;

    pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .forEach((line) => {
        const parts = line.split(/[\t,]/).map((p) => p.trim());
        if (parts.length < 2) {
          unmatched.push(line);
          return;
        }
        const code = parts[0].toLowerCase();
        const amt = Math.round(Number(parts[1].replace(/[₹,\s]/g, '')) || 0);
        const rowReason = parts.slice(2).join(', ') || reason.trim() || 'Bulk Arrears Upload';
        const m = byCode.get(code);
        if (!m || amt <= 0) {
          unmatched.push(line);
          return;
        }
        if (matchedMap.has(m.id)) {
          duplicatesMerged += 1;
        }
        matchedMap.set(m.id, {
          associateId: m.id,
          empCode: m.empCode || m.id,
          fullName: m.fullName,
          arrearsAmount: amt,
          arrearsReason: rowReason,
        });
      });

    return { matched: Array.from(matchedMap.values()), unmatched, duplicatesMerged };
  }, [pasteText, members, reason]);

  const activeEntries = tab === 'formula' ? formulaEntries : parsedPaste.matched;
  const totalPayout = activeEntries.reduce((s, e) => s + e.arrearsAmount, 0);
  const allFilteredSelected =
    filteredMembers.length > 0 && filteredMembers.every((m) => selectedIds.includes(m.id));

  return (
    <Modal
      title={`Bulk Arrears Provision — ${scopeLabel} (${cycle})`}
      subtitle="Apply flat/percentage arrears across multiple staff or paste EmpCode, Amount, Reason rows from Excel"
      onClose={onClose}
      dark={dark}
      size="lg"
      isDirty={activeEntries.length > 0}
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={`inline-flex rounded-xl border p-1 ${bdr}`}>
            <button
              type="button"
              onClick={() => setTab('formula')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                tab === 'formula' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              <Layers className="w-3.5 h-3.5" /> Bulk Formula / Flat
            </button>
            <button
              type="button"
              onClick={() => setTab('paste')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                tab === 'paste' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              <Upload className="w-3.5 h-3.5" /> Bulk Paste (CSV / Excel)
            </button>
          </div>

          <div className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 ${bdr}`}>
            <span className={`text-[11px] font-bold ${muted}`}>If arrears already exist:</span>
            <select
              value={applyMode}
              onChange={(e) => setApplyMode(e.target.value as 'add' | 'replace')}
              className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${inp}`}
            >
              <option value="add">Add to existing</option>
              <option value="replace">Replace existing</option>
            </select>
          </div>
        </div>

        {tab === 'formula' ? (
          <div className="space-y-3">
            <div className={`rounded-xl border p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end ${bdr}`}>
              <div className="sm:col-span-3">
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Calculation Basis</label>
                <select
                  value={basis}
                  onChange={(e) => {
                    const next = e.target.value as CalcBasis;
                    setBasis(next);
                    setAmountOrPct(next === 'flat' ? 2_500 : 5);
                  }}
                  className={`w-full rounded-xl border px-2.5 py-2 font-bold ${inp}`}
                >
                  <option value="flat">Flat Amount (₹)</option>
                  <option value="pct_basic">% of Basic + DA</option>
                  <option value="pct_gross">% of Monthly Gross</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>
                  {basis === 'flat' ? 'Arrears Amount (₹) *' : 'Percentage (%) *'}
                </label>
                <NumberInput
                  min={0}
                  step={basis === 'flat' ? 100 : 0.5}
                  allowDecimal={basis !== 'flat'}
                  value={amountOrPct}
                  onValueChange={(v) => setAmountOrPct(Math.max(0, v || 0))}
                  className={`w-full rounded-xl border px-2.5 py-2 font-mono font-bold ${inp}`}
                />
              </div>
              {basis !== 'flat' && (
                <div className="sm:col-span-2">
                  <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Months</label>
                  <NumberInput
                    min={1}
                    max={24}
                    value={months}
                    onValueChange={(v) => setMonths(Math.max(1, Math.min(24, Math.round(v) || 1)))}
                    className={`w-full rounded-xl border px-2.5 py-2 font-mono font-bold ${inp}`}
                  />
                </div>
              )}
              <div className={basis === 'flat' ? 'sm:col-span-6' : 'sm:col-span-4'}>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Arrears Reason *</label>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Retroactive VDA / Appraisal Arrears"
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by Name, EmpCode, Client/Dept, or State..."
                  className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs ${inp}`}
                />
              </div>
              <span className={`font-mono text-[11px] font-bold ${muted}`}>
                Selected: {selectedIds.length} / {members.length}
              </span>
            </div>

            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              <div className="overflow-x-auto max-h-64">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="pl-3 py-2 w-8">
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={(e) => {
                            const fIds = filteredMembers.map((m) => m.id);
                            setSelectedIds((prev) =>
                              e.target.checked
                                ? Array.from(new Set([...prev, ...fIds]))
                                : prev.filter((id) => !fIds.includes(id))
                            );
                          }}
                        />
                      </th>
                      <th className="px-3 py-2">Employee &amp; ID</th>
                      <th className="px-3 py-2 text-right">Current Arrears</th>
                      <th className="px-3 py-2 text-right">New Arrears</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                    {filteredMembers.map((m) => {
                      const checked = selectedIds.includes(m.id);
                      const amt = computeAmount(m);
                      return (
                        <tr key={m.id}>
                          <td className="pl-3 py-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedIds((prev) =>
                                  e.target.checked ? [...prev, m.id] : prev.filter((x) => x !== m.id)
                                )
                              }
                            />
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-bold">{m.fullName}</div>
                            <div className={`font-mono text-[10px] ${muted}`}>
                              {m.empCode || m.applicationRef} • {m.department || m.clientName}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right font-mono">{inr(m.arrearsAmount || 0)}</td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-cyan-400">
                            {checked ? `+${inr(amt)}` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className={`text-[11px] ${muted}`}>
              Paste one row per line: <code className="font-mono">EmpCode, ArrearsAmountINR, Reason</code> (comma or tab separated from Excel).
            </div>
            <textarea
              rows={7}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              className={`w-full rounded-xl border p-3 font-mono text-xs outline-none ${inp}`}
            />
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              <span className="font-bold text-emerald-400">Matched: {parsedPaste.matched.length} row(s)</span>
              {parsedPaste.duplicatesMerged > 0 && (
                <span className="font-bold text-cyan-400">
                  Duplicate IDs Merged: {parsedPaste.duplicatesMerged} (latest row kept)
                </span>
              )}
              {parsedPaste.unmatched.length > 0 && (
                <span className="font-bold text-amber-400">
                  Skipped/Unmatched: {parsedPaste.unmatched.length} line(s)
                </span>
              )}
            </div>
          </div>
        )}

        <div className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
          <div>
            <span className={muted}>Ready to post: </span>
            <strong className="font-mono text-indigo-400">{activeEntries.length} employee(s)</strong>
            <span className={muted}> • Total Arrears: </span>
            <strong className="font-mono text-emerald-400">{inr(totalPayout)}</strong>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={activeEntries.length === 0}
              onClick={() => {
                onApply(activeEntries, applyMode);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-4 py-2 font-bold text-white shadow cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Apply Bulk Arrears ({activeEntries.length})
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
