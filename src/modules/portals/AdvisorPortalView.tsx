import React, { useState } from 'react';
import {
  Award,
  CheckCircle2,
  FileCheck2,
  FileText,
  Landmark,
  LifeBuoy,
  LogOut,
  Plus,
  Receipt,
  ShieldCheck,
  Upload,
  Wallet,
} from 'lucide-react';
import { getFinancialYearLabel, getFyQuarterLabel, getTodayIso } from '../../config/statutory.config';
import { buildConsultancyAgreementText, computeConsultantPayout } from '../../engine/internalAndConsultant.engine';
import { downloadAdvisorFyTaxPackZip } from '../../engine/essBulkExport.engine';
import { downloadFile, inr } from '../../engine/formatters';
import { maskBankAccount } from '../../engine/validators.engine';
import { mintId } from '../../engine/idGenerator';
import { useConsultants, type AdvisorInvoiceRecord, type AdvisorReimbursementCategory, type AdvisorReimbursementRecord } from '../../services/consultants.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
import { StatusPill } from '../../components/ui/StatusPill';
import { DpdpFirstLoginGate } from '../../components/shared/DpdpFirstLoginGate';
import { PortalShell } from '../../components/shared/PortalShell';
import { PortalTicketsPanel } from '../../components/shared/PortalTicketsPanel';
import { PortalProfileChangePanel } from '../../components/shared/PortalProfileChangePanel';
import { DocumentVaultPanel } from '../../components/shared/DocumentVaultPanel';
import { storageRepo } from '../../services/storageRepository';
type AdvisorPillar =
  | 'pay_tax'
  | 'reimbursements'
  | 'engagement'
  | 'docs_letters'
  | 'bank_assets'
  | 'helpdesk'
  | 'exit';
