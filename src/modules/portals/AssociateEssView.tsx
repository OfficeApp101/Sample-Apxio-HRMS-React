import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  Calendar,
  CheckCircle2,
  Download,
  FileCheck,
  FileText,
  Flag,
  HeartPulse,
  IndianRupee,
  Lock,
  MessageSquare,
  Printer,
  ShieldCheck,
  Upload,
  UserCheck,
  Landmark,
  LogOut,
  UserCircle2,
  Wallet,
} from 'lucide-react';
import type { AnyLetterKey, Associate, ReimbursementClaim } from '../../types/hrms.types';
import {
  POLICY_CAPS,
  addWorkingDaysIso,
  getFinancialYearLabel,
  getSurroundingCycles,
  getTodayIso,
  parseCycle,
} from '../../config/statutory.config';
import { ASSOCIATE_TICKET_CATEGORIES } from '../../config/rbac.config';
import { JOINING_KIT_META, LETTER_META } from '../../config/documents.config';
import {
  downloadFile,
  getInsuranceSummary,
  inr,
} from '../../engine/formatters';
import {
  buildPayslipText,
  renderAutoFilledLetter,
} from '../../engine/documents.engine';
import { resolveAssociateLeaveBalances } from '../../engine/leavePolicyLink.engine';
import { calcFnf, fnfStatementText } from '../../engine/fnf.engine';
import { computePayroll, resolveCycleAssociate } from '../../engine/payroll.engine';
import { buildBrandedFnfHtml, buildBrandedLetterHtml, buildBrandedPayslipHtml, openBrandedPrintWindow } from '../../engine/brandedPrint.engine';
import { buildForm16PartBHtml } from '../../engine/yearEndStatutory.engine';
import { buildFullJoiningKitBundleHtml } from '../../engine/joiningKitPrint.engine';
import { openOfficialJoiningKitPdf } from '../../engine/officialPdfForms.engine';
import { isSignatureLocked, useClickwrapSignatures } from '../../services/clickwrap.store';
import { getLetterClickwrapKey, isCustomLetterKey, isRepeatableLetter, useLetterWorkflow } from '../../services/letterWorkflow.store';
import { useResignations, useIssuedAssets } from '../../services/ops.store';
import { useTaxProofs, type TaxProofCategory, useBankUtrStamps } from '../../services/finance.store';
import { DpdpConsentPanel } from '../../components/shared/DpdpConsentPanel';
import { DpdpFirstLoginGate } from '../../components/shared/DpdpFirstLoginGate';
import { PayslipExplainerCard } from '../../components/shared/PayslipExplainerCard';
import { CompactDownloadMenu } from '../../components/shared/CompactDownloadMenu';
import {
  buildMemberClaimsCsv,
  downloadMemberFyPayslipZip,
  downloadMemberLettersVaultZip,
} from '../../engine/essBulkExport.engine';
import { computeFyYtdTaxSummary, computeNewRegimeAnnualTax, computeOldRegimeAnnualTax, defaultTaxDeclaration, type TaxDeclaration } from '../../engine/tax.engine';
import { AUX_UPDATED_EVENT, isClientCycleLocked, readTaxDeclarations } from '../../services/auxiliaryStore';
import { isAssociatePayslipPublished, usePayslipPublishStore } from '../../services/payslipPublish.store';
import { saveAssociateTaxDeclaration, useTaxRegimeLocks } from '../../services/taxRegimeLock.store';
import {
  digitsOnly,
  maskBankAccount,
  validateBankAccount,
  validateIfsc,
  validatePan,
  validateUan,
} from '../../engine/validators.engine';
import {
  VAULT_DOC_CATALOG,
  hasVaultFile,
  isOtherDocKey,
  listVaultDocuments,
  listAllClaimReceiptMeta,
  openClaimReceiptPreview,
  saveClaimReceipt,
  deleteTaxProofFile,
  openTaxProofPreview,
  saveTaxProofFile,
  type ClaimReceiptMeta,
  type VaultDocumentMeta,
} from '../../services/documentVault';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { KpiCard } from '../../components/ui/KpiCard';
import { StatusPill } from '../../components/ui/StatusPill';
import { DigitalIdCardModal } from '../../components/ui/DigitalIdCardModal';
import { DatePicker } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { MobileBottomNav } from '../../components/layout/MobileBottomNav';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
import { ApprovalStageBadge } from '../../components/ui/ApprovalStageBadge';
import { EssLeavesPanel } from './EssLeavesPanel';
import { ClientHolidayCalendarPanel } from './ClientHolidayCalendarPanel';
import { DailyAttendancePanel } from '../../components/ui/DailyAttendancePanel';
import { computeOshLeaveWithWages } from '../../engine/attendanceAndLeave.engine';
import { countRefusedLeaveDaysForAssociate } from '../../services/attendance.store';
import { NumberInput } from '../../components/ui/NumberInput';
import { UnifiedPortalWorkspace } from '../../components/shared/UnifiedPortalWorkspace';
import { readMasterRules } from '../../services/masterRules.store';
type EssTab =
  | 'payslips'
  | 'tax'
  | 'advances'
  | 'attendance'
  | 'leaves'
  | 'claims'
  | 'onboarding'
  | 'documents'
  | 'benefits'
  | 'gmc'
  | 'bank_assets'
  | 'helpdesk'
  | 'exit';
