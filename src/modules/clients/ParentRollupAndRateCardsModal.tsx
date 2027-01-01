import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  Edit3,
  Flag,
  Layers,
  Plus,
  ShieldAlert,
  Trash2,
  Wallet,
} from 'lucide-react';
import { getTodayIso } from '../../config/statutory.config';
import { getInvoiceFinancials } from '../../engine/billing.engine';
import { compactInr, downloadFile, inr } from '../../engine/formatters';
import {
  useCommercialExtras,
  type ClientRateCard,
  type RateCardUnit,
} from '../../services/finance.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';

const RATE_UNITS: RateCardUnit[] = [
  'Fixed Monthly / Asc',
  '% Markup on CTC',
  'Hourly Rate (₹/hr)',
  'Shift Rate (₹/shift)',
];

export const ParentRollupAndRateCardsModal: React.FC<{
  dark: boolean;
  defaultTab?: 'rollup' | 'ratecards';
  onClose: () => void;
}> = ({ dark, defaultTab = 'rollup', onClose }) => {
  const {
    clients,
    associates,
    payrollRows,
    invoices,
    notes,
    effectivePermissions,
    raiseFlag,
    toast,
  } = useWorkspace();
  const { rateCards, updateRateCards, creditLimits, upsertCreditLimit } = useCommercialExtras();
  const { bdr, muted, inp } = getThemeClasses(dark);

  const [tab, setTab] = useState<'rollup' | 'ratecards'>(defaultTab);
  const [rcClientFilter, setRcClientFilter] = useState<string>('ALL');
  const [editingRcId, setEditingRcId] = useState<string | null>(null);
  const [rcForm, setRcForm] = useState<{
    clientId: string;
    roleOrGrade: string;
    unit: RateCardUnit;
    rateValue: number;
    standardUnitsPerMonth: number;
    overtimeMultiplier: number;
    notes: string;
  }>({
    clientId: clients[0]?.id ?? '',
    roleOrGrade: '',
    unit: 'Hourly Rate (₹/hr)',
    rateValue: 650,
    standardUnitsPerMonth: 168,
    overtimeMultiplier: 1.5,
    notes: '',
  });

  // 1. Multi-GSTIN Parent Corporate Rollup (Grouped by 10-char Corporate PAN)
  const parentGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        pan: string;
        primaryName: string;
        entities: typeof clients;
        states: string[];
        headcount: number;
        cycleBilling: number;
        arOutstanding: number;
        poBudgetTotal: number;
        poUtilizedTotal: number;
      }
    >();

    const ascByClient = new Map<string, number>();
    associates
      .filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited')
      .forEach((a) => ascByClient.set(a.clientId, (ascByClient.get(a.clientId) ?? 0) + 1));

    const ascClientMap = new Map(associates.map((a) => [a.id, a.clientId]));
    const billByClient = new Map<string, number>();
    payrollRows.forEach((r) => {
      const cid = ascClientMap.get(r.associateId);
      if (cid) billByClient.set(cid, (billByClient.get(cid) ?? 0) + r.billAmount);
    });

    const arByClient = new Map<string, number>();
    invoices.forEach((inv) => {
      const fin = getInvoiceFinancials(inv, notes);
      if (fin.workflowStage === 'Final IRN' && fin.outstanding > 0) {
        arByClient.set(inv.clientId, (arByClient.get(inv.clientId) ?? 0) + fin.outstanding);
      }
    });

    clients.forEach((cli) => {
      const pan = (cli.panNumber || cli.id).trim().toUpperCase();
      const existing = map.get(pan) ?? {
        pan,
        primaryName: cli.name,
        entities: [],
        states: [],
        headcount: 0,
        cycleBilling: 0,
        arOutstanding: 0,
        poBudgetTotal: 0,
        poUtilizedTotal: 0,
      };
      existing.entities.push(cli);
      if (!existing.states.includes(cli.state)) existing.states.push(cli.state);
      existing.headcount += ascByClient.get(cli.id) ?? 0;
      existing.cycleBilling += billByClient.get(cli.id) ?? 0;
      existing.arOutstanding += arByClient.get(cli.id) ?? 0;
      cli.workLocations.forEach((l) =>
        l.pos.forEach((p) => {
          existing.poBudgetTotal += p.poBudget;
          existing.poUtilizedTotal += p.poUtilized;
        })
      );
      map.set(pan, existing);
    });

    return Array.from(map.values()).sort((a, b) => b.arOutstanding - a.arOutstanding || b.cycleBilling - a.cycleBilling);
  }, [clients, associates, payrollRows, invoices, notes]);

  // 2. Filtered Role / Hourly / Shift Rate Cards
  const visibleRateCards = useMemo(
    () => rateCards.filter((rc) => rcClientFilter === 'ALL' || rc.clientId === rcClientFilter),
    [rateCards, rcClientFilter]
  );

  const resetRcForm = (): void => {
    setEditingRcId(null);
    setRcForm({
      clientId: clients[0]?.id ?? '',
      roleOrGrade: '',
      unit: 'Hourly Rate (₹/hr)',
      rateValue: 650,
      standardUnitsPerMonth: 168,
      overtimeMultiplier: 1.5,
      notes: '',
    });
  };

  const saveRateCard = (e: React.FormEvent): void => {
    e.preventDefault();
    const cli = clients.find((c) => c.id === rcForm.clientId) ?? clients[0];
    if (!cli || !rcForm.roleOrGrade.trim()) {
      toast('Missing Details', 'Select a Client and enter a Role / Grade title.', 'warning');
      return;
    }

    if (editingRcId) {
      updateRateCards((prev) =>
        prev.map((x) =>
          x.id === editingRcId
            ? {
                ...x,
                clientId: cli.id,
                clientName: cli.name,
                roleOrGrade: rcForm.roleOrGrade.trim(),
                unit: rcForm.unit,
                rateValue: Math.max(0, Number(rcForm.rateValue) || 0),
                standardUnitsPerMonth: Math.max(1, Number(rcForm.standardUnitsPerMonth) || 1),
                overtimeMultiplier: Math.max(1, Number(rcForm.overtimeMultiplier) || 1),
                notes: rcForm.notes.trim() || undefined,
              }
            : x
        )
      );
      toast('Rate Card Updated', `Updated ${rcForm.roleOrGrade} for ${cli.name}.`);
      resetRcForm();
      return;
    }

    const created: ClientRateCard = {
      id: `rc-${Date.now()}`,
      clientId: cli.id,
      clientName: cli.name,
      roleOrGrade: rcForm.roleOrGrade.trim(),
      unit: rcForm.unit,
      rateValue: Math.max(0, Number(rcForm.rateValue) || 0),
      standardUnitsPerMonth: Math.max(1, Number(rcForm.standardUnitsPerMonth) || 1),
      overtimeMultiplier: Math.max(1, Number(rcForm.overtimeMultiplier) || 1),
      notes: rcForm.notes.trim() || undefined,
    };
    updateRateCards((prev) => [created, ...prev]);
    toast('Rate Card Added', `${created.roleOrGrade} (${created.unit}) added to ${cli.name}.`);
    resetRcForm();
  };

  const exportRateCardsCsv = (): void => {
    if (visibleRateCards.length === 0) {
      toast('No Rate Cards', 'Add at least one rate card to export.', 'warning');
      return;
    }
    const header = 'ClientName,RoleOrGrade,BillingUnit,RateValue,StdUnitsPerMonth,EstMonthlyBillINR,OTMultiplier,Notes';
    const rows = visibleRateCards.map((rc) => {
      const est =
        rc.unit === 'Hourly Rate (₹/hr)' || rc.unit === 'Shift Rate (₹/shift)'
          ? Math.round(rc.rateValue * rc.standardUnitsPerMonth)
          : rc.unit === 'Fixed Monthly / Asc'
          ? rc.rateValue
          : 0;
      return [
        `"${rc.clientName}"`,
        `"${rc.roleOrGrade}"`,
        `"${rc.unit}"`,
        rc.rateValue,
        rc.standardUnitsPerMonth,
        est,
        rc.overtimeMultiplier,
        `"${rc.notes ?? ''}"`,
      ].join(',');
    });
    downloadFile(`Apxio_Role_Rate_Cards_${getTodayIso()}.csv`, [header, ...rows].join('\n'), 'text/csv');
    toast('Rate Cards Exported', `Downloaded ${visibleRateCards.length} role rate card(s).`);
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <Modal
      title="Parent Corporate Rollup, Credit Hold & Role Rate Cards"
      subtitle="Multi-GSTIN Pan-India Exposure by Corporate PAN + Granular Role / Hourly / Shift Rate Cards"
      onClose={onClose}
      dark={dark}
      maxW="max-w-5xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={`inline-flex rounded-xl border p-1 ${bdr}`}>
            <button
              type="button"
              onClick={() => setTab('rollup')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                tab === 'rollup' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              <Building2 className="w-3.5 h-3.5" /> Multi-GSTIN Parent Rollup ({parentGroups.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('ratecards')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                tab === 'ratecards' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              <Layers className="w-3.5 h-3.5" /> Role / Hourly / Shift Rate Cards ({rateCards.length})
            </button>
          </div>
          {tab === 'ratecards' && (
            <button
              type="button"
              onClick={exportRateCardsCsv}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" /> Export Rate Cards (.csv)
            </button>
          )}
        </div>

        {/* TAB 1: MULTI-GSTIN PARENT CORPORATE ROLLUP & CREDIT HOLD */}
        {tab === 'rollup' && (
          <div className="space-y-3">
            {parentGroups.length === 0 ? (
              <div className={`rounded-xl border border-dashed p-8 text-center text-xs ${bdr} ${muted}`}>
                No clients onboarded yet. Clients sharing the same 10-char Corporate PAN automatically roll up here.
              </div>
            ) : (
              parentGroups.map((grp) => {
                const cfg = creditLimits[grp.pan] ?? {
                  panNumber: grp.pan,
                  creditLimitInr: 25_00_000,
                  manualCreditHold: false,
                };
                const exposure = grp.arOutstanding + grp.cycleBilling;
                const utilPct =
                  cfg.creditLimitInr > 0 ? Math.round((exposure / cfg.creditLimitInr) * 100) : 0;
                const isCreditHold = cfg.manualCreditHold || utilPct >= 100;
                const isNearLimit = !isCreditHold && utilPct >= 80;

                return (
                  <div
                    key={grp.pan}
                    className={`rounded-xl border p-4 space-y-3 text-xs ${
                      isCreditHold
                        ? 'border-rose-500/50 bg-rose-500/5'
                        : isNearLimit
                        ? 'border-amber-500/40 bg-amber-500/5'
                        : bdr
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold">{grp.primaryName}</span>
                          <span className="rounded bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
                            PAN: {grp.pan}
                          </span>
                          <span className="rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] font-bold text-cyan-300">
                            {grp.entities.length} GSTIN{grp.entities.length === 1 ? '' : 's'} ({grp.states.join(', ')})
                          </span>
                          {isCreditHold ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                              <ShieldAlert className="w-3 h-3" /> CREDIT HOLD
                            </span>
                          ) : isNearLimit ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
                              <AlertTriangle className="w-3 h-3" /> Near Limit ({utilPct}%)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400">
                              <CheckCircle2 className="w-3 h-3" /> Healthy ({utilPct}%)
                            </span>
                          )}
                        </div>
                        <div className={`text-[11px] mt-1 ${muted}`}>
                          Active Headcount: <strong>{grp.headcount}</strong> • Cycle Billing:{' '}
                          <strong className="font-mono">{compactInr(grp.cycleBilling)}</strong> • AR Outstanding:{' '}
                          <strong className="font-mono text-rose-400">{compactInr(grp.arOutstanding)}</strong> • Total Exposure:{' '}
                          <strong className="font-mono text-indigo-400">{compactInr(exposure)}</strong>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5">
                          <Wallet className="w-3.5 h-3.5 text-amber-400" />
                          <span className={muted}>Limit ₹:</span>
                          <NumberInput
                            min={0}
                            step={100000}
                            value={cfg.creditLimitInr}
                            onValueChange={(__num) =>
                              upsertCreditLimit(grp.pan, {
                                creditLimitInr: Math.max(0, __num || 0),
                              })
                            }
                            className={`w-28 rounded-lg border px-2 py-1 font-mono font-bold ${inp}`}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const nextHold = !cfg.manualCreditHold;
                            upsertCreditLimit(grp.pan, { manualCreditHold: nextHold });
                            toast(
                              nextHold ? 'Credit Hold Activated' : 'Credit Hold Lifted',
                              `${grp.primaryName} (${grp.pan}) updated.`,
                              nextHold ? 'warning' : 'success'
                            );
                          }}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                            cfg.manualCreditHold
                              ? 'bg-emerald-600 text-white'
                              : 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                          }`}
                        >
                          {cfg.manualCreditHold ? 'Lift Hold' : 'Put Hold'}
                        </button>
                        {isCreditHold && effectivePermissions.canRaiseFlags && (
                          <button
                            type="button"
                            onClick={() =>
                              raiseFlag({
                                channel: 'Internal Flag',
                                category: 'Client PO Exhausted / Expired',
                                priority: 'Urgent',
                                title: `CREDIT HOLD: ${grp.primaryName} (PAN ${grp.pan}) — Exposure ${compactInr(exposure)}`,
                                description: `Consolidated Pan-India exposure (${inr(exposure)}) hit ${utilPct}% of Credit Limit (${inr(cfg.creditLimitInr)}). Pause new ATS deployments until overdue AR (${inr(grp.arOutstanding)}) clears.`,
                                assignedToRole: 'Finance Checker',
                                linkedModule: 'clients',
                                linkedEntityRef: grp.pan,
                                clientName: grp.primaryName,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                          >
                            <Flag className="w-3 h-3" /> Flag Hold
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          isCreditHold ? 'bg-rose-500' : isNearLimit ? 'bg-amber-500' : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.min(100, utilPct)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 2: ROLE / GRADE / HOURLY / SHIFT RATE CARDS */}
        {tab === 'ratecards' && (
          <div className="space-y-4">
            <form onSubmit={saveRateCard} className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-cyan-400">
                  {editingRcId ? 'Edit Role Rate Card' : 'Add Role / Grade / Hourly / Shift Rate Card'}
                </span>
                {editingRcId && (
                  <button
                    type="button"
                    onClick={resetRcForm}
                    className="text-[11px] font-bold text-amber-400 hover:underline cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className={fieldLabelCls}>Client Account *</label>
                  <select
                    value={rcForm.clientId}
                    onChange={(e) => setRcForm({ ...rcForm, clientId: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>Role / Grade Title *</label>
                  <input
                    required
                    placeholder="e.g. L2 Java Dev / Night Shift Guard"
                    value={rcForm.roleOrGrade}
                    onChange={(e) => setRcForm({ ...rcForm, roleOrGrade: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Billing Unit *</label>
                  <select
                    value={rcForm.unit}
                    onChange={(e) => {
                      const nextUnit = e.target.value as RateCardUnit;
                      setRcForm({
                        ...rcForm,
                        unit: nextUnit,
                        standardUnitsPerMonth:
                          nextUnit === 'Hourly Rate (₹/hr)'
                            ? 168
                            : nextUnit === 'Shift Rate (₹/shift)'
                            ? 26
                            : 1,
                      });
                    }}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    {RATE_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>
                    Rate Value ({rcForm.unit === '% Markup on CTC' ? '%' : '₹'}) *
                  </label>
                  <NumberInput
                    step="0.1"
                    min={0}
                    value={rcForm.rateValue}
                    onValueChange={(__num) =>
                      setRcForm({ ...rcForm, rateValue: Math.max(0, __num || 0) })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Std Units / Month (Hrs / Shifts)</label>
                  <NumberInput
                    min={1}
                    value={rcForm.standardUnitsPerMonth}
                    onValueChange={(__num) =>
                      setRcForm({
                        ...rcForm,
                        standardUnitsPerMonth: Math.max(1, __num || 1),
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>OT Billing Multiplier (×)</label>
                  <NumberInput
                    step="0.25"
                    min={1}
                    max={3}
                    value={rcForm.overtimeMultiplier}
                    onValueChange={(__num) =>
                      setRcForm({
                        ...rcForm,
                        overtimeMultiplier: Math.max(1, __num || 1),
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  placeholder="Optional commercial notes (e.g. Excludes weekend shift allowance)"
                  value={rcForm.notes}
                  onChange={(e) => setRcForm({ ...rcForm, notes: e.target.value })}
                  className={`flex-1 min-w-[200px] rounded-xl border px-3 py-2 ${inp}`}
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> {editingRcId ? 'Save Rate Card' : 'Add Rate Card'}
                </button>
              </div>
            </form>

            {/* Rate Cards Table */}
            <div className="flex justify-end">
              <select
                value={rcClientFilter}
                onChange={(e) => setRcClientFilter(e.target.value)}
                className={`rounded-xl border px-3 py-1.5 text-xs ${inp}`}
              >
                <option value="ALL">All Clients ({rateCards.length})</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="px-3.5 py-2.5">Client &amp; Role / Grade</th>
                    <th className="px-3 py-2.5">Billing Model</th>
                    <th className="px-3 py-2.5 text-right">Rate</th>
                    <th className="px-3 py-2.5 text-right">Est. Monthly Bill</th>
                    <th className="px-3.5 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40 font-mono">
                  {visibleRateCards.length === 0 ? (
                    <tr>
                      <td colSpan={5} className={`px-4 py-8 text-center font-sans ${muted}`}>
                        No role / hourly / shift rate cards configured yet.
                      </td>
                    </tr>
                  ) : (
                    visibleRateCards.map((rc) => {
                      const estMonthly =
                        rc.unit === 'Hourly Rate (₹/hr)' || rc.unit === 'Shift Rate (₹/shift)'
                          ? Math.round(rc.rateValue * rc.standardUnitsPerMonth)
                          : rc.unit === 'Fixed Monthly / Asc'
                          ? rc.rateValue
                          : null;
                      return (
                        <tr key={rc.id} className="hover:bg-indigo-500/5">
                          <td className="px-3.5 py-2.5 font-sans">
                            <div className="font-bold">{rc.roleOrGrade}</div>
                            <div className={`text-[10px] ${muted}`}>
                              {rc.clientName} {rc.notes ? `• ${rc.notes}` : ''}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-sans">
                            <span className="rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] font-bold text-cyan-300">
                              {rc.unit}
                            </span>
                            <div className={`text-[10px] mt-0.5 ${muted}`}>
                              OT: {rc.overtimeMultiplier}× • Std: {rc.standardUnitsPerMonth}/mo
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold">
                            {rc.unit === '% Markup on CTC' ? `${rc.rateValue}%` : inr(rc.rateValue)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-extrabold text-indigo-400">
                            {estMonthly !== null ? inr(estMonthly) : 'CTC × Markup'}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-sans">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRcId(rc.id);
                                  setRcForm({
                                    clientId: rc.clientId,
                                    roleOrGrade: rc.roleOrGrade,
                                    unit: rc.unit,
                                    rateValue: rc.rateValue,
                                    standardUnitsPerMonth: rc.standardUnitsPerMonth,
                                    overtimeMultiplier: rc.overtimeMultiplier,
                                    notes: rc.notes ?? '',
                                  });
                                }}
                                className={`rounded-lg border p-1 cursor-pointer ${bdr}`}
                              >
                                <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                              </button>
                              <button
                                type="button"
                                onClick={() => updateRateCards((p) => p.filter((x) => x.id !== rc.id))}
                                className="rounded-lg bg-rose-500/15 p-1 text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
