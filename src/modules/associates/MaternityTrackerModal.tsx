import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Baby,
  CheckCircle2,
  Edit3,
  Plus,
  Download,
  Trash2,
} from 'lucide-react';
import { getTodayIso } from '../../config/statutory.config';
import { downloadFile, inr } from '../../engine/formatters';
import {
  STATUTORY_MATERNITY_MEDICAL_BONUS_INR,
  buildRule53WomenRegisterCsv,
  evaluateMaternityCaseCompliance,
} from '../../engine/maternityBenefit.engine';
import {
  calcMaternityReturnIso,
  getMaternityWeeks,
  useMaternityCases,
  type MaternityBenefitType,
  type MaternityCase,
} from '../../services/ops.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker, formatPrettyDate } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { StatusPill } from '../../components/ui/StatusPill';
const BENEFIT_TYPES: MaternityBenefitType[] = [
  '26 Weeks (1st / 2nd Child)',
  '12 Weeks (3rd+ Child / Adoption)',
  '6 Weeks (Miscarriage / Medical)',
];
const getTenureDays = (dojIso?: string): number => {
  if (!dojIso) return 0;
  const start = new Date(`${dojIso}T00:00:00`).getTime();
  if (Number.isNaN(start)) return 0;
  return Math.max(0, Math.floor((Date.now() - start) / 86_400_000));
};
export const MaternityTrackerModal: React.FC<{
  dark: boolean;
  onClose: () => void;
}> = ({ dark, onClose }) => {
  const {
    associates,
    setAssociates,
    patchCycleOverride,
    activeUser,
    logAudit,
    toast,
  } = useWorkspace();
  const { cases, updateCases } = useMaternityCases();
  const { bdr, muted, inp } = getThemeClasses(dark);
  // Eligible pool: Confirmed Female associates (plus any already on Maternity Leave)
  const eligibleAssociates = useMemo(
    () =>
      associates.filter(
        (a) =>
          a.status !== 'Pre-Joining' &&
          a.status !== 'Exited' &&
          (a.gender === 'Female' || a.status === 'Maternity Leave')
      ),
    [associates]
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [form, setForm] = useState<{
    associateId: string;
    benefitType: MaternityBenefitType;
    startDate: string;
    expectedReturnDate: string;
    clientPassThroughBilling: boolean;
    includeMedicalBonus: boolean;
    preDeliveryWeeks: number;
    backfillReqCode: string;
    wfhExtensionApproved: boolean;
    notes: string;
  }>(() => {
    const today = getTodayIso();
    return {
      associateId: eligibleAssociates[0]?.id ?? '',
      benefitType: '26 Weeks (1st / 2nd Child)',
      startDate: today,
      expectedReturnDate: calcMaternityReturnIso(today, 26),
      clientPassThroughBilling: false,
      includeMedicalBonus: true,
      preDeliveryWeeks: 8,
      backfillReqCode: '',
      wfhExtensionApproved: false,
      notes: '',
    };
  });
  const selectedAsc =
    eligibleAssociates.find((a) => a.id === form.associateId) ?? eligibleAssociates[0];
  const tenureDays = getTenureDays(selectedAsc?.continuityDoj || selectedAsc?.joiningDate);
  const meets80Days = tenureDays >= 80;
  const isEsicCovered = Boolean(selectedAsc?.esicNumber || (selectedAsc?.monthlyGross ?? 0) <= 21_000);
  const resetForm = (): void => {
    const today = getTodayIso();
    setEditingId(null);
    setForm({
      associateId: eligibleAssociates[0]?.id ?? '',
      benefitType: '26 Weeks (1st / 2nd Child)',
      startDate: today,
      expectedReturnDate: calcMaternityReturnIso(today, 26),
      clientPassThroughBilling: false,
      includeMedicalBonus: true,
      preDeliveryWeeks: 8,
      backfillReqCode: '',
      wfhExtensionApproved: false,
      notes: '',
    });
  };
  const handleSave = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!selectedAsc) {
      toast('No Eligible Associate', 'No active Female associates found.', 'warning');
      return;
    }
    const weeks = getMaternityWeeks(form.benefitType);
    if (editingId) {
      updateCases((prev) =>
        prev.map((c) =>
          c.id === editingId
            ? {
                ...c,
                benefitType: form.benefitType,
                startDate: form.startDate,
                expectedReturnDate: form.expectedReturnDate,
                durationWeeks: weeks,
                clientPassThroughBilling: form.clientPassThroughBilling,
                payerType: isEsicCovered ? 'ESIC' : 'Employer',
                medicalBonusInr: !isEsicCovered && form.includeMedicalBonus ? STATUTORY_MATERNITY_MEDICAL_BONUS_INR : 0,
                preDeliveryWeeks: Math.max(0, Math.min(8, Number(form.preDeliveryWeeks) || 0)),
                backfillReqCode: form.backfillReqCode.trim().toUpperCase() || undefined,
                wfhExtensionApproved: form.wfhExtensionApproved,
                notes: form.notes.trim() || undefined,
              }
            : c
        )
      );
      toast('Maternity Case Updated', `Updated schedule for ${selectedAsc.fullName}.`);
      resetForm();
      return;
    }
    const created: MaternityCase = {
      id: `mat-${Date.now()}`,
      associateId: selectedAsc.id,
      empCode: selectedAsc.empCode,
      associateName: selectedAsc.fullName,
      clientId: selectedAsc.clientId,
      clientName: selectedAsc.clientName,
      benefitType: form.benefitType,
      startDate: form.startDate,
      expectedReturnDate: form.expectedReturnDate,
      durationWeeks: weeks,
      worked80DaysVerified: meets80Days,
      clientPassThroughBilling: form.clientPassThroughBilling,
      payerType: isEsicCovered ? 'ESIC' : 'Employer',
      medicalBonusInr: !isEsicCovered && form.includeMedicalBonus ? STATUTORY_MATERNITY_MEDICAL_BONUS_INR : 0,
      preDeliveryWeeks: Math.max(0, Math.min(8, Number(form.preDeliveryWeeks) || 0)),
      backfillReqCode: form.backfillReqCode.trim().toUpperCase() || undefined,
      nursingBreaksEnabled: true,
      wfhExtensionApproved: form.wfhExtensionApproved,
      status: 'Active',
      notes: form.notes.trim() || undefined,
    };
    updateCases((prev) => [created, ...prev]);
    // Auto-set Associate status to 'Maternity Leave' & zero Billable Days if agency-absorbed
    setAssociates((prev) =>
      prev.map((a) => (a.id === selectedAsc.id ? { ...a, status: 'Maternity Leave' } : a))
    );
    if (!form.clientPassThroughBilling) {
      patchCycleOverride(selectedAsc.id, { billableDays: 0 });
    }
    logAudit(
      activeUser.fullName,
      `Logged ${weeks}-week Maternity Leave for ${selectedAsc.fullName} (${form.startDate} → ${form.expectedReturnDate})`
    );
    toast(
      'Maternity Leave Activated',
      `${selectedAsc.fullName} moved to Maternity Leave (${weeks} wks). ${
        form.clientPassThroughBilling ? 'Client pass-through enabled.' : 'Billable days set to 0 (Agency absorbed).'
      }`
    );
    resetForm();
  };
  const markCompleted = (c: MaternityCase): void => {
    updateCases((prev) =>
      prev.map((x) => (x.id === c.id ? { ...x, status: 'Completed' } : x))
    );
    setAssociates((prev) =>
      prev.map((a) => (a.id === c.associateId ? { ...a, status: 'Active' } : a))
    );
    logAudit(activeUser.fullName, `Completed Maternity Leave & reactivated ${c.associateName}`);
    toast('Returned to Active Duty', `${c.associateName} restored to Active status.`);
  };
  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  return (
    <Modal
      title="26-Week Maternity Benefit Tracker (Maternity Benefit Act, 1961)"
      subtitle="Tracks 80-day statutory eligibility, return dates, Client Pass-Through vs. Agency-Absorbed billing & Associate status"
      onClose={onClose}
      dark={dark}
      maxW="max-w-3xl"
    >
      <div className="space-y-4">
        {eligibleAssociates.length === 0 ? (
          <div className={`rounded-xl border border-dashed p-6 text-center text-xs ${bdr} ${muted}`}>
            No active Female associates found in Associate 360°. Onboard a confirmed Female associate to track Maternity Benefits.
          </div>
        ) : (
          <form onSubmit={handleSave} className={`rounded-xl border p-4 space-y-3 ${bdr}`}>
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-violet-400 flex items-center gap-1.5">
                <Baby className="w-4 h-4" />
                {editingId ? 'Edit Maternity Leave Case' : 'Log New Maternity Leave'}
              </span>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-[11px] font-bold text-amber-400 hover:underline cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Female Associate *</label>
                <select
                  disabled={Boolean(editingId)}
                  value={selectedAsc?.id ?? ''}
                  onChange={(e) => setForm({ ...form, associateId: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  {eligibleAssociates.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fullName} ({a.empCode}) — {a.clientName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>Statutory Benefit Category *</label>
                <select
                  value={form.benefitType}
                  onChange={(e) => {
                    const bt = e.target.value as MaternityBenefitType;
                    const wks = getMaternityWeeks(bt);
                    setForm((f) => ({
                      ...f,
                      benefitType: bt,
                      expectedReturnDate: calcMaternityReturnIso(f.startDate, wks),
                    }));
                  }}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  {BENEFIT_TYPES.map((bt) => (
                    <option key={bt} value={bt}>
                      {bt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>Maternity Start Date *</label>
                <DatePicker
                  value={form.startDate}
                  onChange={(iso) => {
                    const wks = getMaternityWeeks(form.benefitType);
                    setForm((f) => ({
                      ...f,
                      startDate: iso,
                      expectedReturnDate: calcMaternityReturnIso(iso, wks),
                    }));
                  }}
                  dark={dark}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Expected Return Date (Auto-Calc)</label>
                <DatePicker
                  value={form.expectedReturnDate}
                  min={form.startDate}
                  onChange={(iso) => setForm({ ...form, expectedReturnDate: iso })}
                  dark={dark}
                />
              </div>
            </div>
            {/* Live Statutory Eligibility Checks */}
            <div className="flex flex-wrap gap-2 text-[11px]">
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold ${
                  meets80Days
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-amber-500/15 text-amber-300'
                }`}
              >
                {meets80Days ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5" />
                )}
                Tenure: {tenureDays}d ({meets80Days ? 'Meets 80-Day Law' : '< 80 Days Statutory Min'})
              </span>
              {isEsicCovered && (
                <span className="rounded-lg bg-cyan-500/15 px-2.5 py-1 font-bold text-cyan-300">
                  ℹ ESIC-Covered: Maternity Benefit paid directly by ESIC (not Agency Payroll)
                </span>
              )}
            </div>
            {selectedAsc && (() => {
              const evalRes = evaluateMaternityCaseCompliance({
                associate: selectedAsc,
                benefitType: form.benefitType,
                tenureDays,
                preDeliveryWeeks: form.preDeliveryWeeks,
                includeMedicalBonus: form.includeMedicalBonus,
              });
              return (
                <div className={`rounded-xl border p-2.5 text-[11px] flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                  <span>
                    <strong>Benefit Payer:</strong>{' '}
                    <span className={evalRes.payerType === 'ESIC' ? 'text-cyan-400 font-bold' : 'text-indigo-400 font-bold'}>
                      {evalRes.payerType}
                    </span>{' '}
                    • Medical Bonus: <strong className="font-mono">{inr(evalRes.medicalBonusInr)}</strong>
                    {evalRes.payerType === 'Employer' && (
                      <> • Pre-Delivery Adv: <strong className="font-mono">{inr(evalRes.advanceInstallmentInr)}</strong></>
                    )}
                  </span>
                  {evalRes.warnings.length > 0 && (
                    <span className="text-amber-300 font-semibold">{evalRes.warnings[0]}</span>
                  )}
                </div>
              );
            })()}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
              <label className={`flex items-center gap-2 rounded-xl border px-3 py-2 cursor-pointer ${bdr}`}>
                <input
                  type="checkbox"
                  checked={form.clientPassThroughBilling}
                  onChange={(e) => setForm({ ...form, clientPassThroughBilling: e.target.checked })}
                />
                <span>Client Pass-Through Billing</span>
              </label>
              <label className={`flex items-center gap-2 rounded-xl border px-3 py-2 cursor-pointer ${bdr}`}>
                <input
                  type="checkbox"
                  disabled={isEsicCovered}
                  checked={!isEsicCovered && form.includeMedicalBonus}
                  onChange={(e) => setForm({ ...form, includeMedicalBonus: e.target.checked })}
                />
                <span>₹3,500 Medical Bonus (Sec. 64)</span>
              </label>
              <label className={`flex items-center gap-2 rounded-xl border px-3 py-2 cursor-pointer ${bdr}`}>
                <input
                  type="checkbox"
                  checked={form.wfhExtensionApproved}
                  onChange={(e) => setForm({ ...form, wfhExtensionApproved: e.target.checked })}
                />
                <span>Post-RTW WFH (Sec. 60(5))</span>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Pre-Delivery Weeks (Max 8w)</label>
                <input
                  type="number"
                  min={0}
                  max={8}
                  value={form.preDeliveryWeeks}
                  onChange={(e) => setForm({ ...form, preDeliveryWeeks: Math.max(0, Math.min(8, Number(e.target.value) || 0)) })}
                  className={`w-full rounded-xl border px-3 py-1.5 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Backfill Requisition Ref (Optional)</label>
                <input
                  placeholder="e.g. REQ-2701-4"
                  value={form.backfillReqCode}
                  onChange={(e) => setForm({ ...form, backfillReqCode: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-1.5 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Medical / Handover Notes</label>
                <input
                  placeholder="Optional remarks"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-1.5 ${inp}`}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={cases.length === 0}
                onClick={() => {
                  downloadFile(
                    `Rule53_FormXXIII_Maternity_Register_${getTodayIso()}.csv`,
                    buildRule53WomenRegisterCsv(cases),
                    'text/csv'
                  );
                  toast('Rule 53 / Form XXIII Exported', `Exported ${cases.length} maternity case(s) in Central Rules 2026 format.`);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer disabled:opacity-40 ${bdr} text-emerald-400`}
              >
                <Download className="w-3.5 h-3.5" /> Export Rule 53 / Form XXIII (.csv)
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {editingId ? 'Save Changes' : 'Activate Maternity Leave'}
              </button>
            </div>
          </form>
        )}
        {/* Active & Completed Maternity Cases */}
        <div className={`rounded-xl border overflow-hidden ${bdr}`}>
          <table className="w-full text-left text-xs">
            <thead className={`border-b ${bdr} ${muted}`}>
              <tr>
                <th className="px-3.5 py-2.5">Associate &amp; Client</th>
                <th className="px-3 py-2.5">Period &amp; Duration</th>
                <th className="px-3 py-2.5">Billing Mode</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3.5 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/40">
              {cases.length === 0 ? (
                <tr>
                  <td colSpan={5} className={`px-4 py-8 text-center ${muted}`}>
                    No maternity leave cases logged yet.
                  </td>
                </tr>
              ) : (
                cases.map((c) => (
                  <tr key={c.id} className="hover:bg-indigo-500/5">
                    <td className="px-3.5 py-2.5">
                      <div className="font-bold">
                        {c.associateName}{' '}
                        <span className="font-mono font-normal text-indigo-400">({c.empCode})</span>
                      </div>
                      <div className={`text-[10px] ${muted}`}>{c.clientName}</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono">
                      <div>
                        {formatPrettyDate(c.startDate)} → {formatPrettyDate(c.expectedReturnDate)}
                      </div>
                      <div className={`font-sans text-[10px] ${muted}`}>{c.benefitType}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                          c.clientPassThroughBilling
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {c.clientPassThroughBilling ? 'Client Pass-Through' : 'Agency Absorbed (0 Bill)'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusPill status={c.status === 'Active' ? 'Maternity Leave' : 'Active'} />
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(c.id);
                            setForm({
                              associateId: c.associateId,
                              benefitType: c.benefitType,
                              startDate: c.startDate,
                              expectedReturnDate: c.expectedReturnDate,
                              clientPassThroughBilling: c.clientPassThroughBilling,
                              includeMedicalBonus: (c.medicalBonusInr ?? 0) > 0,
                              preDeliveryWeeks: c.preDeliveryWeeks ?? 8,
                              backfillReqCode: c.backfillReqCode ?? '',
                              wfhExtensionApproved: Boolean(c.wfhExtensionApproved),
                              notes: c.notes ?? '',
                            });
                          }}
                          className={`rounded-lg border p-1 cursor-pointer ${bdr}`}
                          title="Edit Maternity Case"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                        </button>
                        {c.status === 'Active' && (
                          <button
                            type="button"
                            onClick={() => markCompleted(c)}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Return
                          </button>
                        )}
                        {confirmDeleteId === c.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              updateCases((prev) => prev.filter((x) => x.id !== c.id));
                              setConfirmDeleteId(null);
                              toast('Maternity Case Deleted', `Removed record for ${c.associateName}.`, 'warning');
                            }}
                            onBlur={() => setConfirmDeleteId(null)}
                            className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Confirm?
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(c.id)}
                            className="rounded-lg bg-rose-500/15 p-1 text-rose-400 cursor-pointer"
                            title="Delete Entry"
                            aria-label="Delete Maternity Case"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
};