export const AssociateEssView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    isCycleLocked,
    clients,
    associates,
    setAssociates,
    resolvedMap,
    payrollMap,
    cycleOverrides,
    fnfLwdMap,
    leavesMap,
    claims,
    setClaims,
    advances,
    fnfs,
    letterTemplates,
    minWagesConfig,
    getClientBillingOffice,
    activeUser,
    flags,
    raiseFlag,
    logAudit,
    toast,
  } = useWorkspace();
  const { recordSignature, flagSignatureDiscrepancy, getSignature } = useClickwrapSignatures();
  const {
    getIssuedRecordsForAssociate,
    respondAsAssociate,
  } = useLetterWorkflow();
  const { resignations, updateResignations } = useResignations();
  const { getUtrStamp } = useBankUtrStamps();
  const { proofs: taxProofs, updateProofs: updateTaxProofs } = useTaxProofs();
  const { assets: allIssuedAssets } = useIssuedAssets();
  const [taxProofForm, setTaxProofForm] = useState<{
    category: TaxProofCategory;
    description: string;
    declaredAmount: number;
    landlordPan: string;
  }>({
    category: '80C',
    description: '',
    declaredAmount: 50_000,
    landlordPan: '',
  });
  const [taxProofFile, setTaxProofFile] = useState<File | null>(null);
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const { publishState: payslipPublishState } = usePayslipPublishStore();
  const { getTaxRegimeLock, lockTaxRegime } = useTaxRegimeLocks();
  const [regimeChoice, setRegimeChoice] = useState<'New' | 'Old'>('New');
  const [regimeAck, setRegimeAck] = useState(false);
  const [selectedAscId, setSelectedAscId] = useState<string>(associates[0]?.id ?? '');
  const [tab, setTab] = useState<EssTab>('payslips');
  const [vaultDocs, setVaultDocs] = useState<VaultDocumentMeta[]>([]);
  const [idCardOpen, setIdCardOpen] = useState(false);
  const [jkFlagModal, setJkFlagModal] = useState<{
    docKey: typeof JOINING_KIT_META[number]['key'];
    docTitle: string;
    note: string;
  } | null>(null);
  const [letterRespModal, setLetterRespModal] = useState<{
    recordId?: string;
    occurrenceNo?: number;
    letterKey: AnyLetterKey;
    letterTitle: string;
    decision: 'Rejected' | 'Discrepancy Flagged';
    note: string;
  } | null>(null);
  const [resignFormOpen, setResignFormOpen] = useState(false);
  const [resignDraft, setResignDraft] = useState<{
    proposedLwd: string;
    exitReason: 'Resignation' | 'Contract Completion';
    noticeNote: string;
    handoverSummary: string;
  }>({
    proposedLwd: getTodayIso(),
    exitReason: 'Resignation',
    noticeNote: 'Serving contractual notice period',
    handoverSummary: '',
  });
  const [revokeModal, setRevokeModal] = useState<{ reqId: string; reason: string } | null>(null);
  const [auxRev, setAuxRev] = useState(0);
  const [payslipCycle, setPayslipCycle] = useState<string>(activeCycle);
  const [editingClaimId, setEditingClaimId] = useState<string | null>(null);
  const [receiptMetaMap, setReceiptMetaMap] = useState<Record<string, ClaimReceiptMeta>>({});
  const [pendingReceiptFile, setPendingReceiptFile] = useState<File | null>(null);
  useEffect(() => {
    const onAux = (): void => setAuxRev((v) => v + 1);
    window.addEventListener(AUX_UPDATED_EVENT, onAux);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, onAux);
  }, []);
  // KYC Self-Service Draft
  const [kycDraft, setKycDraft] = useState({
    panNumber: '',
    uanNumber: '',
    bankAccountNumber: '',
    ifscCode: '',
    dob: '',
    residentialAddress: '',
  });
  // Self-Service Claim Form
  const [claimForm, setClaimForm] = useState({
    category: 'Field Conveyance' as ReimbursementClaim['category'],
    customCategory: '',
    billDate: getTodayIso(),
    amount: 1_500,
    gstAmount: 0,
    receiptRef: '',
    notes: '',
  });
  // Self-Service Support Ticket Form (Channel 2)
  const [faqQuery, setFaqQuery] = useState('');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(null);
  const activeAsc: Associate | null = useMemo(
    () => associates.find((a) => a.id === selectedAscId) ?? associates[0] ?? null,
    [associates, selectedAscId]
  );
  // Sync KYC draft & IndexedDB Vault documents whenever selected associate changes
  useEffect(() => {
    if (!activeAsc) return;
    setKycDraft({
      panNumber: activeAsc.panNumber ?? '',
      uanNumber: activeAsc.uanNumber ?? '',
      bankAccountNumber: activeAsc.bankAccountNumber ?? '',
      ifscCode: activeAsc.ifscCode ?? '',
      dob: activeAsc.dob ?? '',
      residentialAddress: activeAsc.residentialAddress ?? '',
    });
    const syncEssVault = (): void => {
      void listVaultDocuments(activeAsc.id).then(setVaultDocs);
    };
    syncEssVault();
    void listAllClaimReceiptMeta().then(setReceiptMetaMap);
    setPayslipCycle(activeCycle);
    window.addEventListener(AUX_UPDATED_EVENT, syncEssVault);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, syncEssVault);
  }, [activeAsc, activeCycle]);
  useEffect(() => {
    if (
      activeAsc?.status === 'Pre-Joining' &&
      tab !== 'onboarding' &&
      tab !== 'documents' &&
      tab !== 'benefits'
    ) {
      setTab('onboarding');
    } else if (
      activeAsc?.status === 'Exited' &&
      tab !== 'payslips' &&
      tab !== 'tax' &&
      tab !== 'documents' &&
      tab !== 'benefits' &&
      tab !== 'exit' &&
      tab !== 'helpdesk'
    ) {
      setTab('payslips');
    }
  }, [activeAsc?.status, tab]);
  // Live FY YTD Row (called unconditionally before early return to obey Rules of Hooks)
  const ytdRow = useMemo(() => {
    void auxRev;
    if (!activeAsc || activeAsc.status === 'Pre-Joining') return null;
    const rows = computeFyYtdTaxSummary({
      associates: [activeAsc],
      activeCycle,
      cycleOverrides,
      fnfLwdMap,
      minWagesTable: minWagesConfig.table,
      declarations: readTaxDeclarations(),
    });
    return rows[0] ?? null;
  }, [activeAsc, activeCycle, cycleOverrides, fnfLwdMap, minWagesConfig.table, auxRev]);
  // 0-Associate Empty State
  if (!activeAsc) {
    return (
      <div className={`rounded-2xl border border-dashed p-12 text-center space-y-3 ${card}`}>
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
          <UserCircle2 className="w-6 h-6" />
        </div>
        <div className="text-base font-extrabold">Associate ESS — No Associates Yet</div>
        <p className={`text-xs max-w-md mx-auto ${muted}`}>
          Switch back to <strong>Agency Ops → Associate 360°</strong> (or ATS Pre-Joining) to onboard
          your first associate and preview their mobile-first self-service portal.
        </p>
      </div>
    );
  }
  const isPreJoining = activeAsc.status === 'Pre-Joining';
  const isExited = activeAsc.status === 'Exited';
  const mappedClient = clients.find((c) => c.id === activeAsc.clientId) ?? clients[0];
  const resolvedAsc = resolvedMap.get(activeAsc.id) ?? activeAsc;
  const payslipChoices = getSurroundingCycles(activeCycle, 11, 0).filter((cyc) => {
    if (!activeAsc.joiningDate) return true;
    const { monthIndex, year } = parseCycle(cyc);
    const cycEnd = `${year}-${String(monthIndex).padStart(2, '0')}-28`;
    return cycEnd >= activeAsc.joiningDate.slice(0, 10);
  });
  const effectiveSlipCycle = payslipChoices.includes(payslipCycle) ? payslipCycle : activeCycle;
  const slipResolvedAsc =
    effectiveSlipCycle === activeCycle
      ? resolvedAsc
      : resolveCycleAssociate(activeAsc, effectiveSlipCycle, cycleOverrides, fnfLwdMap.get(activeAsc.id));
  const pr =
    effectiveSlipCycle === activeCycle
      ? payrollMap.get(activeAsc.id)
      : computePayroll(slipResolvedAsc, effectiveSlipCycle, fnfLwdMap.get(activeAsc.id), minWagesConfig.table);
  const ascFnf = fnfs.find((f) => f.associateId === activeAsc.id);
  const activeOffice = getClientBillingOffice(activeAsc.clientId);
  const logEssAction = (action: string): void => {
    const ref = activeAsc.empCode || activeAsc.applicationRef || 'PRE-JOIN';
    logAudit(`[Associate ESS] ${activeAsc.fullName} (${ref})`, action);
  };
  const ascResignation = resignations.find(
    (r) => r.associateId === activeAsc.id && r.status !== 'Revoked' && r.status !== 'Client Rejected'
  );
  const ascClaims = claims.filter((c) => c.associateId === activeAsc.id);
  const ascAdvances = advances.filter((a) => a.associateId === activeAsc.id);
  const ascTickets = flags.filter(
    (f) =>
      f.channel === 'Associate Ticket' &&
      (f.linkedEntityRef === activeAsc.empCode ||
        f.linkedEntityRef === activeAsc.applicationRef ||
        f.linkedEntityRef === activeAsc.id)
  );
  // Live Leave Balance
  const leavePol = mappedClient?.leavePolicy ?? {
    mode: 'State S&E Act',
    casualLeaves: 8,
    sickLeaves: 7,
    earnedLeaves: 15,
  };
  const lvRec = leavesMap[activeAsc.id] ?? {
    clUsed: 0,
    slUsed: 0,
    elUsed: 0,
    pendingRequests: 0,
    lastLeaveDate: '—',
  };
  const essLeaveSnap = resolveAssociateLeaveBalances({
    associate: activeAsc,
    clientPolicy: leavePol,
    leaveRecord: lvRec,
  });
  const clBal = essLeaveSnap.clBal;
  const slBal = essLeaveSnap.slBal;
  const elBal = essLeaveSnap.elBal;
  const handleSaveKyc = (e: React.FormEvent): void => {
    e.preventDefault();
    const panClean = kycDraft.panNumber.trim().toUpperCase();
    const uanClean = digitsOnly(kycDraft.uanNumber, 12);
    const bankClean = digitsOnly(kycDraft.bankAccountNumber, 18);
    const ifscClean = kycDraft.ifscCode.trim().toUpperCase();
    if (panClean && !validatePan(panClean, 'individual').valid) {
      toast('Invalid PAN', 'PAN must be 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).', 'warning');
      return;
    }
    if (uanClean && !validateUan(uanClean).valid) {
      toast('Invalid UAN', 'EPFO UAN must be strictly 12 numeric digits.', 'warning');
      return;
    }
    if (bankClean && !validateBankAccount(bankClean).valid) {
      toast('Invalid Bank Account', 'Bank Account Number must be 9–18 numeric digits.', 'warning');
      return;
    }
    if (ifscClean && !validateIfsc(ifscClean).valid) {
      toast('Invalid IFSC', 'IFSC must be 11 alphanumeric chars (e.g. HDFC0000240).', 'warning');
      return;
    }
    setAssociates((prev) =>
      prev.map((a) =>
        a.id === activeAsc.id
          ? {
              ...a,
              panNumber: panClean || a.panNumber,
              uanNumber: uanClean || a.uanNumber,
              bankAccountNumber: bankClean || a.bankAccountNumber,
              bankAccountLast4: bankClean.length >= 4 ? bankClean.slice(-4) : a.bankAccountLast4,
              ifscCode: ifscClean || a.ifscCode,
              dob: kycDraft.dob || a.dob,
              residentialAddress: kycDraft.residentialAddress.trim() || a.residentialAddress,
            }
          : a
      )
    );
    logEssAction(`Updated KYC & Bank Profile (PAN: ${panClean || 'unchanged'}, UAN: ${uanClean || 'unchanged'}, IFSC: ${ifscClean || 'unchanged'})`);
    toast('KYC & Bank Profile Saved', 'Synced directly to HR Ops & Pre-Payroll Gate.');
  };
  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  const insSummary = mappedClient ? getInsuranceSummary(mappedClient.insurance) : { total: 0, tags: [] };
  return (
    <div className="space-y-6">
      {/* MOBILE-FIRST ASSOCIATE PROFILE HEADER */}
      <div className={`rounded-2xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 overflow-hidden ${card}`}>
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-indigo-600 text-white font-extrabold text-base shadow-lg">
            {activeAsc.fullName.slice(0, 2).toUpperCase()}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-extrabold">{activeAsc.fullName}</h1>
              <StatusPill status={activeAsc.status} />
              <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
                {activeAsc.empCode ? `ID: ${activeAsc.empCode}` : `Ref: ${activeAsc.applicationRef || 'PRE-JOIN'}`}
              </span>
            </div>
            <PageInfoPopover
              dark={dark}
              summary={`${activeAsc.role} • ${isPreJoining ? 'Pre-Joining for' : 'Deputed at'} ${activeAsc.clientName} (${activeAsc.location}, ${activeAsc.state})${activeAsc.mobileNumber ? ` • +91 ${activeAsc.mobileNumber}` : ''}`}
              items={
                isPreJoining
                  ? [
                      'Update Statutory KYC (PAN, UAN, DOB, Address) & Full Bank Account / IFSC details',
                      'Upload mandatory onboarding documents safely in your Document Vault',
                      'View, download & e-Sign your Conditional Offer Letter in My HR Letters Vault',
                      'Payslips, Joining Kit forms, Leaves, Claims & Insurance unlock automatically after Day-1 Joining',
                    ]
                  : [
                      'Download official pre-filled government PDFs (Form 11, Form 2, Form III Gratuity, ESIC Form 1)',
                      'View, print & e-Sign all issued HR letters (including multiple contract extensions #1, #2...)',
                      'Download monthly payslips, submit reimbursements, tax proofs & DPDP consent preferences',
                      'Submit leave requests, daily attendance regularizations & digital resignation workflows',
                    ]
              }
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto min-w-0">
          {!isPreJoining && !isExited && (
            <button
              type="button"
              onClick={() => setIdCardOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-2 text-xs font-bold text-white shadow cursor-pointer shrink-0"
            >
              <UserCheck className="w-3.5 h-3.5" /> Digital ID Card
            </button>
          )}
          {activeUser.role === 'Super Admin' && associates.length > 1 && (
            <>
              <span className={`text-[11px] font-bold ${muted}`}>Preview Associate:</span>
              <SearchableSelect
                ariaLabel="Preview Associate"
                value={activeAsc.id}
                onChange={setSelectedAscId}
                dark={dark}
                searchPlaceholder="Search ID, name or client..."
                className="w-full sm:w-72"
                options={associates.map((a) => ({
                  value: a.id,
                  label: `${a.fullName} (${a.empCode || a.applicationRef || 'Pre-Join'})`,
                  sublabel: `${a.clientName} • ${a.state}`,
                  badge: a.status,
                }))}
              />
            </>
          )}
        </div>
      </div>
      {/* KPI STRIP (100% MARGIN-HIDDEN — ASSOCIATE PERSONAL VIEW ONLY) */}
      {isPreJoining ? (() => {
        const offerRec = getIssuedRecordsForAssociate(activeAsc.id).find((wf) => wf.letterKey === 'offer');
        return (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <KpiCard
              label="Offered Monthly Gross"
              value={inr(activeAsc.monthlyGross)}
              sub={`Target DOJ: ${activeAsc.joiningDate}`}
              accent="text-emerald-400"
              cardCls={card}
              mutedCls={muted}
            />
            <KpiCard
              label="Document Vault"
              value={`${vaultDocs.filter((d) => !isOtherDocKey(d.docKey) && hasVaultFile(d)).length} / ${VAULT_DOC_CATALOG.length} Files`}
              sub="Upload required onboarding KYC docs"
              accent="text-indigo-400"
              cardCls={card}
              mutedCls={muted}
            />
            <KpiCard
              label="Conditional Offer Letter"
              value={offerRec ? offerRec.status : 'Awaiting Issue'}
              sub="Pre-joiners are eligible for Offer Letter only"
              accent="text-cyan-400"
              cardCls={card}
              mutedCls={muted}
            />
          </div>
        );
      })() : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label={`Net Pay (${activeCycle})`}
            value={inr(pr?.netTakeHome ?? 0)}
            sub={`Bank ${maskBankAccount(activeAsc.bankAccountNumber, activeAsc.bankAccountLast4)} • ${pr?.payableDays ?? 0}/${pr?.totalDays ?? 30}d`}
            accent="text-emerald-400"
            cardCls={card}
            mutedCls={muted}
          />
          <KpiCard
            label="Available Leave Balance"
            value={`${clBal + slBal + elBal} Days`}
            sub={`CL ${clBal} • SL ${slBal} • EL ${elBal}`}
            accent="text-cyan-400"
            cardCls={card}
            mutedCls={muted}
          />
          <KpiCard
            label="Document Vault"
            value={`${vaultDocs.filter((d) => !isOtherDocKey(d.docKey) && hasVaultFile(d)).length} / ${VAULT_DOC_CATALOG.length} Files`}
            sub="Stored safely in IndexedDB Vault"
            accent="text-indigo-400"
            cardCls={card}
            mutedCls={muted}
          />
          <KpiCard
            label="Group Insurance Cover"
            value={mappedClient?.insurance.gmcEnabled ? mappedClient.insurance.gmcSumInsured : 'Standard'}
            sub={insSummary.tags.join(' • ') || '100% Employer Funded'}
            accent="text-fuchsia-400"
            cardCls={card}
            mutedCls={muted}
          />
        </div>
      )}
      {isExited && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Alumni Read-Only Access:</strong> Your employment has concluded. You can download historical Payslips, FY YTD / Form 16, Relieving &amp; Experience Letters, your F&amp;F Statement, and Vault copies. Active leave, attendance, claims &amp; profile edits are disabled.
          </span>
        </div>
      )}
      {/* STANDARDIZED 6-PILLAR SELF-SERVICE TAB BAR (MATCHES CORE TEAM & ADVISOR PORTALS) */}
      {(() => {
        const vaultCount = vaultDocs.filter((d) => hasVaultFile(d)).length;
        if (isPreJoining || isExited) {
          const modeTabs = isPreJoining
            ? ([
                ['onboarding', 'KYC & Bank Details', UserCheck],
                ['documents', `Document Vault (${vaultCount})`, Upload],
                ['benefits', 'Offer Letter Vault', FileText],
              ] as const)
            : ([
                ['payslips', 'Payslips', IndianRupee],
                ['tax', 'Tax & Form 130 (ex-16)', FileText],
                ['benefits', 'Letters & Relieving', FileCheck],
                ['documents', `Document Vault (${vaultCount})`, Upload],
                ['exit', 'F&F Statement', LogOut],
                ['helpdesk', 'Helpdesk', MessageSquare],
              ] as const);
          return (
            <div className={`flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar items-center gap-1.5 rounded-2xl border p-1.5 ${dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'}`}>
              {modeTabs.map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                    tab === key ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow' : `${muted} hover:text-indigo-400`
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>
          );
        }
        const activePillar =
          tab === 'payslips' || tab === 'advances'
            ? 'pay_loans'
            : tab === 'tax'
            ? 'tax_declarations'
            : tab === 'attendance' || tab === 'leaves'
            ? 'time_leaves'
            : tab === 'claims'
            ? 'claims_reimb'
            : tab === 'benefits' || tab === 'documents' || tab === 'gmc' || tab === 'onboarding'
            ? 'docs_letters'
            : tab === 'helpdesk' || tab === 'exit'
            ? 'help_exit'
            : 'profile_privacy';
        const mappedClientObj = clients.find((c) => c.id === activeAsc.clientId);
        const dailyGridEnabled = Boolean(mappedClientObj?.dailyAttendanceEnabled);
        const pillarTabs = [
          { key: 'pay_loans', label: '1. Pay & Loans', Icon: IndianRupee, defaultTab: 'payslips' as EssTab },
          { key: 'tax_declarations', label: '2. Tax & Form 130', Icon: Calculator, defaultTab: 'tax' as EssTab },
          {
            key: 'time_leaves',
            label: dailyGridEnabled ? '3. Time & Leaves' : '3. Leaves & Holidays',
            Icon: Calendar,
            defaultTab: (dailyGridEnabled ? 'attendance' : 'leaves') as EssTab,
          },
          { key: 'claims_reimb', label: `4. Claims & Reimb. (${ascClaims.length})`, Icon: Wallet, defaultTab: 'claims' as EssTab },
          { key: 'docs_letters', label: `5. Docs & Letters (${vaultCount})`, Icon: HeartPulse, defaultTab: 'benefits' as EssTab },
          { key: 'profile_privacy', label: '6. Profile & Privacy', Icon: Landmark, defaultTab: 'bank_assets' as EssTab },
          { key: 'help_exit', label: `7. Help & Exit (${ascTickets.length})`, Icon: MessageSquare, defaultTab: 'helpdesk' as EssTab },
        ];
        const subPills: Array<{ key: EssTab; label: string }> =
          activePillar === 'pay_loans'
            ? [
                { key: 'payslips', label: 'Payslips & Explainer' },
                { key: 'advances', label: `Salary Advances & EMIs (${ascAdvances.length})` },
              ]
            : activePillar === 'time_leaves'
            ? (dailyGridEnabled
                ? [
                    { key: 'attendance', label: 'Daily Attendance & Regularization' },
                    { key: 'leaves', label: 'Leaves & Holiday Calendar' },
                  ]
                : [{ key: 'leaves', label: 'Leaves & Holiday Calendar' }])
            : activePillar === 'docs_letters'
            ? [
                { key: 'benefits', label: 'HR Letters & Joining Kit' },
                { key: 'documents', label: `Document Vault (${vaultCount})` },
                { key: 'gmc', label: 'GMC Insurance E-Card' },
              ]
            : activePillar === 'help_exit'
            ? [
                { key: 'helpdesk', label: `Helpdesk & POSH (${ascTickets.length})` },
                { key: 'exit', label: 'Resignation, NOC & 2-Day F&F' },
              ]
            : [];
        return (
          <div className="space-y-2">
            <div className={`flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar items-center gap-1.5 rounded-2xl border p-1.5 ${dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'}`}>
              {pillarTabs.map(({ key, label, Icon, defaultTab }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(defaultTab)}
                  className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                    activePillar === key ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow' : `${muted} hover:text-indigo-400`
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>
            {subPills.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {subPills.map((sp) => (
                  <button
                    key={sp.key}
                    type="button"
                    onClick={() => setTab(sp.key)}
                    className={`rounded-full px-3 py-1 text-[11px] font-bold transition cursor-pointer ${
                      tab === sp.key
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : `border ${bdr} ${muted} hover:text-indigo-400`
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })()}
      <DpdpFirstLoginGate
        dark={dark}
        subjectId={activeAsc.id}
        subjectRef={activeAsc.empCode || activeAsc.applicationRef || activeAsc.id}
        subjectName={activeAsc.fullName}
        portalType="associate"
        isPreJoining={isPreJoining}
      >
      {/* ====================================================================
          TAB 1: PAYSLIPS & FY YTD
         ==================================================================== */}
      {!isPreJoining && tab === 'payslips' && (
        isPreJoining || !pr ? (
          <div className={`rounded-2xl border border-dashed p-10 text-center space-y-2 ${card}`}>
            <Lock className="w-7 h-7 text-violet-400 mx-auto" />
            <div className="text-sm font-extrabold">Payslips Unlock After Day-1 Joining</div>
            <p className={`text-xs max-w-md mx-auto ${muted}`}>
              Your profile is currently in <strong>Pre-Joining</strong> (Target DOJ: {activeAsc.joiningDate}).
              Complete your KYC and Document Upload Vault so your first salary credits smoothly!
            </p>
          </div>
        ) : (() => {
          const isSlipPublished = isAssociatePayslipPublished({
            cycle: effectiveSlipCycle,
            clientId: activeAsc.clientId,
            isGlobalCycleLocked: effectiveSlipCycle === activeCycle && isCycleLocked,
            isClientLocked: isClientCycleLocked(effectiveSlipCycle, activeAsc.clientId),
            state: payslipPublishState,
          });
          return (
          <div className="max-w-4xl">
            <div className={`rounded-2xl border p-5 space-y-4 ${card}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-inherit pb-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-sm font-extrabold text-emerald-400">
                      Monthly Payslip
                    </div>
                    <select
                      value={effectiveSlipCycle}
                      onChange={(e) => setPayslipCycle(e.target.value)}
                      className={`rounded-lg border px-2 py-0.5 text-[11px] font-mono font-bold ${inp}`}
                    >
                      {payslipChoices.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      isSlipPublished ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-300'
                    }`}>
                      {isSlipPublished ? 'Published' : 'Not Published Yet'}
                    </span>
                  </div>
                  <div className={`text-[11px] ${muted}`}>
                    {activeOffice.legalName} • Bank{' '}
                    {maskBankAccount(activeAsc.bankAccountNumber, activeAsc.bankAccountLast4)}
                    {isSlipPublished ? ` • Paid Days: ${pr.payableDays}/${pr.totalDays}` : ''}
                  </div>
                </div>
                {isSlipPublished && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openBrandedPrintWindow(
                        buildBrandedPayslipHtml({
                          associate: slipResolvedAsc,
                          payroll: pr,
                          cycle: effectiveSlipCycle,
                          leavesMap,
                          clients,
                          agency: activeOffice,
                        })
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Official PDF
                  </button>
                  <CompactDownloadMenu
                    dark={dark}
                    label="Downloads"
                    items={[
                      {
                        id: 'txt-slip',
                        label: `Text Payslip (${effectiveSlipCycle})`,
                        hint: 'Plain-text copy (.txt)',
                        onClick: () => {
                          downloadFile(
                            `Apxio_Payslip_${activeAsc.empCode}_${effectiveSlipCycle.replace(/\s+/g, '_')}.txt`,
                            buildPayslipText(slipResolvedAsc, pr, effectiveSlipCycle, leavesMap, clients, activeOffice),
                            'text/plain'
                          );
                          logEssAction(`Downloaded monthly payslip (${effectiveSlipCycle})`);
                          toast('Payslip Downloaded', `Saved ${effectiveSlipCycle} payslip.`);
                        },
                      },
                      {
                        id: 'fy-zip',
                        label: `FY Payslip Pack (.zip)`,
                        hint: 'All published slips + summary CSV',
                        onClick: () => {
                          const fy = getFinancialYearLabel(effectiveSlipCycle);
                          const published = payslipChoices
                            .filter((cyc) =>
                              isAssociatePayslipPublished({
                                cycle: cyc,
                                clientId: activeAsc.clientId,
                                isGlobalCycleLocked: cyc === activeCycle && isCycleLocked,
                                isClientLocked: isClientCycleLocked(cyc, activeAsc.clientId),
                                state: payslipPublishState,
                              })
                            )
                            .map((cyc) => {
                              const rAsc = resolveCycleAssociate(activeAsc, cyc, cycleOverrides);
                              const pRow = computePayroll(rAsc, cyc, fnfLwdMap.get(activeAsc.id), minWagesConfig.table);
                              return {
                                cycle: cyc,
                                payroll: pRow,
                                payslipText: buildPayslipText(rAsc, pRow, cyc, leavesMap, clients, activeOffice),
                              };
                            });
                          const res = downloadMemberFyPayslipZip({
                            member: activeAsc,
                            fyLabel: fy,
                            agency: activeOffice,
                            publishedSlips: published,
                          });
                          logEssAction(`Downloaded FY Payslip Bundle (${res.filename})`);
                          toast('FY Payslip Pack Downloaded', `${res.count} published payslip(s) bundled in ${res.filename}.`);
                        },
                      },
                      {
                        id: 'letters-zip',
                        label: 'HR Letters Archive (.zip)',
                        hint: `${getIssuedRecordsForAssociate(activeAsc.id).length} issued letter(s)`,
                        disabled: getIssuedRecordsForAssociate(activeAsc.id).length === 0,
                        onClick: () => {
                          const res = downloadMemberLettersVaultZip({
                            member: activeAsc,
                            letters: getIssuedRecordsForAssociate(activeAsc.id),
                          });
                          logEssAction(`Downloaded Letters Archive (${res.filename})`);
                          toast('Letters Archive Downloaded', `${res.count} issued letter(s) in ${res.filename}.`);
                        },
                      },
                      {
                        id: 'claims-csv',
                        label: 'My Expense Claims (.csv)',
                        hint: `${ascClaims.length} claim(s) logged`,
                        disabled: ascClaims.length === 0,
                        onClick: () => {
                          downloadFile(
                            `Apxio_My_Claims_${activeAsc.empCode || activeAsc.id}_${getTodayIso()}.csv`,
                            buildMemberClaimsCsv(ascClaims),
                            'text/csv'
                          );
                          toast('Claims Exported', `Exported ${ascClaims.length} claim(s) to CSV.`);
                        },
                      },
                    ]}
                  />
                </div>
                )}
              </div>
              {!isSlipPublished ? (
                <div className={`rounded-xl border border-dashed p-8 text-center space-y-2 ${bdr}`}>
                  <Lock className="w-7 h-7 text-amber-400 mx-auto" />
                  <div className="text-sm font-extrabold">Payslip for {effectiveSlipCycle} Not Published Yet</div>
                  <p className={`text-xs max-w-md mx-auto ${muted}`}>
                    Your payslip for <strong>{effectiveSlipCycle}</strong> will appear here once payroll is locked and published by HR &amp; Finance. Select an earlier published cycle from the dropdown above if needed.
                  </p>
                </div>
              ) : (
                <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
                <div className={`rounded-xl border p-3.5 space-y-1.5 ${bdr}`}>
                  <div className="font-sans font-extrabold text-emerald-400 mb-1">Earnings</div>
                  <div className="flex justify-between"><span>Basic + DA</span><span>{inr(pr.basic)}</span></div>
                  <div className="flex justify-between"><span>HRA</span><span>{inr(pr.hra)}</span></div>
                  <div className="flex justify-between"><span>Special Allowance</span><span>{inr(pr.specialAllowance)}</span></div>
                  {pr.customComponents.map((c) => (
                    <div key={c.id} className="flex justify-between"><span>{c.name}</span><span>{inr(c.amount)}</span></div>
                  ))}
                  {pr.overtimePay > 0 && <div className="flex justify-between text-cyan-400"><span>Overtime (2×)</span><span>{inr(pr.overtimePay)}</span></div>}
                  {pr.variableIncentive > 0 && <div className="flex justify-between text-emerald-400"><span>Variable Pay</span><span>{inr(pr.variableIncentive)}</span></div>}
                  {pr.arrearsAmount > 0 && <div className="flex justify-between text-cyan-400"><span>Arrears</span><span>{inr(pr.arrearsAmount)}</span></div>}
                  <div className="flex justify-between pt-2 border-t border-inherit font-extrabold">
                    <span>Total Gross</span><span className="text-emerald-400">{inr(pr.earnedGross)}</span>
                  </div>
                </div>
                <div className={`rounded-xl border p-3.5 space-y-1.5 ${bdr}`}>
                  <div className="font-sans font-extrabold text-rose-400 mb-1">Deductions</div>
                  <div className="flex justify-between"><span>Employee EPF (12%)</span><span>{inr(pr.epfEmployee)}</span></div>
                  {(pr.vpfEmployee ?? 0) > 0 && <div className="flex justify-between text-indigo-300"><span>Voluntary PF (VPF)</span><span>{inr(pr.vpfEmployee ?? 0)}</span></div>}
                  {pr.esicEmployee > 0 && <div className="flex justify-between"><span>Employee ESIC</span><span>{inr(pr.esicEmployee)}</span></div>}
                  <div className="flex justify-between"><span>Professional Tax</span><span>{inr(pr.professionalTax)}</span></div>
                  {pr.lwfEmployee > 0 && <div className="flex justify-between"><span>Employee LWF</span><span>₹{pr.lwfEmployee}</span></div>}
                  <div className="flex justify-between"><span>Income Tax (TDS)</span><span>{inr(pr.tdsEstimated)}</span></div>
                  {pr.advanceRecovery > 0 && <div className="flex justify-between text-amber-400"><span>Advance EMI</span><span>{inr(pr.advanceRecovery)}</span></div>}
                  <div className="flex justify-between pt-2 border-t border-inherit font-extrabold">
                    <span>Total Deductions</span><span className="text-rose-400">{inr(pr.totalDeductions)}</span>
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold">Net In-Hand Take-Home ({effectiveSlipCycle})</div>
                  {(() => {
                    const utrStamp = getUtrStamp(effectiveSlipCycle, activeAsc.empCode);
                    if (!utrStamp) return null;
                    return (
                      <div
                        className={`font-mono text-[10px] font-bold mt-0.5 ${
                          utrStamp.status === 'Credited' ? 'text-cyan-300' : 'text-rose-300'
                        }`}
                      >
                        {utrStamp.status === 'Credited'
                          ? `✓ Bank Credited • UTR: ${utrStamp.utrRef}`
                          : `⚠ NEFT Bounced (${utrStamp.utrRef}) — Re-queued for Batch 2`}
                      </div>
                    );
                  })()}
                </div>
                <span className="font-mono text-lg font-extrabold text-emerald-400">{inr(pr.netTakeHome)}</span>
              </div>
              <PayslipExplainerCard dark={dark} current={pr} />
                </>
              )}
            </div>
          </div>
          );
        })()
      )}
      {/* TAB 1B: TAX & FORM 16 (FY YTD + 80C/80D/HRA PROOF VAULT) */}
      {!isPreJoining && tab === 'tax' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            {/* FY YTD Summary Card */}
            <div className={`rounded-2xl border p-5 space-y-3 ${card}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-extrabold text-indigo-400">
                  Financial Year YTD ({ytdRow?.fyLabel ?? getFinancialYearLabel(activeCycle)})
                </div>
                {ytdRow && (
                  <button
                    type="button"
                    onClick={() => {
                      openBrandedPrintWindow(
                        buildForm16PartBHtml({
                          associate: activeAsc,
                          agency: activeOffice,
                          fyLabel: ytdRow.fyLabel,
                          regime: ytdRow.declaration.regime === 'Old' ? 'Old' : 'New',
                          ytdGross: ytdRow.ytdGross,
                          ytdEpf: ytdRow.ytdEpf,
                          ytdPt: ytdRow.ytdPt,
                          ytdTdsPaid: ytdRow.ytdTdsPaid,
                        })
                      );
                      logEssAction(`Downloaded Form 16 (Part B) PDF (${ytdRow.fyLabel})`);
                      toast('Form 16 (Part B) Ready', `Opened official ${ytdRow.fyLabel} Part B annexure for print/PDF.`);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                  >
                    <Printer className="w-3 h-3" /> Form 16 (Part B) PDF
                  </button>
                )}
              </div>
              {ytdRow && (
                <div className={`rounded-xl border p-3.5 space-y-2 text-xs font-mono ${bdr}`}>
                  <div className="flex justify-between"><span className={`font-sans ${muted}`}>YTD Earned Gross</span><strong>{inr(ytdRow.ytdGross)}</strong></div>
                  <div className="flex justify-between"><span className={`font-sans ${muted}`}>YTD Employee EPF</span><strong>{inr(ytdRow.ytdEpf)}</strong></div>
                  <div className="flex justify-between"><span className={`font-sans ${muted}`}>YTD Professional Tax</span><strong>{inr(ytdRow.ytdPt)}</strong></div>
                  <div className="flex justify-between"><span className={`font-sans ${muted}`}>YTD TDS Deducted</span><strong>{inr(ytdRow.ytdTdsPaid)}</strong></div>
                  <div className="flex justify-between pt-2 border-t border-inherit font-extrabold text-emerald-400">
                    <span className="font-sans">YTD Net Credited</span><span>{inr(ytdRow.ytdNet)}</span>
                  </div>
                </div>
              )}
              <p className={`text-[11px] ${muted}`}>
                Tax Regime: <strong>{ytdRow?.declaration.regime === 'Old' ? 'Old Tax Regime' : 'New Regime (u/s 115BAC)'}</strong>. Upload 80C / 80D / HRA proofs on the right for HR Maker-Checker verification.
              </p>
            </div>
            {/* ESS Tax Investment Proof Upload Vault (80C / 80D / HRA + Landlord PAN) */}
            <div className={`lg:col-span-2 rounded-2xl border p-5 space-y-3.5 text-xs ${card}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-extrabold text-cyan-400">
                    Tax Investment Proof Vault ({ytdRow?.fyLabel ?? getFinancialYearLabel(activeCycle)})
                  </div>
                  <div className={`text-[10px] ${muted}`}>
                    Attach ELSS/PPF/LIC (80C), Mediclaim (80D), or Rent Receipts (HRA — Landlord PAN mandatory above ₹1,00,000/yr)
                  </div>
                </div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!taxProofForm.description.trim() || taxProofForm.declaredAmount <= 0) {
                    toast('Incomplete Proof', 'Enter a description and positive declared amount.', 'warning');
                    return;
                  }
                  const cleanLlPan = taxProofForm.landlordPan.trim().toUpperCase();
                  if (
                    taxProofForm.category === 'HRA Rent' &&
                    taxProofForm.declaredAmount > 100_000 &&
                    !validatePan(cleanLlPan, 'any').valid
                  ) {
                    toast('Landlord PAN Required', 'Annual rent > ₹1,00,000 requires a valid 10-char Landlord PAN.', 'warning');
                    return;
                  }
                  const proofId = `tp-${Date.now()}`;
                  const finishAdd = (meta?: { fileName: string; sizeBytes: number; uploadedAt: string }): void => {
                    updateTaxProofs((prev) => [
                      {
                        id: proofId,
                        associateId: activeAsc.id,
                        empCode: activeAsc.empCode,
                        associateName: activeAsc.fullName,
                        fyLabel: ytdRow?.fyLabel ?? getFinancialYearLabel(activeCycle),
                        category: taxProofForm.category,
                        description: taxProofForm.description.trim(),
                        declaredAmount: Math.round(taxProofForm.declaredAmount),
                        landlordPan: taxProofForm.category === 'HRA Rent' && cleanLlPan ? cleanLlPan : undefined,
                        fileName: meta?.fileName,
                        sizeBytes: meta?.sizeBytes,
                        uploadedAt: meta?.uploadedAt ?? new Date().toISOString().slice(0, 16).replace('T', ' '),
                        status: 'Submitted',
                      },
                      ...prev,
                    ]);
                    setTaxProofForm((f) => ({ ...f, description: '', landlordPan: '' }));
                    setTaxProofFile(null);
                    logEssAction(`Submitted Tax Proof (${taxProofForm.category}): ${taxProofForm.description.trim()} — ${inr(Math.round(taxProofForm.declaredAmount))}`);
                    toast('Tax Proof Submitted', 'Visible immediately in Payroll → Tax & YTD for HR verification.');
                  };
                  if (taxProofFile) {
                    void saveTaxProofFile(proofId, activeAsc.id, taxProofFile)
                      .then((m) => finishAdd(m))
                      .catch((err) => toast('Upload Error', String(err?.message ?? err), 'warning'));
                  } else {
                    finishAdd();
                  }
                }}
                className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end"
              >
                <div>
                  <label className={fieldLabelCls}>Section</label>
                  <select
                    value={taxProofForm.category}
                    onChange={(e) => setTaxProofForm({ ...taxProofForm, category: e.target.value as TaxProofCategory })}
                    className={`w-full rounded-xl border px-2.5 py-2 ${inp}`}
                  >
                    <option value="80C">Sec 80C</option>
                    <option value="80D">Sec 80D</option>
                    <option value="HRA Rent">HRA Rent</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className={fieldLabelCls}>Proof Description *</label>
                  <input
                    required
                    placeholder="e.g. PPF Statement / LIC / Rent Apr–Dec"
                    value={taxProofForm.description}
                    onChange={(e) => setTaxProofForm({ ...taxProofForm, description: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Amount (₹) *</label>
                  <NumberInput
                    min={1}
                    value={taxProofForm.declaredAmount}
                    onValueChange={(v) => setTaxProofForm({ ...taxProofForm, declaredAmount: Math.max(0, v) })}
                    className={`w-full rounded-xl border px-2.5 py-2 font-mono ${inp}`}
                  />
                </div>
                {taxProofForm.category === 'HRA Rent' ? (
                  <div>
                    <label className={fieldLabelCls}>Landlord PAN {taxProofForm.declaredAmount > 100_000 ? '*' : '(Opt.)'}</label>
                    <input
                      maxLength={10}
                      placeholder="ABCDE1234F"
                      value={taxProofForm.landlordPan}
                      onChange={(e) => setTaxProofForm({ ...taxProofForm, landlordPan: e.target.value.toUpperCase() })}
                      className={`w-full rounded-xl border px-2.5 py-2 font-mono ${inp}`}
                    />
                  </div>
                ) : (
                  <div>
                    <label className={fieldLabelCls}>File (PDF/JPG ≤5 MB)</label>
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      onChange={(e) => setTaxProofFile(e.target.files?.[0] ?? null)}
                      className={`w-full text-[10px] ${muted}`}
                    />
                  </div>
                )}
                <button
                  type="submit"
                  className="rounded-xl bg-indigo-600 hover:bg-indigo-500 py-2 font-bold text-white cursor-pointer"
                >
                  Upload Proof
                </button>
                {taxProofForm.category === 'HRA Rent' && (
                  <div className="sm:col-span-6">
                    <label className={fieldLabelCls}>Attach Rent Receipt / Lease Copy (PDF/JPG ≤5 MB)</label>
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      onChange={(e) => setTaxProofFile(e.target.files?.[0] ?? null)}
                      className={`text-[10px] ${muted}`}
                    />
                  </div>
                )}
              </form>
              {taxProofs.filter((p) => p.associateId === activeAsc.id).length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-inherit">
                  {taxProofs
                    .filter((p) => p.associateId === activeAsc.id)
                    .map((pf) => (
                      <div key={pf.id} className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                        <div className="min-w-0">
                          <div className="font-bold flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] text-indigo-300">{pf.category}</span>
                            <span>{pf.description}</span>
                            <span className="font-mono text-emerald-400">{inr(pf.declaredAmount)}</span>
                            <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                              pf.status === 'Verified'
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : pf.status === 'Rejected'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}>
                              {pf.status}
                            </span>
                          </div>
                          <div className={`text-[10px] font-mono ${muted}`}>
                            {pf.fileName ? `${pf.fileName} • ` : ''}{pf.uploadedAt}
                            {pf.landlordPan ? ` • Landlord PAN: ${pf.landlordPan}` : ''}
                            {pf.rejectReason && pf.status === 'Rejected' ? ` • Reason: ${pf.rejectReason}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {pf.fileName && (
                            <button
                              type="button"
                              onClick={() => void openTaxProofPreview(pf.id)}
                              className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                            >
                              Open
                            </button>
                          )}
                          {pf.status !== 'Verified' && (
                            <button
                              type="button"
                              onClick={() => {
                                if (pf.fileName) void deleteTaxProofFile(pf.id);
                                updateTaxProofs((prev) => prev.filter((x) => x.id !== pf.id));
                                logEssAction(`Deleted Tax Proof: ${pf.category} — ${pf.description}`);
                                toast('Proof Removed', `Deleted ${pf.description}.`, 'warning');
                              }}
                              className="rounded-lg bg-rose-500/15 px-2 py-1 text-[10px] font-bold text-rose-400 cursor-pointer"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
            {/* Full-Width Tax Regime Declaration & Annual Estimator (1:1 Core Team ESS Parity) */}
            {(() => {
              const fyLbl = ytdRow?.fyLabel ?? getFinancialYearLabel(activeCycle);
              const regimeLock = getTaxRegimeLock(fyLbl, activeAsc.id);
              const ascDecl: TaxDeclaration = ytdRow?.declaration ?? defaultTaxDeclaration(activeAsc.id);
              const effectiveRegime = regimeLock ? regimeLock.regime : ascDecl.regime;
              const projectedAnnual = (ytdRow?.projectedAnnualGross ?? (activeAsc.monthlyGross * 12));
              const newRegimeTax = computeNewRegimeAnnualTax(projectedAnnual);
              const oldRegimeTax = computeOldRegimeAnnualTax(projectedAnnual, (ytdRow?.ytdPt ?? 0) * 2, ascDecl);
              const updateAscDecl = (patch: Partial<TaxDeclaration>) => {
                const safePatch: Partial<TaxDeclaration> =
                  regimeLock && patch.regime && patch.regime !== regimeLock.regime
                    ? { ...patch, regime: regimeLock.regime }
                    : patch;
                saveAssociateTaxDeclaration(activeAsc.id, safePatch);
              };
              return (
                <div className={`lg:col-span-3 rounded-2xl border p-4 space-y-3 ${card}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-extrabold flex items-center gap-1.5 text-indigo-400">
                      <Calculator className="w-4 h-4" /> Tax Regime Declaration &amp; Annual Estimator ({fyLbl})
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        regimeLock
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {regimeLock ? <Lock className="w-3 h-3" /> : null}
                      {regimeLock
                        ? `Locked: ${regimeLock.regime === 'Old' ? 'Old Regime' : 'New (115BAC)'} • ${regimeLock.declarationRef}`
                        : 'Not Locked Yet — Declare & Lock Below'}
                    </span>
                  </div>
                  {!regimeLock ? (
                    <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2 text-xs">
                      <div className="font-bold text-amber-300">
                        Mandatory FY Tax Regime Lock (CBDT Circular 04/2023)
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {(['New', 'Old'] as const).map((reg) => (
                          <button
                            key={reg}
                            type="button"
                            onClick={() => {
                              setRegimeChoice(reg);
                              updateAscDecl({ regime: reg });
                            }}
                            className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${
                              (regimeChoice || ascDecl.regime) === reg
                                ? 'border-indigo-500 bg-indigo-600 text-white'
                                : `${bdr} ${muted}`
                            }`}
                          >
                            {reg === 'New' ? 'New Regime (u/s 115BAC)' : 'Old Tax Regime (80C/80D/HRA)'}
                          </button>
                        ))}
                      </div>
                      <label className="flex items-start gap-2 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={regimeAck}
                          onChange={(e) => setRegimeAck(e.target.checked)}
                        />
                        <span>
                          I confirm my <strong>{effectiveRegime === 'Old' ? 'Old Tax Regime' : 'New Regime (u/s 115BAC)'}</strong> selection for {fyLbl} is final and cannot be changed once locked.
                        </span>
                      </label>
                      <button
                        type="button"
                        disabled={!regimeAck}
                        onClick={() => {
                          const chosen = effectiveRegime;
                          const rec = lockTaxRegime({
                            fyLabel: fyLbl,
                            memberId: activeAsc.id,
                            empCode: activeAsc.empCode || activeAsc.applicationRef || 'EMP',
                            memberName: activeAsc.fullName,
                            regime: chosen,
                            syncAssociateDecl: true,
                          });
                          setRegimeAck(false);
                          logEssAction(`Locked ${fyLbl} Tax Regime Declaration: ${chosen} (${rec.declarationRef})`);
                          toast('Tax Regime Locked', `${chosen} Regime locked for ${fyLbl} (${rec.declarationRef}).`);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" /> Lock Tax Regime Declaration
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
                      <strong>Locked on {regimeLock.lockedAtIso} UTC</strong> (Ref: <span className="font-mono">{regimeLock.declarationRef}</span>) — Your Tax Regime cannot be changed from ESS. Contact HR / Super Admin for exceptional corrections.
                    </div>
                  )}
                  <div className="grid gap-3 sm:grid-cols-4 text-xs">
                    <div>
                      <label className={`block text-[10px] font-bold mb-1 ${muted}`}>
                        Tax Regime {regimeLock ? '(Locked)' : ''}
                      </label>
                      <select
                        value={effectiveRegime}
                        disabled={Boolean(regimeLock)}
                        onChange={(e) => {
                          const r = e.target.value as 'New' | 'Old';
                          setRegimeChoice(r);
                          updateAscDecl({ regime: r });
                        }}
                        className={`w-full rounded-xl border px-3 py-2 disabled:opacity-60 disabled:cursor-not-allowed ${inp}`}
                      >
                        <option value="New">New Regime (115BAC)</option>
                        <option value="Old">Old Regime (80C/80D/HRA)</option>
                      </select>
                    </div>
                    <div>
                      <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Sec 80C (Max ₹1.5L)</label>
                      <NumberInput
                        value={ascDecl.sec80C}
                        onValueChange={(v) => updateAscDecl({ sec80C: Math.min(150_000, Math.max(0, v || 0)) })}
                        min={0}
                        max={150_000}
                        allowDecimal={false}
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Sec 80D Medical (₹)</label>
                      <NumberInput
                        value={ascDecl.sec80D}
                        onValueChange={(v) => updateAscDecl({ sec80D: Math.min(100_000, Math.max(0, v || 0)) })}
                        min={0}
                        max={100_000}
                        allowDecimal={false}
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-[10px] font-bold mb-1 ${muted}`}>HRA Exemption (₹)</label>
                      <NumberInput
                        value={ascDecl.hraExemption}
                        onValueChange={(v) => updateAscDecl({ hraExemption: Math.max(0, v || 0) })}
                        min={0}
                        allowDecimal={false}
                        className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                      />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 text-xs">
                    <div className={`rounded-xl border p-3 ${bdr}`}>
                      <div className={`text-[10px] font-bold ${muted}`}>Estimated Annual Tax — New Regime</div>
                      <div className="text-lg font-mono font-extrabold text-emerald-400 mt-0.5">{inr(newRegimeTax.tax)}</div>
                    </div>
                    <div className={`rounded-xl border p-3 ${bdr}`}>
                      <div className={`text-[10px] font-bold ${muted}`}>Estimated Annual Tax — Old Regime</div>
                      <div className="text-lg font-mono font-extrabold text-cyan-400 mt-0.5">{inr(oldRegimeTax.tax)}</div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
      )}
      {/* TAB 1C: SALARY ADVANCES & EMIS (UNDER 1. PAY & TAX) */}
      {!isPreJoining && tab === 'advances' && (
        <div className={`rounded-2xl border p-5 space-y-3 ${card}`}>
          <div className="text-sm font-extrabold text-amber-400 flex items-center gap-2">
            <Wallet className="w-4 h-4" /> My Salary Advances &amp; EMI Schedule ({ascAdvances.length})
          </div>
          {ascAdvances.length === 0 ? (
            <div className={`text-xs ${muted}`}>No active salary advances or field imprests.</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {ascAdvances.map((adv) => {
                const bal = Math.max(0, adv.principalAmount - adv.recoveredAmount);
                return (
                  <div key={adv.id} className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${bdr}`}>
                    <div className="flex justify-between font-bold">
                      <span>{adv.type} ({adv.issueDate})</span>
                      <StatusPill status={adv.status} />
                    </div>
                    <div className="flex justify-between font-mono text-[11px]">
                      <span>Principal: {inr(adv.principalAmount)}</span>
                      <span className="text-amber-400">Balance: {inr(bal)} ({inr(adv.monthlyEmi)}/mo)</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {/* ====================================================================
          TAB 2: PRE-JOINING KYC & 5-FORM JOINING KIT SELF-SERVICE
         ==================================================================== */}
      {isPreJoining && tab === 'onboarding' && (
        <div className={`grid grid-cols-1 ${isPreJoining ? 'max-w-2xl' : 'lg:grid-cols-2'} gap-6`}>
          <form onSubmit={handleSaveKyc} className={`rounded-2xl border p-5 space-y-3.5 ${card}`}>
            <div className="text-sm font-extrabold text-indigo-400">
              Update Statutory KYC &amp; Full Bank Details
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className={fieldLabelCls}>PAN Number (5L-4D-1L)</label>
                <input
                  maxLength={10}
                  value={kycDraft.panNumber}
                  onChange={(e) => setKycDraft({ ...kycDraft, panNumber: e.target.value.toUpperCase() })}
                  placeholder="ABCDE1234F"
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>EPFO UAN (12 Digits)</label>
                <input
                  maxLength={12}
                  value={kycDraft.uanNumber}
                  onChange={(e) => setKycDraft({ ...kycDraft, uanNumber: digitsOnly(e.target.value, 12) })}
                  placeholder="101482910384"
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Full Bank Account No. (9–18 Digits)</label>
                <input
                  maxLength={18}
                  value={kycDraft.bankAccountNumber}
                  onChange={(e) => setKycDraft({ ...kycDraft, bankAccountNumber: digitsOnly(e.target.value, 18) })}
                  placeholder="50100284719284"
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Bank IFSC (11 Alphanumeric)</label>
                <input
                  maxLength={11}
                  value={kycDraft.ifscCode}
                  onChange={(e) => setKycDraft({ ...kycDraft, ifscCode: e.target.value.toUpperCase() })}
                  placeholder="HDFC0000240"
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Date of Birth</label>
                <DatePicker
                  value={kycDraft.dob}
                  onChange={(iso) => setKycDraft({ ...kycDraft, dob: iso })}
                  dark={dark}
                  placeholder="Select DOB..."
                  clearable
                />
              </div>
              <div className="sm:col-span-2">
                <label className={fieldLabelCls}>Current Residential Address</label>
                <input
                  value={kycDraft.residentialAddress}
                  onChange={(e) => setKycDraft({ ...kycDraft, residentialAddress: e.target.value })}
                  placeholder="Flat, Building, Street, City, Pincode"
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2.5 text-xs font-bold text-white shadow cursor-pointer"
            >
              Save KYC &amp; Bank Details
            </button>
          </form>
        </div>
      )}
      {/* ====================================================================
          TAB 3: SHARED DOCUMENT VAULT (EXACT PARITY WITH CORE TEAM & ADVISOR)
         ==================================================================== */}
      {tab === 'documents' && (
        <UnifiedPortalWorkspace
          dark={dark}
          portalType="associate"
          member={activeAsc}
          activeSection="vault"
          onSyncDocFlag={(key, checked) =>
            setAssociates((prev) =>
              prev.map((a) =>
                a.id === activeAsc.id ? { ...a, docs: { ...a.docs, [key]: checked } } : a
              )
            )
          }
        />
      )}
      {/* ====================================================================
          TAB 4: LEAVES & ATTENDANCE SELF-SERVICE
         ==================================================================== */}
      {!isPreJoining && !isExited && tab === 'attendance' && (
        <div className="space-y-5">
          {!clients.find((c) => c.id === activeAsc.clientId)?.dailyAttendanceEnabled ? (
            <div className={`rounded-2xl border p-6 text-center space-y-3 ${card}`}>
              <div className="text-sm font-extrabold text-indigo-400">
                Daily Attendance Tracked on Client Biometric / Portal
              </div>
              <p className={`text-xs max-w-md mx-auto ${muted}`}>
                Your client ({activeAsc.clientName}) tracks daily punches on their own attendance system. Approved monthly payable days and overtime sync automatically to your payslip.
              </p>
              <button
                type="button"
                onClick={() => setTab('leaves')}
                className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                Open Leaves &amp; Holiday Calendar
              </button>
            </div>
          ) : (
            <DailyAttendancePanel
              dark={dark}
              mode="ess"
              associate={resolvedAsc}
              cycle={activeCycle}
              fnfLwd={fnfLwdMap.get(activeAsc.id)}
              locked={isCycleLocked || isClientCycleLocked(activeCycle, activeAsc.clientId)}
            />
          )}
        </div>
      )}
      {!isPreJoining && !isExited && tab === 'leaves' && (
        <div className="space-y-5">
          {!isPreJoining && (() => {
            const yr = parseCycle(activeCycle).year || 2026;
            const autoRefused = countRefusedLeaveDaysForAssociate(activeAsc.id, yr);
            const approxWorked =
              activeAsc.joiningDate && activeAsc.joiningDate > `${yr}-01-01`
                ? Math.max(
                    0,
                    Math.min(
                      280,
                      Math.round(
                        ((new Date(`${yr}-12-31T00:00:00`).getTime() -
                          new Date(`${activeAsc.joiningDate}T00:00:00`).getTime()) /
                          86_400_000) *
                          0.8
                      )
                    )
                  )
                : 260;
            const osh = computeOshLeaveWithWages({
              associateId: activeAsc.id,
              empCode: activeAsc.empCode,
              fullName: activeAsc.fullName,
              clientName: activeAsc.clientName,
              role: activeAsc.role,
              joiningDate: activeAsc.joiningDate,
              calendarYear: yr,
              basicPlusDaMonthly: activeAsc.salaryStructure.basic || Math.round(activeAsc.monthlyGross * ((readMasterRules().statutory.basicPctOfCtcFloor || 51) / 100)),
              daysActuallyWorked: approxWorked,
              previousYearNormalBalance: 0,
              refusedLeaveDays: autoRefused,
              availedInYear: lvRec.elUsed,
            });
            return (
              <div className={`rounded-2xl border p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono ${card}`}>
                <div>
                  <span className={`block font-sans text-[10px] ${muted}`}>OSH Sec 32 Eligibility (CY {yr})</span>
                  <strong className={osh.isEligible ? 'text-emerald-400' : 'text-amber-300'}>
                    {osh.isEligible ? `Eligible (${osh.qualifyingDays}/${osh.eligibilityThreshold}d)` : `${osh.daysShortForEligibility}d Short`}
                  </strong>
                </div>
                <div>
                  <span className={`block font-sans text-[10px] ${muted}`}>Earned (1 / 20d Worked)</span>
                  <strong className="text-indigo-400">{osh.earnedCurrentYear} Days</strong>
                </div>
                <div>
                  <span className={`block font-sans text-[10px] ${muted}`}>Carry-Forward (≤30 + Refused ∞)</span>
                  <strong className="text-cyan-400">{osh.totalCarryForwardNextYear}d ({osh.refusedCarryForward} ref.)</strong>
                </div>
                <div>
                  <span className={`block font-sans text-[10px] ${muted}`}>Encashment Rate (Basic÷26)</span>
                  <strong>{inr(osh.dailyWageRate)}/day</strong>
                </div>
              </div>
            );
          })()}
          <EssLeavesPanel
            dark={dark}
            associate={activeAsc}
            resolvedAsc={resolvedAsc}
            clBal={clBal}
            slBal={slBal}
            elBal={elBal}
            clUsed={lvRec.clUsed}
            slUsed={lvRec.slUsed}
            elUsed={lvRec.elUsed}
            clQuota={leavePol.casualLeaves}
            slQuota={leavePol.sickLeaves}
            elQuota={leavePol.earnedLeaves}
            policyMode={leavePol.mode}
          />
          {mappedClient && (
            <ClientHolidayCalendarPanel
              dark={dark}
              client={mappedClient}
              readOnly
              defaultSite={activeAsc.location}
            />
          )}
        </div>
      )}
      {/* ====================================================================
          TAB 5: EXPENSE REIMBURSEMENTS SELF-SERVICE
         ==================================================================== */}
      {!isPreJoining && !isExited && tab === 'claims' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!claimForm.receiptRef.trim() || claimForm.amount <= 0) {
                toast('Invalid Claim', 'Enter valid amount and receipt number.', 'warning');
                return;
              }
              const claimId = editingClaimId ?? `rmb-ess-${Date.now()}`;
              if (editingClaimId) {
                const isSa = activeUser.role === 'Super Admin';
                const targetClaim = claims.find((c) => c.id === editingClaimId);
                if (targetClaim && (targetClaim.revisionCount ?? 0) >= 1 && !isSa) {
                  toast(
                    'One-Time Edit Already Used',
                    'This claim was already edited once. Further changes require Super Admin.',
                    'warning'
                  );
                  setEditingClaimId(null);
                  return;
                }
                const nextRev = (targetClaim?.revisionCount ?? 0) + (isSa ? 0 : 1);
                setClaims((prev) =>
                  prev.map((r) =>
                    r.id === editingClaimId
                      ? {
                          ...r,
                          category: claimForm.category,
                          customCategory: claimForm.category === 'Other' ? claimForm.customCategory.trim() : undefined,
                          billDate: claimForm.billDate,
                          amount: claimForm.amount,
                          gstAmount: 0,
                          receiptRef: claimForm.receiptRef.trim().toUpperCase(),
                          notes: claimForm.notes.trim(),
                          status: isSa ? r.status : 'Pending',
                          lockedByClientApproval: isSa ? r.lockedByClientApproval : false,
                          revisionCount: nextRev,
                        }
                      : r
                  )
                );
              } else {
                setClaims((prev) => [
                  {
                    id: claimId,
                    associateId: activeAsc.id,
                    associateName: activeAsc.fullName,
                    clientName: activeAsc.clientName,
                    category: claimForm.category,
                    customCategory:
                      claimForm.category === 'Other' ? claimForm.customCategory.trim() : undefined,
                    billDate: claimForm.billDate,
                    amount: claimForm.amount,
                    gstAmount: 0,
                    billableToClient: true,
                    payoutMode: 'With Payroll',
                    status: 'Pending',
                    receiptRef: claimForm.receiptRef.trim().toUpperCase(),
                    notes: claimForm.notes.trim(),
                  },
                  ...prev,
                ]);
              }
              if (pendingReceiptFile) {
                void saveClaimReceipt(claimId, pendingReceiptFile)
                  .then((meta) => {
                    setReceiptMetaMap((prev) => ({ ...prev, [claimId]: meta }));
                  })
                  .catch((err) => toast('Receipt Upload Skipped', String(err?.message ?? err), 'warning'));
                setPendingReceiptFile(null);
              }
              setEditingClaimId(null);
              setClaimForm((f) => ({ ...f, customCategory: '', gstAmount: 0, receiptRef: '', notes: '' }));
              logEssAction(`${editingClaimId ? 'Updated' : 'Submitted'} Expense Claim (${claimForm.category}): ${inr(claimForm.amount + claimForm.gstAmount)} • Ref ${claimForm.receiptRef.trim().toUpperCase()}`);
              toast(
                editingClaimId ? 'Claim Updated' : 'Claim Submitted',
                editingClaimId
                  ? 'Updated pending expense claim.'
                  : 'Your expense claim is now Pending HR / Finance approval.'
              );
            }}
            className={`rounded-2xl border p-5 space-y-3 text-xs ${card}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-extrabold text-indigo-400">
                {editingClaimId ? 'Edit Pending Claim' : 'Submit New Expense Claim'}
              </div>
              {editingClaimId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingClaimId(null);
                    setPendingReceiptFile(null);
                    setClaimForm((f) => ({ ...f, receiptRef: '', notes: '', gstAmount: 0 }));
                  }}
                  className="text-[10px] font-bold text-amber-400 hover:underline cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>
            <div>
              <label className={fieldLabelCls}>Expense Category *</label>
              <select
                value={claimForm.category}
                onChange={(e) =>
                  setClaimForm({
                    ...claimForm,
                    category: e.target.value as ReimbursementClaim['category'],
                  })
                }
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {(Object.keys(POLICY_CAPS) as ReimbursementClaim['category'][]).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat} (Cap {inr(mappedClient?.customPolicyCaps?.[cat] ?? POLICY_CAPS[cat])})
                  </option>
                ))}
              </select>
            </div>
            {claimForm.category === 'Other' && (
              <div>
                <label className={fieldLabelCls}>Specify Expense Type *</label>
                <input
                  required
                  placeholder="e.g. Site Safety Boots / Printing"
                  value={claimForm.customCategory}
                  onChange={(e) => setClaimForm({ ...claimForm, customCategory: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={fieldLabelCls}>Total Bill Amount Paid (₹) *</label>
                <NumberInput
                  min={1}
                  value={claimForm.amount}
                  onValueChange={(__num) =>
                    setClaimForm({ ...claimForm, amount: Math.max(0, __num || 0), gstAmount: 0 })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Bill Date *</label>
                <DatePicker
                  value={claimForm.billDate}
                  onChange={(iso) => setClaimForm({ ...claimForm, billDate: iso })}
                  dark={dark}
                />
              </div>
            </div>
            <div className={`text-[10px] ${muted}`}>
              Enter the final total paid on the receipt. Any B2B GST ITC split is verified separately by Finance Ops.
            </div>
            {claimForm.amount > (mappedClient?.customPolicyCaps?.[claimForm.category] ?? POLICY_CAPS[claimForm.category]) && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-300 font-semibold">
                ⚠ Over Policy Cap ({inr(mappedClient?.customPolicyCaps?.[claimForm.category] ?? POLICY_CAPS[claimForm.category])}) — add justification in notes.
              </div>
            )}
            <div>
              <label className={fieldLabelCls}>Receipt / Invoice Ref *</label>
              <input
                required
                placeholder="e.g. UBER-99102"
                value={claimForm.receiptRef}
                onChange={(e) => setClaimForm({ ...claimForm, receiptRef: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Attach Bill Photo / PDF (IndexedDB, ≤5 MB)</label>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={(e) => setPendingReceiptFile(e.target.files?.[0] ?? null)}
                className={`w-full text-[10px] ${muted}`}
              />
              {pendingReceiptFile && (
                <div className="text-[10px] text-emerald-400 mt-0.5 truncate">
                  Ready to attach: {pendingReceiptFile.name}
                </div>
              )}
            </div>
            <div>
              <label className={fieldLabelCls}>Notes / Business Purpose</label>
              <textarea
                rows={2}
                placeholder="e.g. Client site visit — Bandra to Thane"
                value={claimForm.notes}
                onChange={(e) => setClaimForm({ ...claimForm, notes: e.target.value })}
                className={`w-full rounded-xl border p-2 ${inp}`}
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2.5 font-bold text-white cursor-pointer"
            >
              {editingClaimId ? `Update Claim (${inr(claimForm.amount + claimForm.gstAmount)})` : `Submit Claim (${inr(claimForm.amount + claimForm.gstAmount)})`}
            </button>
          </form>
          <div className={`lg:col-span-2 rounded-2xl border overflow-hidden ${card}`}>
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="px-4 py-3">Category &amp; Receipt</th>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {ascClaims.length === 0 ? (
                  <tr>
                    <td colSpan={4} className={`px-4 py-10 text-center ${muted}`}>
                      No expense claims submitted yet.
                    </td>
                  </tr>
                ) : (
                  ascClaims.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-3">
                        <div className="font-bold">
                          {c.category === 'Other' && c.customCategory
                            ? `Other — ${c.customCategory}`
                            : c.category}
                        </div>
                        <div className={`font-mono text-[10px] ${muted}`}>{c.receiptRef} • {c.payoutMode}</div>
                      </td>
                      <td className="px-3 py-3 font-mono">{c.billDate}</td>
                      <td className="px-3 py-3 text-right font-mono font-bold">
                        {inr(c.amount + c.gstAmount)}
                        {receiptMetaMap[c.id] && (
                          <button
                            type="button"
                            onClick={() => void openClaimReceiptPreview(c.id)}
                            className="block ml-auto font-sans text-[9px] text-cyan-400 hover:underline cursor-pointer"
                          >
                            View Supporting
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex flex-col items-end gap-1">
                          <ApprovalStageBadge
                            stage={
                              c.status === 'Rejected'
                                ? 'rejected'
                                : c.status === 'Paid'
                                ? 3
                                : c.status === 'Approved'
                                ? 2
                                : 1
                            }
                            labels={['Submitted', 'Approved', 'Paid']}
                            rejectedLabel="Rejected"
                          />
                          {(() => {
                            const isSa = activeUser.role === 'Super Admin';
                            const revUsed = (c.revisionCount ?? 0) >= 1;
                            const canEditOnce =
                              isSa ||
                              ((c.status === 'Pending' || c.status === 'Approved') &&
                                !c.billedInvoiceNo &&
                                !revUsed);
                            return (
                              <div className="flex flex-wrap items-center gap-1">
                                {canEditOnce && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingClaimId(c.id);
                                      setClaimForm({
                                        category: c.category,
                                        customCategory: c.customCategory ?? '',
                                        billDate: c.billDate,
                                        amount: c.amount + c.gstAmount,
                                        gstAmount: 0,
                                        receiptRef: c.receiptRef,
                                        notes: c.notes ?? '',
                                      });
                                    }}
                                    className="rounded bg-indigo-500/15 hover:bg-indigo-500/25 px-1.5 py-0.5 text-[9px] font-bold text-indigo-300 cursor-pointer"
                                    title={isSa ? 'Super Admin Edit' : '1 correction allowed before Super Admin lock'}
                                  >
                                    {isSa ? 'Edit' : 'Edit Once (1 Left)'}
                                  </button>
                                )}
                                {c.status === 'Pending' && !revUsed && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setClaims((p) => p.filter((x) => x.id !== c.id));
                                      logEssAction(`Withdrew Expense Claim: ${c.receiptRef} (${inr(c.amount + c.gstAmount)})`);
                                      toast('Claim Withdrawn', `Removed ${c.receiptRef}.`, 'warning');
                                    }}
                                    className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-400 cursor-pointer"
                                  >
                                    Withdraw
                                  </button>
                                )}
                                {revUsed && !isSa && (
                                  <span className="text-[9px] font-bold text-amber-300">
                                    🔒 Locked (1/1 Edited)
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {/* GMC INSURANCE E-CARD (UNDER 3. LETTERS & VAULT) */}
      {!isPreJoining && tab === 'gmc' && (
        <div className="max-w-xl rounded-2xl border border-fuchsia-500/40 bg-gradient-to-br from-fuchsia-600/20 to-indigo-600/20 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-extrabold text-fuchsia-300 flex items-center gap-2">
              <HeartPulse className="w-4 h-4" /> Digital GMC Insurance E-Card
            </div>
            <span className="rounded-full bg-fuchsia-500/20 px-2.5 py-0.5 text-[10px] font-bold text-fuchsia-200">
              100% Employer Funded
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs font-mono">
            <div><span className={`block font-sans text-[10px] ${muted}`}>Member</span><strong>{activeAsc.fullName}</strong></div>
            <div><span className={`block font-sans text-[10px] ${muted}`}>Employee ID</span><strong>{activeAsc.empCode || activeAsc.applicationRef}</strong></div>
            <div><span className={`block font-sans text-[10px] ${muted}`}>Coverage</span><strong className="text-fuchsia-300">{mappedClient?.insurance.gmcEnabled ? mappedClient.insurance.gmcSumInsured : 'N/A'}</strong></div>
            <div><span className={`block font-sans text-[10px] ${muted}`}>Effective From</span><strong>{activeAsc.joiningDate}</strong></div>
          </div>
          {activeAsc.familyMembers.length > 0 && (
            <div className="pt-2 border-t border-fuchsia-500/20 text-[11px]">
              <strong className="text-fuchsia-200">Covered Dependents:</strong>{' '}
              {activeAsc.familyMembers.map((f) => `${f.name} (${f.relationship})`).join(', ')}
            </div>
          )}
        </div>
      )}
      {/* ====================================================================
          TAB 6: HR LETTERS VAULT (UNDER 3. LETTERS & VAULT)
         ==================================================================== */}
      {tab === 'benefits' && (
        <div className="space-y-4">
          {/* HR Letters Download Vault (Exact Core Team Layout + Print My Joining Kit) */}
          <div className={`rounded-2xl border p-5 space-y-3 ${card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-extrabold text-indigo-400 flex items-center gap-2">
                  <FileText className="w-4 h-4" /> My HR Letters Vault
                </div>
                <div className={`text-[10px] mt-0.5 ${muted}`}>
                  {isPreJoining
                    ? 'Pre-joining candidates are eligible only for the Conditional Offer Letter. Additional letters unlock after Day-1 Joining.'
                    : 'All HR letters (including Conditional Offer & Appointment) appear here once requested & issued by HR Ops.'}
                </div>
              </div>
              {!isPreJoining && (
                <button
                  type="button"
                  onClick={() =>
                    openBrandedPrintWindow(
                      buildFullJoiningKitBundleHtml({
                        associate: activeAsc,
                        clients,
                        agency: activeOffice,
                      })
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
                >
                  <Printer className="w-3.5 h-3.5" /> Print My Joining Kit
                </button>
              )}
            </div>
            <div className="space-y-2 text-xs">
              {(() => {
                const issuedList = getIssuedRecordsForAssociate(activeAsc.id).filter((wf) =>
                  isPreJoining ? wf.letterKey === 'offer' : true
                );
                const countByKey = new Map<string, number>();
                issuedList.forEach((r) => {
                  countByKey.set(r.letterKey, (countByKey.get(r.letterKey) ?? 0) + 1);
                });
                if (issuedList.length === 0) {
                  return (
                    <div className={`text-[11px] rounded-xl border border-dashed px-3.5 py-4 text-center ${bdr} ${muted}`}>
                      {isPreJoining
                        ? 'Your Conditional Offer Letter has not been issued yet. Once HR Ops issues your Offer Letter, it will appear here for download & e-Sign.'
                        : 'No HR letters have been issued yet. Letters (including Conditional Offer, Appointment & Contract Extensions) will appear here once issued by HR Ops.'}
                    </div>
                  );
                }
                return issuedList.map((wf) => {
                  const isCustom = isCustomLetterKey(wf.letterKey);
                  const lt = !isCustom ? LETTER_META.find((m) => m.key === wf.letterKey) : undefined;
                  if (!isCustom && !lt) return null;
                  const baseTitle = isCustom ? wf.letterTitle : lt!.title;
                  const baseSubtitle = isCustom
                    ? wf.customSubtitle || 'Associate Consent & Acknowledgement'
                    : lt!.subtitle;
                  const idPol = isCustom ? 'associate' : lt!.idPolicy;
                  const repeatable = isRepeatableLetter(wf.letterKey);
                  const occNo = Math.max(1, wf.occurrenceNo ?? 1);
                  const totalForType = countByKey.get(wf.letterKey) ?? 1;
                  const cwKey = getLetterClickwrapKey(wf.letterKey, occNo);
                  const letterSig = getSignature(activeAsc.id, 'letter', cwKey);
                  const needsAction = wf.status === 'Issued' || wf.status === 'Updated - Action Required';
                  const displayTitle = repeatable && totalForType > 1 ? `${baseTitle} — #${occNo}` : baseTitle;
                  return (
                    <div key={wf.id} className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold flex flex-wrap items-center gap-1.5">
                            <span>{displayTitle}</span>
                            <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                              wf.status === 'Accepted'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : wf.status === 'Updated - Action Required'
                                ? 'bg-amber-500/20 text-amber-300'
                                : wf.status === 'Discrepancy Flagged' || wf.status === 'Rejected'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-cyan-500/15 text-cyan-300'
                            }`}>
                              {repeatable
                                ? `#${occNo} of ${totalForType} • v${Math.max(1, wf.version)} • ${wf.status}`
                                : `${wf.status} v${Math.max(1, wf.version)}`}
                            </span>
                          </div>
                          <div className={`text-[10px] ${muted}`}>
                            {baseSubtitle}{wf.issuedOn ? ` • Issued ${wf.issuedOn}` : ''}
                          </div>
                          {letterSig && (
                            <div className="font-mono text-[9px] text-emerald-400 mt-0.5 truncate">
                              ✓ e-Signed {letterSig.signedAtIso.slice(0, 16).replace('T', ' ')} UTC • {letterSig.auditHash}
                            </div>
                          )}
                          {wf.associateNote && (wf.status === 'Rejected' || wf.status === 'Discrepancy Flagged') && (
                            <div className="text-[10px] text-rose-300 mt-0.5">
                              Your note: {wf.associateNote}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const text =
                              wf.issuedText ||
                              (!isCustom && lt
                                ? renderAutoFilledLetter(
                                    letterTemplates[lt.key],
                                    activeAsc,
                                    clients,
                                    fnfs,
                                    activeCycle,
                                    minWagesConfig.table,
                                    activeOffice
                                  )
                                : '');
                            openBrandedPrintWindow(
                              buildBrandedLetterHtml({
                                letterKey: wf.letterKey,
                                renderedText: text,
                                associate: activeAsc,
                                cycle: activeCycle,
                                agency: activeOffice,
                                fnfLwd: fnfLwdMap.get(activeAsc.id),
                                minWagesTable: minWagesConfig.table,
                                clickwrap: letterSig,
                                customTitle: isCustom ? wf.letterTitle : undefined,
                                customSubtitle: isCustom ? wf.customSubtitle : undefined,
                                requiresAcceptance: isCustom ? (wf.requiresConsent ?? true) : undefined,
                              })
                            );
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer shrink-0"
                        >
                          <Printer className="w-3 h-3" /> {wf.status === 'Accepted' ? 'Accepted Copy PDF' : 'Official PDF'}
                        </button>
                      </div>
                      {needsAction && (
                        <div className="flex flex-wrap gap-1.5 pt-1 border-t border-inherit">
                          <button
                            type="button"
                            onClick={() => {
                              const rec = recordSignature({
                                associateId: activeAsc.id,
                                empCodeOrRef:
                                  idPol === 'application'
                                    ? activeAsc.applicationRef || 'APP'
                                    : activeAsc.empCode || 'EMP',
                                signerName: activeAsc.fullName,
                                docKind: 'letter',
                                docKey: cwKey,
                                docTitle: displayTitle,
                              });
                              respondAsAssociate({
                                recordId: wf.id,
                                associateId: activeAsc.id,
                                empCodeOrRef: activeAsc.empCode || activeAsc.applicationRef || 'EMP',
                                associateName: activeAsc.fullName,
                                clientId: activeAsc.clientId,
                                clientName: activeAsc.clientName,
                                letterKey: wf.letterKey,
                                letterTitle: baseTitle,
                                decision: 'Accepted',
                                note: `Accepted via Clickwrap e-Sign (${rec.auditHash})`,
                              });
                              logEssAction(`Accepted & e-Signed HR Letter: ${displayTitle} (Hash ${rec.auditHash})`);
                              toast('Letter Accepted & e-Signed', `${displayTitle} acknowledged (${rec.auditHash}).`);
                            }}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            Accept &amp; e-Sign
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setLetterRespModal({
                                recordId: wf.id,
                                occurrenceNo: occNo,
                                letterKey: wf.letterKey,
                                letterTitle: displayTitle,
                                decision: 'Discrepancy Flagged',
                                note: '',
                              })
                            }
                            className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                          >
                            Flag Discrepancy
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setLetterRespModal({
                                recordId: wf.id,
                                occurrenceNo: occNo,
                                letterKey: wf.letterKey,
                                letterTitle: displayTitle,
                                decision: 'Rejected',
                                note: '',
                              })
                            }
                            className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[10px] font-bold text-rose-400 cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </div>
          {/* Digital 5-Form Joining Kit e-Sign (Unlocks Mandatorily After Offer Letter Acceptance) */}
          {!isPreJoining && (() => {
            const isOfferAccepted = getIssuedRecordsForAssociate(activeAsc.id).some(
              (wf) => wf.letterKey === 'offer' && wf.status === 'Accepted'
            );
            return (
          <div className={`rounded-2xl border p-5 space-y-3 ${card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-extrabold text-cyan-400 flex items-center gap-1.5">
                <FileCheck className="w-4 h-4" /> Digital Joining Kit (5 Compliance Forms)
              </div>
              {!isOfferAccepted && (
                <span className="rounded-full bg-amber-500/15 border border-amber-500/40 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
                  Locked — Accept Offer Letter First
                </span>
              )}
            </div>
            {!isOfferAccepted ? (
              <div className={`rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-4 text-xs text-amber-200`}>
                <strong>Mandatory Rule:</strong> Accept &amp; e-Sign your <strong>Offer Letter</strong> above to unlock the 5 statutory Joining Kit forms (EPF Form 2, Form 11, Gratuity Form F, ESIC Form 1 &amp; NDA/BGV).
              </div>
            ) : (
            <div className="space-y-2 text-xs">
              {JOINING_KIT_META.map((doc) => {
                const sigRec = getSignature(activeAsc.id, 'joiningKit', doc.key);
                const lockedSigned = isSignatureLocked(sigRec) || (activeAsc.joiningKitCollected[doc.key] && sigRec?.status !== 'Re-Sign Requested');
                const reSignRequested = sigRec?.status === 'Re-Sign Requested';
                const flaggedErr = sigRec?.status === 'Discrepancy Flagged';
                const verNum = sigRec?.version ?? 1;
                return (
                  <div key={doc.key} className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold flex flex-wrap items-center gap-1.5">
                        <span>{doc.title}</span>
                        {reSignRequested && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                            Re-Sign Requested (v{verNum + 1})
                          </span>
                        )}
                        {flaggedErr && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                            Error Flagged
                          </span>
                        )}
                      </div>
                      <div className={`text-[10px] ${muted}`}>{doc.subtitle}</div>
                      {sigRec?.signedAtIso && !reSignRequested && (
                        <div className="font-mono text-[9px] text-emerald-400 mt-0.5 truncate">
                          ✓ Locked e-Sign (v{verNum}) {sigRec.signedAtIso.slice(0, 16).replace('T', ' ')} UTC • {sigRec.auditHash}
                        </div>
                      )}
                      {reSignRequested && sigRec?.reSignReason && (
                        <div className="text-[10px] text-amber-300 mt-0.5">
                          HR Note: {sigRec.reSignReason}
                        </div>
                      )}
                      {flaggedErr && sigRec?.discrepancyNote && (
                        <div className="text-[10px] text-rose-300 mt-0.5">
                          Flagged: {sigRec.discrepancyNote}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void openOfficialJoiningKitPdf({
                            docKey: doc.key,
                            associate: activeAsc,
                            clients,
                            agency: activeOffice,
                            clickwrap: sigRec,
                          })
                        }
                        className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}
                      >
                        Form PDF
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setJkFlagModal({
                            docKey: doc.key,
                            docTitle: doc.title,
                            note: sigRec?.discrepancyNote ?? '',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                        title="Report an error in pre-filled form particulars to HR Ops"
                      >
                        <Flag className="w-3 h-3" /> Flag Error
                      </button>
                      {lockedSigned ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold text-emerald-400"
                          title="One-time immutable e-Sign locked. Contact HR Ops if a re-sign is required."
                        >
                          <Lock className="w-3 h-3" /> Signed (v{verNum})
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const rec = recordSignature({
                              associateId: activeAsc.id,
                              empCodeOrRef: activeAsc.empCode || activeAsc.applicationRef || 'PRE',
                              signerName: activeAsc.fullName,
                              docKind: 'joiningKit',
                              docKey: doc.key,
                              docTitle: doc.title,
                            });
                            setAssociates((prev) =>
                              prev.map((a) =>
                                a.id === activeAsc.id
                                  ? {
                                      ...a,
                                      joiningKitCollected: {
                                        ...a.joiningKitCollected,
                                        [doc.key]: true,
                                      },
                                    }
                                  : a
                              )
                            );
                            logEssAction(`e-Signed Joining Kit Form: ${doc.title} (v${rec.version ?? 1} • Hash ${rec.auditHash})`);
                            toast(
                              'One-Time e-Sign Locked',
                              `${doc.title} signed (v${rec.version ?? 1} • ${rec.auditHash}). Cannot be undone by employee.`
                            );
                          }}
                          className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                        >
                          {reSignRequested ? `Re-Sign (v${verNum + 1})` : 'e-Sign'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>
            );
          })()}
        </div>
      )}
      {/* ====================================================================
          PILLAR 4: HELPDESK (FAQS + SHARED SUPPORT TICKETS)
         ==================================================================== */}
      {!isPreJoining && tab === 'helpdesk' && (
        <div className="space-y-4 max-w-3xl">
          {/* Channel 2: Instant Self-Service FAQ Deflection + Associate Support Helpdesk */}
          <div className={`rounded-2xl border p-5 space-y-4 ${card}`}>
            {(() => {
              const FAQS = [
                {
                  q: 'Why was my EPF deducted at ₹3,000 or 12% of Basic?',
                  a: 'Under the 2026 EPF wage ceiling (₹25,000/month), statutory Employee EPF is 12% capped at ₹3,000/month unless you opted for PF on Actuals or Voluntary PF (VPF).',
                },
                {
                  q: 'Where can I download my Form 16 (Part B) & Payslips?',
                  a: `Open the "Payslips & YTD" tab to download monthly PDF payslips and your official ${getFinancialYearLabel(activeCycle)} Form 16 (Part B) annexure anytime—even after exit.`,
                },
                {
                  q: 'When will my Full & Final (F&F) settlement be credited?',
                  a: 'Track 1 (your earned wages for exit-month worked days) is due within 2 working days of your Last Working Day. Track 2 (EL encashment, bonus, gratuity & reimbursements) settles once 6-Dept NOC is cleared.',
                },
                {
                  q: 'Why is ESIC still deducted after my salary crossed ₹21,000?',
                  a: 'Under ESIC rules, once covered in a 6-month contribution period (Apr–Sep or Oct–Mar), ESIC continues until the end of that period before cleanly exiting.',
                },
                {
                  q: 'How do I fix a bounced salary NEFT or update my Bank/IFSC?',
                  a: 'Go to "KYC & Joining Kit", update your full 9–18 digit Bank Account & 11-char IFSC, and upload a Cancelled Cheque in Document Vault so Payroll can re-run Batch 2 NEFT.',
                },
              ];
              const qLower = faqQuery.trim().toLowerCase();
              const hits = qLower
                ? FAQS.filter((x) => `${x.q} ${x.a}`.toLowerCase().includes(qLower))
                : FAQS;
              return (
                <div className={`rounded-xl border p-3 space-y-2 text-xs ${bdr}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold text-cyan-400">
                      Instant Self-Service FAQ (Check Before Raising a Ticket)
                    </span>
                    <input
                      value={faqQuery}
                      onChange={(e) => setFaqQuery(e.target.value)}
                      placeholder="Search PF, Form 16, F&F, ESIC..."
                      className={`w-44 rounded-lg border px-2.5 py-1 text-[11px] outline-none ${inp}`}
                    />
                  </div>
                  <div className="space-y-1">
                    {hits.map((item, idx) => (
                      <div key={idx} className={`rounded-lg border px-2.5 py-1.5 ${bdr}`}>
                        <button
                          type="button"
                          onClick={() => setOpenFaqIdx(openFaqIdx === idx ? null : idx)}
                          className="w-full text-left font-bold text-[11px] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span>{item.q}</span>
                          <span className={muted}>{openFaqIdx === idx ? '−' : '+'}</span>
                        </button>
                        {openFaqIdx === idx && (
                          <p className={`text-[11px] mt-1 leading-relaxed ${muted}`}>{item.a}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
          <UnifiedPortalWorkspace
            dark={dark}
            portalType="associate"
            member={activeAsc}
            activeSection="tickets"
            ticketCategories={ASSOCIATE_TICKET_CATEGORIES}
            onSyncDocFlag={() => undefined}
          />
        </div>
      )}
      {/* ====================================================================
          PILLAR 6: SEPARATION & EXIT (RESIGNATION & TWO-TRACK F&F)
         ==================================================================== */}
      {!isPreJoining && tab === 'exit' && (
        <div className="max-w-2xl">
          {/* Live 6-Dept Exit NOC & Two-Track F&F Tracker */}
          <div className={`rounded-2xl border p-5 space-y-3 ${card}`}>
            <div className="text-sm font-extrabold text-amber-400 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" /> Exit Clearance &amp; Two-Track F&amp;F Tracker
            </div>
            {!ascFnf ? (
              <div className="space-y-3 text-xs">
                {ascResignation ? (
                  <div className={`rounded-xl border p-4 space-y-2.5 ${bdr}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold text-amber-300">Resignation Request — {ascResignation.status}</span>
                      <StatusPill status={ascResignation.status === 'Client Approved' ? 'Approved' : ascResignation.status === 'Revocation Requested' ? 'Pending' : 'In Progress'} />
                    </div>
                    <ApprovalStageBadge
                      stage={
                        ascResignation.status === 'F&F Created'
                          ? 3
                          : ascResignation.status === 'Client Approved'
                          ? 2
                          : 1
                      }
                      labels={['Submitted', 'Client Approved', 'F&F Initiated']}
                    />
                    <div className={`font-mono text-[11px] space-y-1 ${muted}`}>
                      <div>Submitted: {ascResignation.submittedOn} • Proposed LWD: <strong className={dark ? 'text-slate-200' : 'text-slate-800'}>{ascResignation.clientClearance?.confirmedLwd || ascResignation.proposedLwd}</strong></div>
                      <div>Reason: {ascResignation.exitReason} • Notice: {ascResignation.noticeNote}</div>
                      {ascResignation.handoverSummary && <div>Handover: {ascResignation.handoverSummary}</div>}
                    </div>
                    {(ascResignation.status === 'Pending Client Review' || ascResignation.status === 'Client Approved') && (
                      <button
                        type="button"
                        onClick={() => setRevokeModal({ reqId: ascResignation.id, reason: '' })}
                        className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-3 py-1.5 font-bold text-rose-300 cursor-pointer"
                      >
                        {ascResignation.status === 'Pending Client Review' ? 'Withdraw / Revoke Resignation' : 'Request Resignation Revocation'}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className={`rounded-xl border border-dashed p-5 text-center space-y-2.5 ${bdr}`}>
                    <div className="font-bold">Active Employment — No Exit Initiated</div>
                    <p className={muted}>
                      Submit your formal resignation here to route directly to your Client Manager &amp; {activeOffice.legalName} HR Ops ({activeOffice.hrEmail}).
                    </p>
                    {!isPreJoining && activeAsc.status !== 'Exited' && (
                      <button
                        type="button"
                        onClick={() => {
                          setResignDraft({
                            proposedLwd: getTodayIso(),
                            exitReason: 'Resignation',
                            noticeNote: 'Serving contractual notice period',
                            handoverSummary: '',
                          });
                          setResignFormOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 font-bold text-white cursor-pointer"
                      >
                        Submit Resignation
                      </button>
                    )}
                  </div>
                )}
                {resignations.filter((r) => r.associateId === activeAsc.id && (r.status === 'Revoked' || r.status === 'Client Rejected')).map((r) => (
                  <div key={r.id} className={`rounded-xl border p-2.5 text-[11px] flex justify-between gap-2 ${bdr}`}>
                    <span>{r.submittedOn} • LWD {r.proposedLwd} — <strong>{r.status}</strong> {r.clientRejectionReason || r.revokeReason || ''}</span>
                  </div>
                ))}
              </div>
            ) : (() => {
              const calc = calcFnf(ascFnf, associates);
              const earnedDue = ascFnf.earnedWagesDueDate ?? addWorkingDaysIso(ascFnf.lastWorkingDay, 2);
              const nocSteps = [
                ['1. Client Manager KT', ascFnf.clientNocCleared],
                ['2. IT Assets', ascFnf.assetCleared],
                ['3. Admin / ID Badge', ascFnf.idCardReturned],
                ['4. Operations Kit', ascFnf.opsCleared ?? true],
                ['5. Finance Advances', ascFnf.financeCleared ?? true],
                ['6. HR / Notice', ascFnf.hrCleared ?? true],
              ] as const;
              return (
                <div className="space-y-3 text-xs">
                  <div className={`rounded-xl border p-3.5 space-y-1.5 font-mono ${bdr}`}>
                    <div className="flex justify-between">
                      <span className={`font-sans ${muted}`}>LWD / Status</span>
                      <strong>{ascFnf.lastWorkingDay} ({ascFnf.status})</strong>
                    </div>
                    <div className="flex justify-between text-cyan-400">
                      <span className="font-sans">Track 1 Wages (Due {earnedDue})</span>
                      <strong>{inr(calc.track1NetWages)} ({ascFnf.earnedWagesSettled ? 'Paid' : 'Due'})</strong>
                    </div>
                    <div className="flex justify-between text-emerald-400 font-extrabold pt-1 border-t border-inherit">
                      <span className="font-sans">Total Net F&amp;F</span>
                      <span>{inr(calc.net)}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {nocSteps.map(([lbl, done]) => (
                      <div
                        key={lbl}
                        className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between text-[11px] ${
                          done ? 'border-emerald-500/40 bg-emerald-500/5 text-emerald-400' : bdr
                        }`}
                      >
                        <span>{lbl}</span>
                        {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : <span className={muted}>Pending</span>}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openBrandedPrintWindow(
                          buildBrandedFnfHtml({
                            record: ascFnf,
                            associates,
                            agency: activeOffice,
                          })
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2 font-bold text-white shadow cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" /> Official PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        downloadFile(
                          `Apxio_FnF_${ascFnf.empCode}.txt`,
                          fnfStatementText(ascFnf, associates, activeOffice),
                          'text/plain'
                        );
                        logEssAction('Downloaded Two-Track F&F Statement');
                        toast('F&F Statement Downloaded', 'Saved your Two-Track F&F statement.');
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 font-bold cursor-pointer ${bdr}`}
                    >
                      <Download className="w-3.5 h-3.5" /> Statement (.txt)
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
      {/* ====================================================================
          PILLAR 4: BANK, ASSETS & PRIVACY (BANK CHANGE W/ VAULT REDIRECT + ASSETS + DPDP)
         ==================================================================== */}
      {!isPreJoining && !isExited && tab === 'bank_assets' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            <UnifiedPortalWorkspace
              dark={dark}
              portalType="associate"
              member={activeAsc}
              activeSection="profile_change"
              onGoToVault={() => setTab('documents')}
              onSyncDocFlag={() => undefined}
            />
            <div className={`rounded-2xl border p-4 space-y-2.5 ${card}`}>
              <div className="text-xs font-extrabold text-cyan-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> My Assigned Assets &amp; Uniforms
              </div>
              {(() => {
                const mine = allIssuedAssets.filter((x) => x.associateId === activeAsc.id);
                if (mine.length === 0) {
                  return <div className={`text-xs py-4 ${muted}`}>No company or client assets currently issued to your profile.</div>;
                }
                return mine.map((as) => (
                  <div key={as.id} className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 text-xs ${bdr}`}>
                    <div>
                      <strong>{as.itemName}</strong> • <span className="font-mono">{as.serialOrTagNo}</span>
                      <div className={`text-[10px] ${muted}`}>{as.category} • Issued {as.issueDate}</div>
                    </div>
                    <StatusPill status={as.status === 'Returned' ? 'Active' : 'Pending'} />
                  </div>
                ));
              })()}
            </div>
          </div>
          {/* DPDP Act 2023 Self-Service Privacy & Consent Controls (Unified) */}
          <DpdpConsentPanel
            dark={dark}
            entityType="associate"
            member={activeAsc}
            onActionLog={logEssAction}
          />
        </div>
      )}
      {letterRespModal && (
        <Modal
          title={`${letterRespModal.decision} — ${letterRespModal.letterTitle}`}
          subtitle={`${activeAsc.fullName} • Routes straight to Apxio HR Ops Letter Queue`}
          onClose={() => setLetterRespModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!letterRespModal.note.trim()) return;
              respondAsAssociate({
                recordId: letterRespModal.recordId,
                associateId: activeAsc.id,
                empCodeOrRef: activeAsc.empCode || activeAsc.applicationRef || 'EMP',
                associateName: activeAsc.fullName,
                clientId: activeAsc.clientId,
                clientName: activeAsc.clientName,
                letterKey: letterRespModal.letterKey,
                letterTitle: letterRespModal.letterTitle,
                decision: letterRespModal.decision,
                note: letterRespModal.note,
              });
              raiseFlag({
                channel: 'Associate Ticket',
                category: 'BGV / Document Discrepancy',
                priority: 'High',
                title: `Letter ${letterRespModal.decision}: ${letterRespModal.letterTitle} (${activeAsc.fullName})`,
                description: letterRespModal.note.trim(),
                assignedToRole: 'HR Ops',
                linkedModule: 'associates',
                linkedEntityRef: activeAsc.empCode || activeAsc.applicationRef,
                linkedEntityName: activeAsc.fullName,
                clientName: activeAsc.clientName,
              });
              logEssAction(`${letterRespModal.decision} on HR Letter (${letterRespModal.letterTitle}): ${letterRespModal.note.trim()}`);
              setLetterRespModal(null);
            }}
            className="space-y-3"
          >
            <div>
              <label className={fieldLabelCls}>Describe Correction / Reason *</label>
              <textarea
                required
                rows={3}
                placeholder="e.g. Designation / DOJ / CTC figure mismatch — please revise and re-issue"
                value={letterRespModal.note}
                onChange={(e) => setLetterRespModal({ ...letterRespModal, note: e.target.value })}
                className={`w-full rounded-xl border p-2.5 text-xs ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setLetterRespModal(null)} className={`rounded-xl border px-4 py-2 text-xs font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2 text-xs font-bold text-white cursor-pointer">
                Submit {letterRespModal.decision}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {resignFormOpen && (
        <Modal
          title={`Submit Resignation — ${activeAsc.fullName}`}
          subtitle={`${activeAsc.empCode} • ${activeAsc.clientName} • Routed to Client SPOC & HR Ops`}
          onClose={() => setResignFormOpen(false)}
          dark={dark}
          maxW="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const today = getTodayIso();
              updateResignations((prev) => [
                {
                  id: `res-${Date.now()}`,
                  associateId: activeAsc.id,
                  empCode: activeAsc.empCode,
                  associateName: activeAsc.fullName,
                  clientId: activeAsc.clientId,
                  clientName: activeAsc.clientName,
                  submittedOn: today,
                  proposedLwd: resignDraft.proposedLwd || today,
                  exitReason: resignDraft.exitReason,
                  noticeNote: resignDraft.noticeNote.trim() || 'Standard notice',
                  handoverSummary: resignDraft.handoverSummary.trim(),
                  status: 'Pending Client Review',
                },
                ...prev,
              ]);
              raiseFlag({
                channel: 'Associate Ticket',
                category: 'Exit / F&F Clearance Pending',
                priority: 'High',
                title: `Resignation Submitted: ${activeAsc.fullName} (${activeAsc.empCode})`,
                description: `Proposed LWD: ${resignDraft.proposedLwd} • ${resignDraft.noticeNote}`,
                assignedToRole: 'HR Ops',
                linkedModule: 'fnf',
                linkedEntityRef: activeAsc.empCode,
                linkedEntityName: activeAsc.fullName,
                clientName: activeAsc.clientName,
              });
              setResignFormOpen(false);
              logEssAction(`Submitted Formal Resignation (Proposed LWD: ${resignDraft.proposedLwd || today}, Reason: ${resignDraft.exitReason})`);
              toast('Resignation Submitted', 'Sent to Client Portal & Apxio F&F queue for review.');
            }}
            className="space-y-3 text-xs"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Proposed Last Working Day *</label>
                <DatePicker
                  value={resignDraft.proposedLwd}
                  onChange={(iso) => setResignDraft({ ...resignDraft, proposedLwd: iso })}
                  dark={dark}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Exit Reason</label>
                <select
                  value={resignDraft.exitReason}
                  onChange={(e) => setResignDraft({ ...resignDraft, exitReason: e.target.value as 'Resignation' | 'Contract Completion' })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  <option value="Resignation">Resignation</option>
                  <option value="Contract Completion">Contract Completion</option>
                </select>
              </div>
            </div>
            <div>
              <label className={fieldLabelCls}>Notice Period Note</label>
              <input
                value={resignDraft.noticeNote}
                onChange={(e) => setResignDraft({ ...resignDraft, noticeNote: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Handover Summary</label>
              <textarea
                rows={3}
                placeholder="Key tasks, access items & client assets ready for handover..."
                value={resignDraft.handoverSummary}
                onChange={(e) => setResignDraft({ ...resignDraft, handoverSummary: e.target.value })}
                className={`w-full rounded-xl border p-2.5 ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResignFormOpen(false)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-rose-600 hover:bg-rose-500 px-5 py-2 font-bold text-white cursor-pointer">
                Submit Resignation
              </button>
            </div>
          </form>
        </Modal>
      )}
      {revokeModal && (
        <Modal
          title="Revoke / Withdraw Resignation"
          subtitle="Instant withdraw if still Pending; sends revocation approval request if already approved"
          onClose={() => setRevokeModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const target = resignations.find((r) => r.id === revokeModal.reqId);
              if (!target) return;
              const isPending = target.status === 'Pending Client Review';
              updateResignations((prev) =>
                prev.map((r) =>
                  r.id === target.id
                    ? {
                        ...r,
                        status: isPending ? 'Revoked' : 'Revocation Requested',
                        revokeReason: revokeModal.reason.trim() || 'Withdrawn by associate',
                      }
                    : r
                )
              );
              if (!isPending) {
                raiseFlag({
                  channel: 'Associate Ticket',
                  category: 'Exit / F&F Clearance Pending',
                  priority: 'High',
                  title: `Resignation Revocation Requested: ${activeAsc.fullName}`,
                  description: revokeModal.reason.trim() || 'Associate requested withdrawal after client approval.',
                  assignedToRole: 'HR Ops',
                  linkedModule: 'fnf',
                  linkedEntityRef: activeAsc.empCode,
                  linkedEntityName: activeAsc.fullName,
                  clientName: activeAsc.clientName,
                });
              }
              setRevokeModal(null);
              logEssAction(`${isPending ? 'Withdrew Resignation' : 'Requested Resignation Revocation'}: ${revokeModal.reason.trim() || 'By associate'}`);
              toast(
                isPending ? 'Resignation Withdrawn' : 'Revocation Requested',
                isPending ? 'Your active employment continues uninterrupted.' : 'Sent to Client SPOC & HR Ops for revocation approval.'
              );
            }}
            className="space-y-3 text-xs"
          >
            <div>
              <label className={fieldLabelCls}>Reason for Revocation *</label>
              <textarea
                required
                rows={3}
                value={revokeModal.reason}
                onChange={(e) => setRevokeModal({ ...revokeModal, reason: e.target.value })}
                placeholder="e.g. Retained by client manager / personal circumstances changed"
                className={`w-full rounded-xl border p-2.5 ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRevokeModal(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2 font-bold text-white cursor-pointer">Confirm Revoke</button>
            </div>
          </form>
        </Modal>
      )}
      {jkFlagModal && (
        <Modal
          title={`Flag Error on ${jkFlagModal.docTitle}`}
          subtitle="Report incorrect pre-filled details (DOB, PAN, UAN, Bank, Name) directly to HR Ops"
          onClose={() => setJkFlagModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!jkFlagModal.note.trim()) return;
              flagSignatureDiscrepancy({
                associateId: activeAsc.id,
                empCodeOrRef: activeAsc.empCode || activeAsc.applicationRef || 'PRE',
                signerName: activeAsc.fullName,
                docKind: 'joiningKit',
                docKey: jkFlagModal.docKey,
                docTitle: jkFlagModal.docTitle,
                note: jkFlagModal.note,
              });
              raiseFlag({
                channel: 'Associate Ticket',
                category: 'BGV / Document Discrepancy',
                priority: 'High',
                title: `Joining Kit Error Flagged: ${jkFlagModal.docTitle} (${activeAsc.fullName})`,
                description: jkFlagModal.note.trim(),
                assignedToRole: 'HR Ops',
                linkedModule: 'associates',
                linkedEntityRef: activeAsc.empCode || activeAsc.applicationRef,
                linkedEntityName: activeAsc.fullName,
                clientName: activeAsc.clientName,
              });
              setJkFlagModal(null);
              logEssAction(`Flagged error on Joining Kit Form (${jkFlagModal.docTitle}): ${jkFlagModal.note.trim()}`);
              toast('Error Flagged to HR Ops', `HR will correct ${jkFlagModal.docTitle} and unlock re-sign if needed.`);
            }}
            className="space-y-3 text-xs"
          >
            <div>
              <label className={fieldLabelCls}>Describe What Needs Correction *</label>
              <textarea
                required
                rows={3}
                placeholder="e.g. Father's name spelling or UAN / Bank IFSC needs correction"
                value={jkFlagModal.note}
                onChange={(e) => setJkFlagModal({ ...jkFlagModal, note: e.target.value })}
                className={`w-full rounded-xl border p-2.5 ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setJkFlagModal(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2 font-bold text-white cursor-pointer">
                Submit Error Flag
              </button>
            </div>
          </form>
        </Modal>
      )}
      {idCardOpen && (
        <DigitalIdCardModal
          associate={activeAsc}
          agencyProfile={activeOffice}
          dark={dark}
          onClose={() => setIdCardOpen(false)}
        />
      )}
      <MobileBottomNav
        dark={dark}
        ariaLabel="Associate ESS Navigation"
        items={
          isPreJoining
            ? [
                {
                  id: 'onboarding',
                  label: 'KYC & Bank',
                  icon: <UserCheck className="w-4 h-4" />,
                  active: tab === 'onboarding',
                  onClick: () => {
                    setTab('onboarding');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  },
                },
                {
                  id: 'documents',
                  label: 'Doc Vault',
                  icon: <Upload className="w-4 h-4" />,
                  active: tab === 'documents',
                  onClick: () => {
                    setTab('documents');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  },
                },
                {
                  id: 'benefits',
                  label: 'Offer Letter',
                  icon: <FileText className="w-4 h-4" />,
                  active: tab === 'benefits',
                  onClick: () => {
                    setTab('benefits');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  },
                },
              ]
            : isExited
            ? [
                {
                  id: 'payslips',
                  label: 'Pay & Tax',
                  icon: <IndianRupee className="w-4 h-4" />,
                  active: tab === 'payslips' || tab === 'tax',
                  onClick: () => { setTab('payslips'); window.scrollTo({ top: 0, behavior: 'smooth' }); },
                },
                {
                  id: 'benefits',
                  label: 'Letters',
                  icon: <FileText className="w-4 h-4" />,
                  active: tab === 'benefits',
                  onClick: () => { setTab('benefits'); window.scrollTo({ top: 0, behavior: 'smooth' }); },
                },
                {
                  id: 'documents',
                  label: 'Vault',
                  icon: <Upload className="w-4 h-4" />,
                  active: tab === 'documents',
                  onClick: () => { setTab('documents'); window.scrollTo({ top: 0, behavior: 'smooth' }); },
                },
                {
                  id: 'exit',
                  label: 'F&F',
                  icon: <LogOut className="w-4 h-4" />,
                  active: tab === 'exit',
                  onClick: () => { setTab('exit'); window.scrollTo({ top: 0, behavior: 'smooth' }); },
                },
              ]
            : [
                {
                  id: 'pay_loans',
                  label: 'Pay',
                  icon: <IndianRupee className="w-4 h-4" />,
                  active: tab === 'payslips' || tab === 'tax' || tab === 'advances',
                  onClick: () => { setTab('payslips'); window.scrollTo({ top: 0, behavior: 'smooth' }); },
                },
                {
                  id: 'time_leaves',
                  label: clients.find((c) => c.id === activeAsc.clientId)?.dailyAttendanceEnabled ? 'Time' : 'Leaves',
                  icon: <Calendar className="w-4 h-4" />,
                  active: tab === 'attendance' || tab === 'leaves',
                  onClick: () => {
                    const gridOn = Boolean(clients.find((c) => c.id === activeAsc.clientId)?.dailyAttendanceEnabled);
                    setTab(gridOn ? 'attendance' : 'leaves');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  },
                },
                {
                  id: 'claims_reimb',
                  label: 'Claims',
                  icon: <Wallet className="w-4 h-4" />,
                  active: tab === 'claims',
                  badge: ascClaims.filter((c) => c.status === 'Pending').length,
                  onClick: () => { setTab('claims'); window.scrollTo({ top: 0, behavior: 'smooth' }); },
                },
                {
                  id: 'docs_letters',
                  label: 'Docs',
                  icon: <HeartPulse className="w-4 h-4" />,
                  active: tab === 'benefits' || tab === 'documents' || tab === 'gmc' || tab === 'onboarding',
                  onClick: () => { setTab('benefits'); window.scrollTo({ top: 0, behavior: 'smooth' }); },
                },
                {
                  id: 'profile_privacy',
                  label: 'More',
                  icon: <Landmark className="w-4 h-4" />,
                  active: tab === 'bank_assets' || tab === 'helpdesk' || tab === 'exit',
                  badge: ascTickets.filter((t) => t.status !== 'Resolved' && t.status !== 'Closed').length,
                  onClick: () => { setTab('bank_assets'); window.scrollTo({ top: 0, behavior: 'smooth' }); },
                },
              ]
        }
      />
      </DpdpFirstLoginGate>
    </div>
  );
};