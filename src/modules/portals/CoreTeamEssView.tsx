import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  Calendar,
  CalendarDays,
  CheckCircle2,
  Download,
  FileCheck,
  FileText,
  HeartPulse,
  Trash2,
  Laptop,
  LifeBuoy,
  Lock,
  Wallet,
  LogOut,
  Printer,
  Landmark,
  UserCog,
} from 'lucide-react';
import { getCycleMeta, getDynamicYearRange, getFinancialYearLabel, getFyWithAyLabel, getSurroundingCycles, getTodayIso, parseCycle } from '../../config/statutory.config';
import { computePayroll } from '../../engine/payroll.engine';
import {
  buildBrandedFnfHtml,
  buildBrandedLetterHtml,
  buildBrandedPayslipHtml,
  openBrandedPrintWindow,
} from '../../engine/brandedPrint.engine';
import { buildFullJoiningKitBundleHtml } from '../../engine/joiningKitPrint.engine';
import { openOfficialJoiningKitPdf } from '../../engine/officialPdfForms.engine';
import { JOINING_KIT_META } from '../../config/documents.config';
import { isSignatureLocked, useClickwrapSignatures } from '../../services/clickwrap.store';
import { isCorePayslipPublished, usePayslipPublishStore } from '../../services/payslipPublish.store';
import { useTaxRegimeLocks } from '../../services/taxRegimeLock.store';
import { buildPayslipText } from '../../engine/documents.engine';
import { validatePan } from '../../engine/validators.engine';
import { useBankUtrStamps, useTaxProofs, type TaxProofCategory } from '../../services/finance.store';
import {
  deleteTaxProofFile,
  listAllClaimReceiptMeta,
  openClaimReceiptPreview,
  openTaxProofPreview,
  saveClaimReceipt,
  saveTaxProofFile,
  type ClaimReceiptMeta,
} from '../../services/documentVault';
import { ApprovalStageBadge } from '../../components/ui/ApprovalStageBadge';
import { DailyAttendancePanel } from '../../components/ui/DailyAttendancePanel';
import { PayslipExplainerCard } from '../../components/shared/PayslipExplainerCard';
import {
  buildMemberClaimsCsv,
  downloadMemberFyPayslipZip,
  downloadMemberLettersVaultZip,
} from '../../engine/essBulkExport.engine';
import {
  computeFyYtdTaxSummary,
  computeNewRegimeAnnualTax,
  computeOldRegimeAnnualTax,
  defaultTaxDeclaration,
  type TaxDeclaration,
} from '../../engine/tax.engine';
import { buildForm16PartBHtml } from '../../engine/yearEndStatutory.engine';
import { downloadFile, inr } from '../../engine/formatters';
import { mintId } from '../../engine/idGenerator';
import {
  useInternalStaff,
  type InternalAttendanceReg,
  type InternalExpenseClaim,
  type InternalLeaveEntry,
  type InternalLetterRelease,
  type InternalResignation,
} from '../../services/internalStaff.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { DatePicker } from '../../components/ui/DatePicker';
import { DigitalIdCardModal } from '../../components/ui/DigitalIdCardModal';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
import { StatusPill } from '../../components/ui/StatusPill';
import {
  buildInternalEmployerClient,
  countCoreLeaveDaysByMonth,
  getCoreUnifiedLeaveUsage,
  syncCoreLeavesMapFromEntries,
  getCoreHolidaysFiltered,
  getCoreMemberInsuranceConfig,
  getCoreMemberLeavePolicy,
  getCoreMonthlyCapForType,
  makeCoreAuditHash,
  resolveCoreCycleMember,
} from '../coreTeam/coreTeamHelpers';
import { isCoreRepeatableLetter } from '../coreTeam/coreTeamLetters.config';
import { DpdpFirstLoginGate } from '../../components/shared/DpdpFirstLoginGate';
import { PortalShell } from '../../components/shared/PortalShell';
import { DpdpConsentPanel } from '../../components/shared/DpdpConsentPanel';
import { UnifiedPortalWorkspace } from '../../components/shared/UnifiedPortalWorkspace';
type CoreEssTab =
  | 'payslip'
  | 'tax'
  | 'advances'
  | 'daily_attendance'
  | 'leaves'
  | 'expenses'
  | 'letters'
  | 'vault'
  | 'gmc'
  | 'helpdesk'
  | 'exit'
  | 'profile_assets';