export const AdvisorPortalView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const { activeCycle, activeUser, clients, agencyProfile, raiseFlag, flags, toast } = useWorkspace();
  const { advisors, invoices, reimbursements, updateBundle } = useConsultants();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const [selectedId, setSelectedId] = useState<string>(() => advisors[0]?.id ?? '');
  const activeAdvisor = advisors.find((a) => a.id === selectedId) ?? advisors[0];
  const [pillar, setPillar] = useState<AdvisorPillar>('pay_tax');
  const [paySub, setPaySub] = useState<'invoices' | 'form16a'>('invoices');
  const [docsSub, setDocsSub] = useState<'agreements' | 'kyc_tax' | 'vault'>('agreements');
  const [deliverables, setDeliverables] = useState('');
  const [reimbCategory, setReimbCategory] = useState<AdvisorReimbursementCategory>('Travel & Conveyance');
  const [reimbDate, setReimbDate] = useState(getTodayIso());
  const [reimbAmount, setReimbAmount] = useState<string>('');
  const [reimbNote, setReimbNote] = useState('');
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [reimbFile, setReimbFile] = useState<File | null>(null);
  const [signedAgreements, setSignedAgreements] = useState<Record<string, string>>(() => {
    try {
      const raw = storageRepo.getItem('apxio_advisor_signed_agreements_v1');
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const [closureDate, setClosureDate] = useState(getTodayIso());
  const [closureNote, setClosureNote] = useState('');
  if (!activeAdvisor) {
    return (
      <div className={`rounded-2xl border p-10 text-center space-y-2 ${card}`}>
        <Award className="w-8 h-8 text-cyan-400 mx-auto" />
        <div className="font-bold">Advisor Portal</div>
        <div className={`text-xs ${muted}`}>
          No advisors registered yet. Add independent consultants under <strong>Agency Ops → Advisors</strong>.
        </div>
      </div>
    );
  }
  const preview = computeConsultantPayout(activeAdvisor, activeCycle, undefined, {
      client: clients.find((c) => c.id === activeAdvisor.clientId),
      reimbursementAmount: 0,
    });
  const myInvoices = invoices.filter((i) => i.advisorId === activeAdvisor.id);
  const myReimbursements = reimbursements.filter((r) => r.advisorId === activeAdvisor.id);
  const myTicketCount = flags.filter(
    (f) => f.linkedEntityRef === preview.empCode || f.linkedEntityRef === activeAdvisor.id
  ).length;
  const totalPaid = myInvoices.filter((i) => i.status === 'Paid').reduce((s, i) => s + i.netPayable, 0);
  const totalTds = myInvoices.reduce((s, i) => s + i.tdsAmount, 0);
  const mappedClientLabel =
    activeAdvisor.clientId && activeAdvisor.clientId !== 'INTERNAL'
      ? `Mapped Client: ${activeAdvisor.clientName}`
      : 'Internal Advisory Desk';
  const vaultDocs = [
    { key: 'panCard', label: 'PAN Card', ok: Boolean(activeAdvisor.docs?.panCard || activeAdvisor.panNumber) },
    { key: 'cancelledCheque', label: 'Cancelled Cheque / Bank Proof', ok: Boolean(activeAdvisor.docs?.cancelledCheque || activeAdvisor.bankAccountNumber) },
    { key: 'gstCert', label: 'GST Registration Certificate', ok: Boolean(!activeAdvisor.consultantGstRegistered || activeAdvisor.consultantGstin) },
    { key: 'agreement', label: 'Signed Consultancy Agreement', ok: Boolean(signedAgreements[activeAdvisor.id]) },
  ];
  const tabs = [
    { key: 'pay_tax' as const, label: `1. Pay & Tax (${myInvoices.length})`, icon: <Wallet className="w-3.5 h-3.5" /> },
    { key: 'reimbursements' as const, label: `2. Reimbursement (${myReimbursements.length})`, icon: <Receipt className="w-3.5 h-3.5" /> },
    { key: 'engagement' as const, label: '3. Engagement & Deliverables', icon: <Award className="w-3.5 h-3.5" /> },
    { key: 'docs_letters' as const, label: '4. Letters & Vault', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
    { key: 'helpdesk' as const, label: `5. Helpdesk (${myTicketCount})`, icon: <LifeBuoy className="w-3.5 h-3.5" /> },
    { key: 'exit' as const, label: '6. Exit', icon: <LogOut className="w-3.5 h-3.5" /> },
    { key: 'bank_assets' as const, label: '7. Profile & Asset', icon: <Landmark className="w-3.5 h-3.5" /> },
  ];
  const subPills =
    pillar === 'pay_tax'
      ? [
          { key: 'invoices', label: `Retainer Invoices (${myInvoices.length})`, active: paySub === 'invoices', onClick: () => setPaySub('invoices') },
          { key: 'form16a', label: 'Quarterly Form 131 (ex-16A • 194J)', active: paySub === 'form16a', onClick: () => setPaySub('form16a') },
        ]
      : pillar === 'docs_letters'
      ? [
          { key: 'agreements', label: 'Consultancy Agreement & NDA', active: docsSub === 'agreements', onClick: () => setDocsSub('agreements') },
          { key: 'kyc_tax', label: `KYC & Tax Checklist (${vaultDocs.filter((d) => d.ok).length}/${vaultDocs.length})`, active: docsSub === 'kyc_tax', onClick: () => setDocsSub('kyc_tax') },
          { key: 'vault', label: 'Document Vault (Uploads)', active: docsSub === 'vault', onClick: () => setDocsSub('vault') },
        ]
      : undefined;
  const mobileNavItems = [
    { id: 'pay_tax', label: 'Pay & Tax', icon: <Wallet className="w-4 h-4" />, active: pillar === 'pay_tax', badge: myInvoices.filter((i) => i.status === 'Submitted').length, onClick: () => setPillar('pay_tax') },
    { id: 'engagement', label: 'Engage', icon: <Award className="w-4 h-4" />, active: pillar === 'engagement', onClick: () => setPillar('engagement') },
    { id: 'docs_letters', label: 'Vault', icon: <ShieldCheck className="w-4 h-4" />, active: pillar === 'docs_letters', onClick: () => setPillar('docs_letters') },
    { id: 'helpdesk', label: 'Help', icon: <LifeBuoy className="w-4 h-4" />, active: pillar === 'helpdesk', badge: myTicketCount, onClick: () => setPillar('helpdesk') },
    { id: 'bank_assets', label: 'Profile', icon: <Landmark className="w-4 h-4" />, active: pillar === 'bank_assets' || pillar === 'exit', onClick: () => setPillar('bank_assets') },
  ];
  return (
    <>
      <PortalShell<AdvisorPillar>
        dark={dark}
        icon={<Award className="w-5 h-5" />}
        avatarInitials={activeAdvisor.fullName.slice(0, 2).toUpperCase()}
        title={activeAdvisor.fullName}
        statusText={activeAdvisor.status}
        idBadgeText={`ID: ${preview.empCode}`}
        badgeText={mappedClientLabel}
        badgeCls="bg-cyan-500/15 text-cyan-300"
        subtitle={`${activeAdvisor.role} • ${mappedClientLabel} (${activeAdvisor.state})${activeAdvisor.mobileNumber ? ` • +91 ${activeAdvisor.mobileNumber}` : ''}`}
        highlights={[
          'Submit monthly deliverable retainer invoices & track approval/UTR status live',
          'Track quarterly Form 131 (ex-Form 16A) TDS certificates under ITA 2025 / Sec. 194J',
          'Download & e-Sign your Consultancy Agreement / NDA and upload KYC & Bank proofs in Document Vault',
          'Request Bank / Profile updates or initiate formal Contract Closure notices',
        ]}
        idCardLabel="Digital ID Card"
        headerRight={
          activeUser.role === 'Super Admin' && advisors.length > 1 ? (
            <div className="flex items-center gap-2">
              <span className={`text-[11px] font-bold hidden sm:inline ${muted}`}>Preview Advisor:</span>
              <SearchableSelect
                ariaLabel="Preview Advisor"
                value={activeAdvisor.id}
                onChange={setSelectedId}
                dark={dark}
                searchPlaceholder="Search ID, name or role..."
                className="w-full sm:w-64"
                options={advisors.map((a) => ({
                  value: a.id,
                  label: `${a.fullName} (${a.empCode || 'ADV'})`,
                  sublabel: `${a.role} • ${a.state}`,
                  badge: a.status,
                }))}
              />
            </div>
          ) : undefined
        }
        kpis={[
          { label: 'Monthly Retainer', value: inr(preview.retainerFee), sub: activeAdvisor.consultantGstRegistered ? '+18% GST Applicable' : 'Non-GST Retainer', accent: 'text-cyan-400' },
          { label: 'Total Paid (Net)', value: inr(totalPaid), sub: `${myInvoices.filter((i) => i.status === 'Paid').length} paid invoice(s)`, accent: 'text-emerald-400' },
          { label: 'TDS Deducted (194J)', value: inr(totalTds), sub: `Rate ${preview.tds194jRate}% u/s 194J`, accent: 'text-amber-400' },
          { label: 'Contract Valid Till', value: activeAdvisor.contractEndDate, sub: mappedClientLabel, accent: 'text-indigo-400' },
        ]}
        tabs={tabs}
        activeTab={pillar}
        onTabChange={setPillar}
        subPills={subPills}
        activeTabCls="bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow"
        mobileNavItems={mobileNavItems}
        mobileAriaLabel="Advisor Portal Navigation"
      >
        <DpdpFirstLoginGate
          dark={dark}
          subjectId={activeAdvisor.id}
          subjectRef={preview.empCode || activeAdvisor.id}
          subjectName={activeAdvisor.fullName}
          portalType="advisor"
        >
        {pillar === 'pay_tax' && paySub === 'invoices' && (
          <div className="space-y-4">
            <div className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${card}`}>
              <div>
                <div className="font-extrabold text-cyan-400">FY CA Tax &amp; Retainer Pack ({getFinancialYearLabel(activeCycle)})</div>
                <div className={`text-[10px] ${muted}`}>
                  Bundles all monthly retainer invoices, Form 131 (ex-16A) summary CSV, reimbursements &amp; signed consultancy agreement in one ZIP.
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const fy = getFinancialYearLabel(activeCycle);
                  const res = downloadAdvisorFyTaxPackZip({
                    advisor: activeAdvisor,
                    invoices: myInvoices,
                    reimbursements: myReimbursements,
                    agreementText: buildConsultancyAgreementText(activeAdvisor, agencyProfile),
                    fyLabel: fy,
                  });
                  toast('FY Advisor Tax Pack Downloaded', `${res.invoiceCount} invoice(s) bundled in ${res.filename}.`);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 px-3.5 py-2 text-xs font-bold text-white shadow cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> Download FY Tax Pack (.zip)
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const alreadyActive = myInvoices.some(
                  (i) => i.cycle === activeCycle && i.status !== 'Rejected'
                );
                if (alreadyActive) {
                  toast(
                    'Invoice Already Submitted',
                    `An active retainer invoice for ${activeCycle} is already submitted. Duplicate claims are blocked.`,
                    'warning'
                  );
                  return;
                }
                if (!invoiceFile) {
                  toast(
                    'Invoice Document Required',
                    'Please upload your signed invoice PDF / image before claiming monthly fees.',
                    'warning'
                  );
                  return;
                }
                const summaryBase = deliverables.trim() || `Advisory deliverables for ${activeCycle}`;
                const inv: AdvisorInvoiceRecord = {
                  id: mintId('adv-inv'),
                  advisorId: activeAdvisor.id,
                  advisorName: activeAdvisor.fullName,
                  cycle: activeCycle,
                  invoiceNo: `INV-${preview.empCode}-${activeCycle.replace(/\s+/g, '').toUpperCase()}-${myInvoices.length + 1}`,
                  invoiceDate: getTodayIso(),
                  deliverableSummary: `${summaryBase} [Invoice File: ${invoiceFile.name}]`,
                  retainerFee: preview.retainerFee,
                  gstAmount: preview.gstAmount,
                  grossInvoiceValue: preview.grossInvoiceValue,
                  tdsRate: preview.tds194jRate,
                  tdsAmount: preview.tds194jAmount,
                  netPayable: preview.netPayable,
                  clientServiceFee: preview.clientServiceFee,
                  reimbursementServiceFee: preview.reimbursementServiceFee,
                  clientBillableTotal: preview.clientBillableTotal,
                  status: 'Submitted',
                  form16AQuarter: getFyQuarterLabel(activeCycle),
                  form16AStatus: 'Pending',
                };
                updateBundle((p) => ({ ...p, invoices: [inv, ...p.invoices] }));
                setDeliverables('');
                setInvoiceFile(null);
                toast('Invoice Submitted', `${inv.invoiceNo} with ${invoiceFile.name} submitted for approval (${inr(inv.netPayable)} net).`);
              }}
              className={`rounded-2xl border p-4 space-y-3 ${card}`}
            >
              <div className="text-xs font-extrabold text-cyan-400 flex items-center gap-1.5">
                <Receipt className="w-4 h-4" /> Submit Monthly Retainer Invoice ({activeCycle})
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
                <div className={`rounded-xl border p-2.5 ${bdr}`}><div className={`font-sans text-[10px] ${muted}`}>Retainer Fee</div><div className="font-bold">{inr(preview.retainerFee)}</div></div>
                <div className={`rounded-xl border p-2.5 ${bdr}`}><div className={`font-sans text-[10px] ${muted}`}>GST ({activeAdvisor.consultantGstRegistered ? '18%' : '0%'})</div><div className="font-bold">{inr(preview.gstAmount)}</div></div>
                <div className={`rounded-xl border p-2.5 ${bdr}`}><div className={`font-sans text-[10px] ${muted}`}>TDS ({preview.tds194jRate}%)</div><div className="font-bold text-amber-400">-{inr(preview.tds194jAmount)}</div></div>
                <div className={`rounded-xl border p-2.5 ${bdr}`}><div className={`font-sans text-[10px] ${muted}`}>Est. Net Payout</div><div className="font-extrabold text-emerald-400">{inr(preview.netPayable)}</div></div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                <input
                  value={deliverables}
                  onChange={(e) => setDeliverables(e.target.value)}
                  placeholder="Brief deliverable summary for this billing cycle"
                  className={`sm:col-span-5 rounded-xl border px-3 py-2 text-xs ${inp}`}
                />
                <label className={`sm:col-span-4 flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs cursor-pointer ${
                  invoiceFile ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300' : bdr
                }`}>
                  <Upload className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                  <span className="truncate font-semibold">
                    {invoiceFile ? invoiceFile.name : 'Upload Signed Invoice (PDF/JPG/PNG) *'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => setInvoiceFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <button
                  type="submit"
                  disabled={!invoiceFile}
                  className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 disabled:cursor-not-allowed px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Submit Invoice
                </button>
              </div>
            </form>
            <div className={`rounded-2xl border overflow-hidden ${card}`}>
              <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="px-4 py-2.5">Invoice &amp; Cycle</th>
                    <th className="px-3 py-2.5 text-right">Base + GST</th>
                    <th className="px-3 py-2.5 text-right">TDS</th>
                    <th className="px-3 py-2.5 text-right">Net Payout</th>
                    <th className="px-4 py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {myInvoices.length === 0 ? (
                    <tr><td colSpan={5} className={`px-4 py-8 text-center ${muted}`}>No invoices submitted yet.</td></tr>
                  ) : myInvoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-4 py-2.5"><div className="font-mono font-bold">{inv.invoiceNo}</div><div className={`text-[10px] ${muted}`}>{inv.cycle} • {inv.utrRef || 'Awaiting UTR'}</div></td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">{inr(inv.grossInvoiceValue)}</td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-amber-400">-{inr(inv.tdsAmount)}</td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap font-bold text-emerald-400">{inr(inv.netPayable)}</td>
                      <td className="px-4 py-2.5 text-right"><StatusPill status={inv.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        )}
        {pillar === 'pay_tax' && paySub === 'form16a' && (
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className={`px-4 py-3 border-b text-xs ${bdr}`}>
              <strong>Quarterly Form 131 (ex-16A) Vault</strong> <span className={muted}>— Professional/technical TDS deducted under Sec. 194J.</span>
            </div>
            <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {myInvoices.length === 0 ? (
                  <tr><td className={`px-4 py-8 text-center ${muted}`}>No Form 131 (ex-16A) records yet.</td></tr>
                ) : myInvoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-2.5 font-mono font-bold">{inv.invoiceNo} ({inv.cycle})</td>
                    <td className="px-3 py-2.5">{inv.form16AQuarter || getFyQuarterLabel(inv.cycle)}</td>
                    <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-amber-400">{inr(inv.tdsAmount)}</td>
                    <td className="px-4 py-2.5 text-right"><StatusPill status={inv.form16AStatus || 'Pending'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}
        {pillar === 'reimbursements' && (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const amt = Math.max(0, Math.round(Number(reimbAmount) || 0));
                if (amt <= 0) {
                  toast('Invalid Amount', 'Enter a reimbursement amount greater than ₹0.', 'warning');
                  return;
                }
                if (!reimbFile) {
                  toast(
                    'Supporting Document Required',
                    'Please upload the supporting receipt / bill (PDF, JPG, or PNG) before submitting a reimbursement claim.',
                    'warning'
                  );
                  return;
                }
                const mappedCli = activeAdvisor.clientId !== 'INTERNAL' ? clients.find((c) => c.id === activeAdvisor.clientId) : undefined;
                const feePct = mappedCli ? Number(mappedCli.reimbursementServiceFeePercent) || 0 : 0;
                const feeAmt = Math.round((amt * feePct) / 100);
                const subtotal = amt + feeAmt;
                const billTotal = mappedCli ? subtotal + Math.round(subtotal * 0.18) : 0;
                const rec: AdvisorReimbursementRecord = {
                  id: mintId('adv-rmb'),
                  advisorId: activeAdvisor.id,
                  advisorName: activeAdvisor.fullName,
                  clientId: mappedCli?.id,
                  clientName: mappedCli?.name,
                  cycle: activeCycle,
                  expenseDate: reimbDate || getTodayIso(),
                  category: reimbCategory,
                  description: `${reimbNote.trim() || `${reimbCategory} expense`} [Receipt: ${reimbFile.name}]`,
                  amount: amt,
                  clientReimbFeePercent: feePct,
                  clientReimbFeeAmount: feeAmt,
                  clientBillableTotal: billTotal,
                  status: 'Submitted',
                  submittedOn: getTodayIso(),
                };
                updateBundle((p) => ({
                  ...p,
                  reimbursements: [rec, ...(p.reimbursements ?? [])],
                }));
                setReimbAmount('');
                setReimbNote('');
                setReimbFile(null);
                toast('Reimbursement Submitted', `${rec.category} claim (${inr(amt)}) submitted for approval.`);
              }}
              className={`rounded-2xl border p-4 space-y-3 ${card}`}
            >
              <div className="text-xs font-extrabold text-cyan-400 flex items-center gap-1.5">
                <Receipt className="w-4 h-4" /> Submit Reimbursement Claim ({activeCycle})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                <select
                  value={reimbCategory}
                  onChange={(e) => setReimbCategory(e.target.value as AdvisorReimbursementCategory)}
                  className={`rounded-xl border px-3 py-2 ${inp}`}
                >
                  {(['Travel & Conveyance', 'Hotel & Stay', 'Client Meal / Per Diem', 'Telecom & Data', 'Miscellaneous'] as const).map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
                <input
                  type="date"
                  value={reimbDate}
                  onChange={(e) => setReimbDate(e.target.value)}
                  className={`rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
                <input
                  type="number"
                  min={1}
                  required
                  value={reimbAmount}
                  onChange={(e) => setReimbAmount(e.target.value)}
                  placeholder="Amount ₹"
                  className={`rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
                <button
                  type="submit"
                  disabled={!reimbFile}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 disabled:cursor-not-allowed px-4 py-2 font-bold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Submit Claim
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                <input
                  value={reimbNote}
                  onChange={(e) => setReimbNote(e.target.value)}
                  placeholder="Expense description / receipt details (e.g. Client site visit flight & cab)"
                  className={`sm:col-span-7 rounded-xl border px-3 py-2 text-xs ${inp}`}
                />
                <label className={`sm:col-span-5 flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs cursor-pointer ${
                  reimbFile ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300' : bdr
                }`}>
                  <Upload className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                  <span className="truncate font-semibold">
                    {reimbFile ? reimbFile.name : 'Upload Supporting Receipt / Bill (PDF/JPG/PNG) *'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => setReimbFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
            </form>
            <div className={`rounded-2xl border overflow-hidden ${card}`}>
              <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="px-4 py-2.5">Category &amp; Date</th>
                    <th className="px-3 py-2.5">Description</th>
                    <th className="px-3 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {myReimbursements.length === 0 ? (
                    <tr><td colSpan={4} className={`px-4 py-8 text-center ${muted}`}>No reimbursement claims submitted yet.</td></tr>
                  ) : myReimbursements.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-cyan-400">{r.category}</div>
                        <div className={`text-[10px] font-mono ${muted}`}>{r.expenseDate} • {r.cycle}</div>
                      </td>
                      <td className="px-3 py-2.5">{r.description}</td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap font-bold text-emerald-400">{inr(r.amount)}</td>
                      <td className="px-4 py-2.5 text-right"><StatusPill status={r.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        )}
        {pillar === 'engagement' && (
          <div className={`rounded-2xl border p-5 space-y-2 text-xs ${card}`}>
            <div className="font-extrabold text-cyan-400">Engagement &amp; Deliverables Summary</div>
            <p className={muted}>
              Independent consultancy contract with <strong>{agencyProfile.legalName}</strong> ({mappedClientLabel}).
              Submit monthly deliverable invoices under <strong>1. Pay &amp; Tax</strong>; client/agency approvals update status live.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 font-mono">
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <div className={`font-sans text-[10px] ${muted}`}>Advisor ID</div>
                <div className="font-bold">{preview.empCode}</div>
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <div className={`font-sans text-[10px] ${muted}`}>Est. Monthly Net Payout</div>
                <div className="font-bold text-emerald-400">{inr(preview.netPayable)}</div>
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <div className={`font-sans text-[10px] ${muted}`}>PAN / State</div>
                <div className="font-bold">{activeAdvisor.panNumber || 'Pending'} • {activeAdvisor.state}</div>
              </div>
            </div>
          </div>
        )}
        {pillar === 'docs_letters' && docsSub === 'agreements' && (
          <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-sm">Consultancy &amp; Retainer Agreement</div>
                <div className={`text-[11px] ${muted}`}>Term: {activeAdvisor.joiningDate} → {activeAdvisor.contractEndDate} • NDA &amp; POSH confidentiality included</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const signedDate = signedAgreements[activeAdvisor.id];
                    const baseText = buildConsultancyAgreementText(activeAdvisor, agencyProfile);
                    const finalText = signedDate
                      ? `${baseText}\n\n========================================================================\nELECTRONICALLY ACCEPTED & SIGNED COPY\nSigned By : ${activeAdvisor.fullName} (${preview.empCode})\nSigned On : ${signedDate}\nStatus    : Accepted & Locked on Advisor Portal\n========================================================================`
                      : baseText;
                    downloadFile(
                      `Apxio_Consultant_Agreement_${preview.empCode}${signedDate ? '_Accepted_Copy' : ''}.txt`,
                      finalText,
                      'text/plain'
                    );
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
                    signedAgreements[activeAdvisor.id]
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
                      : bdr
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />{' '}
                  {signedAgreements[activeAdvisor.id] ? 'Download Accepted Copy' : 'Download Agreement'}
                </button>
                {signedAgreements[activeAdvisor.id] ? (
                  <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Accepted ({signedAgreements[activeAdvisor.id]})
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const today = getTodayIso();
                      setSignedAgreements((p) => {
                        const next = { ...p, [activeAdvisor.id]: today };
                        try {
                          storageRepo.setItem('apxio_advisor_signed_agreements_v1', JSON.stringify(next));
                        } catch {
                          // ignore
                        }
                        return next;
                      });
                      toast('Agreement Accepted', 'Consultancy & NDA signed copy is now permanently saved in your portal.');
                    }}
                    className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    Acknowledge &amp; e-Sign
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        {pillar === 'docs_letters' && docsSub === 'kyc_tax' && (
          <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
            <div className="text-xs font-extrabold flex items-center gap-1.5 text-cyan-400">
              <ShieldCheck className="w-4 h-4" /> Advisor KYC &amp; Tax Checklist
            </div>
            <div className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'} text-xs`}>
              {vaultDocs.map((d) => (
                <div key={d.key} className="py-2.5 flex items-center justify-between gap-2">
                  <span className="font-semibold flex items-center gap-2">
                    <FileCheck2 className={`w-4 h-4 ${d.ok ? 'text-emerald-400' : muted}`} /> {d.label}
                  </span>
                  <div className="flex items-center gap-2">
                    <StatusPill status={d.ok ? 'Approved' : 'Pending'} />
                    <button
                      type="button"
                      onClick={() => setDocsSub('vault')}
                      className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${bdr} text-cyan-400`}
                    >
                      Open Vault
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {pillar === 'docs_letters' && docsSub === 'vault' && (
          <DocumentVaultPanel
            dark={dark}
            member={activeAdvisor}
            mode="ess"
            onSyncDocFlag={(key, checked) =>
              updateBundle((prev) => ({
                ...prev,
                advisors: prev.advisors.map((a) =>
                  a.id === activeAdvisor.id ? { ...a, docs: { ...a.docs, [key]: checked } } : a
                ),
              }))
            }
            scopeLabel="Advisor"
            linkedModule="advisors"
            clientLabel={activeAdvisor.clientName || 'Apxio Advisory'}
          />
        )}
        {pillar === 'bank_assets' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <PortalProfileChangePanel
              dark={dark}
              entityType="advisor"
              member={activeAdvisor}
              onGoToVault={() => {
                setPillar('docs_letters');
                setDocsSub('vault');
              }}
            />
            <div className={`rounded-2xl border p-4 space-y-2 text-xs ${card}`}>
              <div className="font-extrabold text-cyan-400">Current Tax &amp; Bank Details</div>
              <div>PAN: <strong className="font-mono">{activeAdvisor.panNumber || '—'}</strong></div>
              <div>GSTIN: <strong className="font-mono">{activeAdvisor.consultantGstin || (activeAdvisor.consultantGstRegistered ? 'Pending' : 'Unregistered')}</strong></div>
              <div>Bank A/C: <strong className="font-mono">{maskBankAccount(activeAdvisor.bankAccountNumber, activeAdvisor.bankAccountLast4)}</strong></div>
              <div>IFSC: <strong className="font-mono">{activeAdvisor.ifscCode || '—'}</strong></div>
              <div>Email: <strong>{activeAdvisor.email || '—'}</strong></div>
              <div>Mobile: <strong className="font-mono">{activeAdvisor.mobileNumber ? `+91 ${activeAdvisor.mobileNumber}` : '—'}</strong></div>
            </div>
          </div>
        )}
        {pillar === 'helpdesk' && (
          <PortalTicketsPanel
            dark={dark}
            entityType="advisor"
            member={activeAdvisor}
            entityRef={preview.empCode}
          />
        )}
        {pillar === 'exit' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              raiseFlag({
                channel: 'Associate Ticket',
                category: 'Contract Closure',
                priority: 'High',
                title: `Contract Closure Notice — ${activeAdvisor.fullName}`,
                description: `Requested Closure Date: ${closureDate}. Note: ${closureNote || 'Per 30-day notice clause'}`,
                assignedToRole: 'HR Ops',
                linkedModule: 'advisors',
                linkedEntityRef: preview.empCode,
                linkedEntityName: activeAdvisor.fullName,
                clientName: activeAdvisor.clientName || 'Apxio Advisory',
              });
              setClosureNote('');
              toast('Closure Notice Logged', 'HR Ops & Advisory Desk notified (no gratuity / EL F&F applies).');
            }}
            className={`rounded-2xl border p-5 max-w-xl space-y-3 text-xs ${card}`}
          >
            <div className="font-extrabold text-rose-400 flex items-center gap-1.5">
              <LogOut className="w-4 h-4" /> Contract Closure Notice
            </div>
            <p className={muted}>
              Submit formal notice per your consultancy agreement. All pending deliverable invoices and Form 131 (ex-16A) certificates remain accessible.
            </p>
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Requested Closure Date</label>
              <DatePicker value={closureDate} onChange={setClosureDate} dark={dark} />
            </div>
            <input
              value={closureNote}
              onChange={(e) => setClosureNote(e.target.value)}
              placeholder="Brief handover / closure note (optional)"
              className={`w-full rounded-xl border px-3 py-2 ${inp}`}
            />
            <button type="submit" className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 font-bold text-white cursor-pointer">
              Send Closure Notice
            </button>
          </form>
        )}
        </DpdpFirstLoginGate>
      </PortalShell>

    </>
  );
};