import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Download,
  FileCheck,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { Associate, ComplianceFiling, IndianState, PayrollRow, SkillLevel } from '../../types/hrms.types';
import {
  DEFAULT_MIN_WAGES_TABLE,
  SKILL_LEVELS,
  STATES,
  getTodayIso,
} from '../../config/statutory.config';
import { downloadFile, inr } from '../../engine/formatters';
import {
  MULTI_ZONE_STATES,
  computeClraSiteMonitor,
  computeLiveFilingCalendar,
  getZonedMinWage,
  type ChallanProofRecord,
  type LiveStatutoryObligation,
} from '../../engine/compliance.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { notifyAuxStoreChanged } from '../../services/auxiliaryStore';
import { NumberInput } from '../../components/ui/NumberInput';
import { storageRepo } from '../../services/storageRepository';

const CHALLAN_VAULT_KEY = 'apxio_challan_proof_vault_v1';
const ZONE_CFG_KEY = 'apxio_zone_wage_multipliers_v1';

const loadLocal = <T,>(key: string, fallback: T): T => {
  try {
    const raw = storageRepo.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
};

export const LiveCompliancePanel: React.FC<{
  dark: boolean;
  scopedAssociates?: Associate[];
  scopedPayrollRows?: PayrollRow[];
  scopeLabel?: string;
}> = ({ dark, scopedAssociates, scopedPayrollRows, scopeLabel }) => {
  const {
    activeCycle,
    clients,
    associates,
    payrollRows,
    setCompliance,
    minWagesConfig,
    activeUser,
    logAudit,
    toast,
  } = useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [vault, setVault] = useState<Record<string, ChallanProofRecord>>(() =>
    loadLocal<Record<string, ChallanProofRecord>>(CHALLAN_VAULT_KEY, {})
  );

  const [zoneCfg, setZoneCfg] = useState<{
    selectedState: IndianState;
    zone2Pct: number;
    zone3Pct: number;
  }>(() => {
    const stored = loadLocal<Partial<{ selectedState: IndianState; zone2Pct: number; zone3Pct: number }>>(
      ZONE_CFG_KEY,
      {}
    );
    const validState =
      stored.selectedState && STATES.includes(stored.selectedState)
        ? stored.selectedState
        : 'Maharashtra';
    return {
      selectedState: validState,
      zone2Pct: typeof stored.zone2Pct === 'number' ? stored.zone2Pct : 93,
      zone3Pct: typeof stored.zone3Pct === 'number' ? stored.zone3Pct : 86,
    };
  });

  const [proofModal, setProofModal] = useState<{
    ob: LiveStatutoryObligation;
    challanRef: string;
    paidDate: string;
    amountPaid: number;
    bsrCode: string;
    challanSerialNo: string;
    notes: string;
  } | null>(null);

  useEffect(() => {
    try {
      storageRepo.setItem(CHALLAN_VAULT_KEY, JSON.stringify(vault));
      notifyAuxStoreChanged(CHALLAN_VAULT_KEY);
    } catch {
      // Ignore storage quota issues
    }
  }, [vault]);

  useEffect(() => {
    try {
      storageRepo.setItem(ZONE_CFG_KEY, JSON.stringify(zoneCfg));
      notifyAuxStoreChanged(ZONE_CFG_KEY);
    } catch {
      // Ignore storage quota issues
    }
  }, [zoneCfg]);

  const liveCalendar = useMemo(
    () => computeLiveFilingCalendar(scopedPayrollRows ?? payrollRows ?? [], activeCycle),
    [scopedPayrollRows, payrollRows, activeCycle]
  );

  const clraSites = useMemo(
    () => computeClraSiteMonitor(clients ?? [], scopedAssociates ?? associates ?? []),
    [clients, scopedAssociates, associates]
  );

  const todayIso = getTodayIso();
  const clraAlertCount = clraSites.filter((s) => s.status !== 'Safe').length;
  const dueObligations = liveCalendar.filter((ob) => ob.amount > 0);
  const filedCount = dueObligations.filter((ob) => Boolean(vault[ob.id])).length;
  const totalStatutoryDue = liveCalendar
    .filter((ob) => !ob.id.startsWith('payday::') && !ob.id.startsWith('gstr'))
    .reduce((s, ob) => s + ob.amount, 0);

  const saveChallanProof = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!proofModal) return;
    const cleanRef = proofModal.challanRef.trim().toUpperCase();
    if (!cleanRef) {
      toast('Missing Reference', `Enter a valid ${proofModal.ob.refHint}.`, 'warning');
      return;
    }

    const record: ChallanProofRecord = {
      obligationId: proofModal.ob.id,
      cycle: activeCycle,
      act: proofModal.ob.act,
      jurisdiction: proofModal.ob.jurisdiction,
      challanRef: cleanRef,
      paidDate: proofModal.paidDate || getTodayIso(),
      amountPaid: Math.max(0, Number(proofModal.amountPaid) || 0),
      notes: [
        proofModal.bsrCode.trim() ? `[BSR:${proofModal.bsrCode.trim()}]` : '',
        proofModal.challanSerialNo.trim() ? `[SNo:${proofModal.challanSerialNo.trim()}]` : '',
        proofModal.notes.trim(),
      ]
        .filter(Boolean)
        .join(' '),
    };

    setVault((prev) => ({ ...prev, [proofModal.ob.id]: record }));

    const filingEntry: ComplianceFiling = {
      id: proofModal.ob.id,
      act: proofModal.ob.act,
      jurisdiction: proofModal.ob.jurisdiction,
      dueDate: proofModal.ob.dueDate,
      amount: record.amountPaid,
      status: 'Filed',
      challanRef: `${cleanRef} (Paid ${record.paidDate})`,
    };
    setCompliance((prev) => {
      const exists = prev.some((c) => c.id === filingEntry.id);
      return exists
        ? prev.map((c) => (c.id === filingEntry.id ? filingEntry : c))
        : [filingEntry, ...prev];
    });

    logAudit(
      activeUser?.fullName ?? 'Compliance Ops',
      `Recorded Challan Proof ${cleanRef} for ${proofModal.ob.act} (${activeCycle} — ${inr(record.amountPaid)})`
    );
    toast(
      'Challan Proof Vaulted',
      `${cleanRef} saved & synced to Principal Employer Audit Packs.`
    );
    setProofModal(null);
  };

  const exportCalendarCsv = (): void => {
    const header =
      'Cycle,Act,Jurisdiction,DueDate,Headcount,ComputedAmountINR,Status,ChallanRef,PaidDate,PaidAmountINR';
    const rows = liveCalendar.map((ob) => {
      const p = vault[ob.id];
      return [
        `"${ob.cycle}"`,
        `"${ob.act}"`,
        `"${ob.jurisdiction}"`,
        ob.dueDate,
        ob.headcount,
        ob.amount,
        p ? 'Filed' : 'Pending',
        `"${p?.challanRef ?? ''}"`,
        p?.paidDate ?? '',
        p?.amountPaid ?? 0,
      ].join(',');
    });
    downloadFile(
      `Apxio_Live_Compliance_Calendar_${activeCycle.replace(/\s+/g, '_')}.csv`,
      [header, ...rows].join('\n'),
      'text/csv'
    );
    toast('Calendar Exported', `Downloaded ${liveCalendar.length} live filing rows for ${activeCycle}.`);
  };

  const zoneBaseRow =
    minWagesConfig?.table?.[zoneCfg.selectedState] ??
    DEFAULT_MIN_WAGES_TABLE[zoneCfg.selectedState] ??
    DEFAULT_MIN_WAGES_TABLE.Maharashtra;

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <div className="space-y-5">
      {/* 1. LIVE AUTO-COMPUTED STATUTORY FILING CALENDAR & CHALLAN PROOF VAULT */}
      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className={`p-4 border-b flex flex-wrap items-center justify-between gap-3 ${bdr}`}>
          <div>
            <div className="text-sm font-extrabold text-emerald-400 flex items-center gap-2">
              <Calendar className="w-4 h-4" />
              Live Auto-Computed Statutory Filing Calendar &amp; Challan Proof Vault ({activeCycle}){scopeLabel ? ` • ${scopeLabel}` : ''}
            </div>
            <p className={`text-xs mt-0.5 ${muted}`}>
              Auto-calculated from live Payroll • {filedCount}/{dueObligations.length} Due Filed • Statutory Payroll Liability:{' '}
              <strong className="font-mono text-indigo-400">{inr(totalStatutoryDue)}</strong> • Vaulted proofs embed into Client Audit Packs
            </p>
          </div>
          <button
            type="button"
            onClick={exportCalendarCsv}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" /> Export Calendar (.csv)
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className={`border-b ${bdr} ${muted}`}>
              <tr>
                <th className="px-4 py-3">Statutory Act / Return</th>
                <th className="px-3 py-3">Jurisdiction</th>
                <th className="px-3 py-3">Due Date</th>
                <th className="px-3 py-3 text-right">Computed Liability</th>
                <th className="px-3 py-3">Challan Proof (TRRN / CRN / CIN)</th>
                <th className="px-4 py-3 text-right">Vault Action</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
              {liveCalendar.map((ob) => {
                const proof = vault[ob.id];
                const isNil = ob.amount <= 0;
                const isPastDue = !proof && !isNil && ob.dueDate < todayIso;
                return (
                  <tr key={ob.id} className="hover:bg-indigo-500/5">
                    <td className="px-4 py-3">
                      <div className="font-bold">{ob.act}</div>
                      <div className={`text-[10px] ${muted}`}>
                        {ob.headcount} associate(s) • {ob.formulaNote}
                      </div>
                    </td>
                    <td className="px-3 py-3">{ob.jurisdiction}</td>
                    <td className="px-3 py-3 font-mono">
                      <span className={isPastDue ? 'text-rose-400 font-bold' : ''}>{ob.dueDate}</span>
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-extrabold">
                      {inr(ob.amount)}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px]">
                      {proof ? (
                        <div>
                          <span className="text-emerald-400 font-bold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> {proof.challanRef}
                          </span>
                          <div className={`font-sans text-[10px] ${muted}`}>
                            Paid {proof.paidDate} • {inr(proof.amountPaid)}
                            {proof.notes?.includes('[BSR:') ? ` • ${proof.notes.match(/\[BSR:[^\]]+\]/)?.[0] ?? ''}` : ''}
                            {proof.notes?.includes('[SNo:') ? ` ${proof.notes.match(/\[SNo:[^\]]+\]/)?.[0] ?? ''}` : ''}
                          </div>
                        </div>
                      ) : isNil ? (
                        <span className={`text-[11px] ${muted}`}>Nil / ₹0 Due in {activeCycle}</span>
                      ) : (
                        <span className={isPastDue ? 'text-rose-400 font-semibold' : muted}>
                          {isPastDue ? 'Overdue — Proof Pending' : `Awaiting ${ob.refHint}`}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setProofModal({
                            ob,
                            challanRef: proof?.challanRef ?? '',
                            paidDate: proof?.paidDate ?? getTodayIso(),
                            amountPaid: proof?.amountPaid ?? ob.amount,
                            bsrCode: proof?.notes?.match(/\[BSR:([^\]]+)\]/)?.[1] ?? '',
                            challanSerialNo: proof?.notes?.match(/\[SNo:([^\]]+)\]/)?.[1] ?? '',
                            notes: (proof?.notes ?? '')
                              .replace(/\[BSR:[^\]]+\]\s*/g, '')
                              .replace(/\[SNo:[^\]]+\]\s*/g, '')
                              .trim(),
                          })
                        }
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                          proof
                            ? `border ${bdr} text-cyan-400 hover:bg-cyan-500/10`
                            : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                        }`}
                      >
                        <FileCheck className="w-3 h-3" />
                        {proof ? 'Edit Proof' : 'Record Proof'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* CLRA Site Headcount & Licence Monitoring consolidated under CLRA Licences tab */}
      <div className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${card}`}>
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            <strong>CLRA / OSH Site Headcount Monitor ({clraSites.length} Sites)</strong> — Consolidated under the{' '}
            <strong className="text-indigo-400">CLRA Licences</strong> tab for searchable site-by-site threshold &amp; Form VI tracking.
          </span>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
            clraAlertCount > 0
              ? 'bg-rose-500/15 text-rose-400'
              : 'bg-emerald-500/15 text-emerald-400'
          }`}
        >
          {clraAlertCount > 0 ? (
            <>
              <ShieldAlert className="w-3 h-3" /> {clraAlertCount} Site Alert(s)
            </>
          ) : (
            <>
              <ShieldCheck className="w-3 h-3" /> All {clraSites.length} Sites Within Threshold
            </>
          )}
        </span>
      </div>

      {/* 3. STATE × ZONE (ZONE I / II / III) MINIMUM WAGES TIER MATRIX */}
      <div className={`rounded-2xl border p-5 space-y-3.5 ${card}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-extrabold text-cyan-400">
              State × Zone (Zone I / II / III) Minimum Wages Reference
            </div>
            <p className={`text-xs mt-0.5 ${muted}`}>
              Derives Tier-2 (Zone II) &amp; Rest-of-State (Zone III) floors automatically from your Zone I Minimum Wages Master
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={zoneCfg.selectedState}
              onChange={(e) =>
                setZoneCfg((z) => ({ ...z, selectedState: e.target.value as IndianState }))
              }
              className={`rounded-xl border px-3 py-1.5 font-bold outline-none ${inp}`}
            >
              <optgroup label="Key Multi-Zone States">
                {MULTI_ZONE_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </optgroup>
              <optgroup label="All 36 States & UTs">
                {STATES.filter((st) => !MULTI_ZONE_STATES.includes(st)).map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </optgroup>
            </select>

            <label className="inline-flex items-center gap-1.5">
              <span className={muted}>Zone II %:</span>
              <NumberInput
                min={70}
                max={100}
                value={zoneCfg.zone2Pct}
                onValueChange={(__num) =>
                  setZoneCfg((z) => ({
                    ...z,
                    zone2Pct: Math.min(100, Math.max(70, __num || 93)),
                  }))
                }
                className={`w-16 rounded-lg border px-2 py-1 font-mono ${inp}`}
              />
            </label>

            <label className="inline-flex items-center gap-1.5">
              <span className={muted}>Zone III %:</span>
              <NumberInput
                min={60}
                max={100}
                value={zoneCfg.zone3Pct}
                onValueChange={(__num) =>
                  setZoneCfg((z) => ({
                    ...z,
                    zone3Pct: Math.min(100, Math.max(60, __num || 86)),
                  }))
                }
                className={`w-16 rounded-lg border px-2 py-1 font-mono ${inp}`}
              />
            </label>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className={`border-b font-sans ${bdr} ${muted}`}>
              <tr>
                <th className="py-2 pr-3">Skill Category ({zoneCfg.selectedState})</th>
                <th className="py-2 px-3 text-right">Zone I — Metro / Ind. (100%)</th>
                <th className="py-2 px-3 text-right">Zone II — Tier-2 ({zoneCfg.zone2Pct}%)</th>
                <th className="py-2 px-3 text-right">Zone III — Rest ({zoneCfg.zone3Pct}%)</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
              {SKILL_LEVELS.map((sk: SkillLevel) => {
                const base = zoneBaseRow[sk] ?? 15_000;
                return (
                  <tr key={sk}>
                    <td className="py-2 pr-3 font-sans font-bold">{sk}</td>
                    <td className="py-2 px-3 text-right font-extrabold text-indigo-400">
                      {inr(getZonedMinWage(base, 'Zone I', zoneCfg.zone2Pct, zoneCfg.zone3Pct))}
                    </td>
                    <td className="py-2 px-3 text-right text-cyan-400">
                      {inr(getZonedMinWage(base, 'Zone II', zoneCfg.zone2Pct, zoneCfg.zone3Pct))}
                    </td>
                    <td className="py-2 px-3 text-right text-emerald-400">
                      {inr(getZonedMinWage(base, 'Zone III', zoneCfg.zone2Pct, zoneCfg.zone3Pct))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* RECORD CHALLAN PROOF MODAL */}
      {proofModal && (
        <Modal
          title={`Challan Proof Vault — ${proofModal.ob.act}`}
          subtitle={`${activeCycle} • ${proofModal.ob.jurisdiction} • Due ${proofModal.ob.dueDate}`}
          onClose={() => setProofModal(null)}
          dark={dark}
          maxW="max-w-md"
          isDirty={Boolean(proofModal.challanRef.trim())}
        >
          <form onSubmit={saveChallanProof} className="space-y-3.5">
            <div>
              <label className={fieldLabelCls}>{proofModal.ob.refHint} *</label>
              <input
                required
                placeholder="e.g. TRRN261200481920 / CRN / CIN"
                value={proofModal.challanRef}
                onChange={(e) => setProofModal({ ...proofModal, challanRef: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Payment / Filing Date *</label>
                <DatePicker
                  value={proofModal.paidDate}
                  onChange={(iso) => setProofModal({ ...proofModal, paidDate: iso })}
                  dark={dark}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Actual Amount Paid (₹) *</label>
                <NumberInput
                  min={0}
                  value={proofModal.amountPaid}
                  onValueChange={(__num) =>
                    setProofModal({
                      ...proofModal,
                      amountPaid: Math.max(0, __num || 0),
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Bank BSR Code (7 Digits — 24Q)</label>
                <input
                  maxLength={7}
                  placeholder="e.g. 0510002"
                  value={proofModal.bsrCode}
                  onChange={(e) =>
                    setProofModal({
                      ...proofModal,
                      bsrCode: e.target.value.replace(/\D/g, '').slice(0, 7),
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Challan Serial No. (5 Digits)</label>
                <input
                  maxLength={5}
                  placeholder="e.g. 00412"
                  value={proofModal.challanSerialNo}
                  onChange={(e) =>
                    setProofModal({
                      ...proofModal,
                      challanSerialNo: e.target.value.replace(/\D/g, '').slice(0, 5),
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
            </div>

            <div>
              <label className={fieldLabelCls}>Remarks (Optional)</label>
              <input
                placeholder="e.g. Paid via HDFC Corporate Banking"
                value={proofModal.notes}
                onChange={(e) => setProofModal({ ...proofModal, notes: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>

            {proofModal.amountPaid !== proofModal.ob.amount && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Paid amount ({inr(proofModal.amountPaid)}) differs from live computed amount ({inr(proofModal.ob.amount)}).
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
              <button
                type="button"
                onClick={() => setProofModal(null)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 py-2 font-bold text-white cursor-pointer"
              >
                Save Proof &amp; Sync Audit Pack
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
