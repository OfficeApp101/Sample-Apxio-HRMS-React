import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Plus,
  Printer,
  ShieldCheck,
  Trash2,
  Wallet,
} from 'lucide-react';
import { getTodayIso } from '../../config/statutory.config';
import {
  buildAbscondingNoticeHtml, openBrandedPrintWindow } from '../../engine/brandedPrint.engine';
import { inr } from '../../engine/formatters';
import {
  computeExpiryStatus,
  useAbscondingCases,
  useComplianceExpiries,
  useNapsDbtLedger,
  type AbscondingCase,
  type ComplianceCheckType,
} from '../../services/ops.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';

export const OpsGovernanceModal: React.FC<{
  dark: boolean;
  onClose: () => void;
}> = ({ dark, onClose }) => {
  const {
    activeCycle,
    associates,
    setFnfs,
    clients,
    getClientBillingOffice,
    activeUser,
    logAudit,
    toast,
  } = useWorkspace();
  const { abscondingCases, updateAbscondingCases } = useAbscondingCases();
  const { expiries, updateExpiries } = useComplianceExpiries();
  const { dbtEntries, updateDbtEntries } = useNapsDbtLedger();
  const { bdr, muted, inp } = getThemeClasses(dark);

  const [tab, setTab] = useState<'absconding' | 'expiries' | 'naps'>('absconding');
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);
  const today = getTodayIso();

  const activeAscs = useMemo(
    () => associates.filter((a) => a.status !== 'Pre-Joining' && a.status !== 'Exited'),
    [associates]
  );
  const napsAscs = useMemo(
    () => associates.filter((a) => a.category === 'NAPS Apprentice'),
    [associates]
  );

  const [absForm, setAbsForm] = useState({
    associateId: activeAscs[0]?.id ?? '',
    absentSince: today,
    remarks: '',
  });
  const [expForm, setExpForm] = useState<{
    associateId: string;
    checkType: ComplianceCheckType;
    vendorOrAuthority: string;
    issuedDate: string;
    expiryDate: string;
    certRef: string;
  }>({
    associateId: activeAscs[0]?.id ?? '',
    checkType: 'Police Verification',
    vendorOrAuthority: '',
    issuedDate: today,
    expiryDate: today,
    certRef: '',
  });
  const [dbtForm, setDbtForm] = useState({
    associateId: napsAscs[0]?.id ?? activeAscs[0]?.id ?? '',
    totalStipend: 12_000,
    govtDbtShare: 1_500,
    portalRef: '',
  });

  const printNotice = (c: AbscondingCase, stage: 1 | 2 | 3): void => {
    const asc = associates.find((a) => a.id === c.associateId);
    const agency = getClientBillingOffice(c.clientId);
    openBrandedPrintWindow(buildAbscondingNoticeHtml({ absCase: c, stage, associate: asc, agency }));
  };

  const escalateToFnf = (c: AbscondingCase): void => {
    const asc = associates.find((a) => a.id === c.associateId);
    if (!asc) return;
    const newFnfId = `fnf-abs-${Date.now()}`;
    setFnfs((prev) => [
      {
        id: newFnfId,
        associateId: asc.id,
        empCode: asc.empCode,
        fullName: asc.fullName,
        clientName: asc.clientName,
        exitReason: 'Contract Completion',
        exitMode: 'Absconding',
        lastWorkingDay: c.absentSince,
        workedDaysInExitMonth: Math.max(0, Math.min(31, Number(c.absentSince.slice(8, 10)) || 0)),
        unavailedLeaveDays: 0,
        leaveAutoFetched: false,
        noticeShortfallDays: 30,
        noticeRecoveryWaived: false,
        additionalRecovery: 0,
        additionalRecoveryReason: 'Absconding — verify unreturned assets',
        bonusApplicable: false,
        bonusAmount: 0,
        gratuityApplicable: false,
        yearsOfService: 0,
        pendingReimbursements: 0,
        fnfDueDate: today,
        assetCleared: false,
        clientNocCleared: false,
        idCardReturned: false,
        opsCleared: false,
        financeCleared: false,
        hrCleared: true,
        status: 'In Progress',
      },
      ...prev,
    ]);
    updateAbscondingCases((prev) =>
      prev.map((x) => (x.id === c.id ? { ...x, status: 'Escalated to F&F' } : x))
    );
    logAudit(activeUser.fullName, `Escalated Absconding Case ${c.empCode} to F&F (${newFnfId})`);
    toast('Escalated to F&F (Absconding)', `Created F&F settlement case for ${c.associateName}.`);
  };

  const expiredCount = expiries.filter((e) => computeExpiryStatus(e.expiryDate, today) !== 'Valid').length;

  return (
    <Modal
      title="Workforce Governance — Absconding Notices, Expiries & NAPS DBT"
      subtitle="3-Step Legal Abandonment Trail • BGV / Police / Medical Renewal Radar • Apprentice Govt. DBT Stipends"
      onClose={onClose}
      dark={dark}
      maxW="max-w-5xl"
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('absconding')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-bold cursor-pointer ${
              tab === 'absconding' ? 'bg-rose-600 text-white shadow' : `border ${bdr} ${muted}`
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" /> Absconding Trail ({abscondingCases.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('expiries')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-bold cursor-pointer ${
              tab === 'expiries' ? 'bg-indigo-600 text-white shadow' : `border ${bdr} ${muted}`
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" /> BGV / Police / Medical ({expiries.length}{expiredCount > 0 ? ` • ${expiredCount}!` : ''})
          </button>
          <button
            type="button"
            onClick={() => setTab('naps')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-bold cursor-pointer ${
              tab === 'naps' ? 'bg-emerald-600 text-white shadow' : `border ${bdr} ${muted}`
            }`}
          >
            <Wallet className="w-3.5 h-3.5" /> NAPS / NATS DBT ({dbtEntries.length})
          </button>
        </div>

        {tab === 'absconding' && (
          <div className="space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const asc = activeAscs.find((a) => a.id === absForm.associateId);
                if (!asc) return;
                const created: AbscondingCase = {
                  id: `abs-${Date.now()}`,
                  associateId: asc.id,
                  empCode: asc.empCode,
                  associateName: asc.fullName,
                  clientId: asc.clientId,
                  clientName: asc.clientName,
                  absentSince: absForm.absentSince || today,
                  stage: 1,
                  notice1Date: today,
                  status: 'Active Escalation',
                  remarks: absForm.remarks.trim() || undefined,
                };
                updateAbscondingCases((prev) => [created, ...prev]);
                setAbsForm((f) => ({ ...f, remarks: '' }));
                toast('Notice 1 Logged', `Opened 3-step absconding trail for ${asc.fullName}.`);
              }}
              className={`rounded-xl border p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end ${bdr}`}
            >
              <div>
                <label className="block text-[10px] font-bold mb-1">Associate *</label>
                <select
                  value={absForm.associateId}
                  onChange={(e) => setAbsForm({ ...absForm, associateId: e.target.value })}
                  className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
                >
                  {activeAscs.map((a) => (
                    <option key={a.id} value={a.id}>{a.fullName} ({a.empCode})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">Absent Since *</label>
                <DatePicker
                  value={absForm.absentSince}
                  onChange={(iso) => setAbsForm({ ...absForm, absentSince: iso })}
                  dark={dark}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">Initial Remarks</label>
                <input
                  placeholder="Unreachable since shift start"
                  value={absForm.remarks}
                  onChange={(e) => setAbsForm({ ...absForm, remarks: e.target.value })}
                  className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-rose-600 hover:bg-rose-500 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Log Notice 1 (3d)
              </button>
            </form>

            {abscondingCases.length === 0 ? (
              <div className={`rounded-xl border border-dashed p-6 text-center ${bdr} ${muted}`}>
                No active absconding notice escalations.
              </div>
            ) : (
              <div className="space-y-2">
                {abscondingCases.map((c) => (
                  <div key={c.id} className={`rounded-xl border p-3.5 space-y-2 ${bdr}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold">
                          {c.associateName} <span className="font-mono text-indigo-400">({c.empCode})</span> • {c.clientName}
                          <span className="ml-2 rounded-full bg-rose-500/20 px-2 py-0.5 text-[9px] font-bold text-rose-300">
                            Stage {c.stage}/3 • {c.status}
                          </span>
                        </div>
                        <div className={`font-mono text-[10px] mt-0.5 ${muted}`}>
                          Absent Since: {c.absentSince}
                          {c.notice1Date ? ` • N1: ${c.notice1Date}` : ''}
                          {c.notice2Date ? ` • N2: ${c.notice2Date}` : ''}
                          {c.finalNoticeDate ? ` • Final: ${c.finalNoticeDate}` : ''}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => printNotice(c, c.stage)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                        >
                          <Printer className="w-3 h-3 text-cyan-400" /> Official PDF (N{c.stage})
                        </button>
                        {c.status === 'Active Escalation' && c.stage < 3 && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextStage = (c.stage + 1) as 2 | 3;
                              updateAbscondingCases((prev) =>
                                prev.map((x) =>
                                  x.id === c.id
                                    ? {
                                        ...x,
                                        stage: nextStage,
                                        ...(nextStage === 2 ? { notice2Date: today } : { finalNoticeDate: today }),
                                      }
                                    : x
                                )
                              );
                              toast(`Advanced to Notice ${nextStage}`, `Print & dispatch Notice ${nextStage} for ${c.associateName}.`);
                            }}
                            className="rounded-lg bg-amber-600 hover:bg-amber-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Advance → N{c.stage + 1}
                          </button>
                        )}
                        {c.status === 'Active Escalation' && c.stage === 3 && (
                          <button
                            type="button"
                            onClick={() => escalateToFnf(c)}
                            className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Escalate to F&amp;F
                          </button>
                        )}
                        {c.status === 'Active Escalation' && (
                          <button
                            type="button"
                            onClick={() => {
                              updateAbscondingCases((prev) =>
                                prev.map((x) => (x.id === c.id ? { ...x, status: 'Resumed Duty' } : x))
                              );
                              toast('Closed — Resumed Duty', `${c.associateName} returned to active attendance.`);
                            }}
                            className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Resumed
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'expiries' && (
          <div className="space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const asc = activeAscs.find((a) => a.id === expForm.associateId);
                if (!asc || !expForm.certRef.trim()) {
                  toast('Missing Fields', 'Select an associate and enter certificate/report reference.', 'warning');
                  return;
                }
                updateExpiries((prev) => [
                  {
                    id: `exp-${Date.now()}`,
                    associateId: asc.id,
                    empCode: asc.empCode,
                    associateName: asc.fullName,
                    clientName: asc.clientName,
                    checkType: expForm.checkType,
                    vendorOrAuthority: expForm.vendorOrAuthority.trim() || 'Authorized Agency',
                    issuedDate: expForm.issuedDate,
                    expiryDate: expForm.expiryDate,
                    certRef: expForm.certRef.trim().toUpperCase(),
                  },
                  ...prev,
                ]);
                setExpForm((f) => ({ ...f, certRef: '', vendorOrAuthority: '' }));
                toast('Verification Expiry Logged', `Tracking ${expForm.checkType} for ${asc.fullName}.`);
              }}
              className={`rounded-xl border p-3.5 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end ${bdr}`}
            >
              <div>
                <label className="block text-[10px] font-bold mb-1">Associate *</label>
                <select
                  value={expForm.associateId}
                  onChange={(e) => setExpForm({ ...expForm, associateId: e.target.value })}
                  className={`w-full rounded-xl border px-2 py-1.5 ${inp}`}
                >
                  {activeAscs.map((a) => (
                    <option key={a.id} value={a.id}>{a.fullName}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">Check Type</label>
                <select
                  value={expForm.checkType}
                  onChange={(e) => setExpForm({ ...expForm, checkType: e.target.value as ComplianceCheckType })}
                  className={`w-full rounded-xl border px-2 py-1.5 ${inp}`}
                >
                  <option value="BGV">BGV</option>
                  <option value="Police Verification">Police Verification</option>
                  <option value="Medical Fitness">Medical Fitness</option>
                  <option value="Safety Induction">Safety Induction</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">Cert / Ref # *</label>
                <input
                  required
                  placeholder="PCC-2026-8841"
                  value={expForm.certRef}
                  onChange={(e) => setExpForm({ ...expForm, certRef: e.target.value })}
                  className={`w-full rounded-xl border px-2 py-1.5 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">Authority / Vendor</label>
                <input
                  placeholder="AuthBridge / Police"
                  value={expForm.vendorOrAuthority}
                  onChange={(e) => setExpForm({ ...expForm, vendorOrAuthority: e.target.value })}
                  className={`w-full rounded-xl border px-2 py-1.5 ${inp}`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">Expiry Date *</label>
                <DatePicker
                  value={expForm.expiryDate}
                  onChange={(iso) => setExpForm({ ...expForm, expiryDate: iso })}
                  dark={dark}
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </form>

            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              {expiries.length === 0 ? (
                <div className={`p-6 text-center ${muted}`}>No BGV, Police, or Medical renewals logged yet.</div>
              ) : (
                <table className="w-full text-left text-[11px]">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-3 py-2">Associate</th>
                      <th className="px-2 py-2">Check &amp; Ref</th>
                      <th className="px-2 py-2">Authority</th>
                      <th className="px-2 py-2">Expiry Date</th>
                      <th className="px-2 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40">
                    {expiries.map((ex) => {
                      const st = computeExpiryStatus(ex.expiryDate, today);
                      return (
                        <tr key={ex.id}>
                          <td className="px-3 py-2 font-bold">{ex.associateName} ({ex.empCode})</td>
                          <td className="px-2 py-2">{ex.checkType} • <span className="font-mono text-indigo-400">{ex.certRef}</span></td>
                          <td className="px-2 py-2">{ex.vendorOrAuthority}</td>
                          <td className="px-2 py-2 font-mono">{ex.expiryDate}</td>
                          <td className="px-2 py-2">
                            <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                              st === 'Expired'
                                ? 'bg-rose-500/20 text-rose-300'
                                : st === 'Renewal Due'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-400'
                            }`}>
                              {st}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right">
                            {confirmDelId === ex.id ? (
                              <button
                                type="button"
                                onClick={() => {
                                  updateExpiries((p) => p.filter((x) => x.id !== ex.id));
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
                                onClick={() => setConfirmDelId(ex.id)}
                                className="rounded bg-rose-500/15 p-1 text-rose-400 cursor-pointer"
                                aria-label="Delete Expiry"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {tab === 'naps' && (
          <div className="space-y-3">
            <div className={`text-[11px] rounded-xl border p-3 ${bdr} ${muted}`}>
              Track monthly <strong>Govt. DBT stipend reimbursement</strong> (typically 25% of stipend, capped at ₹1,500/mo under NAPS) for {napsAscs.length} apprentice(s) on rolls across {clients.length} client(s).
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const asc = (napsAscs.length > 0 ? napsAscs : activeAscs).find((a) => a.id === dbtForm.associateId) ?? activeAscs[0];
                if (!asc) return;
                updateDbtEntries((prev) => [
                  {
                    id: `dbt-${Date.now()}`,
                    associateId: asc.id,
                    empCode: asc.empCode,
                    associateName: asc.fullName,
                    clientName: asc.clientName,
                    cycle: activeCycle,
                    totalStipend: Math.max(0, dbtForm.totalStipend),
                    govtDbtShare: Math.min(1_500, Math.max(0, dbtForm.govtDbtShare)),
                    claimStatus: 'Pending',
                    portalRef: dbtForm.portalRef.trim().toUpperCase() || `NAPS-${Date.now().toString().slice(-5)}`,
                  },
                  ...prev,
                ]);
                setDbtForm((f) => ({ ...f, portalRef: '' }));
                toast('DBT Entry Logged', `Logged ${activeCycle} NAPS DBT tracking for ${asc.fullName}.`);
              }}
              className={`rounded-xl border p-3.5 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end ${bdr}`}
            >
              <div>
                <label className="block text-[10px] font-bold mb-1">Apprentice *</label>
                <select
                  value={dbtForm.associateId}
                  onChange={(e) => setDbtForm({ ...dbtForm, associateId: e.target.value })}
                  className={`w-full rounded-xl border px-2.5 py-1.5 ${inp}`}
                >
                  {(napsAscs.length > 0 ? napsAscs : activeAscs).map((a) => (
                    <option key={a.id} value={a.id}>{a.fullName} ({a.category})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">Total Stipend (₹)</label>
                <NumberInput
                  min={0}
                  value={dbtForm.totalStipend}
                  onValueChange={(v) => setDbtForm({ ...dbtForm, totalStipend: Math.max(0, v) })}
                  className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">Govt. DBT Share (Max ₹1,500)</label>
                <NumberInput
                  min={0}
                  max={1500}
                  value={dbtForm.govtDbtShare}
                  onValueChange={(v) => setDbtForm({ ...dbtForm, govtDbtShare: Math.min(1500, Math.max(0, v)) })}
                  className={`w-full rounded-xl border px-2.5 py-1.5 font-mono font-bold ${inp}`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1">Apprenticeship Portal Ref</label>
                <input
                  placeholder="e.g. NAPS-CLAIM-2612"
                  value={dbtForm.portalRef}
                  onChange={(e) => setDbtForm({ ...dbtForm, portalRef: e.target.value })}
                  className={`w-full rounded-xl border px-2.5 py-1.5 font-mono ${inp}`}
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Log DBT
              </button>
            </form>

            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              {dbtEntries.length === 0 ? (
                <div className={`p-6 text-center ${muted}`}>No NAPS/NATS DBT entries recorded yet.</div>
              ) : (
                <table className="w-full text-left text-[11px] font-mono">
                  <thead className={`border-b font-sans ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-3 py-2">Apprentice &amp; Cycle</th>
                      <th className="px-2 py-2 text-right">Stipend</th>
                      <th className="px-2 py-2 text-right">Govt DBT</th>
                      <th className="px-2 py-2 text-right">Net Cost</th>
                      <th className="px-2 py-2">Portal Ref / Status</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40">
                    {dbtEntries.map((d) => (
                      <tr key={d.id}>
                        <td className="px-3 py-2 font-sans font-bold">{d.associateName} • {d.cycle}</td>
                        <td className="px-2 py-2 text-right">{inr(d.totalStipend)}</td>
                        <td className="px-2 py-2 text-right text-teal-400">-{inr(d.govtDbtShare)}</td>
                        <td className="px-2 py-2 text-right font-bold">{inr(Math.max(0, d.totalStipend - d.govtDbtShare))}</td>
                        <td className="px-2 py-2">{d.portalRef} • <strong>{d.claimStatus}</strong></td>
                        <td className="px-3 py-2 text-right font-sans">
                          {d.claimStatus !== 'Credited' && (
                            <button
                              type="button"
                              onClick={() =>
                                updateDbtEntries((prev) =>
                                  prev.map((x) =>
                                    x.id === d.id
                                      ? {
                                          ...x,
                                          claimStatus: x.claimStatus === 'Pending' ? 'Claimed' : 'Credited',
                                          creditedDate: x.claimStatus === 'Claimed' ? today : undefined,
                                        }
                                      : x
                                  )
                                )
                              }
                              className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              {d.claimStatus === 'Pending' ? 'Mark Claimed' : 'Mark Credited'}
                            </button>
                          )}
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
