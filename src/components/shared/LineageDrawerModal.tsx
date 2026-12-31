import React, { useMemo } from 'react';
import { ArrowRight, Banknote, Building2, FileText, GitCommitHorizontal, ShieldCheck } from 'lucide-react';
import type { Associate } from '../../types/hrms.types';
import { inr } from '../../engine/formatters';
import { getInvoiceFinancials } from '../../engine/billing.engine';
import { useBankUtrStamps } from '../../services/finance.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../ui/Modal';

export interface LineageDrawerModalProps {
  dark: boolean;
  associate: Associate;
  onClose: () => void;
}

/**
 * Functional 3D Lineage Dimension Drawer:
 * Traces Payroll -> Statutory (EPF/ESIC/PT/LWF/TDS) -> Client Invoice -> CN/DN -> Bank NEFT UTR
 * for any associate in the active cycle.
 */
export const LineageDrawerModal: React.FC<LineageDrawerModalProps> = ({
  dark,
  associate,
  onClose,
}) => {
  const { activeCycle, payrollMap, invoices, notes } = useWorkspace();
  const { getUtrStamp } = useBankUtrStamps();
  const { bdr, muted } = getThemeClasses(dark);

  const pr = payrollMap.get(associate.id);
  const utr = getUtrStamp(activeCycle, associate.empCode);

  const linkedInvoices = useMemo(
    () =>
      invoices.filter(
        (inv) =>
          inv.billingMonth === activeCycle &&
          (inv.sourceIds?.includes(associate.id) || inv.clientId === associate.clientId)
      ),
    [invoices, activeCycle, associate.id, associate.clientId]
  );

  const linkedNotes = useMemo(() => {
    const invIds = new Set(linkedInvoices.map((i) => i.id));
    return notes.filter((n) => invIds.has(n.invoiceId));
  }, [notes, linkedInvoices]);

  return (
    <Modal
      title={`End-to-End Financial Lineage — ${associate.fullName}`}
      subtitle={`${associate.empCode || associate.applicationRef} • ${associate.clientName} • Cycle: ${activeCycle}`}
      onClose={onClose}
      dark={dark}
      maxW="max-w-3xl"
    >
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono apx-tabular">
          <div className={`rounded-xl border p-3 space-y-1 ${bdr}`}>
            <div className="font-sans font-extrabold text-indigo-400 flex items-center gap-1">
              <GitCommitHorizontal className="w-3.5 h-3.5" /> 1. Payroll
            </div>
            <div className="text-sm font-extrabold">{pr ? inr(pr.earnedGross) : '—'}</div>
            <div className={`font-sans text-[10px] ${muted}`}>
              {pr ? `${pr.payableDays}/${pr.totalDays}d • Net ${inr(pr.netTakeHome)}` : 'No payroll row'}
            </div>
          </div>

          <div className={`rounded-xl border p-3 space-y-1 ${bdr}`}>
            <div className="font-sans font-extrabold text-cyan-400 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> 2. Statutory
            </div>
            <div className="text-sm font-extrabold">
              {pr
                ? inr(
                    pr.epfEmployee +
                      pr.epfEmployer +
                      pr.edliAndAdmin +
                      pr.esicEmployee +
                      pr.esicEmployer +
                      pr.professionalTax +
                      pr.lwfEmployee +
                      pr.lwfEmployer +
                      pr.tdsEstimated
                  )
                : '—'}
            </div>
            <div className={`font-sans text-[10px] ${muted}`}>
              {pr ? `EPF ${inr(pr.epfEmployee + pr.epfEmployer)} • PT ${inr(pr.professionalTax)} • TDS ${inr(pr.tdsEstimated)}` : '—'}
            </div>
          </div>

          <div className={`rounded-xl border p-3 space-y-1 ${bdr}`}>
            <div className="font-sans font-extrabold text-violet-400 flex items-center gap-1">
              <FileText className="w-3.5 h-3.5" /> 3. Client Billing
            </div>
            <div className="text-sm font-extrabold">{linkedInvoices.length} Inv / {linkedNotes.length} CN-DN</div>
            <div className={`font-sans text-[10px] ${muted}`}>
              {pr ? `Billable ${inr(pr.billAmount)} (${pr.grossMarginPercent}% margin)` : '—'}
            </div>
          </div>

          <div className={`rounded-xl border p-3 space-y-1 ${bdr}`}>
            <div className="font-sans font-extrabold text-emerald-400 flex items-center gap-1">
              <Banknote className="w-3.5 h-3.5" /> 4. Bank Payout
            </div>
            <div className="text-sm font-extrabold">
              {utr ? utr.status : pr?.salaryHold ? 'ON HOLD' : 'Pending UTR'}
            </div>
            <div className={`font-sans text-[10px] ${muted}`}>
              {utr ? `UTR: ${utr.utrRef}` : `A/C ••••${associate.bankAccountLast4 || '0000'}`}
            </div>
          </div>
        </div>

        <div className={`rounded-xl border p-3.5 space-y-2 ${bdr}`}>
          <div className="font-extrabold text-indigo-400 flex items-center gap-1.5">
            <Building2 className="w-4 h-4" /> Linked Client Invoices &amp; Adjustments ({activeCycle})
          </div>
          {linkedInvoices.length === 0 ? (
            <div className={`text-[11px] ${muted}`}>
              No client invoice raised yet for {associate.clientName} in {activeCycle}.
            </div>
          ) : (
            <div className="space-y-1.5">
              {linkedInvoices.map((inv) => {
                const fin = getInvoiceFinancials(inv, notes);
                return (
                  <div
                    key={inv.id}
                    className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${bdr}`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-indigo-300">{inv.invoiceNo}</span>
                      <ArrowRight className="w-3 h-3 opacity-50" />
                      <span className={muted}>{inv.category} • {fin.workflowStage}</span>
                    </div>
                    <div className="font-mono font-bold apx-tabular">
                      Total {inr(inv.totalAmount)} • Outstanding{' '}
                      <span className={fin.outstanding > 0 ? 'text-amber-400' : 'text-emerald-400'}>
                        {inr(fin.outstanding)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
