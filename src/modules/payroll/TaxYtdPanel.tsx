import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, CheckCircle2, Download, Edit3, Lock, Search, Unlock } from 'lucide-react';
import type { Associate, CycleOverridesMap } from '../../types/hrms.types';
import { getFinancialYearLabel, getTodayIso } from '../../config/statutory.config';
import { downloadFile, inr } from '../../engine/formatters';
import {
  computeFyYtdTaxSummary,
  computeNewRegimeAnnualTax,
  computeOldRegimeAnnualTax,
  type TaxDeclaration,
  type TaxRegime,
} from '../../engine/tax.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';
import { notifyAuxStoreChanged } from '../../services/auxiliaryStore';
import { summarizeAssociateProofs, useTaxProofs } from '../../services/finance.store';
import { useTaxRegimeLocks } from '../../services/taxRegimeLock.store';
import { openTaxProofPreview } from '../../services/documentVault';
import { validatePan } from '../../engine/validators.engine';
import { NumberInput } from '../../components/ui/NumberInput';
import { storageRepo } from '../../services/storageRepository';

const TAX_DECL_STORAGE_KEY = 'apxio_tax_declarations_v1';

const loadDeclarations = (): Record<string, TaxDeclaration> => {
  try {
    const raw = storageRepo.getItem(TAX_DECL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TaxDeclaration>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const TaxYtdPanel: React.FC<{
  dark: boolean;
  clientFilter?: string;
  membersOverride?: Associate[];
  cycleOverridesOverride?: CycleOverridesMap;
  fnfLwdMapOverride?: Map<string, string>;
}> = ({
  dark,
  clientFilter = 'ALL',
  membersOverride,
  cycleOverridesOverride,
  fnfLwdMapOverride,
}) => {
  const {
    activeCycle,
    associates: wsAssociates,
    cycleOverrides: wsCycleOverrides,
    fnfLwdMap: wsFnfLwdMap,
    minWagesConfig,
    activeUser,
    logAudit,
    toast,
  } = useWorkspace();
  const associates = membersOverride ?? wsAssociates;
  const cycleOverrides = cycleOverridesOverride ?? wsCycleOverrides;
  const fnfLwdMap = fnfLwdMapOverride ?? wsFnfLwdMap;
  const { proofs, updateProofs } = useTaxProofs();
  const { getTaxRegimeLock, unlockTaxRegime } = useTaxRegimeLocks();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const [declarations, setDeclarations] = useState<Record<string, TaxDeclaration>>(loadDeclarations);
  const [search, setSearch] = useState('');
  const [verifyAscId, setVerifyAscId] = useState<string | null>(null);
  const [rejectDraft, setRejectDraft] = useState<Record<string, string>>({});
  const [editDraft, setEditDraft] = useState<{
    fullName: string;
    empCode: string;
    projectedGross: number;
    projectedEpf: number;
    annualPt: number;
    decl: TaxDeclaration;
  } | null>(null);

  useEffect(() => {
    try {
      storageRepo.setItem(TAX_DECL_STORAGE_KEY, JSON.stringify(declarations));
      notifyAuxStoreChanged(TAX_DECL_STORAGE_KEY);
    } catch {
      // Ignore storage quota issues
    }
  }, [declarations]);

  const scopedAssociates = useMemo(
    () =>
      associates.filter(
        (a) =>
          a.status !== 'Pre-Joining' &&
          (clientFilter === 'ALL' || a.clientId === clientFilter)
      ),
    [associates, clientFilter]
  );

  const ytdRows = useMemo(
    () =>
      computeFyYtdTaxSummary({
        associates: scopedAssociates,
        activeCycle,
        cycleOverrides,
        fnfLwdMap,
        minWagesTable: minWagesConfig.table,
        declarations,
      }),
    [scopedAssociates, activeCycle, cycleOverrides, fnfLwdMap, minWagesConfig.table, declarations]
  );

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ytdRows;
    return ytdRows.filter((r) =>
      `${r.fullName} ${r.empCode} ${r.clientName} ${r.declaration.regime}`.toLowerCase().includes(q)
    );
  }, [ytdRows, search]);

  const fyLabel = getFinancialYearLabel(activeCycle);
  const oldRegimeCount = ytdRows.filter((r) => r.declaration.regime === 'Old').length;
  const totalYtdGross = ytdRows.reduce((s, r) => s + r.ytdGross, 0);
  const totalMonthlyRecTds = ytdRows.reduce((s, r) => s + r.tax.recommendedMonthlyTds, 0);

  const exportYtdCsv = (): void => {
    if (visibleRows.length === 0) {
      toast('No YTD Rows', 'Confirm associates in Associate 360° first.', 'warning');
      return;
    }
    const header =
      'FY,EmpCode,AssociateName,Client,ChosenRegime,YTDGrossINR,YTDEPF_INR,YTDPT_INR,YTDNetINR,PrevEmpIncomeINR,PrevEmpTDSINR,Sec80C,Sec80D,HRAExemption,ProjectedAnnualGrossINR,NewRegimeAnnualTax,OldRegimeAnnualTax,RecommendedRegime,MonthlyTDSINR';
    const lines = visibleRows.map((r) =>
      [
        `"${r.fyLabel}"`,
        r.empCode,
        `"${r.fullName}"`,
        `"${r.clientName}"`,
        r.declaration.regime,
        r.ytdGross,
        r.ytdEpf,
        r.ytdPt,
        r.ytdNet,
        r.declaration.prevEmployerIncome,
        r.declaration.prevEmployerTds,
        r.declaration.sec80C,
        r.declaration.sec80D,
        r.declaration.hraExemption,
        r.projectedAnnualGross,
        r.tax.newRegimeAnnualTax,
        r.tax.oldRegimeAnnualTax,
        r.tax.recommendedRegime,
        r.tax.recommendedMonthlyTds,
      ].join(',')
    );
    downloadFile(
      `Apxio_FY_YTD_Tax_Register_${fyLabel.replace(/\s+/g, '_')}.csv`,
      [header, ...lines].join('\n'),
      'text/csv'
    );
    toast('YTD & Tax Register Exported', `Downloaded ${visibleRows.length} associate row(s) for ${fyLabel}.`);
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <div className="space-y-4">
      {/* Header & Summary */}
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${card}`}>
        <div>
          <div className="text-sm font-extrabold text-indigo-400 flex items-center gap-2">
            <Calculator className="w-4 h-4" />
            Old vs. New Income Tax Regime &amp; {fyLabel} YTD Register (Through {activeCycle})
          </div>
          <p className={`text-xs mt-0.5 ${muted}`}>
            YTD Gross: <strong className="font-mono text-emerald-400">{inr(totalYtdGross)}</strong> •{' '}
            Monthly Rec. TDS: <strong className="font-mono text-amber-400">{inr(totalMonthlyRecTds)}</strong> •{' '}
            Old Regime: <strong>{oldRegimeCount}</strong> / New (115BAC): <strong>{ytdRows.length - oldRegimeCount}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px]">
            <Search className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${muted}`} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search associate / regime..."
              className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs outline-none ${inp}`}
            />
          </div>
          <button
            type="button"
            onClick={exportYtdCsv}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" /> Export YTD (.csv)
          </button>
        </div>
      </div>

      {/* YTD & Regime Table */}
      <div className={`rounded-2xl border overflow-hidden ${card}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className={`border-b ${bdr} ${muted}`}>
              <tr>
                <th className="px-4 py-3">Associate &amp; FY Months</th>
                <th className="px-3 py-3 text-right">YTD Gross / EPF</th>
                <th className="px-3 py-3 text-right">Projected Annual</th>
                <th className="px-3 py-3">Regime &amp; Declarations</th>
                <th className="px-3 py-3 text-right">New vs. Old Annual Tax</th>
                <th className="px-3 py-3 text-right">Monthly TDS</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'} font-mono`}>
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className={`px-4 py-10 text-center font-sans ${muted}`}>
                    No confirmed associates available for FY YTD computation.
                  </td>
                </tr>
              ) : (
                visibleRows.map((r) => {
                  const hasDecl =
                    r.declaration.sec80C > 0 ||
                    r.declaration.sec80D > 0 ||
                    r.declaration.hraExemption > 0 ||
                    r.declaration.prevEmployerIncome > 0;
                  const canSaveBySwitching =
                    r.tax.annualSavings > 0 && r.declaration.regime !== r.tax.recommendedRegime;
                  return (
                    <tr key={r.associateId} className="hover:bg-indigo-500/5">
                      <td className="px-4 py-3 font-sans">
                        <div className="font-bold">
                          {r.fullName}{' '}
                          <span className="font-mono font-normal text-indigo-400">({r.empCode})</span>
                        </div>
                        <div className={`text-[10px] ${muted}`}>
                          {r.clientName} • {r.monthsElapsed}m elapsed / {r.remainingMonths}m left
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="font-bold">{inr(r.ytdGross)}</div>
                        <div className={`text-[10px] ${muted}`}>
                          EPF {inr(r.ytdEpf)} • PT {inr(r.ytdPt)}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="font-bold text-cyan-400">{inr(r.projectedAnnualGross)}</div>
                        {r.declaration.prevEmployerIncome > 0 && (
                          <div className="text-[10px] text-amber-300">
                            Incl. Prev Emp {inr(r.declaration.prevEmployerIncome)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 font-sans">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              r.declaration.regime === 'Old'
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-indigo-500/15 text-indigo-300'
                            }`}
                          >
                            {r.declaration.regime === 'Old' ? 'Old Regime' : 'New (115BAC)'}
                          </span>
                          {getTaxRegimeLock(fyLabel, r.associateId) && (
                            <span
                              title={`Employee-locked on ${getTaxRegimeLock(fyLabel, r.associateId)?.lockedAtIso} (${getTaxRegimeLock(fyLabel, r.associateId)?.declarationRef})`}
                              className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400"
                            >
                              <Lock className="w-2.5 h-2.5" /> Locked
                            </span>
                          )}
                          {canSaveBySwitching && (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                              Save {inr(r.tax.annualSavings)} in {r.tax.recommendedRegime}
                            </span>
                          )}
                        </div>
                        <div className={`text-[10px] mt-0.5 ${muted}`}>
                          {hasDecl
                            ? `80C ${inr(r.declaration.sec80C)} • 80D ${inr(r.declaration.sec80D)} • HRA ${inr(r.declaration.hraExemption)}`
                            : 'No 80C/80D/HRA declared'}
                        </div>
                        {(() => {
                          const ps = summarizeAssociateProofs(proofs, r.associateId);
                          if (ps.total === 0) return null;
                          return (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {ps.verified > 0 && (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                                  ✓ {ps.verified} Verified
                                </span>
                              )}
                              {ps.submitted > 0 && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                                  ⏳ {ps.submitted} Pending
                                </span>
                              )}
                              {ps.rejected > 0 && (
                                <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                                  ✕ {ps.rejected} Rejected
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div>
                          New: <strong>{inr(r.tax.newRegimeAnnualTax)}</strong>
                        </div>
                        <div className={`text-[10px] ${muted}`}>
                          Old: {inr(r.tax.oldRegimeAnnualTax)}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-extrabold text-rose-400">
                        {inr(r.tax.recommendedMonthlyTds)}/mo
                      </td>
                      <td className="px-4 py-3 text-right font-sans">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setVerifyAscId(r.associateId)}
                            className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr} hover:bg-cyan-500/10 text-cyan-300`}
                          >
                            Proofs ({summarizeAssociateProofs(proofs, r.associateId).total})
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setEditDraft({
                                fullName: r.fullName,
                                empCode: r.empCode,
                                projectedGross: r.projectedAnnualGross - r.declaration.prevEmployerIncome,
                                projectedEpf: Math.round((r.ytdEpf / Math.max(1, r.monthsElapsed)) * 12),
                                annualPt: r.ytdPt,
                                decl: { ...r.declaration },
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" /> Declare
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

      {/* MAKER-CHECKER TAX PROOF VERIFICATION MODAL */}
      {verifyAscId && (() => {
        const target = scopedAssociates.find((a) => a.id === verifyAscId);
        if (!target) return null;
        const ascProofs = proofs.filter((p) => p.associateId === verifyAscId);
        const ps = summarizeAssociateProofs(proofs, verifyAscId);
        const today = getTodayIso();

        return (
          <Modal
            title={`Tax Proof Verification — ${target.fullName} (${target.empCode})`}
            subtitle={`${fyLabel} • Verify uploaded 80C / 80D / HRA proofs & sync verified totals into declaration`}
            onClose={() => setVerifyAscId(null)}
            dark={dark}
            maxW="max-w-2xl"
          >
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2 text-[11px] font-mono">
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-400 font-bold">80C: {inr(ps.verified80C)}</span>
                  <span className="rounded bg-cyan-500/15 px-2 py-0.5 text-cyan-300 font-bold">80D: {inr(ps.verified80D)}</span>
                  <span className="rounded bg-indigo-500/15 px-2 py-0.5 text-indigo-300 font-bold">HRA: {inr(ps.verifiedHra)}</span>
                </div>
                {ps.verified > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const curDecl = declarations[verifyAscId] ?? {
                        associateId: verifyAscId,
                        regime: 'Old' as TaxRegime,
                        sec80C: 0,
                        sec80D: 0,
                        hraExemption: 0,
                        otherDeductions: 0,
                        prevEmployerIncome: 0,
                        prevEmployerTds: 0,
                      };
                      setDeclarations((prev) => ({
                        ...prev,
                        [verifyAscId]: {
                          ...curDecl,
                          sec80C: Math.min(150_000, ps.verified80C),
                          sec80D: Math.min(100_000, ps.verified80D),
                          hraExemption: ps.verifiedHra,
                        },
                      }));
                      logAudit(activeUser.fullName, `Synced verified tax proofs into ${target.fullName}'s declaration`);
                      toast('Verified Totals Synced', `Updated ${target.fullName}'s 80C/80D/HRA figures from verified proofs.`);
                    }}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    Apply Verified Totals to Declaration
                  </button>
                )}
              </div>

              {ascProofs.length === 0 ? (
                <div className={`rounded-xl border border-dashed p-6 text-center ${bdr} ${muted}`}>
                  No proofs uploaded in this browser yet. Associates can upload 80C / 80D / HRA receipts from Associate ESS → Payslips &amp; YTD.
                </div>
              ) : (
                <div className="space-y-2 max-h-[50vh] overflow-auto">
                  {ascProofs.map((pf) => {
                    const needsLandlordPan = pf.category === 'HRA Rent' && pf.declaredAmount > 100_000;
                    const panInvalid =
                      needsLandlordPan && !validatePan(pf.landlordPan ?? '', 'any').valid;
                    return (
                      <div key={pf.id} className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="font-bold flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-300">{pf.category}</span>
                              <span>{pf.description}</span>
                              <span className="font-mono text-emerald-400">{inr(pf.declaredAmount)}</span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                                  pf.status === 'Verified'
                                    ? 'bg-emerald-500/20 text-emerald-400'
                                    : pf.status === 'Rejected'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-amber-500/20 text-amber-300'
                                }`}
                              >
                                {pf.status}
                              </span>
                            </div>
                            <div className={`text-[10px] font-mono mt-0.5 ${muted}`}>
                              {pf.fileName ? `${pf.fileName} • ` : ''}Uploaded {pf.uploadedAt}
                              {pf.landlordPan ? ` • Landlord PAN: ${pf.landlordPan}` : ''}
                            </div>
                            {panInvalid && (
                              <div className="text-[10px] font-semibold text-rose-400 mt-0.5">
                                ⚠ HRA &gt; ₹1,00,000/yr legally requires a valid Landlord PAN before approving.
                              </div>
                            )}
                            {pf.rejectReason && pf.status === 'Rejected' && (
                              <div className="text-[10px] text-rose-300 mt-0.5">Reason: {pf.rejectReason}</div>
                            )}
                          </div>
                          {pf.fileName && (
                            <button
                              type="button"
                              onClick={() => void openTaxProofPreview(pf.id)}
                              className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                            >
                              Open File
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-inherit">
                          <input
                            placeholder="Rejection reason (if rejecting)..."
                            value={rejectDraft[pf.id] ?? ''}
                            onChange={(e) => setRejectDraft({ ...rejectDraft, [pf.id]: e.target.value })}
                            className={`flex-1 min-w-[160px] rounded-lg border px-2 py-1 text-[10px] ${inp}`}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              updateProofs((prev) =>
                                prev.map((x) =>
                                  x.id === pf.id
                                    ? {
                                        ...x,
                                        status: 'Verified',
                                        reviewedBy: activeUser.fullName,
                                        reviewedOn: today,
                                        rejectReason: undefined,
                                      }
                                    : x
                                )
                              );
                              logAudit(activeUser.fullName, `Verified tax proof ${pf.category} (${inr(pf.declaredAmount)}) for ${target.fullName}`);
                              toast('Proof Verified', `${pf.category} proof approved.`);
                            }}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Verify / Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const rsn = (rejectDraft[pf.id] ?? '').trim() || 'Illegible or mismatched proof — re-upload';
                              updateProofs((prev) =>
                                prev.map((x) =>
                                  x.id === pf.id
                                    ? {
                                        ...x,
                                        status: 'Rejected',
                                        reviewedBy: activeUser.fullName,
                                        reviewedOn: today,
                                        rejectReason: rsn,
                                      }
                                    : x
                                )
                              );
                              toast('Proof Rejected', `${pf.category} proof returned to associate.`, 'warning');
                            }}
                            className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[10px] font-bold text-rose-300 cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </Modal>
        );
      })()}

      {/* EDIT TAX REGIME & INVESTMENT DECLARATION MODAL */}
      {editDraft && (() => {
        const totalProjected =
          editDraft.projectedGross + Math.max(0, Number(editDraft.decl.prevEmployerIncome) || 0);
        const newCalc = computeNewRegimeAnnualTax(totalProjected);
        const oldCalc = computeOldRegimeAnnualTax(totalProjected, editDraft.annualPt, editDraft.decl);
        const better: TaxRegime = oldCalc.tax < newCalc.tax ? 'Old' : 'New';
        const savings = Math.abs(newCalc.tax - oldCalc.tax);

        return (
          <Modal
            title={`Tax Regime & Declarations — ${editDraft.fullName}`}
            subtitle={`${editDraft.empCode} • ${fyLabel} • Live Old vs. New Regime Comparison`}
            onClose={() => setEditDraft(null)}
            dark={dark}
            maxW="max-w-lg"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setDeclarations((prev) => ({
                  ...prev,
                  [editDraft.decl.associateId]: editDraft.decl,
                }));
                toast(
                  'Tax Declaration Saved',
                  `${editDraft.fullName} set to ${editDraft.decl.regime} Regime for ${fyLabel}.`
                );
                setEditDraft(null);
              }}
              className="space-y-3.5"
            >
              <div>
                {(() => {
                  const empLock = getTaxRegimeLock(fyLabel, editDraft.decl.associateId);
                  const canSwitchRegime = !empLock;
                  return (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <label className={fieldLabelCls}>Selected Income Tax Regime ({fyLabel})</label>
                        {empLock && (
                          <div className="inline-flex items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                              <Lock className="w-3 h-3" /> Employee-Locked ({empLock.declarationRef})
                            </span>
                            {activeUser.role === 'Super Admin' && (
                              <button
                                type="button"
                                onClick={() => {
                                  unlockTaxRegime(fyLabel, editDraft.decl.associateId);
                                  logAudit(
                                    activeUser.fullName,
                                    `Super Admin unlocked ${fyLabel} Tax Regime declaration for ${editDraft.fullName} (${editDraft.empCode})`
                                  );
                                  toast('Tax Regime Unlocked', `${editDraft.fullName} can now be updated for ${fyLabel}.`, 'warning');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                              >
                                <Unlock className="w-3 h-3" /> Unlock (Super Admin)
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {(['New', 'Old'] as const).map((reg) => (
                          <button
                            key={reg}
                            type="button"
                            disabled={!canSwitchRegime}
                            onClick={() => {
                              if (!canSwitchRegime) return;
                              setEditDraft({ ...editDraft, decl: { ...editDraft.decl, regime: reg } });
                            }}
                            className={`rounded-xl border p-2.5 text-left ${
                              canSwitchRegime ? 'cursor-pointer' : 'opacity-65 cursor-not-allowed'
                            } ${
                              editDraft.decl.regime === reg
                                ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                                : `${bdr} ${muted}`
                            }`}
                          >
                            <div className="font-bold text-xs">
                              {reg === 'New' ? 'New Regime (u/s 115BAC)' : 'Old Tax Regime'}
                            </div>
                            <div className="font-mono text-[11px] font-extrabold text-emerald-400 mt-0.5">
                              Annual Tax: {inr(reg === 'New' ? newCalc.tax : oldCalc.tax)}
                            </div>
                          </button>
                        ))}
                      </div>
                    </>
                  );
                })()}
                {savings > 0 && (
                  <div className="mt-1.5 text-[11px] text-emerald-400 font-semibold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {better} Regime saves {inr(savings)}/year on projected gross of {inr(totalProjected)}.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className={`text-[11px] font-bold ${dark ? 'text-slate-300' : 'text-slate-700'}`}>Section 80C (Max ₹1.5L)</label>
                    {editDraft.projectedEpf > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditDraft({
                            ...editDraft,
                            decl: {
                              ...editDraft.decl,
                              sec80C: Math.min(150_000, Math.max(editDraft.decl.sec80C, editDraft.projectedEpf)),
                            },
                          })
                        }
                        className="rounded bg-indigo-500/15 hover:bg-indigo-500/25 px-1.5 py-0.5 text-[9px] font-bold text-indigo-300 cursor-pointer"
                      >
                        + Include EPF ({inr(editDraft.projectedEpf)})
                      </button>
                    )}
                  </div>
                  <NumberInput
                    min={0}
                    max={150000}
                    value={editDraft.decl.sec80C}
                    onValueChange={(__num) =>
                      setEditDraft({
                        ...editDraft,
                        decl: { ...editDraft.decl, sec80C: Math.min(150_000, Math.max(0, __num || 0)) },
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Section 80D Mediclaim (Max ₹1L)</label>
                  <NumberInput
                    min={0}
                    max={100000}
                    value={editDraft.decl.sec80D}
                    onValueChange={(__num) =>
                      setEditDraft({
                        ...editDraft,
                        decl: { ...editDraft.decl, sec80D: Math.min(100_000, Math.max(0, __num || 0)) },
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Annual HRA Exemption (₹)</label>
                  <NumberInput
                    min={0}
                    value={editDraft.decl.hraExemption}
                    onValueChange={(__num) =>
                      setEditDraft({
                        ...editDraft,
                        decl: { ...editDraft.decl, hraExemption: Math.max(0, __num || 0) },
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Other Exemptions (LTA / 80CCD)</label>
                  <NumberInput
                    min={0}
                    value={editDraft.decl.otherDeductions}
                    onValueChange={(__num) =>
                      setEditDraft({
                        ...editDraft,
                        decl: { ...editDraft.decl, otherDeductions: Math.max(0, __num || 0) },
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Previous Employer Income (₹)</label>
                  <NumberInput
                    min={0}
                    value={editDraft.decl.prevEmployerIncome}
                    onValueChange={(__num) =>
                      setEditDraft({
                        ...editDraft,
                        decl: { ...editDraft.decl, prevEmployerIncome: Math.max(0, __num || 0) },
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Previous Employer TDS Paid (₹)</label>
                  <NumberInput
                    min={0}
                    value={editDraft.decl.prevEmployerTds}
                    onValueChange={(__num) =>
                      setEditDraft({
                        ...editDraft,
                        decl: { ...editDraft.decl, prevEmployerTds: Math.max(0, __num || 0) },
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
                <button
                  type="button"
                  onClick={() => setEditDraft(null)}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
                >
                  Save Declaration
                </button>
              </div>
            </form>
          </Modal>
        );
      })()}
    </div>
  );
};