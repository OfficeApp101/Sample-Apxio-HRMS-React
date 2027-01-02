import React, { useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Calendar,
  CheckCircle2,
  Download,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  getCycleMeta,
  getSurroundingCycles,
  getTodayIso,
  parseCycle,
} from '../../config/statutory.config';
import {
  buildScorecardCsv,
  computeClientSlaScorecard,
  computeRecruiterScorecard,
} from '../../engine/scorecard.engine';
import {
  addDaysToIso,
  computeIncentiveStatus,
  useIncentiveLedger,
  type IncentiveEntry,
} from '../../services/ops.store';
import { downloadFile, inr } from '../../engine/formatters';
import { computeRetentionWeightedScorecard } from '../../engine/atsGuards.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';
export const ScorecardAndIncentivesPanel: React.FC<{
  dark: boolean;
  onClose: () => void;
}> = ({ dark, onClose }) => {
  const {
    activeCycle,
    cycleStatusMap,
    clients,
    candidates,
    associates,
    fnfs,
    recruiters,
    activeUser,
    toast,
  } = useWorkspace();
  const { incentives, updateIncentives } = useIncentiveLedger();
  const { bdr, muted, inp } = getThemeClasses(dark);
  const [tab, setTab] = useState<'scorecard' | 'incentives'>('scorecard');
  const [periodMode, setPeriodMode] = useState<'monthly' | 'all'>('monthly');
  const [selectedCycle, setSelectedCycle] = useState<string>(activeCycle);
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);
  const [form, setForm] = useState<{
    associateId: string;
    payeeType: 'Recruiter' | 'Sub-Vendor';
    payeeName: string;
    amountInr: number;
    notes: string;
  }>({
    associateId: associates.find((a) => a.status !== 'Pre-Joining')?.id ?? '',
    payeeType: 'Recruiter',
    payeeName: recruiters[0] ?? activeUser.fullName,
    amountInr: 5_000,
    notes: '',
  });
  const today = getTodayIso();
  const cycleChoices = useMemo(() => {
    const base = getSurroundingCycles(activeCycle, 11, 2);
    const known = Object.keys(cycleStatusMap);
    const set = new Set<string>([...base, ...known]);
    return Array.from(set).sort((a, b) => {
      const pa = parseCycle(a);
      const pb = parseCycle(b);
      return pb.year !== pa.year ? pb.year - pa.year : pb.monthIndex - pa.monthIndex;
    });
  }, [activeCycle, cycleStatusMap]);
  // Scope candidates, associates & F&Fs strictly to the selected month (or All-Time)
  const { scopedCandidates, scopedAssociates, scopedFnfs, periodLabel } = useMemo(() => {
    if (periodMode === 'all') {
      return {
        scopedCandidates: candidates,
        scopedAssociates: associates,
        scopedFnfs: fnfs,
        periodLabel: 'All-Time Cumulative',
      };
    }
    const { year, monthIndex } = parseCycle(selectedCycle);
    const ymPrefix = `${year}-${String(monthIndex).padStart(2, '0')}`;
    const meta = getCycleMeta(selectedCycle);
    const monthStartIso = `${ymPrefix}-01`;
    const monthEndIso = `${ymPrefix}-${String(meta.daysInMonth).padStart(2, '0')}`;
    const fnfByAsc = new Map(fnfs.map((f) => [f.associateId, f]));
    // F&Fs occurring in the selected month (used for that month's Early Attrition count)
    const monthFnfs = fnfs.filter((f) => (f.lastWorkingDay ?? '').startsWith(ymPrefix));
    // Associates active during the selected month OR who exited during the selected month
    const monthAssociates = associates.filter((a) => {
      if (a.status === 'Pre-Joining') return (a.joiningDate ?? '').startsWith(ymPrefix);
      const joinedByMonthEnd = !a.joiningDate || a.joiningDate <= monthEndIso;
      if (!joinedByMonthEnd) return false;
      const fnf = fnfByAsc.get(a.id);
      if (fnf && fnf.lastWorkingDay && fnf.lastWorkingDay < monthStartIso) {
        return false;
      }
      return true;
    });
    const ascJoinMonthMap = new Map(associates.map((a) => [a.id, a.joiningDate ?? '']));
    // Candidates whose sourcing, offer, or joining activity falls in the selected month
    const monthCandidates = candidates.filter((c) => {
      if (c.createdAt && c.createdAt.startsWith(ymPrefix)) return true;
      if (c.expectedDoj && c.expectedDoj.startsWith(ymPrefix)) return true;
      if (c.offerValidUntil && c.offerValidUntil.startsWith(ymPrefix)) return true;
      if (c.linkedAssociateId) {
        const doj = ascJoinMonthMap.get(c.linkedAssociateId) ?? '';
        if (doj.startsWith(ymPrefix)) return true;
      }
      return false;
    });
    return {
      scopedCandidates: monthCandidates,
      scopedAssociates: monthAssociates,
      scopedFnfs: monthFnfs,
      periodLabel: selectedCycle,
    };
  }, [periodMode, selectedCycle, candidates, associates, fnfs]);
  const clientRows = useMemo(
    () => computeClientSlaScorecard(clients, scopedCandidates, scopedAssociates, scopedFnfs),
    [clients, scopedCandidates, scopedAssociates, scopedFnfs]
  );
  const recruiterRows = useMemo(
    () => computeRecruiterScorecard(recruiters, scopedCandidates, scopedAssociates, clients, scopedFnfs),
    [recruiters, scopedCandidates, scopedAssociates, clients, scopedFnfs]
  );
  const confirmedAscs = useMemo(
    () => associates.filter((a) => a.status !== 'Pre-Joining'),
    [associates]
  );
  const earlyExitedIds = useMemo(() => {
    const s = new Set<string>();
    fnfs.forEach((f) => {
      const asc = associates.find((a) => a.id === f.associateId);
      const cli = clients.find((c) => c.id === asc?.clientId);
      if (!asc || !cli || asc.engagementType === 'Transfer') return;
      const tenure = Math.round(
        (new Date(`${f.lastWorkingDay}T00:00:00`).getTime() -
          new Date(`${asc.joiningDate}T00:00:00`).getTime()) /
          86_400_000
      );
      if (tenure <= cli.replacementGuaranteeDays) s.add(asc.id);
    });
    return s;
  }, [fnfs, associates, clients]);
  const enrichedIncentives = useMemo(
    () =>
      incentives.map((inc) => ({
        inc,
        status: computeIncentiveStatus(inc, today, earlyExitedIds.has(inc.associateId)),
      })),
    [incentives, today, earlyExitedIds]
  );
  const payableTotal = enrichedIncentives
    .filter((x) => x.status === 'Payable')
    .reduce((s, x) => s + x.inc.amountInr, 0);
  const heldTotal = enrichedIncentives
    .filter((x) => x.status === 'Pending Guarantee')
    .reduce((s, x) => s + x.inc.amountInr, 0);
  return (
    <Modal
      title="Monthly SLA / Recruiter Scorecard & Commission Ledger"
      subtitle={`Period: ${periodLabel} • Live TAT, Offer-to-Join %, Early Attrition & Guarantee-Gated Incentives`}
      onClose={onClose}
      dark={dark}
      maxW="max-w-5xl"
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setTab('scorecard')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-bold cursor-pointer ${
                tab === 'scorecard' ? 'bg-indigo-600 text-white shadow' : `border ${bdr} ${muted}`
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" /> Monthly SLA Scorecard
            </button>
            <button
              type="button"
              onClick={() => setTab('incentives')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-bold cursor-pointer ${
                tab === 'incentives' ? 'bg-emerald-600 text-white shadow' : `border ${bdr} ${muted}`
              }`}
            >
              <Award className="w-3.5 h-3.5" /> Commissions &amp; Sub-Vendors ({incentives.length})
            </button>
          </div>
          {tab === 'incentives' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const payable = enrichedIncentives.filter((x) => x.status === 'Payable');
                  if (payable.length === 0) {
                    toast('No Payable Entries', 'Zero unlocked commissions are currently Payable.', 'warning');
                    return;
                  }
                  const lines = [
                    'EmpCode,AssociateName,ClientName,PayeeType,PayeeName,JoiningDate,GuaranteeDays,UnlockDate,AmountINR,Status',
                    ...payable.map(({ inc, status }) =>
                      [
                        inc.empCode,
                        `"${inc.associateName.replace(/"/g, '""')}"`,
                        `"${inc.clientName.replace(/"/g, '""')}"`,
                        inc.payeeType,
                        `"${inc.payeeName.replace(/"/g, '""')}"`,
                        inc.joiningDate,
                        inc.guaranteeDays,
                        inc.unlockDate,
                        inc.amountInr,
                        status,
                      ].join(',')
                    ),
                  ];
                  const fn = `Apxio_Payable_Commissions_${today}.csv`;
                  downloadFile(fn, lines.join('\r\n'), 'text/csv');
                  toast('Payable Sheet Exported', `Exported ${payable.length} unlocked payout(s) (${fn}).`);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export Payable (.csv)
              </button>
              <button
                type="button"
                onClick={() => {
                  if (enrichedIncentives.length === 0) {
                    toast('Empty Ledger', 'No commission entries to export yet.', 'warning');
                    return;
                  }
                  const lines = [
                    'EmpCode,AssociateName,ClientName,PayeeType,PayeeName,JoiningDate,GuaranteeDays,UnlockDate,AmountINR,Status,PaidOn',
                    ...enrichedIncentives.map(({ inc, status }) =>
                      [
                        inc.empCode,
                        `"${inc.associateName.replace(/"/g, '""')}"`,
                        `"${inc.clientName.replace(/"/g, '""')}"`,
                        inc.payeeType,
                        `"${inc.payeeName.replace(/"/g, '""')}"`,
                        inc.joiningDate,
                        inc.guaranteeDays,
                        inc.unlockDate,
                        inc.amountInr,
                        status,
                        inc.paidOn ?? '',
                      ].join(',')
                    ),
                  ];
                  const fn = `Apxio_Commission_Ledger_Full_${today}.csv`;
                  downloadFile(fn, lines.join('\r\n'), 'text/csv');
                  toast('Full Ledger Exported', `Exported ${enrichedIncentives.length} commission row(s).`);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
              >
                <Download className="w-3.5 h-3.5 text-cyan-400" /> Full Ledger (.csv)
              </button>
            </div>
          )}
          {tab === 'scorecard' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className={`inline-flex rounded-xl border p-0.5 ${bdr}`}>
                <button
                  type="button"
                  onClick={() => setPeriodMode('monthly')}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    periodMode === 'monthly' ? 'bg-indigo-600 text-white' : muted
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setPeriodMode('all')}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    periodMode === 'all' ? 'bg-indigo-600 text-white' : muted
                  }`}
                >
                  All-Time
                </button>
              </div>
              {periodMode === 'monthly' && (
                <div className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                  <select
                    aria-label="Select Scorecard Month"
                    value={selectedCycle}
                    onChange={(e) => setSelectedCycle(e.target.value)}
                    className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-mono font-bold outline-none ${inp}`}
                  >
                    {cycleChoices.map((cyc) => (
                      <option key={cyc} value={cyc}>
                        {cyc}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  const csv = buildScorecardCsv(clientRows, recruiterRows);
                  const periodSlug = periodLabel.replace(/[^A-Za-z0-9]+/g, '_');
                  const scopedFilename = `Apxio_SLA_Scorecard_${periodSlug}.csv`;
                  downloadFile(scopedFilename, csv.content, 'text/csv');
                  toast('SLA Scorecard Exported', `Downloaded ${scopedFilename} (${periodLabel}).`);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" /> Export ({periodMode === 'monthly' ? selectedCycle : 'All'})
              </button>
            </div>
          )}
        </div>
        {tab === 'scorecard' ? (
          <div className="space-y-4">
            <div className={`rounded-xl border px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] ${bdr}`}>
              <span className="font-bold text-indigo-300">
                Showing Performance For: <span className="font-mono">{periodLabel}</span>
              </span>
              <span className={muted}>
                {scopedCandidates.length} candidate(s) • {scopedAssociates.filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited').length} active headcount • {scopedFnfs.length} exit(s) in period
              </span>
            </div>
            {/* Phase 3: Retention-Weighted 90-Day Recruiter Survival Strip */}
            {(() => {
              const retentionRows = computeRetentionWeightedScorecard(scopedCandidates, associates, today);
              if (retentionRows.length === 0) return null;
              return (
                <div className={`rounded-xl border overflow-hidden ${bdr}`}>
                  <div className={`px-3.5 py-2 border-b font-extrabold text-emerald-400 flex items-center justify-between gap-2 ${bdr}`}>
                    <span>Retention-Weighted Recruiter Scorecard (90-Day Survival)</span>
                    <span className={`text-[10px] font-normal ${muted}`}>Early-attrition visibility</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className={`border-b ${bdr} ${muted}`}>
                        <tr>
                          <th className="px-3 py-1.5">Recruiter</th>
                          <th className="px-2 py-1.5 text-right">Submitted</th>
                          <th className="px-2 py-1.5 text-right">Offers</th>
                          <th className="px-2 py-1.5 text-right">Joined</th>
                          <th className="px-2 py-1.5 text-right">90d Active</th>
                          <th className="px-3 py-1.5 text-right">90d Survival %</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'} font-mono`}>
                        {retentionRows.map((rr) => (
                          <tr key={rr.recruiterName}>
                            <td className="px-3 py-1.5 font-sans font-bold">{rr.recruiterName}</td>
                            <td className="px-2 py-1.5 text-right">{rr.submitted}</td>
                            <td className="px-2 py-1.5 text-right">{rr.offersReleased}</td>
                            <td className="px-2 py-1.5 text-right text-indigo-400 font-bold">{rr.joined}</td>
                            <td className="px-2 py-1.5 text-right text-emerald-400">{rr.survived90Days}</td>
                            <td className="px-3 py-1.5 text-right font-bold">
                              <span className={rr.survivalRatePct >= 80 ? 'text-emerald-400' : 'text-amber-300'}>
                                {rr.survivalRatePct}%
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}
            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              <div className={`px-3.5 py-2 border-b font-extrabold text-cyan-400 ${bdr}`}>
                Client Delivery SLA Scorecard — {periodLabel} ({clientRows.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px] font-mono">
                  <thead className={`border-b font-sans ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-3.5 py-2.5">Client</th>
                      <th className="px-2 py-2.5 text-right">Active HC</th>
                      <th className="px-2 py-2.5 text-right">Sourced</th>
                      <th className="px-2 py-2.5 text-right">Offered / Joined</th>
                      <th className="px-2 py-2.5 text-right">Offer→Join %</th>
                      <th className="px-2 py-2.5 text-right">Avg TAT</th>
                      <th className="px-3.5 py-2.5 text-right">Early Attr.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40">
                    {clientRows.map((c) => (
                      <tr key={c.clientId}>
                        <td className="px-3.5 py-2 font-sans font-bold">{c.clientName}</td>
                        <td className="px-2 py-2 text-right">{c.activeHeadcount}</td>
                        <td className="px-2 py-2 text-right">{c.totalSourced}</td>
                        <td className="px-2 py-2 text-right">{c.offered} / {c.joined}</td>
                        <td className="px-2 py-2 text-right font-bold text-emerald-400">{c.offerToJoinPct}%</td>
                        <td className="px-2 py-2 text-right">{c.avgTimeToFillDays > 0 ? `${c.avgTimeToFillDays}d` : '—'}</td>
                        <td className={`px-3.5 py-2 text-right font-bold ${c.earlyAttritionCount > 0 ? 'text-rose-400' : muted}`}>
                          {c.earlyAttritionCount} ({c.earlyAttritionPct}%)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              <div className={`px-3.5 py-2 border-b font-extrabold text-indigo-400 ${bdr}`}>
                Recruiter TAT &amp; Quality Scorecard — {periodLabel} ({recruiterRows.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px] font-mono">
                  <thead className={`border-b font-sans ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-3.5 py-2.5">Recruiter</th>
                      <th className="px-2 py-2.5 text-right">Pipeline</th>
                      <th className="px-2 py-2.5 text-right">Total</th>
                      <th className="px-2 py-2.5 text-right">Joined / Drop</th>
                      <th className="px-2 py-2.5 text-right">Offer→Join %</th>
                      <th className="px-2 py-2.5 text-right">Avg TAT</th>
                      <th className="px-3.5 py-2.5 text-right">Early Attr.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40">
                    {recruiterRows.map((r) => (
                      <tr key={r.recruiterName}>
                        <td className="px-3.5 py-2 font-sans font-bold">{r.recruiterName}</td>
                        <td className="px-2 py-2 text-right">{r.activePipeline}</td>
                        <td className="px-2 py-2 text-right">{r.totalCandidates}</td>
                        <td className="px-2 py-2 text-right">{r.joined} / {r.dropped}</td>
                        <td className="px-2 py-2 text-right font-bold text-emerald-400">{r.offerToJoinPct}%</td>
                        <td className="px-2 py-2 text-right">{r.avgTatDays > 0 ? `${r.avgTatDays}d` : '—'}</td>
                        <td className={`px-3.5 py-2 text-right font-bold ${r.earlyAttritionCount > 0 ? 'text-rose-400' : muted}`}>
                          {r.earlyAttritionCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 font-mono">
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <span className={`block font-sans text-[10px] ${muted}`}>Held (Pending Guarantee)</span>
                <strong className="text-base text-amber-300">{inr(heldTotal)}</strong>
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <span className={`block font-sans text-[10px] ${muted}`}>Unlocked &amp; Payable Now</span>
                <strong className="text-base text-emerald-400">{inr(payableTotal)}</strong>
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <span className={`block font-sans text-[10px] ${muted}`}>Early-Attrition Clawbacks</span>
                <strong className="text-base text-rose-400">
                  {enrichedIncentives.filter((x) => x.status === 'Clawback Voided').length}
                </strong>
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const asc = confirmedAscs.find((a) => a.id === form.associateId);
                if (!asc || !form.payeeName.trim() || form.amountInr <= 0) {
                  toast('Missing Fields', 'Select an associate, payee name & positive amount.', 'warning');
                  return;
                }
                const cli = clients.find((c) => c.id === asc.clientId);
                const gDays = cli?.replacementGuaranteeDays ?? 60;
                const entry: IncentiveEntry = {
                  id: `inc-${Date.now()}`,
                  associateId: asc.id,
                  empCode: asc.empCode,
                  associateName: asc.fullName,
                  clientId: asc.clientId,
                  clientName: asc.clientName,
                  payeeType: form.payeeType,
                  payeeName: form.payeeName.trim(),
                  joiningDate: asc.joiningDate,
                  guaranteeDays: gDays,
                  unlockDate: addDaysToIso(asc.joiningDate, gDays),
                  amountInr: Math.round(form.amountInr),
                  notes: form.notes.trim() || undefined,
                };
                updateIncentives((prev) => [entry, ...prev]);
                setForm((f) => ({ ...f, notes: '' }));
                toast(
                  'Commission Logged',
                  `${inr(entry.amountInr)} gated until ${entry.unlockDate} (${gDays}d guarantee).`
                );
              }}
              className={`rounded-xl border p-3.5 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end ${bdr}`}
            >
              <div>
                <label className="block text-[10px] font-bold mb-1">Joined Associate *</label>
                <select
                  value={form.associateId}
                  onChange={(e) => setForm({ ...form, associateId: e.target.value })}
                  className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
                >
                  {confirmedAscs.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fullName} ({a.empCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">Payee Type</label>
                <select
                  value={form.payeeType}
                  onChange={(e) =>
                    setForm({ ...form, payeeType: e.target.value as 'Recruiter' | 'Sub-Vendor' })
                  }
                  className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
                >
                  <option value="Recruiter">Internal Recruiter</option>
                  <option value="Sub-Vendor">Sub-Vendor Agency</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">Payee Name *</label>
                <input
                  required
                  placeholder="Recruiter / Agency Name"
                  value={form.payeeName}
                  onChange={(e) => setForm({ ...form, payeeName: e.target.value })}
                  className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">Incentive / Fee (₹)</label>
                <NumberInput
                  min={1}
                  value={form.amountInr}
                  onValueChange={(v) => setForm({ ...form, amountInr: Math.max(0, v) })}
                  className={`w-full rounded-xl border px-2.5 py-1.5 font-mono font-bold ${inp}`}
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Entry
              </button>
            </form>
            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              {enrichedIncentives.length === 0 ? (
                <div className={`p-6 text-center ${muted}`}>
                  No recruiter or sub-vendor incentives recorded yet.
                </div>
              ) : (
                <table className="w-full text-left text-[11px]">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-3 py-2">Associate &amp; DOJ</th>
                      <th className="px-2 py-2">Payee</th>
                      <th className="px-2 py-2">Unlock Date</th>
                      <th className="px-2 py-2 text-right">Amount</th>
                      <th className="px-2 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40 font-mono">
                    {enrichedIncentives.map(({ inc, status }) => (
                      <tr key={inc.id}>
                        <td className="px-3 py-2 font-sans">
                          <div className="font-bold">{inc.associateName} ({inc.empCode})</div>
                          <div className={`text-[10px] ${muted}`}>DOJ {inc.joiningDate} • {inc.clientName}</div>
                        </td>
                        <td className="px-2 py-2 font-sans">
                          <div className="font-semibold">{inc.payeeName}</div>
                          <div className={`text-[10px] ${muted}`}>{inc.payeeType}</div>
                        </td>
                        <td className="px-2 py-2">{inc.unlockDate} ({inc.guaranteeDays}d)</td>
                        <td className="px-2 py-2 text-right font-bold">{inr(inc.amountInr)}</td>
                        <td className="px-2 py-2 font-sans">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                              status === 'Paid'
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : status === 'Payable'
                                ? 'bg-cyan-500/20 text-cyan-300'
                                : status === 'Clawback Voided'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {status}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-sans">
                          <div className="inline-flex items-center gap-1.5">
                            {status === 'Payable' && (
                              <button
                                type="button"
                                onClick={() => {
                                  updateIncentives((prev) =>
                                    prev.map((x) =>
                                      x.id === inc.id ? { ...x, manualStatus: 'Paid', paidOn: today } : x
                                    )
                                  );
                                  toast('Marked Paid', `Commission paid to ${inc.payeeName}.`);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" /> Mark Paid
                              </button>
                            )}
                            {confirmDelId === inc.id ? (
                              <button
                                type="button"
                                onClick={() => {
                                  updateIncentives((prev) => prev.filter((x) => x.id !== inc.id));
                                  setConfirmDelId(null);
                                }}
                                onBlur={() => setConfirmDelId(null)}
                                className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                              >
                                Confirm?
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDelId(inc.id)}
                                className="rounded bg-rose-500/15 p-1 text-rose-400 cursor-pointer"
                                aria-label="Delete Commission Entry"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};