export const CoreTeamEssView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    activeUser,
    minWagesConfig,
    agencyProfile,
    agencyOffices,
    raiseFlag,
    logAudit,
    toast,
  } = useWorkspace();
  const {
    staff,
    leavesMap,
    memberLeavePolicies,
    memberInsuranceMap,
    hqInsurancePolicy,
    hqLeavePolicy,
    hqHolidays,
    leaveEntries,
    claims,
    cycleOverrides,
    cycleStatusMap,
    regularizations,
    advances,
    resignations,
    fnfs,
    assets,
    taxDeclarations,
    letterReleases,
    dpdpConsents,
    updateBundle,
  } = useInternalStaff();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const { publishState: payslipPublishState } = usePayslipPublishStore();
  const { getTaxRegimeLock, lockTaxRegime } = useTaxRegimeLocks();
  const [coreRegimeDraft, setCoreRegimeDraft] = useState<'New' | 'Old'>('New');
  const [coreRegimeAck, setCoreRegimeAck] = useState(false);
  const { getSignature: getKitSignature, recordSignature: recordKitSignature } = useClickwrapSignatures();
  const [selectedId, setSelectedId] = useState<string>(() => staff[0]?.id ?? '');
  const activeMember = staff.find((s) => s.id === selectedId) ?? staff[0];
  const [tab, setTab] = useState<CoreEssTab>('payslip');
  const [idCardOpen, setIdCardOpen] = useState(false);
  const [payslipCycle, setPayslipCycle] = useState<string>(activeCycle);
  const { getUtrStamp } = useBankUtrStamps();
  const { proofs: taxProofs, updateProofs: updateTaxProofs } = useTaxProofs();
  const [taxProofForm, setTaxProofForm] = useState<{
    category: TaxProofCategory;
    description: string;
    declaredAmount: number;
    landlordPan: string;
  }>({ category: '80C', description: '', declaredAmount: 50_000, landlordPan: '' });
  const [taxProofFile, setTaxProofFile] = useState<File | null>(null);
  const [editingClaimId, setEditingClaimId] = useState<string | null>(null);
  const [receiptMetaMap, setReceiptMetaMap] = useState<Record<string, ClaimReceiptMeta>>({});
  const [pendingReceiptFile, setPendingReceiptFile] = useState<File | null>(null);
  const [faqQuery, setFaqQuery] = useState('');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(null);
  useEffect(() => {
    setPayslipCycle(activeCycle);
    void listAllClaimReceiptMeta().then(setReceiptMetaMap);
  }, [activeCycle, selectedId]);
  useEffect(() => {
    if (!activeMember) return;
    if (activeMember.status === 'Pre-Joining' && tab !== 'letters' && tab !== 'vault') {
      setTab('letters');
    } else if (
      activeMember.status === 'Exited' &&
      tab !== 'payslip' &&
      tab !== 'tax' &&
      tab !== 'letters' &&
      tab !== 'vault' &&
      tab !== 'exit' &&
      tab !== 'helpdesk'
    ) {
      setTab('payslip');
    }
  }, [activeMember, tab]);
  // Forms
  const [lvForm, setLvForm] = useState<{
    leaveType: InternalLeaveEntry['leaveType'];
    fromDate: string;
    toDate: string;
    isHalfDay: boolean;
    reason: string;
  }>({ leaveType: 'CL', fromDate: getTodayIso(), toDate: getTodayIso(), isHalfDay: false, reason: '' });
  const currentYear = Number.parseInt(getTodayIso().slice(0, 4), 10) || 2026;
  const [essHolYear, setEssHolYear] = useState<number>(currentYear);
  const [essHolOffice, setEssHolOffice] = useState<string>('ALL');
  const [expForm, setExpForm] = useState<{
    category: InternalExpenseClaim['category'];
    billDate: string;
    amount: number;
    receiptRef: string;
    notes: string;
  }>({ category: 'Travel', billDate: getTodayIso(), amount: 0, receiptRef: '', notes: '' });
  const [letterRespModal, setLetterRespModal] = useState<{
    rel: InternalLetterRelease;
    decision: 'Discrepancy Flagged' | 'Rejected';
    note: string;
  } | null>(null);
  const [resignLwd, setResignLwd] = useState(getTodayIso());
  const [resignReason, setResignReason] = useState('');
  const myLeavePol = useMemo(
    () =>
      activeMember
        ? getCoreMemberLeavePolicy(memberLeavePolicies, activeMember.id, activeMember.gender, hqLeavePolicy, activeMember.state)
        : undefined,
    [memberLeavePolicies, activeMember, hqLeavePolicy]
  );
  const myInsCfg = useMemo(
    () =>
      activeMember
        ? getCoreMemberInsuranceConfig(memberInsuranceMap, activeMember, hqInsurancePolicy)
        : undefined,
    [memberInsuranceMap, activeMember, hqInsurancePolicy]
  );
  const internalClient = useMemo(
    () => buildInternalEmployerClient(agencyProfile, myInsCfg, myLeavePol),
    [agencyProfile, myInsCfg, myLeavePol]
  );
  const resolvedMember = useMemo(() => {
    if (!activeMember) return null;
    return resolveCoreCycleMember(activeMember, activeCycle, cycleOverrides[activeCycle]?.[activeMember.id]);
  }, [activeMember, activeCycle, cycleOverrides]);
  const myActiveEmi = useMemo(() => {
    if (!activeMember) return 0;
    return advances
      .filter((a) => a.associateId === activeMember.id && a.status === 'Active' && (!a.approvalStatus || a.approvalStatus === 'Approved'))
      .reduce((s, a) => s + Math.min(Math.max(0, a.principalAmount - a.recoveredAmount), a.monthlyEmi), 0);
  }, [advances, activeMember]);
  const payrollRow = useMemo(() => {
    if (!resolvedMember) return null;
    return computePayroll(
      resolvedMember,
      activeCycle,
      fnfs.find((f) => f.associateId === resolvedMember.id)?.lastWorkingDay,
      minWagesConfig.table,
      myActiveEmi,
      0,
      undefined,
      internalClient
    );
  }, [resolvedMember, activeCycle, fnfs, minWagesConfig.table, myActiveEmi, internalClient]);
  const myYtd = useMemo(() => {
    if (!activeMember) return null;
    const fnfMap = new Map<string, string>(fnfs.map((f) => [f.associateId, f.lastWorkingDay]));
    const rows = computeFyYtdTaxSummary({
      associates: [activeMember],
      activeCycle,
      cycleOverrides,
      fnfLwdMap: fnfMap,
      minWagesTable: minWagesConfig.table,
      declarations: taxDeclarations,
    });
    return rows[0] ?? null;
  }, [activeMember, activeCycle, cycleOverrides, fnfs, minWagesConfig.table, taxDeclarations]);
  if (!activeMember || !resolvedMember) {
    return (
      <div className={`rounded-2xl border p-10 text-center space-y-2 ${card}`}>
        <UserCog className="w-8 h-8 text-indigo-400 mx-auto" />
        <div className="font-bold">Core Team ESS</div>
        <div className={`text-xs ${muted}`}>
          No Core Team profiles yet. Onboard internal staff under <strong>Agency Ops → Core Team</strong>.
        </div>
      </div>
    );
  }
  const isPreJoining = activeMember.status === 'Pre-Joining';
  const isExited = activeMember.status === 'Exited';
  const myLeaves = leaveEntries.filter((l) => l.staffId === activeMember.id);
  const myAdvances = advances.filter((a) => a.associateId === activeMember.id);
  const myRegs = regularizations.filter((r) => r.staffId === activeMember.id);
  const myClaims = claims.filter((c) => c.staffId === activeMember.id);
  const myAssets = assets.filter((a) => a.staffId === activeMember.id);
  const myLetters = letterReleases
    .filter((l) => l.staffId === activeMember.id)
    .filter((l) => (isPreJoining ? l.letterKey === 'offer' : true));
  const myResign = resignations.find((r) => r.staffId === activeMember.id);
  const myFnf = fnfs.find((f) => f.associateId === activeMember.id);
  const myDecl: TaxDeclaration = taxDeclarations[activeMember.id] ?? defaultTaxDeclaration(activeMember.id);
  const myConsent = dpdpConsents[activeMember.id];
  const effLeavePol =
    myLeavePol ??
    getCoreMemberLeavePolicy(memberLeavePolicies, activeMember.id, activeMember.gender, hqLeavePolicy, activeMember.state);
  const approvedUsage = getCoreUnifiedLeaveUsage(leaveEntries, leavesMap, activeMember.id);
  const optQuota = effLeavePol.optApplicable !== false ? effLeavePol.optionalLeaves ?? 2 : 0;
  const oplQuota = effLeavePol.oplApplicable !== false ? effLeavePol.otherPaidLeaves ?? 0 : 0;
  const mlQuotaDays = effLeavePol.mlApplicable ? effLeavePol.maternityWeeks * 7 : 0;
  const ptlQuotaDays = effLeavePol.ptlApplicable ? effLeavePol.paternityLeaves : 0;
  const clUsed = approvedUsage.CL;
  const slUsed = approvedUsage.SL;
  const elUsed = approvedUsage.EL;
  const optUsed = approvedUsage.OPT;
  const coUsed = approvedUsage.CO;
  const mlUsed = approvedUsage.ML;
  const ptlUsed = approvedUsage.PTL;
  const oplUsed = approvedUsage.OPL;
  const lopUsed = approvedUsage.LOP;
  const clBal = effLeavePol.clApplicable ? Math.max(0, effLeavePol.casualLeaves - clUsed) : 0;
  const slBal = effLeavePol.slApplicable ? Math.max(0, effLeavePol.sickLeaves - slUsed) : 0;
  const elBal = effLeavePol.elApplicable ? Math.max(0, effLeavePol.earnedLeaves - elUsed) : 0;
  const optBal = effLeavePol.optApplicable !== false ? Math.max(0, optQuota - optUsed) : 0;
  const ptlBal = effLeavePol.ptlApplicable ? Math.max(0, ptlQuotaDays - ptlUsed) : 0;
  const mlBal = effLeavePol.mlApplicable ? Math.max(0, mlQuotaDays - mlUsed) : 0;
  const applicableLeaveCodes: InternalLeaveEntry['leaveType'][] = [
    ...(effLeavePol.clApplicable ? (['CL'] as const) : []),
    ...(effLeavePol.slApplicable ? (['SL'] as const) : []),
    ...(effLeavePol.elApplicable ? (['EL'] as const) : []),
    ...(effLeavePol.optApplicable !== false && optQuota > 0 ? (['OPT'] as const) : []),
    ...(effLeavePol.coApplicable ? (['CO'] as const) : []),
    ...(effLeavePol.mlApplicable ? (['ML'] as const) : []),
    ...(effLeavePol.ptlApplicable ? (['PTL'] as const) : []),
    ...(effLeavePol.oplApplicable !== false ? (['OPL'] as const) : []),
    'LOP',
  ];
  const calcRequestedDays = (): number => {
    if (lvForm.isHalfDay) return 0.5;
    if (!lvForm.fromDate || !lvForm.toDate || lvForm.toDate < lvForm.fromDate) return 0;
    const start = new Date(`${lvForm.fromDate}T00:00:00`);
    const end = new Date(`${lvForm.toDate}T00:00:00`);
    return Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1);
  };
  const leaveLabelMap: Record<InternalLeaveEntry['leaveType'], string> = {
    CL: 'Casual Leave (CL)',
    SL: 'Sick Leave (SL)',
    EL: 'Earned Leave (EL)',
    OPT: 'Optional Leave (OPT)',
    CO: 'Comp-Off (CO)',
    ML: 'Maternity Leave (ML)',
    PTL: 'Paternity Leave (PTL)',
    OPL: 'Other Paid Leave (OPL)',
    LOP: 'Loss of Pay (LOP)',
  };
  const submitLeave = () => {
    if (!applicableLeaveCodes.includes(lvForm.leaveType)) {
      toast('Leave Type Unavailable', `${lvForm.leaveType} is not enabled in your leave policy.`, 'warning');
      return;
    }
    const effectiveTo = lvForm.isHalfDay ? lvForm.fromDate : lvForm.toDate;
    if (!lvForm.fromDate || !effectiveTo || effectiveTo < lvForm.fromDate) {
      toast('Invalid Dates', 'To Date must be on or after From Date.', 'warning');
      return;
    }
    const days = calcRequestedDays();
    if (days <= 0) return;
    // 1. Balance checks
    const balCheckMap: Partial<Record<InternalLeaveEntry['leaveType'], number>> = {
      CL: clBal,
      SL: slBal,
      EL: elBal,
      OPT: optBal,
      ML: mlBal,
      PTL: ptlBal,
    };
    const avail = balCheckMap[lvForm.leaveType];
    if (avail !== undefined && days > avail) {
      toast(
        `Insufficient ${lvForm.leaveType} Balance`,
        `Requested ${days}d exceeds available ${lvForm.leaveType} balance (${avail}d).`,
        'warning'
      );
      return;
    }
    // 2. Max Consecutive CL cap
    if (
      lvForm.leaveType === 'CL' &&
      (effLeavePol.maxConsecutiveCl ?? 0) > 0 &&
      days > (effLeavePol.maxConsecutiveCl ?? 0)
    ) {
      toast(
        'Consecutive CL Cap Exceeded',
        `Policy allows max ${effLeavePol.maxConsecutiveCl} consecutive CL day(s).`,
        'warning'
      );
      return;
    }
    // 3. Monthly Capping validation for each leave type
    const monthlyCap = getCoreMonthlyCapForType(effLeavePol, lvForm.leaveType);
    if (monthlyCap > 0) {
      const spans = countCoreLeaveDaysByMonth(
        leaveEntries,
        activeMember.id,
        lvForm.leaveType,
        lvForm.fromDate,
        effectiveTo,
        days
      );
      const hit = spans.find((sp) => sp.totalDays > monthlyCap);
      if (hit) {
        toast(
          `Monthly ${lvForm.leaveType} Cap Exceeded`,
          `${hit.month}: ${hit.existingDays}d used/pending + ${hit.addedDays}d requested = ${hit.totalDays}d (Cap: ${monthlyCap}d/month).`,
          'warning'
        );
        return;
      }
    }
    const entry: InternalLeaveEntry = {
      id: mintId('clv'),
      staffId: activeMember.id,
      staffName: activeMember.fullName,
      leaveType: lvForm.leaveType,
      fromDate: lvForm.fromDate,
      toDate: effectiveTo,
      days,
      isHalfDay: lvForm.isHalfDay,
      reason: lvForm.reason.trim() || 'Personal',
      status: 'Pending',
      appliedOn: getTodayIso(),
    };
    updateBundle((prev) => ({ ...prev, leaveEntries: [entry, ...prev.leaveEntries] }));
    logAudit(`[Core Team ESS] ${activeMember.fullName}`, `Applied ${lvForm.leaveType} (${days}d: ${lvForm.fromDate} → ${effectiveTo})`);
    toast('Leave Submitted', `Sent to Super Admin / HR Head for approval (${days}d ${lvForm.leaveType}).`);
    setLvForm((p) => ({ ...p, reason: '', isHalfDay: false }));
  };
  const acceptAndSignLetter = (rel: InternalLetterRelease) => {
    const iso = new Date().toISOString();
    const hash = makeCoreAuditHash(`${rel.id}|${activeMember.empCode}|${iso}`);
    updateBundle((prev) => ({
      ...prev,
      letterReleases: prev.letterReleases.map((r) =>
        r.id === rel.id
          ? {
              ...r,
              status: 'Accepted',
              signedAtIso: iso,
              signerName: activeMember.fullName,
              auditHash: hash,
              respondedOn: getTodayIso(),
            }
          : r
      ),
    }));
    logAudit(`[Core Team ESS] ${activeMember.fullName}`, `Accepted & e-Signed Core Letter: ${rel.title} (${hash})`);
    toast('Letter Accepted & e-Signed', `${rel.title} acknowledged (${hash}).`);
  };
  const submitLetterResponse = (e: React.FormEvent) => {
    e.preventDefault();
    if (!letterRespModal || !letterRespModal.note.trim()) return;
    const { rel, decision, note } = letterRespModal;
    updateBundle((prev) => ({
      ...prev,
      letterReleases: prev.letterReleases.map((r) =>
        r.id === rel.id
          ? {
              ...r,
              status: decision,
              associateNote: note.trim(),
              respondedOn: getTodayIso(),
            }
          : r
      ),
    }));
    raiseFlag({
      channel: 'Associate Ticket',
      category: 'HR Letter / Verification Request',
      priority: 'High',
      title: `[Core Team] Letter ${decision}: ${rel.title} (${activeMember.fullName})`,
      description: note.trim(),
      assignedToRole: 'HR Head',
      linkedModule: 'coreTeam',
      linkedEntityRef: activeMember.empCode,
      linkedEntityName: activeMember.fullName,
      clientName: 'Apxio Internal',
    });
    logAudit(`[Core Team ESS] ${activeMember.fullName}`, `${decision} on Core Letter (${rel.title}): ${note.trim()}`);
    toast(`Letter ${decision}`, 'Routed directly to HR Head for revision & re-issue.');
    setLetterRespModal(null);
  };
  const printReleasedLetter = (rel: InternalLetterRelease) => {
    openBrandedPrintWindow(
      buildBrandedLetterHtml({
        letterKey: rel.letterKey,
        renderedText: rel.issuedText,
        associate: activeMember,
        cycle: rel.cycle,
        agency: agencyProfile,
        minWagesTable: minWagesConfig.table,
        customTitle: rel.title,
        customSubtitle: rel.customSubtitle,
        customCode: rel.customCode,
        requiresAcceptance: rel.requiresAcceptance,
        instanceNo: rel.occurrenceNo,
        versionNo: rel.version,
        isCoreTeam: true,
        ...(rel.signedAtIso && rel.auditHash
          ? {
              clickwrap: {
                id: rel.id,
                associateId: activeMember.id,
                empCodeOrRef: activeMember.empCode,
                signerName: rel.signerName || activeMember.fullName,
                docKind: 'letter',
                docKey: `${rel.letterKey}#${rel.occurrenceNo}`,
                docTitle: rel.title,
                signedAtIso: rel.signedAtIso,
                auditHash: rel.auditHash,
              },
            }
          : {}),
      })
    );
  };
  const activeFyLabel = myYtd?.fyLabel ?? getFinancialYearLabel(activeCycle);
  const myRegimeLock = getTaxRegimeLock(activeFyLabel, activeMember.id);
  const saveTaxDecl = (patch: Partial<TaxDeclaration>) => {
    const safePatch: Partial<TaxDeclaration> =
      myRegimeLock && patch.regime && patch.regime !== myRegimeLock.regime
        ? { ...patch, regime: myRegimeLock.regime }
        : patch;
    const nextDecl: TaxDeclaration = { ...myDecl, ...safePatch, associateId: activeMember.id };
    updateBundle((prev) => ({
      ...prev,
      taxDeclarations: { ...prev.taxDeclarations, [activeMember.id]: nextDecl },
    }));
  };
  const submitResignation = () => {
    if (!resignReason.trim()) {
      toast('Reason Required', 'Please enter your resignation reason.', 'warning');
      return;
    }
    const rec: InternalResignation = {
      id: mintId('cres'),
      staffId: activeMember.id,
      empCode: activeMember.empCode,
      staffName: activeMember.fullName,
      department: activeMember.department || 'Core',
      resignDate: getTodayIso(),
      requestedLwd: resignLwd,
      reason: resignReason.trim(),
      status: 'Pending',
    };
    updateBundle((prev) => ({ ...prev, resignations: [rec, ...prev.resignations] }));
    logAudit(`[Core Team ESS] ${activeMember.fullName}`, `Submitted Core Team Resignation (Requested LWD: ${resignLwd})`);
    toast('Resignation Submitted', 'Sent to Super Admin & HR Head for review.');
    setResignReason('');
  };
  const acceptDpdp = (noticeVersion = 'v1.0 (DPDP Act 2023)') => {
    updateBundle((prev) => ({
      ...prev,
      dpdpConsents: {
        ...prev.dpdpConsents,
        [activeMember.id]: { acceptedAt: getTodayIso(), version: noticeVersion },
      },
    }));
    toast('DPDP Consent Recorded', `Your privacy consent (${noticeVersion}) has been saved.`);
  };
  const annualGross = Math.max(myYtd?.ytdGross ?? 0, activeMember.monthlyGross * 12);
  const newRegimeTax = computeNewRegimeAnnualTax(annualGross);
  const oldRegimeTax = computeOldRegimeAnnualTax(annualGross, (myYtd?.ytdPt ?? 0) * 2, myDecl);
  const countByLetterKey = new Map<string, number>();
  myLetters.forEach((l) => {
    countByLetterKey.set(l.letterKey, (countByLetterKey.get(l.letterKey) ?? 0) + 1);
  });
  type CorePillar =
    | 'pay_loans'
    | 'tax_declarations'
    | 'time_leaves'
    | 'claims_reimb'
    | 'docs_letters'
    | 'profile_privacy'
    | 'help_exit';
  const activePillar: CorePillar =
    tab === 'payslip' || tab === 'advances'
      ? 'pay_loans'
      : tab === 'tax'
      ? 'tax_declarations'
      : tab === 'daily_attendance' || tab === 'leaves'
      ? 'time_leaves'
      : tab === 'expenses'
      ? 'claims_reimb'
      : tab === 'letters' || tab === 'vault' || tab === 'gmc'
      ? 'docs_letters'
      : tab === 'helpdesk' || tab === 'exit'
      ? 'help_exit'
      : 'profile_privacy';
  const handlePillarChange = (p: CorePillar) => {
    if (p === 'pay_loans') setTab('payslip');
    else if (p === 'tax_declarations') setTab('tax');
    else if (p === 'time_leaves') setTab('daily_attendance');
    else if (p === 'claims_reimb') setTab('expenses');
    else if (p === 'docs_letters') setTab('letters');
    else if (p === 'help_exit') setTab('helpdesk');
    else setTab('profile_assets');
  };
  const subPills =
    activePillar === 'pay_loans'
      ? [
          { key: 'payslip', label: 'Payslips & Explainer', active: tab === 'payslip', onClick: () => setTab('payslip') },
          { key: 'advances', label: `Salary Advances & EMIs (${myAdvances.length})`, active: tab === 'advances', onClick: () => setTab('advances') },
        ]
      : activePillar === 'time_leaves'
      ? [
          { key: 'daily_attendance', label: 'Daily Attendance & Regularization', active: tab === 'daily_attendance', onClick: () => setTab('daily_attendance') },
          { key: 'leaves', label: 'Leaves & Holiday Calendar', active: tab === 'leaves', onClick: () => setTab('leaves') },
        ]
      : activePillar === 'docs_letters'
      ? [
          { key: 'letters', label: `HR Letters & Joining Kit (${myLetters.length})`, active: tab === 'letters', onClick: () => setTab('letters') },
          { key: 'vault', label: 'Document Vault', active: tab === 'vault', onClick: () => setTab('vault') },
          { key: 'gmc', label: 'GMC Insurance E-Card', active: tab === 'gmc', onClick: () => setTab('gmc') },
        ]
      : activePillar === 'help_exit'
      ? [
          { key: 'helpdesk', label: 'Helpdesk & POSH', active: tab === 'helpdesk', onClick: () => setTab('helpdesk') },
          { key: 'exit', label: 'Resignation, NOC & 2-Day F&F', active: tab === 'exit', onClick: () => setTab('exit') },
        ]
      : undefined;
  const coreTabs = [
    { key: 'pay_loans' as const, label: '1. Pay & Loans', icon: <Wallet className="w-3.5 h-3.5" /> },
    { key: 'tax_declarations' as const, label: '2. Tax & Form 130', icon: <Calculator className="w-3.5 h-3.5" /> },
    { key: 'time_leaves' as const, label: '3. Time & Leaves', icon: <Calendar className="w-3.5 h-3.5" /> },
    { key: 'claims_reimb' as const, label: `4. Claims & Reimb. (${myClaims.length})`, icon: <FileCheck className="w-3.5 h-3.5" /> },
    { key: 'docs_letters' as const, label: '5. Docs & Letters', icon: <FileText className="w-3.5 h-3.5" /> },
    { key: 'profile_privacy' as const, label: '6. Profile & Privacy', icon: <Landmark className="w-3.5 h-3.5" /> },
    { key: 'help_exit' as const, label: '7. Help & Exit', icon: <LifeBuoy className="w-3.5 h-3.5" /> },
  ];
  const coreMobileItems = [
    { id: 'pay_loans', label: 'Pay', icon: <Wallet className="w-4 h-4" />, active: activePillar === 'pay_loans' || activePillar === 'tax_declarations', onClick: () => handlePillarChange('pay_loans') },
    { id: 'time_leaves', label: 'Time', icon: <Calendar className="w-4 h-4" />, active: activePillar === 'time_leaves', onClick: () => handlePillarChange('time_leaves') },
    { id: 'claims_reimb', label: 'Claims', icon: <FileCheck className="w-4 h-4" />, active: activePillar === 'claims_reimb', badge: myClaims.filter((c) => c.status === 'Pending').length, onClick: () => handlePillarChange('claims_reimb') },
    { id: 'docs_letters', label: 'Docs', icon: <FileText className="w-4 h-4" />, active: activePillar === 'docs_letters', onClick: () => handlePillarChange('docs_letters') },
    { id: 'profile_privacy', label: 'More', icon: <Landmark className="w-4 h-4" />, active: activePillar === 'profile_privacy' || activePillar === 'help_exit', onClick: () => handlePillarChange('profile_privacy') },
  ];
  return (
    <>
      <PortalShell<CorePillar>
        dark={dark}
        icon={<UserCog className="w-5 h-5" />}
        avatarInitials={activeMember.fullName.slice(0, 2).toUpperCase()}
        title={activeMember.fullName}
        statusText={activeMember.status}
        idBadgeText={activeMember.empCode ? `ID: ${activeMember.empCode}` : `Ref: ${activeMember.applicationRef || 'PRE-JOIN'}`}
        subtitle={`${activeMember.role} • ${activeMember.department || 'Core Team'} (${activeMember.location}, ${activeMember.state})${activeMember.mobileNumber ? ` • +91 ${activeMember.mobileNumber}` : ''}`}
        highlights={[
          'Download monthly branded Payslips, Form 16 Part B & track active Salary Advances / EMIs',
          'Apply for leaves, request daily attendance regularizations & submit internal expense claims',
          'Access & e-Sign HR Letters, Joining Kit PDFs, Document Vault & Digital GMC Insurance E-Card',
          'Request Bank / Profile changes (with direct Document Vault upload), view Company Assets & manage DPDP Privacy',
        ]}
        onOpenIdCard={!isPreJoining ? () => setIdCardOpen(true) : undefined}
        idCardLabel="Digital ID Card"
        headerRight={
          activeUser.role === 'Super Admin' && staff.length > 1 ? (
            <div className="flex items-center gap-2">
              <span className={`text-[11px] font-bold hidden sm:inline ${muted}`}>Preview Core Staff:</span>
              <SearchableSelect
                ariaLabel="Preview Core Team Member"
                value={activeMember.id}
                onChange={setSelectedId}
                dark={dark}
                searchPlaceholder="Search ID, name or department..."
                className="w-full sm:w-64"
                options={staff.map((s) => ({
                  value: s.id,
                  label: `${s.fullName} (${s.empCode || s.applicationRef || 'Pre-Join'})`,
                  sublabel: `${s.department || 'Core'} • ${s.state}`,
                  badge: s.status,
                }))}
              />
            </div>
          ) : undefined
        }
        bannerSlot={
          isExited ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              <strong>Alumni Read-Only Access:</strong> Your Core Team tenure has concluded. Historical Payslips, Form 16, Letters, Vault &amp; F&amp;F remain downloadable; active attendance, leaves, claims &amp; profile edits are disabled.
            </div>
          ) : undefined
        }
        kpis={
          payrollRow
            ? [
                {
                  label: `Net Pay (${activeCycle})`,
                  value: inr(payrollRow.netTakeHome),
                  sub: `Bank ${activeMember.bankAccountLast4 ? `XXXXXXXX${activeMember.bankAccountLast4}` : '—'} • ${payrollRow.payableDays}/${getCycleMeta(activeCycle).daysInMonth}d`,
                  accent: 'text-emerald-400',
                },
                {
                  label: 'Available Leave Balance',
                  value: `${clBal + slBal + elBal + optBal} Days`,
                  sub:
                    [
                      effLeavePol.clApplicable ? `CL ${clBal}` : null,
                      effLeavePol.slApplicable ? `SL ${slBal}` : null,
                      effLeavePol.elApplicable ? `EL ${elBal}` : null,
                      effLeavePol.optApplicable !== false && optQuota > 0 ? `OPT ${optBal}` : null,
                    ]
                      .filter(Boolean)
                      .join(' • ') || 'LOP Only',
                  accent: 'text-cyan-400',
                },
                {
                  label: 'HR Letters & Compliance',
                  value: `${myLetters.length} Issued`,
                  sub: myConsent ? `DPDP Accepted ${myConsent.acceptedAt}` : 'DPDP Consent Pending',
                  accent: 'text-indigo-400',
                },
                {
                  label: 'Group Insurance Cover',
                  value: myInsCfg?.gmcEnabled ? `${myInsCfg.gmcSumInsured} ${myInsCfg.gmcCoverageType}` : 'Not Enabled',
                  sub: (activeMember.insuranceTags ?? []).join(' • ') || 'No Group Cover',
                  accent: 'text-fuchsia-400',
                },
              ]
            : []
        }
        tabs={coreTabs}
        activeTab={activePillar}
        onTabChange={handlePillarChange}
        subPills={subPills}
        mobileNavItems={coreMobileItems}
        mobileAriaLabel="Core Team ESS Navigation"
      >
      <DpdpFirstLoginGate
        dark={dark}
        subjectId={activeMember.id}
        subjectRef={activeMember.empCode || activeMember.applicationRef || activeMember.id}
        subjectName={activeMember.fullName}
        portalType="coreTeam"
        isPreJoining={isPreJoining}
      >
      {/* PAYSLIP (EXACT ASSOCIATE ESS PARITY — CYCLE SELECTOR + PDF + DOWNLOAD + UTR) */}
      {tab === 'payslip' && (() => {
        const payslipChoices = getSurroundingCycles(activeCycle, 11, 0).filter((cyc) => {
          if (!activeMember.joiningDate) return true;
          const { monthIndex, year } = parseCycle(cyc);
          const cycEnd = `${year}-${String(monthIndex).padStart(2, '0')}-28`;
          return cycEnd >= activeMember.joiningDate.slice(0, 10);
        });
        const effSlipCycle = payslipChoices.includes(payslipCycle) ? payslipCycle : activeCycle;
        const slipMember =
          effSlipCycle === activeCycle
            ? resolvedMember
            : resolveCoreCycleMember(activeMember, effSlipCycle, cycleOverrides[effSlipCycle]?.[activeMember.id]);
        const slipPr =
          effSlipCycle === activeCycle
            ? payrollRow
            : computePayroll(
                slipMember,
                effSlipCycle,
                fnfs.find((f) => f.associateId === slipMember.id)?.lastWorkingDay,
                minWagesConfig.table,
                myActiveEmi,
                0,
                undefined,
                internalClient
              );
        if (!slipPr) return null;
        const utrStamp = getUtrStamp(effSlipCycle, activeMember.empCode);
        const isSlipPublished = isCorePayslipPublished({
          cycle: effSlipCycle,
          isCoreLocked: (cycleStatusMap[effSlipCycle] ?? 'Draft') === 'Locked',
          state: payslipPublishState,
        });
        return (
          <div className="max-w-4xl">
            <div className={`rounded-2xl border p-5 space-y-4 ${card}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-inherit pb-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-sm font-extrabold text-emerald-400">Monthly Payslip</div>
                    <select
                      value={effSlipCycle}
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
                    {agencyProfile.legalName} • Bank{' '}
                    {activeMember.bankAccountLast4 ? `XXXXXXXX${activeMember.bankAccountLast4}` : '—'}
                    {isSlipPublished ? ` • Paid Days: ${slipPr.payableDays}/${slipPr.totalDays}` : ''}
                  </div>
                </div>
                {isSlipPublished && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openBrandedPrintWindow(
                        buildBrandedPayslipHtml({
                          associate: slipMember,
                          payroll: slipPr,
                          cycle: effSlipCycle,
                          leavesMap,
                          clients: [internalClient],
                          agency: agencyProfile,
                          isCoreTeam: true,
                        })
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-1.5 text-xs font-bold text-white shadow cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Official PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadFile(
                        `Apxio_Core_Payslip_${activeMember.empCode || 'CORE'}_${effSlipCycle.replace(/\s+/g, '_')}.txt`,
                        buildPayslipText(slipMember, slipPr, effSlipCycle, leavesMap, [internalClient], agencyProfile),
                        'text/plain'
                      );
                      toast('Payslip Downloaded', `Saved ${effSlipCycle} payslip.`);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Download
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const fy = getFinancialYearLabel(effSlipCycle);
                      const published = payslipChoices
                        .filter((cyc) =>
                          isCorePayslipPublished({
                            cycle: cyc,
                            isCoreLocked: (cycleStatusMap[cyc] ?? 'Draft') === 'Locked',
                            state: payslipPublishState,
                          })
                        )
                        .map((cyc) => {
                          const pRow = computePayroll(activeMember, cyc, myFnf?.lastWorkingDay, minWagesConfig.table);
                          return {
                            cycle: cyc,
                            payroll: pRow,
                            payslipText: buildPayslipText(activeMember, pRow, cyc, leavesMap, [internalClient], agencyProfile),
                          };
                        });
                      const res = downloadMemberFyPayslipZip({
                        member: activeMember,
                        fyLabel: fy,
                        agency: agencyProfile,
                        publishedSlips: published,
                      });
                      toast('FY Payslip Pack Downloaded', `${res.count} published payslip(s) in ${res.filename}.`);
                    }}
                    className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr} hover:border-emerald-500 text-emerald-400`}
                  >
                    <Download className="w-3.5 h-3.5" /> FY Pack (.zip)
                  </button>
                  {myLetters.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const res = downloadMemberLettersVaultZip({ member: activeMember, letters: myLetters });
                        toast('Letters Archive Downloaded', `${res.count} issued letter(s) in ${res.filename}.`);
                      }}
                      className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr} hover:border-indigo-500 text-indigo-300`}
                    >
                      <Download className="w-3.5 h-3.5" /> Letters (.zip)
                    </button>
                  )}
                  {myClaims.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        downloadFile(
                          `Apxio_Core_Claims_${activeMember.empCode || activeMember.id}_${getTodayIso()}.csv`,
                          buildMemberClaimsCsv(myClaims),
                          'text/csv'
                        );
                        toast('Claims Exported', `Exported ${myClaims.length} claim(s) to CSV.`);
                      }}
                      className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr} hover:border-cyan-500 text-cyan-400`}
                    >
                      <Download className="w-3.5 h-3.5" /> Claims (.csv)
                    </button>
                  )}
                </div>
                )}
              </div>
              {!isSlipPublished ? (
                <div className={`rounded-xl border border-dashed p-8 text-center space-y-2 ${bdr}`}>
                  <Lock className="w-7 h-7 text-amber-400 mx-auto" />
                  <div className="text-sm font-extrabold">Payslip for {effSlipCycle} Not Published Yet</div>
                  <p className={`text-xs max-w-md mx-auto ${muted}`}>
                    Core Team payslips for <strong>{effSlipCycle}</strong> will appear here once payroll is locked and published. Select an earlier published cycle from the dropdown above if needed.
                  </p>
                </div>
              ) : (
                <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
                <div className={`rounded-xl border p-3.5 space-y-1.5 ${bdr}`}>
                  <div className="font-sans font-extrabold text-emerald-400 mb-1">Earnings</div>
                  <div className="flex justify-between"><span>Basic + DA</span><span>{inr(slipPr.basic)}</span></div>
                  <div className="flex justify-between"><span>HRA</span><span>{inr(slipPr.hra)}</span></div>
                  <div className="flex justify-between"><span>Special Allowance</span><span>{inr(slipPr.specialAllowance)}</span></div>
                  {slipPr.customComponents.map((c) => (
                    <div key={c.id} className="flex justify-between"><span>{c.name}</span><span>{inr(c.amount)}</span></div>
                  ))}
                  {slipPr.overtimePay > 0 && <div className="flex justify-between text-cyan-400"><span>Overtime (2×)</span><span>{inr(slipPr.overtimePay)}</span></div>}
                  {slipPr.variableIncentive > 0 && <div className="flex justify-between text-emerald-400"><span>Variable Pay</span><span>{inr(slipPr.variableIncentive)}</span></div>}
                  {slipPr.arrearsAmount > 0 && <div className="flex justify-between text-cyan-400"><span>Arrears</span><span>{inr(slipPr.arrearsAmount)}</span></div>}
                  <div className="flex justify-between pt-2 border-t border-inherit font-extrabold">
                    <span>Total Gross</span><span className="text-emerald-400">{inr(slipPr.earnedGross)}</span>
                  </div>
                </div>
                <div className={`rounded-xl border p-3.5 space-y-1.5 ${bdr}`}>
                  <div className="font-sans font-extrabold text-rose-400 mb-1">Deductions</div>
                  <div className="flex justify-between"><span>Employee EPF (12%)</span><span>{inr(slipPr.epfEmployee)}</span></div>
                  {(slipPr.vpfEmployee ?? 0) > 0 && <div className="flex justify-between text-indigo-300"><span>Voluntary PF (VPF)</span><span>{inr(slipPr.vpfEmployee ?? 0)}</span></div>}
                  {slipPr.esicEmployee > 0 && <div className="flex justify-between"><span>Employee ESIC</span><span>{inr(slipPr.esicEmployee)}</span></div>}
                  <div className="flex justify-between"><span>Professional Tax</span><span>{inr(slipPr.professionalTax)}</span></div>
                  {slipPr.lwfEmployee > 0 && <div className="flex justify-between"><span>Employee LWF</span><span>₹{slipPr.lwfEmployee}</span></div>}
                  <div className="flex justify-between"><span>Income Tax (TDS)</span><span>{inr(slipPr.tdsEstimated)}</span></div>
                  {slipPr.advanceRecovery > 0 && <div className="flex justify-between text-amber-400"><span>Advance EMI</span><span>{inr(slipPr.advanceRecovery)}</span></div>}
                  <div className="flex justify-between pt-2 border-t border-inherit font-extrabold">
                    <span>Total Deductions</span><span className="text-rose-400">{inr(slipPr.totalDeductions)}</span>
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold">Net In-Hand Take-Home ({effSlipCycle})</div>
                  {utrStamp && (
                    <div className={`font-mono text-[10px] font-bold mt-0.5 ${utrStamp.status === 'Credited' ? 'text-cyan-300' : 'text-rose-300'}`}>
                      {utrStamp.status === 'Credited'
                        ? `✓ Bank Credited • UTR: ${utrStamp.utrRef}`
                        : `⚠ NEFT Bounced (${utrStamp.utrRef}) — Re-queued`}
                    </div>
                  )}
                </div>
                <span className="font-mono text-lg font-extrabold text-emerald-400">{inr(slipPr.netTakeHome)}</span>
              </div>
              <PayslipExplainerCard dark={dark} current={slipPr} />
                </>
              )}
            </div>
          </div>
        );
      })()}
      {/* DAILY ATTENDANCE (65% LEFT) & REGULARIZATION PANEL (35% RIGHT) */}
      {tab === 'daily_attendance' && (
        <DailyAttendancePanel
          dark={dark}
          mode="ess"
          associate={resolvedMember}
          cycle={activeCycle}
          fnfLwd={myFnf?.lastWorkingDay}
          externalRegs={myRegs.map((r) => ({
            id: r.id,
            dateIso: r.dateIso,
            requestedStatus: r.requestedStatus,
            requestedOtHours: r.otHours,
            reason: r.reason,
            status: r.status,
          }))}
          onSubmitRegularization={({ dateIso, requestedStatus, requestedOtHours, reason }) => {
            const mappedStatus: InternalAttendanceReg['requestedStatus'] =
              requestedStatus === 'HD' ? 'HD' : requestedStatus === 'OT' ? 'OT' : 'P';
            const item: InternalAttendanceReg = {
              id: mintId('creg'),
              staffId: activeMember.id,
              staffName: activeMember.fullName,
              cycle: activeCycle,
              dateIso,
              requestedStatus: mappedStatus,
              otHours: requestedOtHours > 0 ? requestedOtHours : undefined,
              reason,
              status: 'Pending',
              appliedOn: getTodayIso(),
            };
            updateBundle((prev) => ({ ...prev, regularizations: [item, ...prev.regularizations] }));
            toast('Regularization Requested', `Submitted ${dateIso} (${mappedStatus}) to Super Admin / HR Head.`);
          }}
        />
      )}
      {/* LEAVES & HOLIDAY CALENDAR (SUB-PILL 2 OF PILLAR 2) */}
      {tab === 'leaves' && (() => {
        const reqDays = calcRequestedDays();
        const visibleHolidays = getCoreHolidaysFiltered(
          hqHolidays,
          essHolYear,
          essHolOffice,
          activeMember.state
        );
        const mandatoryHolCount = visibleHolidays.filter((h) => h.type === 'Mandatory').length;
        const optionalHolCount = visibleHolidays.filter((h) => h.type === 'Optional').length;
        const optionalHolidaysForPick = hqHolidays
          .filter((h) => h.type === 'Optional' && h.dateIso.startsWith(`${essHolYear}-`))
          .sort((a, b) => a.dateIso.localeCompare(b.dateIso));
        const activePolicyMode = hqLeavePolicy?.mode ?? 'State S&E Act';
        const capChips = [
          (effLeavePol.maxClPerMonth ?? 0) > 0 ? `CL ≤${effLeavePol.maxClPerMonth}/mo` : null,
          (effLeavePol.maxSlPerMonth ?? 0) > 0 ? `SL ≤${effLeavePol.maxSlPerMonth}/mo` : null,
          (effLeavePol.maxElPerMonth ?? 0) > 0 ? `EL ≤${effLeavePol.maxElPerMonth}/mo` : null,
          (effLeavePol.maxOptPerMonth ?? 0) > 0 ? `OPT ≤${effLeavePol.maxOptPerMonth}/mo` : null,
          (effLeavePol.maxCoPerMonth ?? 0) > 0 ? `CO ≤${effLeavePol.maxCoPerMonth}/mo` : null,
          (effLeavePol.maxOplPerMonth ?? 0) > 0 ? `OPL ≤${effLeavePol.maxOplPerMonth}/mo` : null,
        ].filter(Boolean);
        const exportEssHolidaysCsv = (): void => {
          const headers = ['Date', 'Day', 'Holiday Name', 'Type', 'Office Scope', 'State'];
          const rows = visibleHolidays.map((h) => {
            const dt = new Date(`${h.dateIso}T00:00:00`);
            const dayName = Number.isNaN(dt.getTime())
              ? ''
              : dt.toLocaleDateString('en-IN', { weekday: 'long' });
            return [h.dateIso, dayName, h.name, h.type, h.officeScope, h.state || 'All'];
          });
          const csv = [
            headers.join(','),
            ...rows.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')),
          ].join('\n');
          downloadFile(
            `CoreTeam_Holidays_CY${essHolYear}.csv`,
            csv,
            'text/csv;charset=utf-8;'
          );
          toast('Holidays Exported', `CY ${essHolYear} holiday calendar downloaded.`);
        };
        return (
          <div className="space-y-4">
            {/* TOP LEAVE BALANCE STRIP (MATCHES ASSOCIATE ESS) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
              <div className={`rounded-2xl border p-3 ${card}`}>
                <div className={`text-[10px] font-bold ${muted}`}>Casual Leave (CL)</div>
                <div className="text-xl font-mono font-extrabold text-emerald-400 mt-0.5">{clBal}d</div>
                <div className={`text-[10px] ${muted}`}>{clUsed} of {effLeavePol.clApplicable ? effLeavePol.casualLeaves : 0} used</div>
              </div>
              <div className={`rounded-2xl border p-3 ${card}`}>
                <div className={`text-[10px] font-bold ${muted}`}>Sick Leave (SL)</div>
                <div className="text-xl font-mono font-extrabold text-emerald-400 mt-0.5">{slBal}d</div>
                <div className={`text-[10px] ${muted}`}>{slUsed} of {effLeavePol.slApplicable ? effLeavePol.sickLeaves : 0} used</div>
              </div>
              <div className={`rounded-2xl border p-3 ${card}`}>
                <div className={`text-[10px] font-bold ${muted}`}>Earned Leave (EL)</div>
                <div className="text-xl font-mono font-extrabold text-emerald-400 mt-0.5">{elBal}d</div>
                <div className={`text-[10px] ${muted}`}>{elUsed} of {effLeavePol.elApplicable ? effLeavePol.earnedLeaves : 0} • CF≤{effLeavePol.maxCarryForwardEl}d</div>
              </div>
              <div className={`rounded-2xl border p-3 ${card}`}>
                <div className={`text-[10px] font-bold ${muted}`}>Optional (OPT)</div>
                <div className="text-xl font-mono font-extrabold text-amber-400 mt-0.5">{optBal}d</div>
                <div className={`text-[10px] ${muted}`}>{optUsed} of {optQuota} used</div>
              </div>
              <div className={`rounded-2xl border p-3 ${card}`}>
                <div className={`text-[10px] font-bold ${muted}`}>Comp-Off (CO)</div>
                <div className="text-xl font-mono font-extrabold text-cyan-400 mt-0.5">{coUsed}d</div>
                <div className={`text-[10px] ${muted}`}>{effLeavePol.coApplicable ? 'YTD approved' : 'Disabled'}</div>
              </div>
              {activeMember.gender === 'Female' ? (
                <div className={`rounded-2xl border p-3 ${card}`}>
                  <div className={`text-[10px] font-bold ${muted}`}>Maternity (ML)</div>
                  <div className="text-xl font-mono font-extrabold text-fuchsia-400 mt-0.5">{mlBal}d</div>
                  <div className={`text-[10px] ${muted}`}>{mlUsed} of {mlQuotaDays}d ({effLeavePol.maternityWeeks}w)</div>
                </div>
              ) : (
                <div className={`rounded-2xl border p-3 ${card}`}>
                  <div className={`text-[10px] font-bold ${muted}`}>Paternity (PTL)</div>
                  <div className="text-xl font-mono font-extrabold text-indigo-400 mt-0.5">{ptlBal}d</div>
                  <div className={`text-[10px] ${muted}`}>{ptlUsed} of {ptlQuotaDays}d used</div>
                </div>
              )}
              <div className={`rounded-2xl border p-3 ${card}`}>
                <div className={`text-[10px] font-bold ${muted}`}>Other Paid (OPL)</div>
                <div className="text-xl font-mono font-extrabold text-violet-400 mt-0.5">{oplUsed}d</div>
                <div className={`text-[10px] ${muted}`}>{oplQuota > 0 ? `Quota ${oplQuota}d` : 'YTD approved'}</div>
              </div>
              <div className={`rounded-2xl border p-3 ${card}`}>
                <div className={`text-[10px] font-bold ${muted}`}>Loss of Pay (LOP)</div>
                <div className="text-xl font-mono font-extrabold text-amber-400 mt-0.5">{lopUsed}d</div>
                <div className={`text-[10px] ${muted}`}>YTD unpaid days</div>
              </div>
            </div>
            {/* Policy Caps Info Ribbon */}
            <div className={`rounded-xl border px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[10px] ${bdr} ${muted}`}>
              <span>
                Policy: <strong className="text-indigo-400">{activePolicyMode} ({activeMember.state})</strong> • Max Carry-Forward: <strong>{effLeavePol.maxCarryForwardEl}d EL</strong> • Max LE (Encashment): <strong>{effLeavePol.maxEncashmentDays}d</strong>
                {effLeavePol.sandwichRuleEnabled ? ' • Sandwich Rule Active' : ''}
              </span>
              {capChips.length > 0 && (
                <span className="font-mono text-amber-300 font-bold">
                  Monthly Caps: {capChips.join(' • ')}
                </span>
              )}
            </div>
            {/* 2-COLUMN: APPLY LEAVE + MY LEAVE APPLICATIONS */}
            <div className="grid gap-4 lg:grid-cols-12">
              <div className={`lg:col-span-5 rounded-2xl border p-4 space-y-3 ${card}`}>
                <h3 className="text-sm font-extrabold text-indigo-400 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4" /> Apply Leave (Synced to Attendance)
                </h3>
                <div className="space-y-1.5">
                  <label className={`block text-[10px] font-bold ${muted}`}>
                    Applicable Leave Type ({activeMember.gender} • {activePolicyMode}) *
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {applicableLeaveCodes.map((code) => {
                      const balHint =
                        code === 'CL'
                          ? ` (${clBal}d)`
                          : code === 'SL'
                          ? ` (${slBal}d)`
                          : code === 'EL'
                          ? ` (${elBal}d)`
                          : code === 'OPT'
                          ? ` (${optBal}d)`
                          : code === 'PTL'
                          ? ` (${ptlBal}d)`
                          : code === 'ML'
                          ? ` (${mlBal}d)`
                          : '';
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setLvForm((p) => ({ ...p, leaveType: code }))}
                          className={`rounded-full px-3 py-1 text-[11px] font-bold transition cursor-pointer ${
                            lvForm.leaveType === code
                              ? 'bg-indigo-600 text-white shadow'
                              : `border ${bdr} ${muted} hover:text-indigo-300`
                          }`}
                        >
                          {code}
                          {balHint}
                        </button>
                      );
                    })}
                  </div>
                  <div className={`text-[10px] ${muted}`}>
                    Selected: <strong className="text-cyan-400">{leaveLabelMap[lvForm.leaveType]}</strong>
                    {getCoreMonthlyCapForType(effLeavePol, lvForm.leaveType) > 0
                      ? ` • Monthly Cap: ${getCoreMonthlyCapForType(effLeavePol, lvForm.leaveType)}d/mo`
                      : ''}
                  </div>
                </div>
                {/* Quick-pick Optional Holiday when OPT selected */}
                {lvForm.leaveType === 'OPT' && optionalHolidaysForPick.length > 0 && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/5 p-2.5 space-y-1.5 text-[10px]">
                    <div className="font-bold text-amber-300">Pick an Optional Holiday ({essHolYear}):</div>
                    <div className="flex flex-wrap gap-1.5">
                      {optionalHolidaysForPick.map((oh) => (
                        <button
                          key={oh.id}
                          type="button"
                          onClick={() =>
                            setLvForm((p) => ({
                              ...p,
                              fromDate: oh.dateIso,
                              toDate: oh.dateIso,
                              isHalfDay: false,
                              reason: `Optional Holiday — ${oh.name}`,
                            }))
                          }
                          className="rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 px-2 py-0.5 text-amber-200 cursor-pointer"
                        >
                          {oh.dateIso.slice(5)} {oh.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${muted}`}>From Date *</label>
                    <DatePicker
                      value={lvForm.fromDate}
                      onChange={(iso) =>
                        setLvForm((f) => ({
                          ...f,
                          fromDate: iso,
                          toDate: f.isHalfDay || !f.toDate || f.toDate < iso ? iso : f.toDate,
                        }))
                      }
                      dark={dark}
                    />
                  </div>
                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${muted}`}>To Date *</label>
                    <DatePicker
                      value={lvForm.isHalfDay ? lvForm.fromDate : lvForm.toDate}
                      min={lvForm.fromDate}
                      onChange={(iso) => setLvForm((f) => ({ ...f, toDate: iso }))}
                      dark={dark}
                    />
                  </div>
                </div>
                <div className={`rounded-xl border px-3 py-2 flex items-center justify-between text-xs ${bdr}`}>
                  <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={lvForm.isHalfDay}
                      onChange={(e) =>
                        setLvForm((f) => ({
                          ...f,
                          isHalfDay: e.target.checked,
                          toDate: e.target.checked ? f.fromDate : f.toDate,
                        }))
                      }
                    />
                    <span>Half Day (0.5d — Marks HD)</span>
                  </label>
                  <span className="font-mono font-extrabold text-emerald-400">
                    Total: {reqDays} {reqDays === 1 ? 'Day' : 'Days'}
                  </span>
                </div>
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Reason / Handover Note *</label>
                  <textarea
                    rows={2}
                    value={lvForm.reason}
                    onChange={(e) => setLvForm({ ...lvForm, reason: e.target.value })}
                    placeholder="e.g. Family function / Medical rest — work handed over to teammate"
                    className={`w-full rounded-xl border px-3 py-2 text-xs ${inp}`}
                  />
                </div>
                <button
                  type="button"
                  onClick={submitLeave}
                  className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 px-4 py-2.5 text-xs font-bold text-white shadow cursor-pointer"
                >
                  + Submit {lvForm.leaveType} Request ({reqDays}d) to HR Head
                </button>
              </div>
              <div className={`lg:col-span-7 rounded-2xl border overflow-hidden ${card}`}>
                <div className={`p-4 border-b flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                  <h3 className="text-sm font-extrabold">My Leave Applications ({myLeaves.length})</h3>
                  <span className={`text-[10px] ${muted}`}>Approved leaves sync to HR Head / Attendance &amp; Payroll</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className={`border-b text-[10px] uppercase ${bdr} ${muted}`}>
                      <tr>
                        <th className="p-3">Type &amp; Dates</th>
                        <th className="p-3">Days</th>
                        <th className="p-3">Reason / Approver</th>
                        <th className="p-3">Status</th>
                        <th className="p-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                      {myLeaves.map((l) => (
                        <tr key={l.id}>
                          <td className="p-3">
                            <div className="font-bold">{l.leaveType}</div>
                            <div className={`font-mono text-[10px] ${muted}`}>
                              {l.fromDate === l.toDate ? l.fromDate : `${l.fromDate} → ${l.toDate}`}
                            </div>
                          </td>
                          <td className="p-3 font-mono font-bold">{l.days}d</td>
                          <td className="p-3">
                            <div>{l.reason}</div>
                            {l.approvedBy && <div className={`text-[9px] ${muted}`}>By {l.approvedBy}</div>}
                          </td>
                          <td className="p-3"><StatusPill status={l.status} /></td>
                          <td className="p-3 text-right">
                            {l.status === 'Pending' && (
                              <button
                                type="button"
                                onClick={() => {
                                  updateBundle((prev) => {
                                    const nextEntries = prev.leaveEntries.filter((x) => x.id !== l.id);
                                    return {
                                      ...prev,
                                      leaveEntries: nextEntries,
                                      leavesMap: syncCoreLeavesMapFromEntries(nextEntries, prev.leavesMap),
                                    };
                                  });
                                  toast('Leave Withdrawn', `Removed ${l.leaveType} request.`, 'warning');
                                }}
                                className="inline-flex items-center rounded-lg bg-rose-500/15 hover:bg-rose-500/25 p-1.5 text-rose-400 cursor-pointer"
                                title="Withdraw Pending Request"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {myLeaves.length === 0 && (
                        <tr>
                          <td colSpan={5} className={`p-10 text-center ${muted}`}>
                            No leave applications submitted yet. Apply for CL, SL, EL, Optional (OPT), Maternity, Paternity, Comp-Off, OPL or LOP on the left.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
            {/* HOLIDAY CALENDAR (EXACT ASSOCIATE ESS PARITY) */}
            <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-extrabold text-cyan-400 flex items-center gap-1.5">
                    <CalendarDays className="w-4 h-4" /> {agencyProfile.tradeName || 'Apxio'} Holiday Calendar — CY {essHolYear} ({visibleHolidays.length})
                  </h3>
                  <p className={`text-[11px] mt-0.5 ${muted}`}>
                    {mandatoryHolCount} Mandatory • {optionalHolCount} Optional • Synced across HQ &amp; Office Addresses, Agency Ops &amp; Core Team ESS
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={essHolYear}
                    onChange={(e) => setEssHolYear(Number(e.target.value))}
                    className={`rounded-xl border px-3 py-1.5 font-mono font-bold ${inp}`}
                  >
                    {getDynamicYearRange(currentYear).map((y) => (
                      <option key={y} value={y}>CY {y}</option>
                    ))}
                  </select>
                  <select
                    value={essHolOffice}
                    onChange={(e) => setEssHolOffice(e.target.value)}
                    className={`rounded-xl border px-3 py-1.5 font-bold ${inp}`}
                  >
                    <option value="ALL">All Offices</option>
                    {agencyOffices.map((o) => (
                      <option key={o.id} value={o.officeLabel}>
                        {o.officeLabel}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={exportEssHolidaysCsv}
                    className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
                  >
                    <Download className="w-3.5 h-3.5" /> Export CY {essHolYear}
                  </button>
                </div>
              </div>
              {visibleHolidays.length === 0 ? (
                <div className={`rounded-xl border border-dashed p-6 text-center text-xs ${bdr} ${muted}`}>
                  No holidays published for <strong>CY {essHolYear}</strong> ({essHolOffice === 'ALL' ? 'All Offices' : essHolOffice}). Publish holidays under <strong>Integrations &amp; Data Vault → HQ &amp; Office Addresses → Holiday Calendar</strong>.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className={`border-b text-[10px] uppercase ${bdr} ${muted}`}>
                      <tr>
                        <th className="p-2.5">Date</th>
                        <th className="p-2.5">Day</th>
                        <th className="p-2.5">Holiday Name</th>
                        <th className="p-2.5">Type</th>
                        <th className="p-2.5">Applicable Office</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                      {visibleHolidays.map((h) => {
                        const dt = new Date(`${h.dateIso}T00:00:00`);
                        const dayStr = Number.isNaN(dt.getTime())
                          ? '—'
                          : dt.toLocaleDateString('en-IN', { weekday: 'short' });
                        return (
                          <tr key={h.id}>
                            <td className="p-2.5 font-mono font-bold">{h.dateIso}</td>
                            <td className={`p-2.5 ${muted}`}>{dayStr}</td>
                            <td className="p-2.5 font-bold">{h.name}</td>
                            <td className="p-2.5">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  h.type === 'Mandatory'
                                    ? 'bg-indigo-500/15 text-indigo-300'
                                    : 'bg-amber-500/15 text-amber-300'
                                }`}
                              >
                                {h.type}
                              </span>
                            </td>
                            <td className="p-2.5">{h.officeScope === 'ALL' ? 'All Offices' : h.officeScope}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      })()}
      {/* EXPENSES (EXACT 2-COLUMN ASSOCIATE ESS PARITY — CAPS + RECEIPT UPLOAD + APPROVAL STAGE BADGE) */}
      {tab === 'expenses' && (() => {
        const CORE_CAPS: Record<InternalExpenseClaim['category'], number> = {
          Travel: 15_000,
          Meals: 3_000,
          'Software / Internet': 2_500,
          'Office Supplies': 5_000,
          Other: 5_000,
        };
        const activeCap = CORE_CAPS[expForm.category];
        const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
        return (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!expForm.receiptRef.trim() || expForm.amount <= 0) {
                  toast('Invalid Claim', 'Enter valid amount (> ₹0) and receipt reference.', 'warning');
                  return;
                }
                const claimId = editingClaimId ?? mintId('cexp');
                if (editingClaimId) {
                  updateBundle((prev) => ({
                    ...prev,
                    claims: prev.claims.map((c) =>
                      c.id === editingClaimId
                        ? {
                            ...c,
                            category: expForm.category,
                            billDate: expForm.billDate,
                            amount: Math.round(expForm.amount),
                            receiptRef: expForm.receiptRef.trim().toUpperCase(),
                            notes: expForm.notes.trim(),
                            status: 'Pending',
                          }
                        : c
                    ),
                  }));
                } else {
                  const item: InternalExpenseClaim = {
                    id: claimId,
                    staffId: activeMember.id,
                    staffName: activeMember.fullName,
                    department: activeMember.department || 'Core Team',
                    category: expForm.category,
                    billDate: expForm.billDate,
                    amount: Math.round(expForm.amount),
                    receiptRef: expForm.receiptRef.trim().toUpperCase(),
                    notes: expForm.notes.trim(),
                    status: 'Pending',
                  };
                  updateBundle((prev) => ({ ...prev, claims: [item, ...prev.claims] }));
                }
                if (pendingReceiptFile) {
                  void saveClaimReceipt(claimId, pendingReceiptFile)
                    .then((meta) => setReceiptMetaMap((prev) => ({ ...prev, [claimId]: meta })))
                    .catch((err) => toast('Receipt Upload Skipped', String(err?.message ?? err), 'warning'));
                  setPendingReceiptFile(null);
                }
                toast(
                  editingClaimId ? 'Claim Updated' : 'Claim Submitted',
                  editingClaimId
                    ? 'Updated pending internal expense claim.'
                    : `${inr(expForm.amount)} routed to Super Admin / HR Head.`
                );
                setEditingClaimId(null);
                setExpForm((p) => ({ ...p, amount: 0, receiptRef: '', notes: '' }));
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
                      setExpForm((p) => ({ ...p, amount: 0, receiptRef: '', notes: '' }));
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
                  value={expForm.category}
                  onChange={(e) => setExpForm({ ...expForm, category: e.target.value as InternalExpenseClaim['category'] })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  {(Object.keys(CORE_CAPS) as InternalExpenseClaim['category'][]).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat} (Cap {inr(CORE_CAPS[cat])})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={fieldLabelCls}>Total Bill Amount Paid (₹) *</label>
                  <NumberInput
                    min={1}
                    allowDecimal={false}
                    value={expForm.amount}
                    onValueChange={(v) => setExpForm({ ...expForm, amount: Math.max(0, v || 0) })}
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Bill Date *</label>
                  <DatePicker value={expForm.billDate} onChange={(iso) => setExpForm({ ...expForm, billDate: iso })} dark={dark} />
                </div>
              </div>
              {expForm.amount > activeCap && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-300 font-semibold">
                  ⚠ Over Policy Cap ({inr(activeCap)}) — add justification in notes.
                </div>
              )}
              <div>
                <label className={fieldLabelCls}>Receipt / Invoice Ref *</label>
                <input
                  required
                  placeholder="e.g. UBER-99102"
                  value={expForm.receiptRef}
                  onChange={(e) => setExpForm({ ...expForm, receiptRef: e.target.value })}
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
                  placeholder="e.g. Client visit — Bandra to Thane"
                  value={expForm.notes}
                  onChange={(e) => setExpForm({ ...expForm, notes: e.target.value })}
                  className={`w-full rounded-xl border p-2 ${inp}`}
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2.5 font-bold text-white cursor-pointer"
              >
                {editingClaimId ? `Update Claim (${inr(expForm.amount)})` : `Submit Claim (${inr(expForm.amount)})`}
              </button>
            </form>
            <div className={`lg:col-span-2 rounded-2xl border overflow-hidden ${card}`}>
              <div className="overflow-x-auto">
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
                  {myClaims.length === 0 ? (
                    <tr>
                      <td colSpan={4} className={`px-4 py-10 text-center ${muted}`}>
                        No expense claims submitted yet.
                      </td>
                    </tr>
                  ) : (
                    myClaims.map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-3">
                          <div className="font-bold">{c.category}</div>
                          <div className={`font-mono text-[10px] ${muted}`}>
                            {c.receiptRef || c.id} • {c.department}
                          </div>
                        </td>
                        <td className="px-3 py-3 font-mono">{c.billDate}</td>
                        <td className="px-3 py-3 text-right font-mono font-bold">
                          {inr(c.amount)}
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
                            {c.status === 'Pending' && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingClaimId(c.id);
                                    setExpForm({
                                      category: c.category,
                                      billDate: c.billDate,
                                      amount: c.amount,
                                      receiptRef: c.receiptRef || '',
                                      notes: c.notes || '',
                                    });
                                  }}
                                  className="rounded bg-indigo-500/15 hover:bg-indigo-500/25 px-1.5 py-0.5 text-[9px] font-bold text-indigo-300 cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateBundle((prev) => ({ ...prev, claims: prev.claims.filter((x) => x.id !== c.id) }));
                                    toast('Claim Withdrawn', `Removed ${c.receiptRef || c.category}.`, 'warning');
                                  }}
                                  className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-400 cursor-pointer"
                                >
                                  Withdraw
                                </button>
                              </div>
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
          </div>
        );
      })()}
      {/* ADVANCES & EMIS (UNDER 1. PAY & TAX) */}
      {tab === 'advances' && (
        <div className={`rounded-2xl border p-5 space-y-3 ${card}`}>
          <div className="text-sm font-extrabold text-amber-400 flex items-center gap-2">
            <Wallet className="w-4 h-4" /> My Salary Advances &amp; EMI Schedule ({myAdvances.length})
          </div>
          {myAdvances.length === 0 ? (
            <div className={`text-xs ${muted}`}>No active salary advances or field imprests.</div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {myAdvances.map((adv) => {
                const bal = Math.max(0, adv.principalAmount - adv.recoveredAmount);
                return (
                  <div key={adv.id} className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${bdr}`}>
                    <div className="flex justify-between items-center font-bold">
                      <span>{adv.type} ({adv.issueDate})</span>
                      <StatusPill status={adv.approvalStatus === 'Pending' ? 'Pending' : adv.status} />
                    </div>
                    <div className="flex justify-between font-mono text-[11px]">
                      <span>Principal: {inr(adv.principalAmount)}</span>
                      <span className="text-amber-400">
                        Balance: {inr(bal)} ({inr(adv.monthlyEmi)}/mo)
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {/* GMC INSURANCE E-CARD (UNDER 3. LETTERS & VAULT) */}
      {tab === 'gmc' && (
        <div className="max-w-xl rounded-2xl border border-fuchsia-500/40 bg-gradient-to-br from-fuchsia-600/20 to-indigo-600/20 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-extrabold text-fuchsia-300 flex items-center gap-2">
              <HeartPulse className="w-4 h-4" /> Digital GMC Insurance E-Card
            </div>
            <span className="rounded-full bg-fuchsia-500/20 px-2.5 py-0.5 text-[10px] font-bold text-fuchsia-200">
              100% Employer Funded
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs font-mono">
            <div><span className={`block font-sans text-[10px] ${muted}`}>Member</span><strong>{activeMember.fullName}</strong></div>
            <div><span className={`block font-sans text-[10px] ${muted}`}>Employee ID</span><strong>{activeMember.empCode || activeMember.applicationRef}</strong></div>
            <div><span className={`block font-sans text-[10px] ${muted}`}>Coverage</span><strong className="text-fuchsia-300">{myInsCfg?.gmcEnabled ? `${myInsCfg.gmcSumInsured} ${myInsCfg.gmcCoverageType}` : 'N/A'}</strong></div>
            <div><span className={`block font-sans text-[10px] ${muted}`}>Effective From</span><strong>{activeMember.joiningDate}</strong></div>
          </div>
          {activeMember.familyMembers.length > 0 && (
            <div className="pt-2 border-t border-fuchsia-500/20 text-[11px]">
              <strong className="text-fuchsia-200">Covered Dependents:</strong>{' '}
              {activeMember.familyMembers.map((f) => `${f.name} (${f.relationship})`).join(', ')}
            </div>
          )}
        </div>
      )}
      {/* HR LETTERS & JOINING KIT (UNDER 3. LETTERS & VAULT) */}
      {tab === 'letters' && (
        <div className="space-y-4">
          <div className={`rounded-2xl border p-5 space-y-3 ${card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-indigo-400 flex items-center gap-1.5">
                  <FileText className="w-4 h-4" /> My HR Letters Vault
                </h3>
                <div className={`text-[10px] mt-0.5 ${muted}`}>
                  {isPreJoining
                    ? 'Pre-joining candidates are eligible only for the Conditional Offer Letter. Additional letters unlock after Day-1 Joining.'
                    : 'All HR letters (including Offer, Appointment & Core Team revisions) appear here once issued by HR Head / Super Admin.'}
                </div>
              </div>
              {!isPreJoining && (() => {
                const isOfferAccepted = myLetters.some((l) => l.letterKey === 'offer' && l.status === 'Accepted');
                return isOfferAccepted ? (
                  <button
                    type="button"
                    onClick={() =>
                      openBrandedPrintWindow(
                        buildFullJoiningKitBundleHtml({ associate: activeMember, clients: [internalClient], agency: agencyProfile })
                      )
                    }
                    className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
                  >
                    <Printer className="w-3.5 h-3.5" /> Print My Joining Kit
                  </button>
                ) : (
                  <span className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] font-bold text-amber-300">
                    Joining Kit Locked — Accept Offer Letter First
                  </span>
                );
              })()}
            </div>
            {myLetters.length === 0 ? (
              <div className={`text-xs rounded-xl border border-dashed px-4 py-6 text-center ${bdr} ${muted}`}>
                No HR letters have been issued yet. Once HR Head or Super Admin issues a letter from Core Team → Letter Studio, it will appear here.
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                {myLetters.map((rel) => {
                  const totalForType = countByLetterKey.get(rel.letterKey) ?? 1;
                  const repeatable = isCoreRepeatableLetter(rel.letterKey);
                  const displayTitle =
                    repeatable && totalForType > 1 ? `${rel.title} — #${rel.occurrenceNo}` : rel.title;
                  const needsAction =
                    rel.status === 'Issued' || rel.status === 'Updated - Action Required';
                  return (
                    <div key={rel.id} className={`rounded-xl border p-3.5 space-y-2 ${bdr}`}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold flex flex-wrap items-center gap-1.5">
                            <span>{displayTitle}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                rel.status === 'Accepted'
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : rel.status === 'Updated - Action Required'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : rel.status === 'Discrepancy Flagged' || rel.status === 'Rejected'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-cyan-500/15 text-cyan-300'
                              }`}
                            >
                              {repeatable
                                ? `#${rel.occurrenceNo} of ${totalForType} • v${rel.version} • ${rel.status}`
                                : `${rel.status} v${rel.version}`}
                            </span>
                          </div>
                          <div className={`text-[10px] mt-0.5 ${muted}`}>
                            {rel.customSubtitle || 'Core Team Official Letter'} • Issued {rel.releasedOn} by {rel.releasedBy}
                          </div>
                          {rel.signedAtIso && rel.auditHash && (
                            <div className="font-mono text-[9px] text-emerald-400 mt-0.5">
                              ✓ e-Signed {rel.signedAtIso.slice(0, 16).replace('T', ' ')} UTC • {rel.auditHash}
                            </div>
                          )}
                          {rel.associateNote && (rel.status === 'Rejected' || rel.status === 'Discrepancy Flagged') && (
                            <div className="text-[10px] text-rose-300 mt-0.5">
                              Your note: {rel.associateNote}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => printReleasedLetter(rel)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer shrink-0"
                        >
                          <Printer className="w-3 h-3" /> {rel.status === 'Accepted' ? 'Accepted Copy PDF' : 'Official PDF'}
                        </button>
                      </div>
                      {needsAction && (
                        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-inherit">
                          <button
                            type="button"
                            onClick={() => acceptAndSignLetter(rel)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Accept &amp; e-Sign
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setLetterRespModal({ rel, decision: 'Discrepancy Flagged', note: '' })
                            }
                            className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                          >
                            Flag Discrepancy
                          </button>
                          <button
                            type="button"
                            onClick={() => setLetterRespModal({ rel, decision: 'Rejected', note: '' })}
                            className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[10px] font-bold text-rose-400 cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          {/* Digital 5-Form Joining Kit e-Sign (Unlocks Mandatorily After Offer Letter Acceptance) */}
          {!isPreJoining && (() => {
            const isOfferAccepted = myLetters.some((l) => l.letterKey === 'offer' && l.status === 'Accepted');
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
                  <div className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-4 text-xs text-amber-200">
                    <strong>Mandatory Rule:</strong> Accept &amp; e-Sign your <strong>Offer Letter</strong> above to unlock your 5 statutory Joining Kit forms (EPF Form 2, Form 11, Gratuity Form F, ESIC Form 1 &amp; NDA/BGV).
                  </div>
                ) : (
                  <div className="space-y-2 text-xs">
                    {JOINING_KIT_META.map((doc) => {
                      const sigRec = getKitSignature(activeMember.id, 'joiningKit', doc.key);
                      const lockedSigned =
                        isSignatureLocked(sigRec) ||
                        (Boolean(activeMember.joiningKitCollected[doc.key]) && sigRec?.status !== 'Re-Sign Requested');
                      const reSignRequested = sigRec?.status === 'Re-Sign Requested';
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
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                void openOfficialJoiningKitPdf({
                                  docKey: doc.key,
                                  associate: activeMember,
                                  clients: [internalClient],
                                  agency: agencyProfile,
                                  clickwrap: sigRec,
                                })
                              }
                              className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold cursor-pointer ${
                                lockedSigned ? 'border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10' : bdr
                              }`}
                            >
                              {lockedSigned ? 'Signed Copy PDF' : 'Preview PDF'}
                            </button>
                            {lockedSigned ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold text-emerald-400">
                                <CheckCircle2 className="w-3 h-3" /> Signed
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  const rec = recordKitSignature({
                                    associateId: activeMember.id,
                                    empCodeOrRef: activeMember.empCode || activeMember.applicationRef || 'CORE',
                                    signerName: activeMember.fullName,
                                    docKind: 'joiningKit',
                                    docKey: doc.key,
                                    docTitle: doc.title,
                                  });
                                  updateBundle((prev) => ({
                                    ...prev,
                                    staff: prev.staff.map((s) =>
                                      s.id === activeMember.id
                                        ? {
                                            ...s,
                                            joiningKitCollected: {
                                              ...s.joiningKitCollected,
                                              [doc.key]: true,
                                            },
                                          }
                                        : s
                                    ),
                                  }));
                                  logAudit(`[Core Team ESS] ${activeMember.fullName}`, `e-Signed Joining Kit form ${doc.title} (${rec.auditHash})`);
                                  toast('Form e-Signed', `${doc.title} digitally signed (${rec.auditHash}).`);
                                }}
                                className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                              >
                                {reSignRequested ? `e-Sign v${verNum + 1}` : 'e-Sign Form'}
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
      {/* DOCUMENT VAULT (EXACT ASSOCIATE DOCUMENT VAULT RULES) */}
      {tab === 'vault' && (
        <UnifiedPortalWorkspace
          dark={dark}
          portalType="coreTeam"
          member={activeMember}
          activeSection="vault"
          onSyncDocFlag={(key, checked) =>
            updateBundle((prev) => ({
              ...prev,
              staff: prev.staff.map((s) =>
                s.id === activeMember.id ? { ...s, docs: { ...s.docs, [key]: checked } } : s
              ),
            }))
          }
        />
      )}
      {/* TAX & FORM 16 (EXACT ASSOCIATE ESS PARITY — FY YTD + FORM 16 + PROOF VAULT + REGIME) */}
      {tab === 'tax' && (() => {
        const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
        const myProofs = taxProofs.filter((p) => p.associateId === activeMember.id);
        return (
          <div className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              <div className={`rounded-2xl border p-5 space-y-3 ${card}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-extrabold text-indigo-400">
                    Financial Year YTD ({myYtd?.fyLabel ?? getFinancialYearLabel(activeCycle)})
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openBrandedPrintWindow(
                        buildForm16PartBHtml({
                          associate: activeMember,
                          agency: agencyProfile,
                          fyLabel: myYtd?.fyLabel ?? getFyWithAyLabel(activeCycle),
                          regime: myDecl.regime,
                          ytdGross: myYtd?.ytdGross ?? activeMember.monthlyGross,
                          ytdEpf: myYtd?.ytdEpf ?? 0,
                          ytdPt: myYtd?.ytdPt ?? 0,
                          ytdTdsPaid: myYtd?.ytdTdsPaid ?? 0,
                        })
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                  >
                    <Printer className="w-3 h-3" /> Form 16 (Part B) PDF
                  </button>
                </div>
                <div className={`rounded-xl border p-3.5 space-y-2 text-xs font-mono ${bdr}`}>
                  <div className="flex justify-between"><span className={`font-sans ${muted}`}>YTD Earned Gross</span><strong>{inr(myYtd?.ytdGross ?? activeMember.monthlyGross)}</strong></div>
                  <div className="flex justify-between"><span className={`font-sans ${muted}`}>YTD Employee EPF</span><strong>{inr(myYtd?.ytdEpf ?? 0)}</strong></div>
                  <div className="flex justify-between"><span className={`font-sans ${muted}`}>YTD Professional Tax</span><strong>{inr(myYtd?.ytdPt ?? 0)}</strong></div>
                  <div className="flex justify-between"><span className={`font-sans ${muted}`}>YTD TDS Deducted</span><strong>{inr(myYtd?.ytdTdsPaid ?? 0)}</strong></div>
                  <div className="flex justify-between pt-2 border-t border-inherit font-extrabold text-emerald-400">
                    <span className="font-sans">YTD Net Credited</span><span>{inr(myYtd?.ytdNet ?? 0)}</span>
                  </div>
                </div>
                <p className={`text-[11px] ${muted}`}>
                  Tax Regime: <strong>{myDecl.regime === 'Old' ? 'Old Tax Regime' : 'New Regime (u/s 115BAC)'}</strong>. Upload 80C / 80D / HRA proofs on the right for HR verification.
                </p>
              </div>
              <div className={`lg:col-span-2 rounded-2xl border p-5 space-y-3.5 text-xs ${card}`}>
                <div>
                  <div className="text-sm font-extrabold text-cyan-400">
                    Tax Investment Proof Vault ({myYtd?.fyLabel ?? getFinancialYearLabel(activeCycle)})
                  </div>
                  <div className={`text-[10px] ${muted}`}>
                    Attach ELSS/PPF/LIC (80C), Mediclaim (80D), or Rent Receipts (HRA — Landlord PAN mandatory above ₹1,00,000/yr)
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
                    const proofId = `tp-core-${Date.now()}`;
                    const finishAdd = (meta?: { fileName: string; sizeBytes: number; uploadedAt: string }): void => {
                      updateTaxProofs((prev) => [
                        {
                          id: proofId,
                          associateId: activeMember.id,
                          empCode: activeMember.empCode || activeMember.applicationRef || 'CORE',
                          associateName: activeMember.fullName,
                          fyLabel: myYtd?.fyLabel ?? getFinancialYearLabel(activeCycle),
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
                      toast('Tax Proof Submitted', 'Queued for HR Head / Super Admin verification.');
                    };
                    if (taxProofFile) {
                      void saveTaxProofFile(proofId, activeMember.id, taxProofFile)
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
                {myProofs.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-inherit">
                    {myProofs.map((pf) => (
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
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {pf.fileName && (
                            <button type="button" onClick={() => void openTaxProofPreview(pf.id)} className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr}`}>Open</button>
                          )}
                          {pf.status !== 'Verified' && (
                            <button
                              type="button"
                              onClick={() => {
                                if (pf.fileName) void deleteTaxProofFile(pf.id);
                                updateTaxProofs((prev) => prev.filter((x) => x.id !== pf.id));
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
            </div>
            <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold flex items-center gap-1.5 text-indigo-400">
                  <Calculator className="w-4 h-4" /> Tax Regime Declaration &amp; Annual Estimator ({activeFyLabel})
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    myRegimeLock
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {myRegimeLock ? <Lock className="w-3 h-3" /> : null}
                  {myRegimeLock
                    ? `Locked: ${myRegimeLock.regime === 'Old' ? 'Old Regime' : 'New (115BAC)'} • ${myRegimeLock.declarationRef}`
                    : 'Not Locked Yet — Declare & Lock Below'}
                </span>
              </div>
              {!myRegimeLock ? (
                <div className={`rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2 text-xs`}>
                  <div className="font-bold text-amber-300">
                    Mandatory FY Tax Regime Lock (CBDT Circular 04/2023)
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(['New', 'Old'] as const).map((reg) => (
                      <button
                        key={reg}
                        type="button"
                        onClick={() => {
                          setCoreRegimeDraft(reg);
                          saveTaxDecl({ regime: reg });
                        }}
                        className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${
                          (coreRegimeDraft || myDecl.regime) === reg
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
                      checked={coreRegimeAck}
                      onChange={(e) => setCoreRegimeAck(e.target.checked)}
                    />
                    <span>
                      I confirm my <strong>{myDecl.regime === 'Old' ? 'Old Tax Regime' : 'New Regime (u/s 115BAC)'}</strong> selection for {activeFyLabel} is final and cannot be changed once locked.
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={!coreRegimeAck}
                    onClick={() => {
                      const rec = lockTaxRegime({
                        fyLabel: activeFyLabel,
                        memberId: activeMember.id,
                        empCode: activeMember.empCode || activeMember.applicationRef || 'CORE',
                        memberName: activeMember.fullName,
                        regime: myDecl.regime,
                      });
                      setCoreRegimeAck(false);
                      logAudit(
                        `[Core Team ESS] ${activeMember.fullName}`,
                        `Locked ${activeFyLabel} Tax Regime Declaration: ${myDecl.regime} (${rec.declarationRef})`
                      );
                      toast('Tax Regime Locked', `${myDecl.regime} Regime locked for ${activeFyLabel} (${rec.declarationRef}).`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" /> Lock Tax Regime Declaration
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
                  <strong>Locked on {myRegimeLock.lockedAtIso} UTC</strong> (Ref: <span className="font-mono">{myRegimeLock.declarationRef}</span>) — Your Tax Regime cannot be changed from ESS. Contact HR / Super Admin for exceptional corrections.
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-4 text-xs">
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${muted}`}>
                    Tax Regime {myRegimeLock ? '(Locked)' : ''}
                  </label>
                  <select
                    value={myRegimeLock ? myRegimeLock.regime : myDecl.regime}
                    disabled={Boolean(myRegimeLock)}
                    onChange={(e) => saveTaxDecl({ regime: e.target.value as 'New' | 'Old' })}
                    className={`w-full rounded-xl border px-3 py-2 disabled:opacity-60 disabled:cursor-not-allowed ${inp}`}
                  >
                    <option value="New">New Regime (115BAC)</option>
                    <option value="Old">Old Regime (80C/80D/HRA)</option>
                  </select>
                </div>
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Sec 80C (Max ₹1.5L)</label>
                  <NumberInput value={myDecl.sec80C} onValueChange={(v) => saveTaxDecl({ sec80C: v })} min={0} max={150_000} allowDecimal={false} className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`} />
                </div>
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Sec 80D Medical (₹)</label>
                  <NumberInput value={myDecl.sec80D} onValueChange={(v) => saveTaxDecl({ sec80D: v })} min={0} max={100_000} allowDecimal={false} className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`} />
                </div>
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${muted}`}>HRA Exemption (₹)</label>
                  <NumberInput value={myDecl.hraExemption} onValueChange={(v) => saveTaxDecl({ hraExemption: v })} min={0} allowDecimal={false} className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`} />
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
          </div>
        );
      })()}
      {/* 6. PROFILE & ASSET */}
      {tab === 'profile_assets' && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <UnifiedPortalWorkspace
              dark={dark}
              portalType="coreTeam"
              member={activeMember}
              activeSection="profile_change"
              onGoToVault={() => setTab('vault')}
              onSyncDocFlag={() => undefined}
            />
            <div className={`rounded-2xl border p-4 space-y-2.5 ${card}`}>
              <h3 className="text-xs font-extrabold flex items-center gap-1.5">
                <Laptop className="w-4 h-4 text-cyan-400" /> My Assigned Company Assets ({myAssets.length})
              </h3>
              {myAssets.length === 0 ? (
                <div className={`text-xs py-4 ${muted}`}>No company hardware / ID cards logged against your profile.</div>
              ) : (
                myAssets.map((a) => (
                  <div key={a.id} className={`rounded-xl border p-2.5 flex items-center justify-between text-xs ${bdr}`}>
                    <div>
                      <strong>{a.assetType}</strong> • <span className="font-mono">{a.serialNumber}</span>
                      <div className={`text-[10px] ${muted}`}>Issued {a.issuedOn}{a.returnedOn ? ` • Returned ${a.returnedOn}` : ''}</div>
                    </div>
                    <StatusPill status={a.status === 'Returned' ? 'Active' : 'Pending'} />
                  </div>
                ))
              )}
            </div>
          </div>
          <DpdpConsentPanel
            dark={dark}
            entityType="coreTeam"
            member={activeMember}
            onActionLog={(msg) => logAudit(`[Core ESS] ${activeMember.fullName}`, msg)}
            onCoreConsentGranted={(ver) => {
              acceptDpdp(ver);
            }}
          />
        </div>
      )}
      {/* 4. HELPDESK (EXACT ASSOCIATE ESS PARITY — SEARCHABLE FAQ + SHARED TICKETS) */}
      {tab === 'helpdesk' && (() => {
        const FAQS = [
          {
            q: 'Why was my EPF deducted at ₹3,000 or 12% of Basic?',
            a: 'Under the 2026 EPF wage ceiling (₹25,000/month), statutory Employee EPF is 12% capped at ₹3,000/month unless you opted for PF on Actuals or Voluntary PF (VPF).',
          },
          {
            q: 'Where can I download my Form 16 (Part B) & Payslips?',
            a: `Open "1. Pay & Tax" to download monthly PDF payslips and your official ${getFinancialYearLabel(activeCycle)} Form 16 (Part B) annexure anytime.`,
          },
          {
            q: 'When will my Full & Final (F&F) settlement be credited?',
            a: 'Track 1 (earned wages for exit-month worked days) is due within 2 working days of your Last Working Day. Track 2 (EL encashment, bonus, gratuity & reimbursements) settles once 5-Dept NOC is cleared.',
          },
          {
            q: 'Why is ESIC still deducted after my salary crossed ₹21,000?',
            a: 'Under ESIC rules, once covered in a 6-month contribution period (Apr–Sep or Oct–Mar), ESIC continues until the end of that period before cleanly exiting.',
          },
          {
            q: 'How do I fix a bounced salary NEFT or update my Bank/IFSC?',
            a: 'Go to "6. Profile & Asset", submit a Bank Account & IFSC Change Request, and click "Upload Bank Proof in Document Vault" to attach your Cancelled Cheque.',
          },
        ];
        const qLower = faqQuery.trim().toLowerCase();
        const hits = qLower ? FAQS.filter((x) => `${x.q} ${x.a}`.toLowerCase().includes(qLower)) : FAQS;
        return (
          <div className="space-y-4 max-w-3xl">
            <div className={`rounded-2xl border p-4 space-y-2.5 text-xs ${card}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-extrabold text-cyan-400">
                  Instant Self-Service FAQ (Check Before Raising a Ticket)
                </span>
                <input
                  value={faqQuery}
                  onChange={(e) => setFaqQuery(e.target.value)}
                  placeholder="Search PF, Form 16, F&F, ESIC..."
                  className={`w-48 rounded-lg border px-2.5 py-1 text-[11px] outline-none ${inp}`}
                />
              </div>
              <div className="space-y-1.5">
                {hits.map((item, idx) => (
                  <div key={idx} className={`rounded-xl border px-3 py-2 ${bdr}`}>
                    <button
                      type="button"
                      onClick={() => setOpenFaqIdx(openFaqIdx === idx ? null : idx)}
                      className="w-full text-left font-bold text-[11px] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span>{item.q}</span>
                      <span className={muted}>{openFaqIdx === idx ? '−' : '+'}</span>
                    </button>
                    {openFaqIdx === idx && (
                      <p className={`text-[11px] mt-1.5 leading-relaxed ${muted}`}>{item.a}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
            <UnifiedPortalWorkspace
              dark={dark}
              portalType="coreTeam"
              member={activeMember}
              activeSection="tickets"
              onSyncDocFlag={() => undefined}
            />
          </div>
        );
      })()}
      {/* 6. SEPARATION & EXIT */}
      {tab === 'exit' && (
        <div className="max-w-2xl">
          <div className={`rounded-2xl border p-4 space-y-3 ${card}`}>
            <h3 className="text-xs font-extrabold flex items-center gap-1.5">
              <LogOut className="w-4 h-4 text-rose-400" /> Resignation & F&F Status
            </h3>
            {myResign ? (
              <div className={`rounded-xl border p-3 text-xs space-y-1 ${bdr}`}>
                <div className="flex items-center justify-between">
                  <strong>Resignation Submitted ({myResign.resignDate})</strong>
                  <StatusPill status={myResign.status} />
                </div>
                <div className={muted}>Requested LWD: {myResign.requestedLwd} • {myResign.reason}</div>
                {myResign.approvedBy && <div className={muted}>Reviewed by: {myResign.approvedBy}</div>}
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Proposed Last Working Day (LWD)</label>
                  <DatePicker value={resignLwd} onChange={setResignLwd} dark={dark} />
                </div>
                <input value={resignReason} onChange={(e) => setResignReason(e.target.value)} placeholder="Reason for resignation..." className={`w-full rounded-xl border px-3 py-2 ${inp}`} />
                <button type="button" onClick={submitResignation} className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-bold text-white cursor-pointer">
                  Submit Resignation to HR Head
                </button>
              </div>
            )}
            {myFnf && (
              <div className={`rounded-xl border p-3 text-xs flex items-center justify-between gap-2 ${bdr}`}>
                <div>
                  <div className="font-bold">F&F Settlement ({myFnf.status})</div>
                  <div className={`text-[10px] ${muted}`}>LWD: {myFnf.lastWorkingDay} • 2-Day Wage Due: {myFnf.earnedWagesDueDate}</div>
                </div>
                <button
                  type="button"
                  onClick={() => openBrandedPrintWindow(buildBrandedFnfHtml({ record: myFnf, associates: staff, agency: agencyProfile }))}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 px-2.5 py-1 text-[11px] font-bold text-indigo-400 cursor-pointer"
                >
                  <Printer className="w-3 h-3" /> Print F&F
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Letter Discrepancy / Reject Modal */}
      {letterRespModal && (
        <Modal
          title={`${letterRespModal.decision} — ${letterRespModal.rel.title}`}
          subtitle="Routes directly to HR Head & Super Admin in Core Team Letter Studio"
          onClose={() => setLetterRespModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form onSubmit={submitLetterResponse} className="space-y-3 text-xs">
            <div>
              <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Describe Correction / Reason *</label>
              <textarea
                required
                rows={3}
                value={letterRespModal.note}
                onChange={(e) => setLetterRespModal({ ...letterRespModal, note: e.target.value })}
                placeholder="e.g. Role / DOJ / Gross compensation figure mismatch — please revise and re-issue"
                className={`w-full rounded-xl border p-2.5 outline-none ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setLetterRespModal(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>
                Cancel
              </button>
              <button type="submit" className="rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2 font-bold text-white cursor-pointer">
                Submit {letterRespModal.decision}
              </button>
            </div>
          </form>
        </Modal>
      )}
      </DpdpFirstLoginGate>
      </PortalShell>
      {idCardOpen && (
        <DigitalIdCardModal
          associate={{
            ...activeMember,
            location: activeMember.location?.startsWith('Apxio PeopleTech Private Limited')
              ? activeMember.location
              : `Apxio PeopleTech Private Limited - ${activeMember.location || activeMember.state || 'HQ'}`,
          }}
          agencyProfile={agencyProfile}
          dark={dark}
          onClose={() => setIdCardOpen(false)}
        />
      )}
    </>
  );
};