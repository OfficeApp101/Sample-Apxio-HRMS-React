import React, { useMemo, useState } from 'react';
import {
  Layers,
  AlertTriangle,
  ArrowRightLeft,
  BadgeCheck,
  Ban,
  Building2,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck,
  FileText,
  HeartPulse,
  IndianRupee,
  Lock,
  Phone,
  Printer,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  UserX,
  Wand2,
} from 'lucide-react';
import type {
  Associate,
  AtsSalaryMode,
  EngagementType,
  FamilyMember,
  Gender,
  IndianState,
  AnyLetterKey,
  JoiningKitDocKey,
  LetterTemplateKey,
  SkillLevel,
  StaffingCategory,
  TransferSource,
} from '../../types/hrms.types';
import {
  CYCLE_META,
  DEFAULT_MIN_WAGES_TABLE,
  MANDATORY_HRA_RULES,
  SKILL_LEVELS,
  STATUTORY_2026,
  getActiveEsicLockExpiryIso,
  getEpfoCeiling,
  getMandatoryHra,
  getTodayIso,
} from '../../config/statutory.config';
import { DEFAULT_LETTER_TEMPLATES, JOINING_KIT_META, LETTER_META } from '../../config/documents.config';
import { canDeleteRecord } from '../../config/rbac.config';
import { SEED_ASSOCIATES } from '../../data/seed.data';
import {
  addMonths,
  compareApplicationRefAsc,
  defaultStructure,
  downloadFile,
  getInsuranceSummary,
  inr,
  normalizeMobile,
  sumStructure,
} from '../../engine/formatters';
import { calcSuggestedBillRate, computePayroll } from '../../engine/payroll.engine';
import { calculateCodeWages } from '../../engine/codeWages';
import { mintId } from '../../engine/idGenerator';
import { buildSalaryComponentsForCodeWages, isAssociateEsicApplicable } from '../../engine/leavePolicyLink.engine';
import { buildCtcCompliantStructure, solveUnifiedSalaryBuilder } from '../../engine/salaryCalculator.engine';
import { buildJoiningKitDocument, renderAutoFilledLetter } from '../../engine/documents.engine';
import { buildBrandedLetterHtml, openBrandedPrintWindow } from '../../engine/brandedPrint.engine';
import { buildFullJoiningKitBundleHtml } from '../../engine/joiningKitPrint.engine';
import { openOfficialJoiningKitPdf } from '../../engine/officialPdfForms.engine';
import { findClickwrapSignature, useClickwrapSignatures } from '../../services/clickwrap.store';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { useCommercialExtras } from '../../services/finance.store';
import { getInvoiceFinancials } from '../../engine/billing.engine';
import {
  getLetterClickwrapKey,
  isCustomLetterKey,
  isLetterVisibleByDefault,
  isRepeatableLetter,
  useLetterWorkflow,
} from '../../services/letterWorkflow.store';
import {
  LETTER_MERGE_TOKENS,
  extractLetterTemplateFromFile,
  useCustomLetterTemplates,
  type CustomLetterTemplate,
} from '../../services/customLetters.store';
import {
  composeFullName,
  requiresSuperAdminNameApproval,
  splitFullName,
  useNameApprovals,
  type NameParts,
  useSalaryRevisionApprovals,
} from '../../services/approvals.store';
import {
  digitsOnly,
  maskBankAccount,
  validateBankAccount,
  validateIfsc,
  validatePan,
  validateUan,
} from '../../engine/validators.engine';
import { readMasterRules } from '../../services/masterRules.store';
import { consumeDeepLinkSubTab } from '../../utils/deepLinkNav';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { useMasterRules } from '../../services/masterRules.store';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { Modal } from '../../components/ui/Modal';
import { SearchableSelect } from '../../components/ui/SearchableSelect';
import { StatusPill } from '../../components/ui/StatusPill';
import { DatePicker } from '../../components/ui/DatePicker';
import { BulkSalaryRevisionModal, type BulkRevisionMode } from '../../components/shared/BulkSalaryRevisionModal';
import { DocumentVaultPanel } from '../../components/shared/DocumentVaultPanel';
import { DigitalIdCardModal } from '../../components/ui/DigitalIdCardModal';
import { MaternityTrackerModal } from './MaternityTrackerModal';
import { AssetRegisterModal } from './AssetRegisterModal';
import { OpsGovernanceModal } from './OpsGovernanceModal';
import { VendorTakeoverModal } from './VendorTakeoverModal';
import { AssociateRedeployModal } from './AssociateRedeployModal';
import { AssociateDnrFlagModal, AssociateDnrWatchlistModal } from './AssociateDnrModals';
import { SmartBulkUploadModal } from '../../components/ui/SmartBulkUploadModal';
import { downloadExcelWorkbook } from '../../engine/excelWorkbook.engine';
import {
  ASSOCIATE_BULK_SCHEMA,
  parseBoolCell,
  parseDateCell,
  parseNumCell,
} from '../../engine/flexibleCsv.engine';
import { resolveCsvClientMatch } from '../../engine/csvClientMatcher';
import { PiiValue } from '../../components/ui/PiiMask';
import { NumberInput } from '../../components/ui/NumberInput';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
type WorkspaceTab = 'confirmed' | 'prejoining' | 'salaries' | 'extensions' | 'letters';
const STUDIO_CLAUSE_CHIPS = [
  {
    id: 'joining_bonus',
    label: 'Joining Bonus',
    clause:
      '• Joining Bonus: A one-time Joining Bonus shall be payable with your 1st full payroll cycle, subject to 6 months of continuous deployment.',
  },
  {
    id: 'relocation',
    label: 'Relocation Assist',
    clause:
      '• Relocation Assistance: Actuals-based relocation reimbursement (up to policy cap) shall be settled on submission of valid GST travel/stay receipts.',
  },
  {
    id: 'notice_30',
    label: '30-Day Notice',
    clause:
      '• Notice Period: Either party may terminate this engagement by providing 30 calendar days written notice or basic salary in lieu thereof.',
  },
  {
    id: 'client_nda',
    label: 'Client NDA & Asset',
    clause:
      '• Confidentiality & Client Assets: You shall strictly adhere to the Principal Employer NDA, IT security policies, and return all issued assets prior to F&F clearance.',
  },
  {
    id: 'bgv_hold',
    label: 'BGV Conditional',
    clause:
      '• Background Verification: Continuation of employment remains contingent upon satisfactory closure of education, identity, and prior employment BGV checks.',
  },
] as const;
const STUDIO_ADDENDUM_MARKER = '\n\n--- SPECIAL TERMS & ADDENDUM ---\n';
type ReadinessFilter = 'ALL' | 'MISSING_KYC' | 'EXPIRING_30D' | 'DNR';
type AssociateForm = Associate & { dob?: string };
const CONFIRMED_STATUSES: Associate['status'][] = [
  'Active',
  'Onboarding',
  'Bench',
  'Maternity Leave',
  'Notice Period',
  'Absconding',
  'Exited',
];
const formatTenureBadge = (dojIso?: string): string => {
  if (!dojIso) return '—';
  const start = new Date(`${dojIso}T00:00:00`).getTime();
  if (Number.isNaN(start)) return '—';
  const diffDays = Math.floor((Date.now() - start) / 86_400_000);
  if (diffDays < 0) return `In ${Math.abs(diffDays)}d`;
  if (diffDays < 30) return `${diffDays}d tenure`;
  const months = Math.floor(diffDays / 30.44);
  if (months < 12) return `${months}m tenure`;
  const yrs = Math.floor(months / 12);
  const remM = months % 12;
  return remM > 0 ? `${yrs}y ${remM}m` : `${yrs}y`;
};
const daysUntilIso = (isoDate?: string): number | null => {
  if (!isoDate) return null;
  const target = new Date(`${isoDate}T00:00:00`).getTime();
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - Date.now()) / 86_400_000);
};
const hasIncompleteKyc = (a: Associate): boolean => {
  const fullAcc = digitsOnly(a.bankAccountNumber ?? '');
  return (
    !validatePan(a.panNumber).valid ||
    !validateUan(a.uanNumber).valid ||
    fullAcc.length < 9 ||
    !validateIfsc(a.ifscCode).valid
  );
};
export const Associate360View: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    isCycleLocked,
    clients,
    associates,
    setAssociates,
    extensions,
    salaryRevisions,
    applyBulkSalaryRevision,
    deleteAssociates,
    redeployments,
    redeployAssociate,
    dnrList,
    flagAssociateDnr,
    removeDnr,
    checkDnrMatch,
    fnfs,
    fnfLwdMap,
    payrollMap,
    leavesMap,
    letterTemplates,
    setLetterTemplates,
    minWagesConfig,
    getClientBillingOffice,
    invoices,
    notes,
    payrollRows,
    activeUser,
    logAudit,
    flags,
    raiseFlag,
    updateFlagStatus,
    idSequences,
    mintApplicationRef,
    mintAssociateId,
    confirmDay1Joining,
    markPreJoinerNoShow,
    applyExtensions,
    toast,
  } = useWorkspace();
  const { rateCards, creditLimits } = useCommercialExtras();
  const { rules: masterRules } = useMasterRules();
  const masterAssocRoles = useMemo(() => {
    const v = masterRules.customVariables.find(
      (x) => x.key.toUpperCase() === 'ASSOC_DESIGNATIONS' && typeof x.value === 'string' && x.value.trim()
    );
    return v ? String(v.value).split(',').map((s) => s.trim()).filter(Boolean) : [];
  }, [masterRules.customVariables]);
  const masterAssocDepts = useMemo(() => {
    const v = masterRules.customVariables.find(
      (x) => x.key.toUpperCase() === 'ASSOC_DEPARTMENTS' && typeof x.value === 'string' && x.value.trim()
    );
    return v ? String(v.value).split(',').map((s) => s.trim()).filter(Boolean) : [];
  }, [masterRules.customVariables]);
  const { enqueueSalaryRevisions } = useSalaryRevisionApprovals();
  const { requestReSign: requestClickwrapReSign, getSignature: getClickwrapSig } = useClickwrapSignatures();
  const {
    records: letterWorkflowRecords,
    getRecord: getLetterWf,
    getRecordsForLetter,
    issueOrReissueLetter,
    submitDraftOfferForClientReview,
    resolveOfferRevision,
  } = useLetterWorkflow();
  const {
    templates: customLetterTemplates,
    upsertTemplate: upsertCustomLetterTpl,
    deleteTemplate: deleteCustomLetterTpl,
  } = useCustomLetterTemplates();
  const [customLetterModal, setCustomLetterModal] = useState<{
    open: boolean;
    targetAscId: string;
    editId?: string;
    title: string;
    subtitle: string;
    bodyTemplate: string;
    requiresConsent: boolean;
  } | null>(null);
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const getClientPoOptions = (clientIds: string[]) => {
    const idSet = new Set(clientIds);
    const seen = new Set<string>();
    const opts: { poNumber: string; label: string }[] = [];
    clients
      .filter((c) => idSet.has(c.id))
      .forEach((c) => {
        c.workLocations.forEach((loc) => {
          loc.pos.forEach((po) => {
            const cleanNo = (po.poNumber ?? '').replace(/\uFFFD/g, '').trim();
            if (!cleanNo) return;
            const key = `${c.id}::${cleanNo.toLowerCase()}`;
            if (seen.has(key)) return;
            seen.add(key);
            opts.push({
              poNumber: cleanNo,
              label: `${po.poType}: ${cleanNo} — ${c.name} (${loc.label}, Exp ${po.poExpiryDate})`,
            });
          });
        });
      });
    return opts;
  };
  const isClientCreditHold = (clientId?: string): { hold: boolean; reason: string } => {
    const cli = clients.find((c) => c.id === clientId);
    if (!cli) return { hold: false, reason: '' };
    const pan = (cli.panNumber || cli.id).trim().toUpperCase();
    const cfg = creditLimits[pan];
    if (!cfg) return { hold: false, reason: '' };
    const ar = invoices
      .filter((inv) => inv.clientId === cli.id)
      .reduce((s, inv) => {
        const fin = getInvoiceFinancials(inv, notes);
        return fin.workflowStage === 'Final IRN' ? s + fin.outstanding : s;
      }, 0);
    const ascClientMap = new Map(associates.map((a) => [a.id, a.clientId]));
    const cycleBill = payrollRows.reduce(
      (s, r) => (ascClientMap.get(r.associateId) === cli.id ? s + r.billAmount : s),
      0
    );
    const exposure = ar + cycleBill;
    const utilPct = cfg.creditLimitInr > 0 ? Math.round((exposure / cfg.creditLimitInr) * 100) : 0;
    if (cfg.manualCreditHold) {
      return { hold: true, reason: `Manual Credit Hold active on PAN ${pan}` };
    }
    if (utilPct >= 100) {
      return { hold: true, reason: `Credit Limit exhausted (${utilPct}% — ${inr(exposure)} / ${inr(cfg.creditLimitInr)})` };
    }
    return { hold: false, reason: '' };
  };
  // 5-Tab Workspace Navigation & Filters
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>(() => {
    const dl = consumeDeepLinkSubTab('associates');
    if (dl === 'prejoining' || dl === 'salaries' || dl === 'extensions' || dl === 'letters' || dl === 'confirmed') {
      return dl;
    }
    return 'confirmed';
  });
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 180);
  const [clientFilter, setClientFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | EngagementType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | Associate['status']>('ALL');
  const [readinessFilter, setReadinessFilter] = useState<ReadinessFilter>('ALL');
  const [expiryWindow, setExpiryWindow] = useState<'ALL' | '30' | '60' | '90'>('ALL');
  // Pagination (2,500+ Scale)
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  // Bulk Selections (Roster Bulk Delete, Extensions & Salary Revisions)
  const [selAscIds, setSelAscIds] = useState<string[]>([]);
  const [bulkDelOpen, setBulkDelOpen] = useState(false);
  const [selExtIds, setSelExtIds] = useState<string[]>([]);
  const [selRevIds, setSelRevIds] = useState<string[]>([]);
  // Tab 5: Standalone HR Letter & Kit Studio Selected Associate
  const [studioAscId, setStudioAscId] = useState<string>(associates[0]?.id ?? '');
  const [studioSubTab, setStudioSubTab] = useState<'studio' | 'vault'>('studio');
  // Modals
  const [confirmModal, setConfirmModal] = useState<{ asc: Associate; actualDoj: string } | null>(null);
  const [onboardAsPreJoining, setOnboardAsPreJoining] = useState(true);
  const [ascModal, setAscModal] = useState<{
    open: boolean;
    editId: string | null;
    tab: 'personal' | 'insurance' | 'family' | 'salary' | 'extension';
  }>({ open: false, editId: null, tab: 'personal' });
  const [ascForm, setAscForm] = useState<AssociateForm>(SEED_ASSOCIATES[0]);
  const [salaryBuilderMode, setSalaryBuilderMode] = useState<AtsSalaryMode>('ctc');
  const [ctcBuilderTarget, setCtcBuilderTarget] = useState<number>(45_000);
  const [ctcBuilderPct, setCtcBuilderPct] = useState<number>(51);
  const [docStudio, setDocStudio] = useState<{
    open: boolean;
    associateId: string;
    isLetter: boolean;
    docKey: AnyLetterKey | JoiningKitDocKey;
    mode: 'preview' | 'template';
    draftText: string;
    templateDraft: string;
    customTitle?: string;
    customSubtitle?: string;
    requiresConsent?: boolean;
    showRawEditor?: boolean;
    syncProfile?: boolean;
    quickRole?: string;
    quickLocation?: string;
    quickDoj?: string;
    quickGross?: number;
    selectedClauses?: string[];
    customClauseNote?: string;
    customEffectiveDate?: string;
    customPrevGross?: string;
    customRevisedGross?: string;
    customRemark?: string;
    customIncidentDate?: string;
    customClauseViolated?: string;
    customFacts?: string;
    customFirstScnDate?: string;
  } | null>(null);
  // Bulk Revision Modal
  const [bulkRevOpen, setBulkRevOpen] = useState(false);
  const [hrRevTicketModal, setHrRevTicketModal] = useState<{
    asc: Associate;
    proposedGross: number;
    proposedBillRate: number;
    reason: string;
  } | null>(null);
  const [revMode, setRevMode] = useState<BulkRevisionMode>('percent');
  const [reSignModal, setReSignModal] = useState<{
    associateId: string;
    empCodeOrRef: string;
    associateName: string;
    docKey: JoiningKitDocKey;
    docTitle: string;
    reason: string;
  } | null>(null);
  const [revReason, setRevReason] = useState<string>('Annual Appraisal / Increment');
  // Client-to-Client Redeployment Modal (Zero F&F)
  const [redeployAsc, setRedeployAsc] = useState<Associate | null>(null);
  // DNR Blacklist Modals
  const [dnrFlagModal, setDnrFlagModal] = useState<{ asc: Associate; reason: string } | null>(null);
  const [dnrWatchlistOpen, setDnrWatchlistOpen] = useState(false);
  const [idCardAsc, setIdCardAsc] = useState<Associate | null>(null);
  const [maternityOpen, setMaternityOpen] = useState(false);
  const [assetsOpen, setAssetsOpen] = useState(false);
  const [governanceOpen, setGovernanceOpen] = useState(false);
  const [takeoverOpen, setTakeoverOpen] = useState(false);
  const {
    getPartsForAssociate,
    getRecord: getNameApprovalRec,
    isOnboardingBlockedByName,
    saveNameParts,
    markNameExceptionRequested,
    approveNameException,
  } = useNameApprovals();
  const [nameParts, setNameParts] = useState<NameParts>({ firstName: '', middleName: '', lastName: '' });
  // Bulk CSV & Bulk Extension Modals
  const [bulkAscOpen, setBulkAscOpen] = useState(false);
  const [bulkDefaultClientId, setBulkDefaultClientId] = useState<string>('');
  const [bulkExtOpen, setBulkExtOpen] = useState(false);
  const [extPreset, setExtPreset] = useState<'3m' | '6m' | '12m' | 'custom'>('6m');
  const [extDate, setExtDate] = useState(addMonths(getTodayIso(), 12));
  const [extPo, setExtPo] = useState('');
  // Derived Pools
  const preJoiners = useMemo(
    () =>
      associates
        .filter((a) => a.status === 'Pre-Joining')
        .sort((a, b) => compareApplicationRefAsc(a.applicationRef, b.applicationRef)),
    [associates]
  );
  const confirmedList = useMemo(
    () => associates.filter((a) => a.status !== 'Pre-Joining'),
    [associates]
  );
  const expiring30Count = useMemo(
    () =>
      confirmedList.filter((a) => {
        if (a.status === 'Exited') return false;
        const d = daysUntilIso(a.contractEndDate);
        return d !== null && d <= 30;
      }).length,
    [confirmedList]
  );
  const activePool = workspaceTab === 'prejoining' ? preJoiners : confirmedList;
  const filteredAssociates = useMemo(() => {
    return activePool.filter((a) => {
      if (clientFilter !== 'ALL' && a.clientId !== clientFilter) return false;
      if (typeFilter !== 'ALL' && a.engagementType !== typeFilter) return false;
      if (workspaceTab !== 'prejoining' && statusFilter !== 'ALL' && a.status !== statusFilter) {
        return false;
      }
      if (workspaceTab === 'confirmed') {
        if (readinessFilter === 'MISSING_KYC' && !hasIncompleteKyc(a)) return false;
        if (readinessFilter === 'DNR' && !a.isDnr) return false;
        if (readinessFilter === 'EXPIRING_30D') {
          const d = daysUntilIso(a.contractEndDate);
          if (d === null || d > 30 || a.status === 'Exited') return false;
        }
      }
      if (workspaceTab === 'extensions' && expiryWindow !== 'ALL') {
        const limit = Number(expiryWindow);
        const d = daysUntilIso(a.contractEndDate);
        if (d === null || d > limit || a.status === 'Exited') return false;
      }
      if (!debouncedSearch.trim()) return true;
      const q = debouncedSearch.toLowerCase();
      const qDigits = normalizeMobile(debouncedSearch);
      return (
        `${a.fullName} ${a.empCode} ${a.applicationRef ?? ''} ${a.mobileNumber ?? ''} ${a.panNumber} ${a.uanNumber} ${a.recruiterName ?? ''} ${a.role} ${a.clientName} ${a.joiningDate} ${a.poNumber}`
          .toLowerCase()
          .includes(q) ||
        (qDigits.length >= 4 && normalizeMobile(a.mobileNumber ?? '').includes(qDigits))
      );
    });
  }, [
    activePool,
    clientFilter,
    typeFilter,
    statusFilter,
    readinessFilter,
    expiryWindow,
    workspaceTab,
    debouncedSearch,
  ]);
  const totalPages = Math.max(1, Math.ceil(filteredAssociates.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedAssociates = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredAssociates.slice(start, start + pageSize);
  }, [filteredAssociates, safePage, pageSize]);
  const openCustomLetterStudio = (asc: Associate, tpl: CustomLetterTemplate): void => {
    const lKey: AnyLetterKey = `custom:${tpl.id}`;
    const effAgency = getClientBillingOffice(asc.clientId);
    const rendered = renderAutoFilledLetter(
      tpl.bodyTemplate,
      asc,
      clients,
      fnfs,
      activeCycle,
      minWagesConfig.table,
      effAgency,
      {
        EFFECTIVE_DATE: getTodayIso(),
        PREVIOUS_GROSS: inr(sumStructure(asc.salaryStructure) || asc.monthlyGross),
        REVISED_GROSS: inr(sumStructure(asc.salaryStructure) || asc.monthlyGross),
      }
    );
    setDocStudio({
      open: true,
      associateId: asc.id,
      isLetter: true,
      docKey: lKey,
      mode: 'preview',
      customTitle: tpl.title,
      customSubtitle: tpl.subtitle,
      requiresConsent: tpl.requiresConsent,
      draftText: rendered,
      templateDraft: tpl.bodyTemplate,
      showRawEditor: true,
      syncProfile: false,
      quickRole: asc.role,
      quickLocation: asc.location,
      quickDoj: asc.joiningDate,
      quickGross: asc.monthlyGross,
      selectedClauses: [],
      customClauseNote: '',
      customEffectiveDate: getTodayIso(),
      customPrevGross: inr(sumStructure(asc.salaryStructure) || asc.monthlyGross),
      customRevisedGross: inr(sumStructure(asc.salaryStructure) || asc.monthlyGross),
      customRemark: '',
    });
  };
  const openDocumentStudio = (
    asc: Associate,
    isLetter: boolean,
    docKey: AnyLetterKey | JoiningKitDocKey
  ): void => {
    if (isLetter) {
      if (isCustomLetterKey(docKey)) {
        const cid = docKey.slice('custom:'.length);
        const foundTpl = customLetterTemplates.find((t) => t.id === cid);
        if (foundTpl) {
          openCustomLetterStudio(asc, foundTpl);
          return;
        }
      }
      const lKey = docKey as LetterTemplateKey;
      const tpl = letterTemplates[lKey] ?? DEFAULT_LETTER_TEMPLATES[lKey] ?? '';
      setDocStudio({
        open: true,
        associateId: asc.id,
        isLetter: true,
        docKey: lKey,
        mode: 'preview',
        draftText:
          getLetterWf(asc.id, lKey)?.issuedText ||
          renderAutoFilledLetter(tpl, asc, clients, fnfs, activeCycle, minWagesConfig.table, getClientBillingOffice(asc.clientId)),
        templateDraft: tpl,
        showRawEditor: false,
        syncProfile: true,
        quickRole: asc.role,
        quickLocation: asc.location,
        quickDoj: asc.joiningDate,
        quickGross: asc.monthlyGross,
        selectedClauses: [],
        customClauseNote: '',
        customEffectiveDate: getTodayIso(),
        customPrevGross: inr(sumStructure(asc.salaryStructure) || asc.monthlyGross),
        customRevisedGross: inr(sumStructure(asc.salaryStructure) || asc.monthlyGross),
        customRemark: '',
        customIncidentDate: getTodayIso(),
        customClauseViolated: 'Clause 4.2 Voluntary Abandonment / Clause 8 Code of Conduct',
        customFacts: '',
        customFirstScnDate: '',
      });
    } else {
      const kKey = docKey as JoiningKitDocKey;
      setDocStudio({
        open: true,
        associateId: asc.id,
        isLetter: false,
        docKey: kKey,
        mode: 'preview',
        draftText: buildJoiningKitDocument(kKey, asc, clients, getClientBillingOffice(asc.clientId)),
        templateDraft: '',
      });
    }
  };
  const openRedeployModal = (asc: Associate): void => {
    if (clients.length === 0) {
      toast('No Destination Clients', 'Onboard a destination client in Client 360° first.', 'warning');
      return;
    }
    setRedeployAsc(asc);
  };
  const openAssociateModal = (asc?: Associate, defaultTab: typeof ascModal.tab = 'personal'): void => {
    if (asc) {
      setOnboardAsPreJoining(asc.status === 'Pre-Joining');
      const cycleDays = CYCLE_META[activeCycle].daysInMonth;
      const livePr = computePayroll(
        { ...asc, payableDays: cycleDays, billableDays: cycleDays, totalDays: cycleDays, overtimeHours: 0, arrearsAmount: 0 },
        activeCycle,
        undefined,
        minWagesConfig.table
      );
      const rulesStat = readMasterRules().statutory;
      const floorPct = Math.max(50, rulesStat.basicPctOfCtcFloor || 51);
      const FALLBACK_EMPLOYER_ONCOST_MULT = 1 + (12 + 3.25) / 100;
      setCtcBuilderTarget(livePr.totalEmployerCTC || Math.round(asc.monthlyGross * FALLBACK_EMPLOYER_ONCOST_MULT));
      setCtcBuilderPct(
        livePr.totalEmployerCTC > 0
          ? Math.max(floorPct, Math.min(100, Math.round((asc.salaryStructure.basic / livePr.totalEmployerCTC) * 100)))
          : floorPct
      );
      setAscForm({
        ...asc,
        bankAccountNumber: asc.bankAccountNumber ?? '',
        isFixedTerm: asc.isFixedTerm !== false,
        isPwd: Boolean(asc.isPwd),
        includeMonthlyBonus: Boolean(asc.includeMonthlyBonus),
        includeContractualExGratia: Boolean(asc.includeContractualExGratia),
        includeMonthlyGratuity: Boolean(asc.includeMonthlyGratuity),
        salaryStructure: {
          ...asc.salaryStructure,
          customComponents: asc.salaryStructure.customComponents.map((c) => ({ ...c })),
        },
        familyMembers: asc.familyMembers.map((f) => ({ ...f })),
        docs: { ...asc.docs },
        joiningKitCollected: { ...asc.joiningKitCollected },
      });
      setExtDate(addMonths(asc.contractEndDate, 6));
      const cliPos = getClientPoOptions([asc.clientId]);
      const cleanAscPo = (asc.poNumber ?? '').replace(/\uFFFD/g, '').trim();
      const matchedPo = cliPos.find((o) => o.poNumber.toLowerCase() === cleanAscPo.toLowerCase());
      setExtPo(matchedPo?.poNumber ?? cliPos[0]?.poNumber ?? '');
      setNameParts(getPartsForAssociate(asc.id, asc.fullName));
      setAscModal({ open: true, editId: asc.id, tab: defaultTab });
    } else {
      if (clients.length === 0) {
        toast(
          'Onboard a Client First',
          'Please onboard at least one Client in Client 360° before onboarding an Associate.',
          'warning'
        );
        return;
      }
      const cli = clients[0];
      const loc = cli.workLocations[0];
      const siteState = loc?.state ?? cli.state;
      const ins = getInsuranceSummary(cli.insurance);
      const todayIso = getTodayIso();
      setOnboardAsPreJoining(true);
      const built = buildCtcCompliantStructure({
        targetMonthlyCtc: 45_000,
        basicPctOfCtc: 51,
        client: cli,
        state: siteState,
        skillLevel: 'Skilled',
        engagementType: 'Sourcing',
        gender: 'Male',
        pfOnActuals: false,
        epsEligible: true,
        lwfApplicable: true,
        includeMonthlyBonus: false,
        includeMonthlyGratuity: false,
        isPwd: false,
        cycle: activeCycle,
        minWagesTable: minWagesConfig.table,
      });
      setCtcBuilderTarget(built.employerCtc || 45_000);
      setCtcBuilderPct(51);
      setAscForm({
        id: `asc-${Date.now()}`,
        empCode: '',
        applicationRef: '',
        mobileNumber: '',
        email: '',
        dob: '',
        fatherOrSpouseName: '',
        residentialAddress: '',
        recruiterName: '',
        initiatedBy: 'Onboarding Team',
        fullName: '',
        gender: 'Male',
        role: '',
        category: 'BFSI Sales',
        skillLevel: 'Skilled',
        engagementType: 'Sourcing',
        epsEligible: true,
        isFixedTerm: true,
        isPwd: false,
        includeMonthlyBonus: false,
        includeContractualExGratia: false,
        includeMonthlyGratuity: false,
        clientId: cli.id,
        clientName: cli.name,
        location: loc?.label ?? 'Main Site',
        poNumber: loc?.pos[0]?.poNumber ?? '',
        state: siteState,
        status: 'Pre-Joining',
        joiningDate: todayIso,
        contractEndDate: addMonths(todayIso, 12),
        monthlyGross: built.monthlyGross,
        monthlyBillRate: built.suggestedBillRate,
        salaryStructure: {
          basic: built.basic,
          hra: built.hra,
          specialAllowance: built.specialAllowance,
          customComponents: built.customComponents,
        },
        familyMembers: [],
        panNumber: '',
        aadhaarMasked: '',
        uanNumber: '',
        esicNumber: null,
        esicLockedUntil: null,
        bankAccountNumber: '',
        bankAccountLast4: '',
        ifscCode: '',
        pfOnActuals: false,
        lwfApplicable: true,
        lwwApplicable: false,
        insuranceMonthlyCost: ins.total,
        insuranceTags: ins.tags,
        docs: { aadhaar: false, panCard: false, cancelledCheque: false, educationCert: false, bgvCleared: false },
        joiningKitCollected: { form2: false, form11: false, formF: false, esicForm1: false, ndaBgv: false },
        salaryHold: false,
        salaryHoldReason: '',
        arrearsAmount: 0,
        arrearsReason: '',
        payableDays: 31,
        totalDays: 31,
        overtimeHours: 0,
        timesheetStatus: 'Approved',
        clientManager: cli.contactName,
      });
      setNameParts({ firstName: '', middleName: '', lastName: '' });
      setAscModal({ open: true, editId: null, tab: 'personal' });
    }
  };
  const applyCtcAutoBuilder = (mappedCli: (typeof clients)[number]): void => {
    const solved = solveUnifiedSalaryBuilder({
      mode: salaryBuilderMode,
      inputAmount: Math.max(1_000, Math.round(ctcBuilderTarget) || 0),
      client: mappedCli,
      state: ascForm.state,
      skillLevel: ascForm.skillLevel,
      engagementType: ascForm.engagementType,
      gender: ascForm.gender,
      basicPercent: ctcBuilderPct,
      pfOnActuals: ascForm.pfOnActuals,
      epsEligible: ascForm.epsEligible,
      vpfPercent: ascForm.vpfPercent ?? 0,
      isInternationalWorker: Boolean(ascForm.isInternationalWorker),
      lwfApplicable: ascForm.lwfApplicable !== false,
      includeMonthlyBonus: Boolean(ascForm.includeMonthlyBonus),
      includeContractualExGratia: Boolean(ascForm.includeContractualExGratia),
      includeMonthlyGratuity: Boolean(ascForm.includeMonthlyGratuity),
      gratuityProvisionMode: ascForm.gratuityProvisionMode,
      isPwd: Boolean(ascForm.isPwd),
      cycle: activeCycle,
      minWagesTable: minWagesConfig.table,
      agencyState: getClientBillingOffice(mappedCli.id).state,
    });
    const p = solved.payroll;
    const nextBill =
      solved.clientBillPreGst ||
      calcSuggestedBillRate(
        {
          ...ascForm,
          monthlyGross: solved.monthlyGross,
          salaryStructure: {
            basic: p.basic,
            hra: p.hra,
            specialAllowance: p.specialAllowance,
            customComponents: ascForm.salaryStructure.customComponents,
          },
        },
        mappedCli,
        activeCycle,
        fnfLwdMap.get(ascForm.id),
        minWagesConfig.table
      );
    setAscForm((prev) => ({
      ...prev,
      monthlyGross: solved.monthlyGross,
      monthlyBillRate: nextBill,
      salaryStructure: {
        basic: p.basic,
        hra: p.hra,
        specialAllowance: p.specialAllowance,
        customComponents: prev.salaryStructure.customComponents,
      },
    }));
    const modeLbl =
      salaryBuilderMode === 'ctc'
        ? 'Monthly CTC'
        : salaryBuilderMode === 'gross'
        ? 'Monthly Gross'
        : 'Net Take-Home (NTH)';
    toast(
      `Solved from ${modeLbl}`,
      `CTC ${inr(solved.effectiveEmployerCtc)} • Gross ${inr(solved.monthlyGross)} • NTH ${inr(p.netTakeHome)} • Bill ${inr(nextBill)}.`
    );
  };
  const saveAssociate = (e: React.FormEvent): void => {
    e.preventDefault();
    const isPreJoinSave = ascModal.editId
      ? ascForm.status === 'Pre-Joining'
      : onboardAsPreJoining;
    const origAsc = ascModal.editId ? associates.find((a) => a.id === ascModal.editId) : undefined;
    const isOnboardingProfile =
      isPreJoinSave ||
      ascForm.status === 'Onboarding' ||
      origAsc?.status === 'Pre-Joining' ||
      origAsc?.status === 'Onboarding';
    if (ascModal.editId && origAsc && !isOnboardingProfile && isCycleLocked && activeUser.role !== 'Super Admin') {
      const payrollFieldChanged =
        origAsc.monthlyGross !== ascForm.monthlyGross ||
        origAsc.monthlyBillRate !== ascForm.monthlyBillRate ||
        JSON.stringify(origAsc.salaryStructure) !== JSON.stringify(ascForm.salaryStructure) ||
        origAsc.pfOnActuals !== ascForm.pfOnActuals ||
        origAsc.epsEligible !== ascForm.epsEligible ||
        origAsc.lwfApplicable !== ascForm.lwfApplicable ||
        Boolean(origAsc.isPwd) !== Boolean(ascForm.isPwd) ||
        Boolean(origAsc.includeMonthlyBonus) !== Boolean(ascForm.includeMonthlyBonus) ||
        Boolean(origAsc.includeMonthlyGratuity) !== Boolean(ascForm.includeMonthlyGratuity) ||
        (origAsc.bankAccountNumber ?? '') !== (ascForm.bankAccountNumber ?? '') ||
        origAsc.ifscCode !== ascForm.ifscCode ||
        origAsc.uanNumber !== ascForm.uanNumber ||
        (origAsc.esicNumber ?? '') !== (ascForm.esicNumber ?? '') ||
        origAsc.clientId !== ascForm.clientId ||
        origAsc.location !== ascForm.location ||
        origAsc.poNumber !== ascForm.poNumber ||
        origAsc.state !== ascForm.state ||
        origAsc.joiningDate !== ascForm.joiningDate;
      if (payrollFieldChanged) {
        toast(
          'Payroll Fields Locked — Super Admin Only',
          `${activeCycle} payroll is locked. HR Ops can still update Onboarding, Personal/KYC, Family & Letters; salary/bank/statutory edits on confirmed staff require Super Admin or switching to an open cycle.`,
          'warning'
        );
        return;
      }
    }
    const effectiveParts: NameParts = nameParts.firstName.trim()
      ? nameParts
      : splitFullName(ascForm.fullName);
    const composedName = composeFullName(effectiveParts);
    if (!effectiveParts.firstName.trim() || !ascForm.joiningDate) {
      setAscModal((m) => ({ ...m, tab: 'personal' }));
      toast('Missing Mandatory Fields', 'First Name and Date of Joining (DOJ) are required.', 'warning');
      return;
    }
    const missingMidOrLast = requiresSuperAdminNameApproval(effectiveParts);
    const nameRec = getNameApprovalRec(ascForm.id);
    if (!isPreJoinSave && missingMidOrLast && !nameRec?.superAdminApproved) {
      setAscModal((m) => ({ ...m, tab: 'personal' }));
      toast(
        'Super Admin Name Approval Required',
        'Middle Name and Last Name are required for confirmed onboarding. Obtain Super Admin approval in Personal Details or save as Pre-Joining first.',
        'warning'
      );
      return;
    }
    if (isPreJoinSave && (!ascForm.mobileNumber || normalizeMobile(ascForm.mobileNumber).length < 10)) {
      setAscModal((m) => ({ ...m, tab: 'personal' }));
      toast('Mobile Number Required', 'Enter a 10-digit Mobile Number for Pre-Joining lookup.', 'warning');
      return;
    }
    const panTrim = ascForm.panNumber.trim().toUpperCase();
    const uanTrim = digitsOnly(ascForm.uanNumber);
    const bankAccTrim = digitsOnly(ascForm.bankAccountNumber ?? '');
    const ifscTrim = ascForm.ifscCode.trim().toUpperCase();
    if (!isPreJoinSave || panTrim.length > 0) {
      const panCheck = validatePan(panTrim, 'individual');
      if (!panCheck.valid) {
        setAscModal((m) => ({ ...m, tab: 'personal' }));
        toast('Invalid PAN Number', panCheck.error ?? 'PAN must be 5 letters, 4 numbers, 1 letter.', 'warning');
        return;
      }
    }
    if (!isPreJoinSave || uanTrim.length > 0) {
      const uanCheck = validateUan(uanTrim);
      if (!uanCheck.valid) {
        setAscModal((m) => ({ ...m, tab: 'personal' }));
        toast('Invalid EPFO UAN', uanCheck.error ?? 'UAN must be strictly 12 digits.', 'warning');
        return;
      }
    }
    if (!isPreJoinSave || bankAccTrim.length > 0) {
      const accCheck = validateBankAccount(bankAccTrim);
      if (!accCheck.valid) {
        setAscModal((m) => ({ ...m, tab: 'personal' }));
        toast('Invalid Bank Account Number', accCheck.error ?? 'Enter the full 9–18 digit Bank Account Number.', 'warning');
        return;
      }
    }
    if (!isPreJoinSave || ifscTrim.length > 0) {
      const ifscCheck = validateIfsc(ifscTrim);
      if (!ifscCheck.valid) {
        setAscModal((m) => ({ ...m, tab: 'personal' }));
        toast('Invalid Bank IFSC Code', ifscCheck.error ?? 'IFSC must be 11 alphanumeric characters.', 'warning');
        return;
      }
    }
    const nominees = ascForm.familyMembers.filter((f) => f.isNominee);
    const pct = nominees.reduce((s, f) => s + (Number(f.nomineePercent) || 0), 0);
    if (nominees.length > 0 && pct !== 100) {
      setAscModal((m) => ({ ...m, tab: 'family' }));
      toast('Nominee Share Error', `Total nominee % is ${pct}%. Must equal 100%.`, 'warning');
      return;
    }
    const cli = clients.find((c) => c.id === ascForm.clientId) ?? clients[0];
    if (!cli) {
      toast('Onboard a Client First', 'No client account found.', 'warning');
      return;
    }
    const ins = getInsuranceSummary(cli.insurance);
    const gross = sumStructure(ascForm.salaryStructure);
    const esicLimit = ascForm.isPwd
      ? STATUTORY_2026.ESIC_PWD_CEILING
      : STATUTORY_2026.ESIC_GENERAL_CEILING;
    const todayIso = getTodayIso();
    const prevAsc = ascModal.editId
      ? associates.find((a) => a.id === ascModal.editId)
      : undefined;
    const codeWageFlags = {
      treatSpecialAllowanceAs: cli.leavePolicy?.codeWageTreatSpecialAs,
      includeJKInRemunerationCap: cli.leavePolicy?.codeWageIncludeJKInCap,
    };
    const fullStatWage = Math.round(
      calculateCodeWages(
        buildSalaryComponentsForCodeWages({ ...ascForm, monthlyGross: gross }, 1),
        codeWageFlags
      ).codeWages
    );
    const prevStatWage = prevAsc
      ? Math.round(
          calculateCodeWages(buildSalaryComponentsForCodeWages(prevAsc, 1), codeWageFlags).codeWages
        )
      : 0;
    const wasEsicCovered = Boolean(
      prevAsc && (prevAsc.esicNumber || (prevStatWage > 0 && prevStatWage <= esicLimit))
    );
    let nextEsicLockedUntil: string | null =
      ascForm.esicLockedUntil && ascForm.esicLockedUntil >= todayIso
        ? ascForm.esicLockedUntil
        : null;
    const enteredEsic = ascForm.esicNumber?.trim() ? ascForm.esicNumber.trim() : null;
    let nextEsicNumber: string | null = null;
    let autoLockedNotice = '';
    const isContributionPeriodStart = todayIso.endsWith('-04-01') || todayIso.endsWith('-10-01');
    if (fullStatWage > 0 && fullStatWage <= esicLimit) {
      nextEsicLockedUntil = getActiveEsicLockExpiryIso(todayIso);
      nextEsicNumber = enteredEsic;
      if (!nextEsicNumber) {
        autoLockedNotice = ` • ESIC auto-locked till ${nextEsicLockedUntil} (IP No. pending)`;
      }
    } else if (wasEsicCovered && !nextEsicLockedUntil && !isContributionPeriodStart) {
      nextEsicLockedUntil = getActiveEsicLockExpiryIso(todayIso);
      nextEsicNumber = enteredEsic;
      autoLockedNotice = ` • ESIC auto-locked till ${nextEsicLockedUntil}`;
    } else if (wasEsicCovered && isContributionPeriodStart) {
      nextEsicLockedUntil = null;
      nextEsicNumber = null;
      autoLockedNotice = ' • ESIC cleanly exited (new Apr/Oct contribution period)';
    } else if (nextEsicLockedUntil) {
      nextEsicNumber = enteredEsic;
    }
    const statutoryBonusEligible = fullStatWage <= STATUTORY_2026.BONUS_ELIGIBILITY_WAGE;
    let appRef = ascForm.applicationRef;
    let empCode = ascForm.empCode;
    let nextStatus = ascForm.status;
    if (!ascModal.editId) {
      appRef = mintApplicationRef();
      if (onboardAsPreJoining) {
        empCode = '';
        nextStatus = 'Pre-Joining';
      } else {
        empCode = mintAssociateId();
        nextStatus = 'Active';
      }
    }
    const finalAsc: Associate = {
      ...ascForm,
      fullName: composedName || ascForm.fullName.trim(),
      empCode,
      applicationRef: appRef,
      mobileNumber: normalizeMobile(ascForm.mobileNumber ?? ''),
      status: nextStatus,
      clientName: cli.name,
      monthlyGross: gross,
      panNumber: panTrim,
      uanNumber: uanTrim,
      bankAccountNumber: bankAccTrim,
      bankAccountLast4: bankAccTrim ? bankAccTrim.slice(-4) : ascForm.bankAccountLast4,
      ifscCode: ifscTrim,
      includeMonthlyBonus: statutoryBonusEligible ? Boolean(ascForm.includeMonthlyBonus) : false,
      includeContractualExGratia: !statutoryBonusEligible
        ? Boolean(ascForm.includeContractualExGratia)
        : false,
      insuranceMonthlyCost: ins.total,
      insuranceTags: ins.tags,
      lwfApplicable: true,
      esicNumber: nextEsicNumber,
      esicLockedUntil: nextEsicLockedUntil,
    };
    if (ascModal.editId) {
      setAssociates((p) => p.map((a) => (a.id === ascModal.editId ? finalAsc : a)));
      toast('Profile Saved', `${finalAsc.fullName} updated (DOJ: ${finalAsc.joiningDate})${autoLockedNotice}.`);
    } else {
      setAssociates((p) => [finalAsc, ...p]);
      if (onboardAsPreJoining) {
        setWorkspaceTab('prejoining');
        toast(
          'Added to Pre-Joining Queue',
          `${finalAsc.fullName} assigned ${appRef} (Expected DOJ: ${finalAsc.joiningDate}).`
        );
      } else {
        setWorkspaceTab('confirmed');
        toast(
          `Associate ID ${empCode} Allotted`,
          `${finalAsc.fullName} (DOJ: ${finalAsc.joiningDate}) deployed to ${cli.name}.`
        );
      }
    }
    saveNameParts(finalAsc.id, effectiveParts);
    setAscModal({ open: false, editId: null, tab: 'personal' });
  };
  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  const renderPaginationBar = () => (
    <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t text-xs ${bdr}`}>
      <div className={muted}>
        Showing{' '}
        <strong className="font-mono">
          {filteredAssociates.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
          {Math.min(safePage * pageSize, filteredAssociates.length)}
        </strong>{' '}
        of <strong className="font-mono">{filteredAssociates.length}</strong> record
        {filteredAssociates.length === 1 ? '' : 's'}
      </div>
      <div className="flex items-center gap-2">
        <select
          value={pageSize}
          onChange={(e) => {
            setPageSize(Number(e.target.value));
            setPage(1);
          }}
          className={`rounded-lg border px-2 py-1 text-xs ${inp}`}
        >
          <option value={25}>25 / page</option>
          <option value={50}>50 / page</option>
          <option value={100}>100 / page</option>
        </select>
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          className={`rounded-lg border p-1.5 ${
            safePage <= 1 ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
          } ${bdr}`}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <span className="font-mono font-bold">
          {safePage} / {totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          className={`rounded-lg border p-1.5 ${
            safePage >= totalPages ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
          } ${bdr}`}
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
  // Shared Full-Featured Joining Kit & 12-Letter Suite (Single Source of Truth for Tab 5 & 360° Modal)
  const renderKitAndLettersSuite = (
    targetAsc: Associate,
    opts: {
      isPre: boolean;
      inModal?: boolean;
      onToggleKit: (docKey: JoiningKitDocKey, checked: boolean) => void;
    }
  ) => {
    const ascFnf = fnfs.find((f) => f.associateId === targetAsc.id);
    const relLocked = Boolean(
      ascFnf && !(ascFnf.assetCleared && ascFnf.clientNocCleared && ascFnf.idCardReturned)
    );
    const boxCls = opts.inModal
      ? `rounded-xl border p-3.5 space-y-2.5 ${bdr}`
      : `rounded-2xl border p-4 space-y-3 ${card}`;
    return (
      <>
        {/* TOP FULL-WIDTH STRIP: 5-Form Compliance Joining Kit (eliminates uneven-column blank void) */}
        <div className="lg:col-span-12">
        {/* 5-Form Compliance Joining Kit */}
        <div className={boxCls}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-extrabold text-xs text-cyan-400 flex items-center gap-1.5">
              <FileCheck className="w-4 h-4" /> 5-Form Compliance Joining Kit
            </div>
            <button
              type="button"
              onClick={() => {
                openBrandedPrintWindow(
                  buildFullJoiningKitBundleHtml({
                    associate: targetAsc,
                    clients,
                    agency: getClientBillingOffice(targetAsc.clientId),
                    getClickwrap: (k) => findClickwrapSignature(targetAsc.id, 'joiningKit', k),
                  })
                );
                toast(
                  'Full Joining Kit Ready',
                  `Opened 5 official A4 forms for ${targetAsc.fullName} (Print / Save PDF).`
                );
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Full Kit (Print / PDF)
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2 text-xs">
            {JOINING_KIT_META.map((doc) => {
              const sig = getClickwrapSig(targetAsc.id, 'joiningKit', doc.key);
              return (
                <div
                  key={doc.key}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                    targetAsc.joiningKitCollected[doc.key]
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : bdr
                  }`}
                >
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={targetAsc.joiningKitCollected[doc.key]}
                      onChange={(e) => opts.onToggleKit(doc.key, e.target.checked)}
                    />
                    <span>
                      <strong className="inline-flex flex-wrap items-center gap-1.5">
                        <span>{doc.title}</span>
                        {sig && sig.status === 'Discrepancy Flagged' && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                            Error Flagged
                          </span>
                        )}
                        {sig && sig.status === 'Re-Sign Requested' && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                            Re-Sign Pending
                          </span>
                        )}
                        {sig &&
                          sig.status !== 'Discrepancy Flagged' &&
                          sig.status !== 'Re-Sign Requested' && (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                              e-Signed v{sig.version ?? 1}
                            </span>
                          )}
                      </strong>
                      <span className={`block text-[10px] ${muted}`}>{doc.subtitle}</span>
                    </span>
                  </label>
                  <div className="flex gap-1.5 shrink-0">
                    {sig && sig.status !== 'Re-Sign Requested' && (
                      <button
                        type="button"
                        onClick={() =>
                          setReSignModal({
                            associateId: targetAsc.id,
                            empCodeOrRef: targetAsc.empCode || targetAsc.applicationRef || 'PRE',
                            associateName: targetAsc.fullName,
                            docKey: doc.key,
                            docTitle: doc.title,
                            reason: sig.discrepancyNote ? `Corrected: ${sig.discrepancyNote}` : '',
                          })
                        }
                        className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                        title="Unlock a fresh one-time e-Sign for employee (archives previous signature)"
                      >
                        Request Re-Sign
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openDocumentStudio(targetAsc, false, doc.key)}
                      className="rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[11px] font-bold text-indigo-400 cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void openOfficialJoiningKitPdf({
                          docKey: doc.key,
                          associate: targetAsc,
                          clients,
                          agency: getClientBillingOffice(targetAsc.clientId),
                          clickwrap: findClickwrapSignature(targetAsc.id, 'joiningKit', doc.key),
                        })
                      }
                      className={`rounded-lg border px-2 py-1 cursor-pointer ${bdr}`}
                    >
                      <Printer className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className={`text-[10px] pt-1 flex items-center justify-between ${muted}`}>
            <span>
              {JOINING_KIT_META.filter((d) => targetAsc.joiningKitCollected[d.key]).length}/
              {JOINING_KIT_META.length} Statutory Forms Collected
            </span>
          </div>
        </div>
        </div>
        {/* BOTTOM-LEFT: Custom / Other Consent Letters (Reusable .docx / .txt Upload + Live Data Sync) */}
        <div className="lg:col-span-4 space-y-4">
        <div className={boxCls}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-extrabold text-xs text-cyan-400">
                Custom / Other Consent Letters ({customLetterTemplates.length})
              </div>
              <div className={`text-[11px] ${muted}`}>
                Create or upload reusable Word (.docx) / text formats (e.g., Salary Reduction Consent, Shift Change, Asset Custody) — auto-syncs associate data &amp; e-Sign consent
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setCustomLetterModal({
                  open: true,
                  targetAscId: targetAsc.id,
                  title: '',
                  subtitle: 'Associate Consent & Acknowledgement',
                  bodyTemplate: `{{TITLE_UPPER}}\n\nTo,\n**{{FULL_NAME}}** (Associate ID: **{{EMP_CODE}}**)\nDesignation: {{ROLE}}  |  Client: **{{CLIENT_NAME}}** ({{LOCATION}}, {{STATE}})\n\n**Subject: [Enter Subject] – Effective {{EFFECTIVE_DATE}}**\n\nDear **{{FIRST_NAME}}**,\n\nThis letter confirms that, effective **{{EFFECTIVE_DATE}}**, your compensation / engagement terms stand updated as noted below:\n\n| Field | Particulars |\n| Previous Monthly Gross | **{{PREVIOUS_GROSS}}** |\n| Revised Monthly Gross | **{{REVISED_GROSS}}** |\n| Reason / Details | {{CUSTOM_REMARK}} |\n\n{{SALARY_TABLE}}\n\n> **Associate Consent:** I confirm that I have reviewed and voluntarily consented to the terms stated above without duress.`,
                  requiresConsent: true,
                })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 px-3 py-1.5 text-[11px] font-bold text-white shadow cursor-pointer"
            >
              + New / Upload Custom Letter
            </button>
          </div>
          {customLetterTemplates.length === 0 ? (
            <div className={`rounded-xl border border-dashed px-3.5 py-3 text-[11px] ${bdr} ${muted}`}>
              No custom consent letter templates saved yet. Click <strong>&ldquo;+ New / Upload Custom Letter&rdquo;</strong> to upload a Word (.docx) or text format like <em>Salary Reduction Consent Letter</em> with auto-synced <code>{'{{MERGE_TOKENS}}'}</code>.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              {customLetterTemplates.map((ct) => {
                const cKey: AnyLetterKey = `custom:${ct.id}`;
                const allOccs = getRecordsForLetter(targetAsc.id, cKey);
                const issuedOccs = allOccs.filter((r) => r.status !== 'Requested');
                const latest = issuedOccs[0];
                return (
                  <div key={ct.id} className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
                    <div>
                      <div className="font-bold flex flex-wrap items-center justify-between gap-1">
                        <span>{ct.title}</span>
                        <div className="flex flex-wrap gap-1">
                          {ct.requiresConsent && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                              Consent / e-Sign
                            </span>
                          )}
                          {latest ? (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                              Issued {issuedOccs.length}× • {latest.status}
                            </span>
                          ) : (
                            <span className="rounded bg-slate-500/20 px-1.5 py-0.5 text-[9px] font-bold text-slate-300">
                              Reusable Template
                            </span>
                          )}
                        </div>
                      </div>
                      <div className={`text-[10px] mt-0.5 ${muted}`}>
                        {ct.subtitle} • Updated {ct.updatedAt}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => openCustomLetterStudio(targetAsc, ct)}
                        className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                      >
                        Preview / Issue
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCustomLetterModal({
                            open: true,
                            targetAscId: targetAsc.id,
                            editId: ct.id,
                            title: ct.title,
                            subtitle: ct.subtitle,
                            bodyTemplate: ct.bodyTemplate,
                            requiresConsent: ct.requiresConsent,
                          })
                        }
                        className={`rounded-lg border px-2 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
                      >
                        Edit Format
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const effAg = getClientBillingOffice(targetAsc.clientId);
                          const rendered = renderAutoFilledLetter(
                            ct.bodyTemplate,
                            targetAsc,
                            clients,
                            fnfs,
                            activeCycle,
                            minWagesConfig.table,
                            effAg
                          );
                          openBrandedPrintWindow(
                            buildBrandedLetterHtml({
                              letterKey: cKey,
                              renderedText: rendered,
                              associate: targetAsc,
                              cycle: activeCycle,
                              agency: effAg,
                              fnfLwd: fnfLwdMap.get(targetAsc.id),
                              minWagesTable: minWagesConfig.table,
                              customTitle: ct.title,
                              customSubtitle: ct.subtitle,
                              requiresAcceptance: ct.requiresConsent,
                              clickwrap: findClickwrapSignature(
                                targetAsc.id,
                                'letter',
                                getLetterClickwrapKey(cKey, latest?.occurrenceNo)
                              ),
                            })
                          );
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold cursor-pointer ${bdr}`}
                      >
                        <Printer className="w-3 h-3" /> Print
                      </button>
                      {canDeleteRecord(activeUser) && (
                        <button
                          type="button"
                          onClick={() => {
                            deleteCustomLetterTpl(ct.id);
                            toast('Custom Template Removed', `Deleted "${ct.title}" from reusable library.`, 'warning');
                          }}
                          className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 p-1 text-rose-400 cursor-pointer"
                          title="Delete Custom Template (Super Admin only)"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        </div>
        {/* BOTTOM-RIGHT: Official 12-Letter HR Lifecycle Suite */}
        <div className="lg:col-span-8">
        {/* Official 12-Letter HR Lifecycle Suite */}
        <div className={boxCls}>
          <div>
            <div className="font-extrabold text-xs text-indigo-400">
              Official HR Letter Lifecycle Suite (12 Templates • Rich Formatting + Full CTC + Signature &amp; Seal)
            </div>
            <div className={`text-[11px] ${muted}`}>
              Offer uses Application Ref ({targetAsc.applicationRef || 'APP-YYMM-N'}) • Post-joining letters unlock on Day-1 Associate ID
            </div>
          </div>
          <div className="space-y-4 text-xs">
            {(
              [
                ['1. Joining & Onboarding', ['offer', 'appointment']],
                ['2. Growth, Tenure & Mobility', ['extension', 'appraisal', 'transfer']],
                ['3. Disciplinary & Exit', ['warning', 'show_cause_1', 'show_cause_2', 'separation', 'termination', 'experience', 'relieving']],
              ] as const
            ).map(([groupTitle, groupKeys]) => {
              const groupItems = LETTER_META.filter((m) => (groupKeys as readonly string[]).includes(m.key));
              if (groupItems.length === 0) return null;
              return (
                <div key={groupTitle} className="space-y-2">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-400">
                    {groupTitle}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {groupItems.map((lt) => {
              const disabled = opts.isPre && lt.key !== 'offer';
              const isLockedRel = lt.key === 'relieving' && relLocked;
              const isDefaultVis = isLetterVisibleByDefault(lt.key);
              const allOccs = getRecordsForLetter(targetAsc.id, lt.key);
              const issuedOccs = allOccs.filter((r) => r.status !== 'Requested');
              const wf = allOccs[0];
              const totalIssuedCnt = issuedOccs.length;
              const latestOccNo = wf ? Math.max(1, wf.occurrenceNo ?? totalIssuedCnt) : 0;
              return (
                <div
                  key={lt.key}
                  className={`rounded-xl border p-3 space-y-2 ${bdr} ${disabled ? 'opacity-60' : ''}`}
                >
                  <div>
                    <div className="font-bold flex flex-wrap items-center justify-between gap-1">
                      <span>{lt.title}</span>
                      <div className="flex flex-wrap items-center gap-1">
                        {isDefaultVis ? (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                            Default ESS
                          </span>
                        ) : wf ? (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                              wf.status === 'Accepted'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : wf.status === 'Discrepancy Flagged' || wf.status === 'Rejected'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-cyan-500/15 text-cyan-300'
                            }`}
                          >
                            {isRepeatableLetter(lt.key) && totalIssuedCnt > 0
                              ? `Issued ${totalIssuedCnt}× • Latest #${latestOccNo} (v${wf.version}) • ${wf.status}`
                              : `${wf.status}${wf.version > 0 ? ` v${wf.version}` : ''}`}
                          </span>
                        ) : (
                          <span className="rounded bg-slate-500/20 px-1.5 py-0.5 text-[9px] font-bold text-slate-300">
                            Hidden in ESS
                          </span>
                        )}
                        {disabled && (
                          <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-bold text-violet-300">
                            Needs Day-1 ID
                          </span>
                        )}
                        {!disabled && isLockedRel && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-400">
                            NOC Pending
                          </span>
                        )}
                      </div>
                    </div>
                    <div className={`text-[10px] mt-0.5 ${muted}`}>{lt.subtitle}</div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => openDocumentStudio(targetAsc, true, lt.key)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold text-white ${
                        disabled
                          ? 'bg-slate-700 cursor-not-allowed'
                          : 'bg-indigo-600 hover:bg-indigo-500 cursor-pointer'
                      }`}
                    >
                      Preview / Edit
                    </button>
                    {!disabled && !isDefaultVis && (
                      <button
                        type="button"
                        onClick={() => {
                          const office = getClientBillingOffice(targetAsc.clientId);
                          const rendered = renderAutoFilledLetter(
                            letterTemplates[lt.key],
                            targetAsc,
                            clients,
                            fnfs,
                            activeCycle,
                            minWagesConfig.table,
                            office
                          );
                          if (lt.key === 'offer' && targetAsc.status === 'Pre-Joining') {
                            if (
                              wf &&
                              (wf.status === 'Revision Requested' ||
                                wf.status === 'Discrepancy Flagged' ||
                                wf.status === 'Rejected')
                            ) {
                              resolveOfferRevision({
                                recordId: wf.id,
                                associateId: targetAsc.id,
                                issuedBy: activeUser.fullName,
                                issuedText: rendered,
                                note:
                                  wf.status === 'Revision Requested'
                                    ? 'Revised offer submitted for client approval'
                                    : `Resolved candidate ${wf.status.toLowerCase()} — sent v${wf.version + 1} for client approval`,
                              });
                              if (wf.linkedFlagTicketNo) {
                                const linkedFlag = flags.find((f) => f.ticketNo === wf.linkedFlagTicketNo);
                                if (linkedFlag) {
                                  updateFlagStatus(linkedFlag.id, 'Resolved', 'Revised offer submitted to Client Portal for final approval.');
                                }
                              }
                            } else {
                              submitDraftOfferForClientReview({
                                associateId: targetAsc.id,
                                empCodeOrRef: targetAsc.applicationRef || 'PRE-JOIN',
                                associateName: targetAsc.fullName,
                                clientId: targetAsc.clientId,
                                clientName: targetAsc.clientName,
                                issuedBy: activeUser.fullName,
                                issuedText: rendered,
                                note: 'Sent to Client Portal for approval prior to ESS release',
                              });
                            }
                            toast(
                              `Offer v${(wf?.version ?? 0) + 1} Sent to Client Review`,
                              `Awaiting ${targetAsc.clientName} approval before releasing to ${targetAsc.fullName}'s ESS.`
                            );
                            return;
                          }
                          const next = issueOrReissueLetter({
                            associateId: targetAsc.id,
                            empCodeOrRef: targetAsc.empCode || targetAsc.applicationRef || 'DRAFT',
                            associateName: targetAsc.fullName,
                            clientId: targetAsc.clientId,
                            clientName: targetAsc.clientName,
                            letterKey: lt.key,
                            letterTitle: lt.title,
                            issuedBy: activeUser.fullName,
                            issuedText: rendered,
                          });
                          toast(
                            `${lt.title}${isRepeatableLetter(lt.key) ? ` #${next.issueCount ?? 1}` : ''} Issued (v${next.version})`,
                            `Unlocked in ${targetAsc.fullName}'s Associate ESS (${next.status}).`
                          );
                        }}
                        className={`rounded-lg px-2 py-1 text-[11px] font-bold text-white cursor-pointer ${
                          lt.key === 'offer' && targetAsc.status === 'Pre-Joining'
                            ? 'bg-indigo-600 hover:bg-indigo-500'
                            : 'bg-emerald-600 hover:bg-emerald-500'
                        }`}
                      >
                        {lt.key === 'offer' && targetAsc.status === 'Pre-Joining'
                          ? wf && wf.version > 0
                            ? `Send v${wf.version + 1} to Client`
                            : 'Send to Client'
                          : wf && wf.version > 0
                          ? isRepeatableLetter(lt.key)
                            ? `Revise #${latestOccNo} (v${wf.version + 1})`
                            : `Re-issue v${wf.version + 1}`
                          : 'Issue to ESS'}
                      </button>
                    )}
                    {!disabled &&
                      !isDefaultVis &&
                      isRepeatableLetter(lt.key) &&
                      wf &&
                      wf.version > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const office = getClientBillingOffice(targetAsc.clientId);
                            const rendered = renderAutoFilledLetter(
                              letterTemplates[lt.key],
                              targetAsc,
                              clients,
                              fnfs,
                              activeCycle,
                              minWagesConfig.table,
                              office
                            );
                            const next = issueOrReissueLetter({
                              associateId: targetAsc.id,
                              empCodeOrRef:
                                targetAsc.empCode || targetAsc.applicationRef || 'DRAFT',
                              associateName: targetAsc.fullName,
                              clientId: targetAsc.clientId,
                              clientName: targetAsc.clientName,
                              letterKey: lt.key,
                              letterTitle: lt.title,
                              issuedBy: activeUser.fullName,
                              issuedText: rendered,
                              mode: 'new_issue',
                              note: `New issuance #${(wf.issueCount ?? 1) + 1}`,
                            });
                            toast(
                              `Issued ${lt.title} #${next.issueCount ?? 1} (v1)`,
                              `Total times issued: ${next.issueCount ?? 1}× for ${targetAsc.fullName}.`
                            );
                          }}
                          className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2 py-1 text-[11px] font-bold text-white cursor-pointer"
                          title="Log a brand-new issuance of this letter (increments Issue Count & resets version to v1)"
                        >
                          Issue New (#{latestOccNo + 1})
                        </button>
                      )}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        openBrandedPrintWindow(
                          buildBrandedLetterHtml({
                            letterKey: lt.key,
                            renderedText:
                              wf?.issuedText ||
                              renderAutoFilledLetter(
                                letterTemplates[lt.key],
                                targetAsc,
                                clients,
                                fnfs,
                                activeCycle,
                                minWagesConfig.table,
                                getClientBillingOffice(targetAsc.clientId)
                              ),
                            associate: targetAsc,
                            cycle: activeCycle,
                            agency: getClientBillingOffice(targetAsc.clientId),
                            fnfLwd: fnfLwdMap.get(targetAsc.id),
                            minWagesTable: minWagesConfig.table,
                            clickwrap: findClickwrapSignature(targetAsc.id, 'letter', lt.key),
                          })
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold ${
                        disabled
                          ? 'opacity-40 cursor-not-allowed border-slate-700'
                          : `cursor-pointer ${bdr}`
                      }`}
                    >
                      <Printer className="w-3 h-3" /> Print
                    </button>
                  </div>
                  {isRepeatableLetter(lt.key) && issuedOccs.length > 1 && (
                    <div className={`pt-2 border-t space-y-1 ${bdr}`}>
                      <div className={`text-[10px] font-bold ${muted}`}>
                        All Issued Copies Visible in ESS ({issuedOccs.length}):
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[...issuedOccs].reverse().map((occ) => {
                          const oNo = Math.max(1, occ.occurrenceNo ?? 1);
                          const oSig = findClickwrapSignature(
                            targetAsc.id,
                            'letter',
                            getLetterClickwrapKey(lt.key, oNo)
                          );
                          return (
                            <button
                              key={occ.id}
                              type="button"
                              onClick={() =>
                                openBrandedPrintWindow(
                                  buildBrandedLetterHtml({
                                    letterKey: lt.key,
                                    renderedText:
                                      occ.issuedText ||
                                      renderAutoFilledLetter(
                                        letterTemplates[lt.key],
                                        targetAsc,
                                        clients,
                                        fnfs,
                                        activeCycle,
                                        minWagesConfig.table,
                                        getClientBillingOffice(targetAsc.clientId)
                                      ),
                                    associate: targetAsc,
                                    cycle: activeCycle,
                                    agency: getClientBillingOffice(targetAsc.clientId),
                                    fnfLwd: fnfLwdMap.get(targetAsc.id),
                                    minWagesTable: minWagesConfig.table,
                                    clickwrap: oSig,
                                  })
                                )
                              }
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-mono font-bold hover:border-indigo-500 cursor-pointer ${bdr}`}
                              title={`Print ${lt.title} #${oNo} (v${occ.version} • ${occ.status})`}
                            >
                              <Printer className="w-2.5 h-2.5 text-indigo-400" />
                              #{oNo} v{occ.version} ({occ.status})
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        </div>
      </>
    );
  };
  // Shared Contract Extension Form (Single Source of Truth for 360° Modal & Bulk Extension)
  const renderExtensionControls = (
    targetIds: string[],
    clientIds: string[],
    ctaLabel: string,
    onDone: () => void
  ) => {
    const poOptions = getClientPoOptions(clientIds);
    const effectivePo = poOptions.some((o) => o.poNumber === extPo)
      ? extPo
      : poOptions[0]?.poNumber ?? '';
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {(['3m', '6m', '12m', 'custom'] as const).map((p) => (
            <button
              type="button"
              key={p}
              onClick={() => setExtPreset(p)}
              className={`rounded-lg px-3 py-1.5 font-bold uppercase cursor-pointer ${
                extPreset === p ? 'bg-indigo-600 text-white' : `border ${bdr}`
              }`}
            >
              {p}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {extPreset === 'custom' && (
            <div>
              <label className={fieldLabelCls}>New Contract End Date *</label>
              <DatePicker value={extDate} onChange={setExtDate} dark={dark} />
            </div>
          )}
          <div className={extPreset === 'custom' ? '' : 'sm:col-span-2'}>
            <label className={fieldLabelCls}>Renewal PO (Existing Client 360° POs Only) *</label>
            {poOptions.length > 0 ? (
              <select
                value={effectivePo}
                onChange={(e) => setExtPo(e.target.value)}
                className={`w-full rounded-lg border px-2.5 py-2 font-mono text-xs ${inp}`}
              >
                {poOptions.map((o) => (
                  <option key={o.poNumber} value={o.poNumber}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">
                No POs configured in Client 360° for this client. Add a PO under{' '}
                <strong>Client 360° → Work Locations &amp; POs</strong> first.
              </div>
            )}
          </div>
        </div>
        <p className={`text-[11px] ${muted}`}>
          Contract extension updates tenure &amp; PO reference only. For pay changes, use{' '}
          <strong>Salary Structures &amp; Revisions</strong>.
        </p>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={!effectivePo}
            onClick={() => {
              applyExtensions(targetIds, extPreset, extDate, effectivePo);
              onDone();
            }}
            className="rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed px-4 py-2 font-bold text-white cursor-pointer"
          >
            {ctaLabel}
          </button>
        </div>
      </div>
    );
  };
  return (
    <>
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Associate 360° Workspace</h1>
          <PageInfoPopover
            dark={dark}
            summary={`Employee lifecycle & documents • Next ID: ${idSequences.lastAssociateSeq + 1}`}
            items={[
              'Confirmed Roster & Pre-Joining Queue with Day-1 ID minting',
              'Bulk Salary Revisions (% CTC, VDA Snap & Detailed Component mode)',
              'Contract Extensions, Client-to-Client Redeployment & DNR Watchlist',
              'Official Joining Kit forms, HR Letter Studio & e-Sign re-sign control',
            ]}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <ActionMenu
            label={dnrList.length > 0 ? `Ops & Governance (${dnrList.length} DNR)` : 'Ops & Governance'}
            icon={<ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />}
            dark={dark}
            items={[
              {
                label: 'Maternity Benefit Tracker (26w)',
                subtitle: 'Statutory 26-week paid leave & medical bonus tracking',
                icon: <HeartPulse className="w-3.5 h-3.5 text-violet-400" />,
                onClick: () => setMaternityOpen(true),
              },
              {
                label: 'Assets & Kits Register',
                subtitle: 'Laptops, SIMs, ID cards & F&F asset recovery',
                icon: <FileCheck className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () => setAssetsOpen(true),
              },
              {
                label: 'Absconding / Expiries / DBT',
                subtitle: 'Show-cause notices, contract radar & DBT governance',
                icon: <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />,
                onClick: () => setGovernanceOpen(true),
              },
              {
                label: `DNR Watchlist (${dnrList.length})`,
                subtitle: 'Do-Not-Rehire PAN & Mobile screening list',
                icon: <Ban className="w-3.5 h-3.5 text-rose-400" />,
                onClick: () => setDnrWatchlistOpen(true),
              },
              {
                label: 'Vendor Takeover (Lift & Shift)',
                subtitle: 'Mass transfer rival-agency staff with Continuity DOJ',
                icon: <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => {
                  if (clients.length === 0) {
                    toast('Onboard a Client First', 'Add a Client in Client 360° before running a Vendor Takeover.', 'warning');
                    return;
                  }
                  setTakeoverOpen(true);
                },
              },
            ]}
          />
          <ActionMenu
            label={selAscIds.length > 0 ? `Batch Studio (${selAscIds.length})` : 'Batch Studio'}
            icon={<Layers className="w-3.5 h-3.5 text-cyan-400" />}
            dark={dark}
            items={[
              {
                label: 'Import / Export Associates (.XLSX / .CSV)',
                subtitle: 'Excel (.xlsx) template with live Client/PO dropdowns & 2 examples',
                icon: <Upload className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () => {
                  if (clients.length === 0) {
                    toast('Onboard a Client First', 'Add a Client in Client 360° before bulk uploading associates.', 'warning');
                    return;
                  }
                  setBulkDefaultClientId('');
                  setBulkAscOpen(true);
                },
              },
              {
                label: `Export Roster Excel (.XLSX — ${workspaceTab === 'prejoining' ? preJoiners.length : confirmedList.length})`,
                subtitle: 'Multi-sheet Excel workbook with live dropdowns',
                icon: <Download className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => {
                  const pool = workspaceTab === 'prejoining' ? preJoiners : confirmedList;
                  if (pool.length === 0) {
                    toast('Nothing to Export', 'No associates in the current view.', 'warning');
                    return;
                  }
                  downloadExcelWorkbook(`Apxio_Associates_${workspaceTab}_${getTodayIso()}.xlsx`, {
                    schema: ASSOCIATE_BULK_SCHEMA,
                    mode: 'full',
                    isTemplate: false,
                    dynamicOptions: {
                      ClientId: clients.map((c) => c.id),
                      PONumber: Array.from(new Set(clients.flatMap((c) => c.workLocations.flatMap((l) => l.pos.map((p) => p.poNumber))))),
                      Location: Array.from(new Set(clients.flatMap((c) => c.workLocations.map((l) => l.label)))),
                    },
                    rows: pool.map((a) => ({
                      FullName: a.fullName,
                      Mobile: a.mobileNumber ?? '',
                      ClientId: a.clientId,
                      EmpCode: a.empCode,
                      ApplicationRef: a.applicationRef ?? '',
                      Email: a.email ?? '',
                      Gender: a.gender,
                      DOB: a.dob ?? '',
                      ResidentialAddress: a.residentialAddress ?? '',
                      JoiningDate: a.joiningDate,
                      ContractEndDate: a.contractEndDate,
                      Role: a.role,
                      Department: a.department ?? '',
                      Category: a.category,
                      SkillLevel: a.skillLevel,
                      EngagementType: a.engagementType,
                      Location: a.location,
                      PONumber: a.poNumber,
                      State: a.state,
                      MonthlyGross: a.monthlyGross,
                      MonthlyBillRate: a.monthlyBillRate,
                      PAN: a.panNumber,
                      UAN: a.uanNumber,
                      PFMemberID: a.pfMemberId ?? '',
                      ESICNumber: a.esicNumber ?? '',
                      BankAccountNumber: a.bankAccountNumber ?? '',
                      IFSC: a.ifscCode,
                      PFOnActuals: a.pfOnActuals ? 'true' : 'false',
                      VPFPercent: a.vpfPercent ?? 0,
                      IsInternationalWorker: a.isInternationalWorker ? 'true' : 'false',
                      IsPwd: a.isPwd ? 'true' : 'false',
                      LWFApplicable: a.lwfApplicable ? 'true' : 'false',
                      LWWApplicable: a.lwwApplicable ? 'true' : 'false',
                      IncludeMonthlyBonus: a.includeMonthlyBonus ? 'true' : 'false',
                      IncludeContractualExGratia: a.includeContractualExGratia ? 'true' : 'false',
                      IncludeMonthlyGratuity: a.includeMonthlyGratuity ? 'true' : 'false',
                      ClientManager: a.clientManager ?? '',
                      Status: a.status,
                    })),
                  });
                  toast('Roster Exported (.xlsx)', `Downloaded ${pool.length} associate(s).`);
                },
              },
              {
                label: `Export Roster CSV (${workspaceTab === 'prejoining' ? preJoiners.length : confirmedList.length})`,
                subtitle: `Download current ${workspaceTab === 'prejoining' ? 'Pre-Joining' : 'Confirmed'} view`,
                icon: <Download className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => {
                  const pool = workspaceTab === 'prejoining' ? preJoiners : confirmedList;
                  if (pool.length === 0) {
                    toast('Nothing to Export', 'No associates in the current view.', 'warning');
                    return;
                  }
                  const escC = (v: string | number | undefined | null) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                  const rows = pool.map((a) =>
                    [
                      escC(a.empCode || a.applicationRef || ''),
                      escC(a.fullName),
                      escC(a.status),
                      escC(a.clientName),
                      escC(a.location),
                      escC(a.state),
                      escC(a.poNumber),
                      escC(a.role),
                      escC(a.joiningDate),
                      a.monthlyGross,
                      a.monthlyBillRate,
                      escC(a.mobileNumber || ''),
                      escC(a.email || ''),
                    ].join(',')
                  );
                  downloadFile(
                    `Apxio_Associates_${workspaceTab}_${getTodayIso()}.csv`,
                    ['EmpCodeOrRef,FullName,Status,Client,Location,State,PONumber,Role,DOJ,MonthlyGross,MonthlyBillRate,Mobile,Email', ...rows].join('\n'),
                    'text/csv'
                  );
                  toast('Roster Exported', `Downloaded ${pool.length} associate record(s).`);
                },
              },
              ...(canDeleteRecord(activeUser)
                ? [
                    {
                      label: selAscIds.length > 0 ? `Delete Selected (${selAscIds.length})` : 'Delete Selected (Select rows first)',
                      subtitle: 'Super Admin only — confirmation-gated bulk removal',
                      icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                      disabled: selAscIds.length === 0,
                      onClick: () => setBulkDelOpen(true),
                    },
                  ]
                : []),
            ]}
          />
          <button
            type="button"
            onClick={() => openAssociateModal()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <UserPlus className="w-4 h-4" /> Onboard Associate
          </button>
        </div>
      </div>
      {/* 5-TAB TOP-LEVEL WORKSPACE BAR */}
      <div
        className={`flex flex-wrap items-center gap-1.5 rounded-2xl border p-1.5 ${
          dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        {(
          [
            ['confirmed', `Confirmed Roster (${confirmedList.length})`, 'bg-indigo-600'],
            ['prejoining', `Pre-Joining (${preJoiners.length})`, 'bg-violet-600'],
            ['salaries', `Salary Structures & Revisions (${salaryRevisions.length})`, 'bg-emerald-600'],
            ['extensions', `Contract Extensions & Renewals (${expiring30Count} ≤30d)`, 'bg-amber-600'],
            ['letters', 'HR Letter & Kit Studio', 'bg-indigo-600'],
          ] as const
        ).map(([k, lbl, activeBg]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setWorkspaceTab(k);
              setPage(1);
              setSelAscIds([]);
              setSelExtIds([]);
              setSelRevIds([]);
            }}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
              workspaceTab === k ? `${activeBg} text-white shadow` : `${muted} hover:text-indigo-400`
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>
      {/* Shared Filter Bar (for Tabs 1–4) */}
      {workspaceTab !== 'letters' && (
        <div className={`flex flex-wrap items-center gap-2.5 rounded-2xl border p-3.5 ${card}`}>
          <div className="relative flex-1 min-w-[220px]">
            <Search className={`w-4 h-4 absolute left-3 top-2.5 ${muted}`} />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search Mobile, Associate ID, APP-YYMM-1, PAN, UAN, Name, PO or DOJ..."
              className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs outline-none ${inp}`}
            />
          </div>
          <SearchableSelect
            ariaLabel="Filter Associates by Client"
            value={clientFilter}
            onChange={(val) => {
              setClientFilter(val);
              setPage(1);
            }}
            dark={dark}
            searchPlaceholder="Search client name or code..."
            className="w-full sm:w-56"
            options={[
              { value: 'ALL', label: `All Clients (${clients.length})` },
              ...clients.map((c) => ({
                value: c.id,
                label: c.name,
                sublabel: `${c.clientCode ? `${c.clientCode} • ` : ''}${c.state}`,
              })),
            ]}
          />
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as 'ALL' | EngagementType);
              setPage(1);
            }}
            className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
          >
            <option value="ALL">All Types</option>
            <option value="Sourcing">Sourcing</option>
            <option value="Transfer">Transfer</option>
          </select>
          {workspaceTab !== 'prejoining' && (
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'ALL' | Associate['status']);
                setPage(1);
              }}
              className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
            >
              <option value="ALL">All Statuses</option>
              {CONFIRMED_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          )}
          {workspaceTab === 'confirmed' && (
            <select
              value={readinessFilter}
              onChange={(e) => {
                setReadinessFilter(e.target.value as ReadinessFilter);
                setPage(1);
              }}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold outline-none ${inp}`}
            >
              <option value="ALL">Filter: All Readiness</option>
              <option value="MISSING_KYC">⚠ Missing Bank / UAN / PAN</option>
              <option value="EXPIRING_30D">⏰ Contract Expiring ≤30d</option>
              <option value="DNR">🚫 DNR Flagged Only</option>
            </select>
          )}
        </div>
      )}
      {/* ====================================================================
          TAB 1 & TAB 2: CONFIRMED ROSTER & PRE-JOINING QUEUE (PAGINATED)
         ==================================================================== */}
      {(workspaceTab === 'confirmed' || workspaceTab === 'prejoining') && (
        <div className="space-y-3">
          {workspaceTab === 'prejoining' && (
            <div className="rounded-xl bg-violet-500/10 border border-violet-500/30 px-3.5 py-2 text-xs font-semibold text-violet-300">
              Payroll Firewall Active: Pre-Joining candidates stay excluded from Payroll, EPFO &amp; Billing until Day-1 Confirmation mints their permanent Associate ID.
            </div>
          )}
          {selAscIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs">
              <div className="font-bold text-rose-300">
                {selAscIds.length} associate entr{selAscIds.length === 1 ? 'y' : 'ies'} selected
                {filteredAssociates.length > selAscIds.length && (
                  <button
                    type="button"
                    onClick={() => setSelAscIds(filteredAssociates.map((a) => a.id))}
                    className="ml-2 text-indigo-400 hover:underline font-semibold cursor-pointer"
                  >
                    Select all {filteredAssociates.length} filtered
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelAscIds([])}
                  className={`rounded-lg border px-2.5 py-1 font-bold cursor-pointer ${bdr}`}
                >
                  Clear
                </button>
                {canDeleteRecord(activeUser) && (
                  <button
                    type="button"
                    onClick={() => setBulkDelOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete Selected ({selAscIds.length})
                  </button>
                )}
              </div>
            </div>
          )}
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="pl-4 pr-2 py-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all associates on this page"
                        checked={
                          pagedAssociates.length > 0 &&
                          pagedAssociates.every((a) => selAscIds.includes(a.id))
                        }
                        onChange={(e) => {
                          const pageIds = pagedAssociates.map((a) => a.id);
                          setSelAscIds((prev) =>
                            e.target.checked
                              ? Array.from(new Set([...prev, ...pageIds]))
                              : prev.filter((id) => !pageIds.includes(id))
                          );
                        }}
                        className="cursor-pointer"
                      />
                    </th>
                    <th className="px-3 py-3">
                      {workspaceTab === 'prejoining' ? 'Applicant, Mobile & Ref' : 'Associate, ID & Alerts'}
                    </th>
                    <th className="px-3 py-3">Client, Site &amp; PO</th>
                    <th className="px-3 py-3">Gross / Bill</th>
                    <th className="px-3 py-3">
                      {workspaceTab === 'prejoining' ? 'Expected DOJ' : 'Date of Joining (DOJ)'}
                    </th>
                    <th className="px-3 py-3">
                      {workspaceTab === 'prejoining' ? 'KYC Readiness' : 'Contract End'}
                    </th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {pagedAssociates.length === 0 ? (
                    <tr>
                      <td colSpan={8} className={`px-4 py-10 text-center ${muted}`}>
                        {workspaceTab === 'prejoining'
                          ? 'No candidates pending Day-1 confirmation. Send an Offer from ATS Tracker or click "Onboard Associate".'
                          : 'No associates match your current filters.'}
                      </td>
                    </tr>
                  ) : (
                    pagedAssociates.map((a) => {
                      const pr = payrollMap.get(a.id);
                      const kitCount = Object.values(a.joiningKitCollected).filter(Boolean).length;
                      const docsCount = Object.values(a.docs).filter(Boolean).length;
                      const kycMissing = hasIncompleteKyc(a);
                      const dLeft = daysUntilIso(a.contractEndDate);
                      return (
                        <tr key={a.id} className={`hover:bg-indigo-500/5 ${selAscIds.includes(a.id) ? 'bg-rose-500/5' : ''}`}>
                          <td className="pl-4 pr-2 py-3.5">
                            <input
                              type="checkbox"
                              aria-label={`Select ${a.fullName}`}
                              checked={selAscIds.includes(a.id)}
                              onChange={(e) =>
                                setSelAscIds((prev) =>
                                  e.target.checked
                                    ? [...prev, a.id]
                                    : prev.filter((id) => id !== a.id)
                                )
                              }
                              className="cursor-pointer"
                            />
                          </td>
                          <td className="px-3 py-3.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold">{a.fullName}</span>
                              {a.empCode ? (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-emerald-400">
                                  {a.empCode}
                                </span>
                              ) : (
                                <span className="rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-violet-300">
                                  {a.applicationRef || 'PENDING-REF'}
                                </span>
                              )}
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                  a.engagementType === 'Transfer'
                                    ? 'bg-teal-500/15 text-teal-400'
                                    : 'bg-indigo-500/15 text-indigo-400'
                                }`}
                              >
                                {a.engagementType}
                              </span>
                              {a.isDnr && (
                                <span
                                  className="rounded bg-rose-600/25 px-1.5 py-0.5 text-[9px] font-extrabold text-rose-300"
                                  title={a.dnrReason}
                                >
                                  DNR
                                </span>
                              )}
                              {workspaceTab === 'confirmed' && kycMissing && (
                                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-400">
                                  KYC Pending
                                </span>
                              )}
                              {pr?.belowMinWage && (
                                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-400">
                                  Basic &lt; MW
                                </span>
                              )}
                              {(a.vpfPercent ?? 0) > 0 && (
                                <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-bold text-indigo-300">
                                  VPF {a.vpfPercent}%
                                </span>
                              )}
                              {a.isInternationalWorker && (
                                <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 text-[9px] font-bold text-fuchsia-300">
                                  IW
                                </span>
                              )}
                              {a.status === 'Maternity Leave' && (
                                <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-bold text-violet-300">
                                  Mat. Leave
                                </span>
                              )}
                              {a.category === 'NAPS Apprentice' && (
                                <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-bold text-teal-300">
                                  NAPS
                                </span>
                              )}
                            </div>
                            <div className={`mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 ${muted}`}>
                              <span>{a.role} • Kit {kitCount}/5 • Bank</span>
                              <PiiValue
                                kind="bank"
                                value={a.bankAccountNumber}
                                fallbackLast4={a.bankAccountLast4}
                                onReveal={() =>
                                  logAudit(activeUser.fullName, `Revealed Bank A/C for ${a.fullName} (${a.empCode || a.applicationRef})`)
                                }
                              />
                              {a.panNumber && (
                                <span className="inline-flex items-center gap-0.5">
                                  • PAN{' '}
                                  <PiiValue
                                    kind="pan"
                                    value={a.panNumber}
                                    onReveal={() =>
                                      logAudit(activeUser.fullName, `Revealed PAN for ${a.fullName} (${a.empCode || a.applicationRef})`)
                                    }
                                  />
                                </span>
                              )}
                              {a.mobileNumber && (
                                <span className="inline-flex items-center gap-0.5 text-cyan-400">
                                  <Phone className="w-2.5 h-2.5" />
                                  <PiiValue
                                    kind="mobile"
                                    value={a.mobileNumber}
                                    onReveal={() =>
                                      logAudit(activeUser.fullName, `Revealed Mobile for ${a.fullName} (${a.empCode || a.applicationRef})`)
                                    }
                                  />
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3.5">
                            <div className="font-semibold">{a.clientName}</div>
                            <div className={muted}>
                              {a.location} ({a.state})
                            </div>
                            {a.poNumber && (
                              <div className={`font-mono text-[10px] ${muted}`}>{a.poNumber}</div>
                            )}
                          </td>
                          <td className="px-3 py-3.5 font-mono">
                            <div className="font-bold">{inr(a.monthlyGross)}</div>
                            <div className="text-indigo-400">
                              Bill: {inr(a.monthlyBillRate)}
                              {pr ? ` (${pr.grossMarginPercent}%)` : ''}
                            </div>
                          </td>
                          <td className="px-3 py-3.5 font-mono">
                            <div className="font-bold text-emerald-400">{a.joiningDate}</div>
                            <div className={`font-sans text-[10px] ${muted}`}>
                              {workspaceTab === 'prejoining'
                                ? 'Target Day-1'
                                : formatTenureBadge(a.joiningDate)}
                            </div>
                          </td>
                          <td className="px-3 py-3.5 font-mono">
                            {workspaceTab === 'prejoining' ? (
                              <div className="font-sans">
                                <span className="font-bold">{docsCount}/5 Docs</span>
                                <div className={`text-[10px] ${muted}`}>Kit {kitCount}/5</div>
                              </div>
                            ) : (
                              <div>
                                <div>{a.contractEndDate}</div>
                                {dLeft !== null && dLeft <= 30 && a.status !== 'Exited' && (
                                  <div className="font-sans text-[10px] font-bold text-amber-400">
                                    {dLeft < 0 ? `Expired ${Math.abs(dLeft)}d ago` : `${dLeft}d left`}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3.5">
                            <StatusPill status={a.status} />
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {workspaceTab === 'prejoining' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmModal({
                                      asc: a,
                                      actualDoj: a.joiningDate || getTodayIso(),
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer whitespace-nowrap"
                                >
                                  <BadgeCheck className="w-3.5 h-3.5" /> Confirm Day-1
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openAssociateModal(a, 'personal')}
                                className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1 text-[11px] font-extrabold text-white cursor-pointer"
                              >
                                360°
                              </button>
                              <ActionMenu
                                label="•••"
                                dark={dark}
                                items={
                                  workspaceTab === 'prejoining'
                                    ? [
                                        {
                                          label: 'Open Letters & Joining Kit',
                                          icon: <FileText className="w-3.5 h-3.5 text-indigo-400" />,
                                          onClick: () => { setStudioAscId(a.id); setStudioSubTab('studio'); setWorkspaceTab('letters'); },
                                        },
                                        {
                                          label: 'Mark Day-1 No-Show',
                                          subtitle: '0 Associate IDs burned',
                                          icon: <UserX className="w-3.5 h-3.5 text-rose-400" />,
                                          onClick: () => markPreJoinerNoShow(a.id, 'Day-1 No-Show'),
                                        },
                                      ]
                                    : [
                                        {
                                          label: 'Digital ID Card',
                                          subtitle: 'Preview & download printable ID',
                                          icon: <BadgeCheck className="w-3.5 h-3.5 text-indigo-400" />,
                                          onClick: () => setIdCardAsc(a),
                                        },
                                        {
                                          label: 'Salary Structure',
                                          icon: <IndianRupee className="w-3.5 h-3.5 text-emerald-400" />,
                                          onClick: () => openAssociateModal(a, 'salary'),
                                        },
                                        {
                                          label: 'KYC Vault, Kit & Letters',
                                          icon: <FileText className="w-3.5 h-3.5 text-cyan-400" />,
                                          onClick: () => { setStudioAscId(a.id); setStudioSubTab('vault'); setWorkspaceTab('letters'); },
                                        },
                                        ...(!a.isDnr
                                          ? [
                                              {
                                                label: 'Flag Do-Not-Rehire (DNR)',
                                                icon: <Ban className="w-3.5 h-3.5 text-rose-400" />,
                                                onClick: () =>
                                                  setDnrFlagModal({
                                                    asc: a,
                                                    reason: 'Absconding / Integrity — Do Not Rehire',
                                                  }),
                                              },
                                            ]
                                          : []),
                                      ]
                                }
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {renderPaginationBar()}
          </div>
        </div>
      )}
      {/* ====================================================================
          TAB 3: DEDICATED SALARY STRUCTURES & BULK REVISIONS WORKSPACE
         ==================================================================== */}
      {workspaceTab === 'salaries' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold flex items-center gap-1.5 text-emerald-400">
                <IndianRupee className="w-4 h-4" /> Salary Structures &amp; Bulk Appraisal / VDA Revision Desk
              </h2>
              <p className={`text-xs ${muted}`}>
                Select associates below to apply Bulk % Increments or Snap Basic+DA to State Minimum Wages at ≥51% CTC
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={filteredAssociates.length === 0}
                onClick={() => {
                  if (selRevIds.length === 0) setSelRevIds(filteredAssociates.map((a) => a.id));
                  setRevMode('vda_snap');
                  setRevReason('State VDA / Minimum Wage Revision');
                  setBulkRevOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 px-3.5 py-2 text-xs font-bold text-amber-300 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Bulk VDA / Min-Wage Snap{' '}
                {selRevIds.length > 0 ? `(${selRevIds.length})` : ''}
              </button>
              <button
                type="button"
                disabled={filteredAssociates.length === 0}
                onClick={() => {
                  if (selRevIds.length === 0) setSelRevIds(filteredAssociates.map((a) => a.id));
                  setRevMode('percent');
                  setRevReason('Annual Appraisal / Increment');
                  setBulkRevOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white shadow cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" /> Bulk Salary Revision{' '}
                {selRevIds.length > 0 ? `(${selRevIds.length})` : ''}
              </button>
            </div>
          </div>
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="pl-4 py-3 w-8">
                      <input
                        type="checkbox"
                        checked={
                          pagedAssociates.length > 0 &&
                          pagedAssociates.every((a) => selRevIds.includes(a.id))
                        }
                        onChange={(e) =>
                          setSelRevIds(e.target.checked ? pagedAssociates.map((a) => a.id) : [])
                        }
                      />
                    </th>
                    <th className="px-3 py-3">Associate &amp; State</th>
                    <th className="px-3 py-3 text-right">Basic + DA</th>
                    <th className="px-3 py-3 text-right">Monthly Gross</th>
                    <th className="px-3 py-3 text-right">Est. NTH</th>
                    <th className="px-3 py-3 text-right">Employer CTC</th>
                    <th className="px-3 py-3">Compliance</th>
                    <th className="px-4 py-3 text-right">Edit</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'} font-mono`}>
                  {pagedAssociates.length === 0 ? (
                    <tr>
                      <td colSpan={8} className={`px-4 py-10 text-center font-sans ${muted}`}>
                        No confirmed associates found.
                      </td>
                    </tr>
                  ) : (
                    pagedAssociates.map((a) => {
                      const pr = payrollMap.get(a.id);
                      const ctc = pr?.totalEmployerCTC ?? 0;
                      const pctCtc = ctc > 0 ? Math.round((a.salaryStructure.basic / ctc) * 100) : 0;
                      return (
                        <tr key={a.id} className="hover:bg-indigo-500/5">
                          <td className="pl-4 py-3">
                            <input
                              type="checkbox"
                              checked={selRevIds.includes(a.id)}
                              onChange={(e) =>
                                setSelRevIds((p) =>
                                  e.target.checked ? [...p, a.id] : p.filter((x) => x !== a.id)
                                )
                              }
                            />
                          </td>
                          <td className="px-3 py-3 font-sans">
                            <div className="font-bold">
                              {a.fullName}{' '}
                              <span className="font-mono font-normal text-indigo-400">({a.empCode})</span>
                            </div>
                            <div className={`text-[11px] ${muted}`}>
                              {a.clientName} • {a.state} ({a.skillLevel})
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right">
                            <div className="font-bold">{inr(a.salaryStructure.basic)}</div>
                            <div className={`text-[10px] ${pctCtc < 51 ? 'text-amber-400' : muted}`}>
                              {pctCtc}% of CTC
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-bold">{inr(a.monthlyGross)}</td>
                          <td className="px-3 py-3 text-right text-emerald-400 font-bold">
                            {inr(pr?.netTakeHome ?? 0)}
                          </td>
                          <td className="px-3 py-3 text-right text-cyan-400 font-extrabold">
                            {inr(ctc)}
                          </td>
                          <td className="px-3 py-3 font-sans">
                            <div className="flex flex-wrap gap-1">
                              {pr?.belowMinWage ? (
                                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-400">
                                  Basic &lt; MW
                                </span>
                              ) : (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                                  MW OK
                                </span>
                              )}
                              {pr?.belowMandatoryHra && (
                                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-400">
                                  HRA Low
                                </span>
                              )}
                              {pr?.below50PctBasic && (
                                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-400">
                                  &lt;51% CTC
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-sans">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setHrRevTicketModal({
                                    asc: a,
                                    proposedGross: Math.round(a.monthlyGross * 1.1),
                                    proposedBillRate: Math.round(a.monthlyBillRate * 1.1),
                                    reason: 'Candidate / Associate requested salary revision',
                                  })
                                }
                                className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[10px] font-bold text-amber-300 cursor-pointer"
                                title="Raise Salary Revision Ticket to Client Portal (applies only after client approval)"
                              >
                                Client Rev Ticket
                              </button>
                              <button
                                type="button"
                                onClick={() => openAssociateModal(a, 'salary')}
                                className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                              >
                                Structure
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
            {renderPaginationBar()}
          </div>
          {/* Immutable Salary Revision History Ledger */}
          <div className={`rounded-2xl border p-4 space-y-2 ${card}`}>
            <div className="text-xs font-extrabold flex items-center gap-1.5 text-emerald-400">
              <RefreshCw className="w-3.5 h-3.5" /> Immutable Salary Revision History ({salaryRevisions.length})
            </div>
            {salaryRevisions.length === 0 ? (
              <div className={`text-xs ${muted}`}>
                No bulk salary revisions logged yet. Select associates above and click "Bulk Salary Revision".
              </div>
            ) : (
              <div className="space-y-1.5 text-xs">
                {salaryRevisions.map((rev) => (
                  <div
                    key={rev.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 ${bdr}`}
                  >
                    <div>
                      <strong>{rev.associateName}</strong>{' '}
                      <span className="font-mono text-indigo-400">({rev.empCode})</span> • {rev.reason} • Eff.{' '}
                      <span className="font-mono">{rev.effectiveDate}</span>
                    </div>
                    <div className="font-mono">
                      CTC {inr(rev.previousCtc)} →{' '}
                      <strong className="text-emerald-400">
                        {inr(rev.revisedCtc)} ({rev.hikePercent >= 0 ? '+' : ''}
                        {rev.hikePercent}%)
                      </strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {/* ====================================================================
          TAB 4: CONTRACT EXTENSIONS, RENEWALS & REDEPLOYMENT HISTORY
         ==================================================================== */}
      {workspaceTab === 'extensions' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold text-amber-400">Expiry Radar:</span>
              {(
                [
                  ['ALL', 'All Contracts'],
                  ['30', '≤ 30 Days'],
                  ['60', '≤ 60 Days'],
                  ['90', '≤ 90 Days'],
                ] as const
              ).map(([w, lbl]) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    setExpiryWindow(w);
                    setPage(1);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                    expiryWindow === w ? 'bg-amber-600 text-white' : `border ${bdr} ${muted}`
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={filteredAssociates.length === 0}
              onClick={() => {
                const targetIds = selExtIds.length > 0 ? selExtIds : filteredAssociates.map((a) => a.id);
                if (selExtIds.length === 0) setSelExtIds(targetIds);
                const clientIds = Array.from(
                  new Set(
                    associates
                      .filter((a) => targetIds.includes(a.id))
                      .map((a) => a.clientId)
                  )
                );
                const poOpts = getClientPoOptions(clientIds);
                setExtPo(poOpts[0]?.poNumber ?? '');
                setBulkExtOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-bold text-white shadow cursor-pointer"
            >
              <Calendar className="w-4 h-4" /> Bulk Contract Extension{' '}
              {selExtIds.length > 0 ? `(${selExtIds.length})` : ''}
            </button>
          </div>
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="pl-4 py-3 w-8">
                      <input
                        type="checkbox"
                        checked={
                          pagedAssociates.length > 0 &&
                          pagedAssociates.every((a) => selExtIds.includes(a.id))
                        }
                        onChange={(e) =>
                          setSelExtIds(e.target.checked ? pagedAssociates.map((a) => a.id) : [])
                        }
                      />
                    </th>
                    <th className="px-3 py-3">Associate &amp; Client</th>
                    <th className="px-3 py-3">Mapped PO / SOW</th>
                    <th className="px-3 py-3">DOJ</th>
                    <th className="px-3 py-3">Contract End Date</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {pagedAssociates.length === 0 ? (
                    <tr>
                      <td colSpan={7} className={`px-4 py-10 text-center ${muted}`}>
                        No contracts match this expiry window.
                      </td>
                    </tr>
                  ) : (
                    pagedAssociates.map((a) => {
                      const dLeft = daysUntilIso(a.contractEndDate);
                      const urgent = dLeft !== null && dLeft <= 30 && a.status !== 'Exited';
                      return (
                        <tr key={a.id} className="hover:bg-indigo-500/5">
                          <td className="pl-4 py-3">
                            <input
                              type="checkbox"
                              checked={selExtIds.includes(a.id)}
                              onChange={(e) =>
                                setSelExtIds((p) =>
                                  e.target.checked ? [...p, a.id] : p.filter((x) => x !== a.id)
                                )
                              }
                            />
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-bold">
                              {a.fullName}{' '}
                              <span className="font-mono font-normal text-indigo-400">({a.empCode})</span>
                            </div>
                            <div className={`text-[11px] ${muted}`}>
                              {a.clientName} • {a.location}
                            </div>
                          </td>
                          <td className="px-3 py-3 font-mono text-indigo-300">{a.poNumber || '—'}</td>
                          <td className="px-3 py-3 font-mono">{a.joiningDate}</td>
                          <td className="px-3 py-3 font-mono">
                            <div className={urgent ? 'text-amber-400 font-extrabold' : 'font-bold'}>
                              {a.contractEndDate}
                            </div>
                            {dLeft !== null && (
                              <div className={`font-sans text-[10px] ${urgent ? 'text-amber-400' : muted}`}>
                                {dLeft < 0 ? `Expired ${Math.abs(dLeft)}d ago` : `${dLeft} days remaining`}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <StatusPill status={a.status} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openRedeployModal(a)}
                                className="rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 px-2.5 py-1 text-[11px] font-bold text-cyan-400 cursor-pointer"
                              >
                                Redeploy
                              </button>
                              <button
                                type="button"
                                onClick={() => openAssociateModal(a, 'extension')}
                                className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                              >
                                Extend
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
            {renderPaginationBar()}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <div className={`rounded-2xl border p-4 space-y-2 ${card}`}>
              <div className="text-xs font-extrabold flex items-center gap-1.5 text-indigo-400">
                <RefreshCw className="w-3.5 h-3.5" /> Contract Extension Ledger ({extensions.length})
              </div>
              {extensions.length === 0 ? (
                <div className={`text-xs ${muted}`}>No extensions recorded yet.</div>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {extensions.map((ex) => (
                    <div key={ex.id} className={`flex flex-wrap justify-between gap-2 rounded-lg border px-3 py-2 ${bdr}`}>
                      <span className="font-bold">
                        {ex.associateName} ({ex.empCode}) •{' '}
                        <span className="font-mono text-indigo-400">{ex.poReference}</span>
                      </span>
                      <span className="font-mono">
                        {ex.previousEndDate} → <strong className="text-emerald-400">{ex.newEndDate}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className={`rounded-2xl border p-4 space-y-2 ${card}`}>
              <div className="text-xs font-extrabold flex items-center gap-1.5 text-cyan-400">
                <ArrowRightLeft className="w-3.5 h-3.5" /> Client Redeployment Ledger — Zero F&amp;F ({redeployments.length})
              </div>
              {redeployments.length === 0 ? (
                <div className={`text-xs ${muted}`}>
                  No client-to-client redeployments recorded yet. Use "Redeploy" to transfer an associate while preserving UAN &amp; Continuity DOJ.
                </div>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {redeployments.map((rd) => (
                    <div key={rd.id} className={`flex flex-wrap justify-between gap-2 rounded-lg border px-3 py-2 ${bdr}`}>
                      <span className="font-bold">
                        {rd.associateName} ({rd.empCode}) • {rd.fromClientName} →{' '}
                        <span className="text-cyan-400">{rd.toClientName}</span>
                      </span>
                      <span className="font-mono text-[11px]">{rd.effectiveDate}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* ====================================================================
          TAB 5: DEDICATED HR LETTER & JOINING KIT STUDIO
         ==================================================================== */}
      {workspaceTab === 'letters' && (() => {
        const selectedStudioAsc =
          associates.find((a) => a.id === studioAscId) ?? associates[0] ?? null;
        if (!selectedStudioAsc) {
          return (
            <div className={`rounded-2xl border border-dashed p-12 text-center space-y-2 ${card}`}>
              <FileText className="w-8 h-8 text-indigo-400 mx-auto" />
              <div className="text-sm font-extrabold">No Associates Available for Letter Studio</div>
              <p className={`text-xs ${muted}`}>
                Onboard an associate or move an ATS candidate to Pre-Joining to generate auto-filled Offers, Appointment Letters &amp; Joining Kits.
              </p>
            </div>
          );
        }
        const isPre = selectedStudioAsc.status === 'Pre-Joining';
        return (
          <div className="space-y-4">
            <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${card}`}>
              <div>
                <div className="text-sm font-extrabold text-indigo-400 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" /> Apxio HR Letter, Joining Kit &amp; Document Vault Studio
                </div>
                <p className={`text-xs ${muted}`}>
                  Select any Pre-Joining or Confirmed associate to manage Letters, 5-Form Joining Kit &amp; KYC Document Vault
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className={`inline-flex rounded-xl border p-1 text-xs ${bdr}`}>
                  <button
                    type="button"
                    onClick={() => setStudioSubTab('studio')}
                    className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                      studioSubTab === 'studio' ? 'bg-indigo-600 text-white shadow' : muted
                    }`}
                  >
                    Letters &amp; Joining Kit
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudioSubTab('vault')}
                    className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                      studioSubTab === 'vault' ? 'bg-indigo-600 text-white shadow' : muted
                    }`}
                  >
                    Document Vault (KYC)
                  </button>
                </div>
              <SearchableSelect
                ariaLabel="Search Associate for Letter Studio"
                value={selectedStudioAsc.id}
                onChange={setStudioAscId}
                dark={dark}
                searchPlaceholder="Search ID, Name, Mobile, AppRef or Client..."
                className="w-full sm:w-80"
                options={associates.map((a) => ({
                  value: a.id,
                  label: `${a.fullName} (${a.empCode || a.applicationRef || 'Pre-Join'})`,
                  sublabel: `${a.clientName} • ${a.mobileNumber ? `+91 ${a.mobileNumber}` : a.state}`,
                  badge: a.status,
                }))}
              />
              </div>
            </div>
              {/* Pending Client Letter Requests & Associate Discrepancy Flags Queue */}
              {letterWorkflowRecords.filter((r) => r.status === 'Requested' || r.status === 'Discrepancy Flagged' || r.status === 'Rejected' || r.status === 'Revision Requested').length > 0 && (
                <div className="lg:col-span-2 rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4 space-y-2.5 text-xs">
                  <div className="font-extrabold text-amber-300 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Pending Letter Requests &amp; Discrepancy Queue (
                      {letterWorkflowRecords.filter((r) => r.status === 'Requested' || r.status === 'Discrepancy Flagged' || r.status === 'Rejected' || r.status === 'Revision Requested').length})
                    </span>
                    <span className={`font-normal text-[10px] ${muted}`}>
                      Edit &amp; Issue/Re-issue updates associate ESS automatically
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {letterWorkflowRecords
                      .filter((r) => r.status === 'Requested' || r.status === 'Discrepancy Flagged' || r.status === 'Rejected' || r.status === 'Revision Requested')
                      .map((wf) => {
                        const targetAsc = associates.find((a) => a.id === wf.associateId);
                        return (
                          <div key={wf.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${card}`}>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold">{wf.associateName}</span>
                                <span className="font-mono text-[10px] text-indigo-400">({wf.empCodeOrRef})</span>
                                <span className="font-semibold text-cyan-300">• {wf.letterTitle}</span>
                                <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                                  wf.status === 'Discrepancy Flagged' || wf.status === 'Rejected'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-amber-500/20 text-amber-300'
                                }`}>
                                  {wf.status} {wf.version > 0 ? `(v${wf.version})` : ''}
                                </span>
                              </div>
                              <div className={`text-[10px] mt-0.5 ${muted}`}>
                                {wf.status === 'Requested'
                                  ? `Requested by ${wf.requestedBy || 'Client'} on ${wf.requestedOn}: ${wf.requestNote || 'No note'}`
                                  : wf.status === 'Revision Requested'
                                  ? `Client revision note${wf.linkedFlagTicketNo ? ` (${wf.linkedFlagTicketNo})` : ''}: ${wf.clientReviewNote || 'Revision requested'}`
                                  : `Associate note (${wf.respondedOn || ''}): ${wf.associateNote || 'Correction requested'}`}
                              </div>
                            </div>
                            {targetAsc && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openDocumentStudio(targetAsc, true, wf.letterKey)}
                                  className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                                >
                                  Review &amp; Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const office = getClientBillingOffice(targetAsc.clientId);
                                    const rawTpl = isCustomLetterKey(wf.letterKey)
                                      ? customLetterTemplates.find((t) => `custom:${t.id}` === wf.letterKey)?.bodyTemplate ??
                                        wf.issuedText ??
                                        ''
                                      : letterTemplates[wf.letterKey as LetterTemplateKey];
                                    const txt = renderAutoFilledLetter(
                                      rawTpl,
                                      targetAsc,
                                      clients,
                                      fnfs,
                                      activeCycle,
                                      minWagesConfig.table,
                                      office
                                    );
                                    if (wf.letterKey === 'offer' && targetAsc.status === 'Pre-Joining') {
                                      resolveOfferRevision({
                                        recordId: wf.id,
                                        associateId: targetAsc.id,
                                        issuedBy: activeUser.fullName,
                                        issuedText: txt,
                                        note:
                                          wf.status === 'Revision Requested'
                                            ? 'Revised offer submitted for client approval'
                                            : `Resolved candidate ${wf.status.toLowerCase()} — sent v${wf.version + 1} for client approval`,
                                      });
                                      if (wf.linkedFlagTicketNo) {
                                        const linkedFlag = flags.find((f) => f.ticketNo === wf.linkedFlagTicketNo);
                                        if (linkedFlag) {
                                          updateFlagStatus(linkedFlag.id, 'Resolved', 'Revised offer submitted to Client Portal for final approval.');
                                        }
                                      }
                                      toast(
                                        `Offer v${wf.version + 1} Sent to Client Review`,
                                        `Awaiting ${targetAsc.clientName} approval before releasing to ${targetAsc.fullName}'s ESS.`
                                      );
                                      return;
                                    }
                                    const issued = issueOrReissueLetter({
                                      recordId: wf.id,
                                      associateId: targetAsc.id,
                                      empCodeOrRef: targetAsc.empCode || targetAsc.applicationRef || 'DRAFT',
                                      associateName: targetAsc.fullName,
                                      clientId: targetAsc.clientId,
                                      clientName: targetAsc.clientName,
                                      letterKey: wf.letterKey,
                                      letterTitle: wf.letterTitle,
                                      issuedBy: activeUser.fullName,
                                      issuedText: txt,
                                      note: wf.version > 0 ? 'Resolved discrepancy & re-issued' : 'Issued against client request',
                                    });
                                    toast(
                                      `Issued ${wf.letterTitle} (v${issued.version})`,
                                      `Now visible to ${targetAsc.fullName} in Associate ESS (${issued.status}).`
                                    );
                                  }}
                                  className={`rounded-lg px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer ${
                                    wf.letterKey === 'offer' && targetAsc.status === 'Pre-Joining'
                                      ? 'bg-indigo-600 hover:bg-indigo-500'
                                      : 'bg-emerald-600 hover:bg-emerald-500'
                                  }`}
                                >
                                  {wf.letterKey === 'offer' && targetAsc.status === 'Pre-Joining'
                                    ? `Send v${wf.version + 1} to Client`
                                    : wf.version > 0
                                    ? `Re-issue v${wf.version + 1}`
                                    : 'Issue to ESS'}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}
            {studioSubTab === 'vault' ? (
              <DocumentVaultPanel
                dark={dark}
                member={selectedStudioAsc}
                mode="admin"
                canApprove={
                  activeUser.role === 'Super Admin' ||
                  activeUser.role === 'HR Head' ||
                  activeUser.role === 'HR Ops'
                }
                scopeLabel="Associate"
                linkedModule="associates"
                clientLabel={selectedStudioAsc.clientName}
                onSyncDocFlag={(docKey, checked) =>
                  setAssociates((prev) =>
                    prev.map((a) =>
                      a.id === selectedStudioAsc.id
                        ? { ...a, docs: { ...a.docs, [docKey]: checked } }
                        : a
                    )
                  )
                }
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {renderKitAndLettersSuite(selectedStudioAsc, {
                  isPre,
                  onToggleKit: (docKey, checked) =>
                    setAssociates((prev) =>
                      prev.map((a) =>
                        a.id === selectedStudioAsc.id
                          ? {
                              ...a,
                              joiningKitCollected: {
                                ...a.joiningKitCollected,
                                [docKey]: checked,
                              },
                            }
                          : a
                      )
                    ),
                })}
              </div>
            )}
          </div>
        );
      })()}
      {redeployAsc && (
        <AssociateRedeployModal
          dark={dark}
          associate={redeployAsc}
          clients={clients}
          onClose={() => setRedeployAsc(null)}
          onConfirm={(payload) => {
            redeployAssociate(payload);
            setRedeployAsc(null);
          }}
        />
      )}
      {/* BULK SALARY REVISION MODAL (SHARED COMPONENT) */}
      {bulkRevOpen && (
        <BulkSalaryRevisionModal
          dark={dark}
          members={associates}
          initialSelectedIds={selRevIds}
          minWagesTable={minWagesConfig.table}
          allowMemberSelection={false}
          showClientBillingOptions
          initialMode={revMode}
          initialReason={revReason}
          entityNoun="Associate"
          onClose={() => setBulkRevOpen(false)}
          onSubmit={(payload) => {
            if (payload.routeToClient) {
              const queued: Parameters<typeof enqueueSalaryRevisions>[0] = [];
              const directIds: string[] = [];
              const rd = payload.componentAdjustments;
              associates
                .filter((a) => payload.selectedIds.includes(a.id))
                .forEach((a) => {
                  const mult = payload.mode === 'percent' ? 1 + payload.hikePercent / 100 : 1;
                  const nb =
                    payload.mode === 'detailed'
                      ? Math.max(0, Math.round(rd.basicMode === 'pct' ? a.salaryStructure.basic * (1 + rd.basicDelta / 100) : a.salaryStructure.basic + rd.basicDelta))
                      : Math.round(a.salaryStructure.basic * mult);
                  const nh =
                    payload.mode === 'detailed'
                      ? Math.max(0, Math.round(rd.hraMode === 'pct' ? a.salaryStructure.hra * (1 + rd.hraDelta / 100) : a.salaryStructure.hra + rd.hraDelta))
                      : Math.round(a.salaryStructure.hra * mult);
                  const ns =
                    payload.mode === 'detailed'
                      ? Math.max(0, Math.round(rd.specialMode === 'pct' ? a.salaryStructure.specialAllowance * (1 + rd.specialDelta / 100) : a.salaryStructure.specialAllowance + rd.specialDelta))
                      : Math.round(a.salaryStructure.specialAllowance * mult);
                  const custSum = a.salaryStructure.customComponents.reduce((s, c) => s + c.amount, 0);
                  const nextGross = nb + nh + ns + custSum;
                  const billMult =
                    payload.mode === 'detailed'
                      ? 1 + rd.billRateHikePct / 100
                      : payload.mode === 'percent'
                      ? 1 + payload.hikePercent / 100
                      : nextGross > a.monthlyGross && a.monthlyGross > 0
                      ? nextGross / a.monthlyGross
                      : 1;
                  const nextBill = Math.max(a.monthlyBillRate, Math.round(a.monthlyBillRate * billMult));
                  if (nextBill > a.monthlyBillRate) {
                    queued.push({
                      clientId: a.clientId,
                      clientName: a.clientName,
                      associateId: a.id,
                      empCode: a.empCode || a.applicationRef || 'EMP',
                      associateName: a.fullName,
                      state: a.state,
                      skillLevel: a.skillLevel,
                      effectiveCycle: activeCycle,
                      modeLabel: payload.mode === 'percent' ? `+${payload.hikePercent}% Appraisal` : payload.mode === 'detailed' ? 'Detailed Revision' : 'VDA Snap',
                      reason: payload.reason || 'Salary Revision',
                      requestedBy: activeUser.fullName,
                      oldBasic: a.salaryStructure.basic,
                      oldHra: a.salaryStructure.hra,
                      oldSpecial: a.salaryStructure.specialAllowance,
                      oldGross: a.monthlyGross,
                      oldBillRate: a.monthlyBillRate,
                      newBasic: nb,
                      newHra: nh,
                      newSpecial: ns,
                      newGross: nextGross,
                      newBillRate: nextBill,
                      billRateDelta: nextBill - a.monthlyBillRate,
                    });
                  } else {
                    directIds.push(a.id);
                  }
                });
              if (directIds.length > 0) {
                applyBulkSalaryRevision({
                  ids: directIds,
                  mode: payload.mode,
                  hikePercent: payload.hikePercent,
                  basicPctOfCtc: payload.basicPctOfCtc,
                  effectiveDate: payload.effectiveDate,
                  reason: payload.reason,
                  ...(payload.mode === 'detailed' ? { componentAdjustments: payload.componentAdjustments } : {}),
                });
              }
              if (queued.length > 0) {
                enqueueSalaryRevisions(queued);
                logAudit(activeUser.fullName, `Routed ${queued.length} bill-rate-increasing appraisal(s) to Client Portal Approval Queue (${activeCycle})`);
                toast('Routed to Client Portal', `${queued.length} bill-rate revision(s) sent to Client Portal for formal sign-off.`);
              }
            } else {
              applyBulkSalaryRevision({
                ids: payload.selectedIds,
                mode: payload.mode,
                hikePercent: payload.hikePercent,
                basicPctOfCtc: payload.basicPctOfCtc,
                effectiveDate: payload.effectiveDate,
                reason: payload.reason,
                ...(payload.mode === 'detailed' ? { componentAdjustments: payload.componentAdjustments } : {}),
              });
            }
            setBulkRevOpen(false);
            setSelRevIds([]);
          }}
        />
      )}
      {dnrFlagModal && (
        <AssociateDnrFlagModal
          dark={dark}
          associate={dnrFlagModal.asc}
          initialReason={dnrFlagModal.reason}
          onClose={() => setDnrFlagModal(null)}
          onConfirm={(ascId, reason) => {
            flagAssociateDnr(ascId, reason);
            setDnrFlagModal(null);
          }}
        />
      )}
      {dnrWatchlistOpen && (
        <AssociateDnrWatchlistModal
          dark={dark}
          dnrList={dnrList}
          onClose={() => setDnrWatchlistOpen(false)}
          onRemove={removeDnr}
        />
      )}
      {/* DAY-1 CONFIRMATION MODAL */}
      {confirmModal && (() => {
        const a = confirmModal.asc;
        const panOk = validatePan(a.panNumber, 'individual').valid;
        const bankOk = validateBankAccount(a.bankAccountNumber ?? '').valid && validateIfsc(a.ifscCode).valid;
        const offerWf = getLetterWf(a.id, 'offer');
        const offerOk = Boolean(offerWf && (offerWf.status === 'Accepted' || offerWf.status === 'Issued'));
        const docsDone = Object.values(a.docs).filter(Boolean).length;
        const missingCount = [panOk, bankOk, offerOk, docsDone >= 2].filter((x) => !x).length;
        const mappedCli = clients.find((c) => c.id === a.clientId);
        const mappedPo = mappedCli?.workLocations
          .flatMap((l) => l.pos)
          .find((p) => p.poNumber.toLowerCase() === (a.poNumber || '').trim().toLowerCase());
        const poDays = mappedPo ? daysUntilIso(mappedPo.poExpiryDate) : null;
        const confirmNameParts = getPartsForAssociate(a.id, a.fullName);
        const nameBlocked = isOnboardingBlockedByName(a.id, a.fullName);
        const confirmNameRec = getNameApprovalRec(a.id);
        return (
        <Modal
          title="Confirm Day-1 Joining & Allot Associate ID"
          subtitle={`${a.fullName} • Ref: ${a.applicationRef || 'Direct'}`}
          onClose={() => setConfirmModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          {/* 4-Point Day-1 Readiness Gate */}
          <div className={`rounded-xl border p-3 space-y-2 text-xs ${missingCount > 0 ? 'border-amber-500/40 bg-amber-500/10' : 'border-emerald-500/40 bg-emerald-500/10'}`}>
            <div className={`font-extrabold flex items-center justify-between ${missingCount > 0 ? 'text-amber-300' : 'text-emerald-400'}`}>
              <span>Day-1 Readiness Gate</span>
              <span>{4 - missingCount}/4 Ready</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <div className={offerOk ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                {offerOk ? '✓' : '⚠'} Offer {offerWf?.status === 'Accepted' ? 'e-Signed' : offerWf ? 'Issued' : 'Not Issued'}
              </div>
              <div className={panOk ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                {panOk ? '✓' : '⚠'} PAN {panOk ? 'Valid' : 'Pending'}
              </div>
              <div className={bankOk ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                {bankOk ? '✓' : '⚠'} Bank + IFSC {bankOk ? 'Valid' : 'Missing'}
              </div>
              <div className={docsDone >= 2 ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                {docsDone >= 2 ? '✓' : '⚠'} KYC Docs ({docsDone}/5)
              </div>
            </div>
            {poDays !== null && poDays <= 30 && (
              <div className="text-[10px] font-bold text-rose-300 pt-1 border-t border-amber-500/30">
                ⚠ Mapped PO ({a.poNumber}) {poDays < 0 ? `expired ${Math.abs(poDays)}d ago` : `expires in ${poDays}d`} — verify renewal PO before deployment.
              </div>
            )}
            {nameBlocked && (
              <div className="rounded-lg border border-rose-500/50 bg-rose-500/15 p-2.5 text-[11px] text-rose-200 space-y-2 mt-1">
                <div>
                  <strong>Onboarding Blocked — Missing Middle / Last Name:</strong>{' '}
                  {confirmNameRec?.linkedFlagTicketNo
                    ? `Escalation ${confirmNameRec.linkedFlagTicketNo} pending Super Admin approval.`
                    : 'Super Admin exception approval is mandatory before Day-1 confirmation.'}
                </div>
                {activeUser.role === 'Super Admin' ? (
                  <button
                    type="button"
                    onClick={() => {
                      approveNameException(a.id, confirmNameParts, activeUser.fullName, getTodayIso());
                      toast('Super Admin Exception Granted', `${a.fullName} unlocked for Day-1 onboarding.`);
                    }}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1 text-[10px] font-bold text-white cursor-pointer"
                  >
                    Approve Name Exception (Super Admin)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const flg = raiseFlag({
                        channel: 'Internal Flag',
                        category: 'BGV / Document Discrepancy',
                        priority: 'High',
                        title: `Super Admin Name Approval Needed: ${a.fullName} (${a.applicationRef || 'PRE-JOIN'})`,
                        description: `Candidate missing Middle Name (${confirmNameParts.middleName || 'Empty'}) or Last Name (${confirmNameParts.lastName || 'Empty'}). Super Admin approval required for Day-1 onboarding.`,
                        assignedToRole: 'Super Admin',
                        linkedModule: 'associates',
                        linkedEntityRef: a.applicationRef || a.empCode,
                        linkedEntityName: a.fullName,
                        clientName: a.clientName,
                      });
                      markNameExceptionRequested(a.id, confirmNameParts, flg.ticketNo, getTodayIso());
                      toast('Escalated to Super Admin', `Ticket ${flg.ticketNo} raised for Name Exception approval.`);
                    }}
                    className="rounded-lg bg-amber-600 hover:bg-amber-500 px-3 py-1 text-[10px] font-bold text-white cursor-pointer"
                  >
                    Request Super Admin Approval
                  </button>
                )}
              </div>
            )}
          </div>
          <div className={`rounded-xl border p-3.5 space-y-2 ${bdr}`}>
            <div className="flex justify-between">
              <span className={muted}>Mobile Number:</span>
              <span className="font-mono text-cyan-400">+91 {confirmModal.asc.mobileNumber || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className={muted}>Application Ref:</span>
              <span className="font-mono font-bold text-indigo-400">{confirmModal.asc.applicationRef || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className={muted}>Permanent Associate ID to Allot:</span>
              <span className="font-mono font-extrabold text-emerald-400">
                {idSequences.lastAssociateSeq + 1}
              </span>
            </div>
          </div>
          <div>
            <label className={fieldLabelCls}>Actual Date of Joining (Day-1 Verified) *</label>
            <DatePicker
              value={confirmModal.actualDoj}
              onChange={(iso) => setConfirmModal({ ...confirmModal, actualDoj: iso })}
              dark={dark}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConfirmModal(null)}
              className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={nameBlocked}
              onClick={() => {
                if (nameBlocked) return;
                confirmDay1Joining(confirmModal.asc.id, confirmModal.actualDoj);
                setConfirmModal(null);
                setWorkspaceTab('confirmed');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed px-4 py-2 font-bold text-white cursor-pointer"
            >
              <BadgeCheck className="w-4 h-4" /> Confirm Day-1 &amp; Mint {idSequences.lastAssociateSeq + 1}
            </button>
          </div>
        </Modal>
        );
      })()}
      {/* ====================================================================
          ASSOCIATE 360° 6-TAB MODAL (WITH DNR CHECK, DOB/ADDRESS & STATUSES)
         ==================================================================== */}
      {ascModal.open && (() => {
        const mappedCli = clients.find((c) => c.id === ascForm.clientId) ?? clients[0];
        if (!mappedCli) return null;
        const mappedLoc =
          mappedCli.workLocations.find((l) => l.label === ascForm.location) ??
          mappedCli.workLocations[0];
        const availablePos = mappedLoc?.pos ?? [];
        const ins = getInsuranceSummary(mappedCli.insurance);
        const structGross = sumStructure(ascForm.salaryStructure);
        const minWageFloor = (minWagesConfig.table[ascForm.state] ?? DEFAULT_MIN_WAGES_TABLE[ascForm.state])[ascForm.skillLevel];
        const mandatoryHra = getMandatoryHra(ascForm.state, ascForm.salaryStructure.basic);
        const stateHraAct = MANDATORY_HRA_RULES[ascForm.state];
        const dnrHit = !ascModal.editId
          ? checkDnrMatch(ascForm.mobileNumber, ascForm.panNumber)
          : null;
        const panStatus = validatePan(ascForm.panNumber, 'individual');
        const uanStatus = validateUan(ascForm.uanNumber);
        const bankAccStatus = validateBankAccount(ascForm.bankAccountNumber ?? '');
        const ifscStatus = validateIfsc(ascForm.ifscCode);
        const lvRec = leavesMap[ascForm.id] ?? {
          clUsed: 0,
          slUsed: 0,
          elUsed: 0,
          pendingRequests: 0,
          lastLeaveDate: '—',
        };
        const clQuota = mappedCli.leavePolicy.casualLeaves;
        const slQuota = mappedCli.leavePolicy.sickLeaves;
        const elQuota = mappedCli.leavePolicy.earnedLeaves;
        const clBal = Math.max(0, clQuota - lvRec.clUsed);
        const slBal = Math.max(0, slQuota - lvRec.slUsed);
        const elBal = Math.max(0, elQuota - lvRec.elUsed);
        const fullMonthStatutoryWage = Math.round(
          calculateCodeWages(
            buildSalaryComponentsForCodeWages({ ...ascForm, monthlyGross: structGross }, 1),
            {
              treatSpecialAllowanceAs: mappedCli.leavePolicy?.codeWageTreatSpecialAs,
              includeJKInRemunerationCap: mappedCli.leavePolicy?.codeWageIncludeJKInCap,
            }
          ).codeWages
        );
        const statutoryBonusEligible = fullMonthStatutoryWage <= STATUTORY_2026.BONUS_ELIGIBILITY_WAGE;
        const esicLimit = ascForm.isPwd
          ? STATUTORY_2026.ESIC_PWD_CEILING
          : STATUTORY_2026.ESIC_GENERAL_CEILING;
        const todayIso = getTodayIso();
        const isEsicLockedActive = Boolean(
          ascForm.esicLockedUntil && ascForm.esicLockedUntil >= todayIso
        );
        const isDirectlyEsicCovered = fullMonthStatutoryWage > 0 && fullMonthStatutoryWage <= esicLimit;
        const cycleDays = CYCLE_META[activeCycle].daysInMonth;
        const livePreviewPr = computePayroll(
          {
            ...ascForm,
            monthlyGross: structGross,
            insuranceMonthlyCost: ins.total,
            payableDays: cycleDays,
            billableDays: cycleDays,
            totalDays: cycleDays,
            overtimeHours: 0,
            arrearsAmount: 0,
          },
          activeCycle,
          undefined,
          minWagesConfig.table
        );
        const liveBasicPctCtc =
          livePreviewPr.totalEmployerCTC > 0
            ? Math.round((ascForm.salaryStructure.basic / livePreviewPr.totalEmployerCTC) * 100)
            : 0;
        const belowMinWage = ascForm.salaryStructure.basic < minWageFloor;
        const belowMandatoryHra = mandatoryHra > 0 && ascForm.salaryStructure.hra < mandatoryHra;
        const floorPctPreview = Math.max(50, readMasterRules().statutory.basicPctOfCtcFloor || 51);
        const below51Ctc =
          livePreviewPr.totalEmployerCTC > 0 &&
          ascForm.salaryStructure.basic < Math.floor(livePreviewPr.totalEmployerCTC * (floorPctPreview / 100));
        const internalMarginAmt = ascForm.monthlyBillRate - livePreviewPr.totalEmployerCTC;
        const internalMarginPct =
          ascForm.monthlyBillRate > 0
            ? Number(((internalMarginAmt / ascForm.monthlyBillRate) * 100).toFixed(1))
            : 0;
        const nomPct = ascForm.familyMembers
          .filter((f) => f.isNominee)
          .reduce((s, f) => s + (Number(f.nomineePercent) || 0), 0);
        const isPreJoiningProfile = ascModal.editId
          ? ascForm.status === 'Pre-Joining'
          : onboardAsPreJoining;
        const suggestedBill = calcSuggestedBillRate(
          { ...ascForm, monthlyGross: structGross, insuranceMonthlyCost: ins.total },
          mappedCli,
          activeCycle,
          fnfLwdMap.get(ascForm.id),
          minWagesConfig.table
        );
        const epfCeiling = getEpfoCeiling(activeCycle);
        const insItems = [
          mappedCli.insurance.gmcEnabled && {
            title: 'Group Medical Cover (GMC)',
            detail: `${mappedCli.insurance.gmcSumInsured} • Cashless hospitalization cover from DOJ`,
            monthly: mappedCli.insurance.gmcPremium,
          },
          mappedCli.insurance.gpaEnabled && {
            title: 'Group Personal Accident (GPA)',
            detail: '24×7 accidental death & permanent disability protection',
            monthly: mappedCli.insurance.gpaPremium,
          },
          mappedCli.insurance.wcEnabled && !isAssociateEsicApplicable(ascForm, activeCycle) && {
            title: 'Employee Compensation (EC)',
            detail: "Statutory workplace injury cover (non-ESIC associates only)",
            monthly: mappedCli.insurance.wcPremium,
          },
          mappedCli.insurance.gtlEnabled && {
            title: 'Group Term Life (GTL)',
            detail: 'Group term life insurance benefit for nominated family members',
            monthly: mappedCli.insurance.gtlPremium,
          },
        ].filter(Boolean) as { title: string; detail: string; monthly: number }[];
        return (
          <Modal
            title={
              ascModal.editId
                ? `Associate 360° — ${ascForm.fullName} (${ascForm.empCode || ascForm.applicationRef || 'Pre-Joining'})`
                : 'Onboard New Associate'
            }
            onClose={() => setAscModal({ open: false, editId: null, tab: 'personal' })}
            dark={dark}
            maxW="max-w-3xl"
          >
            <form onSubmit={saveAssociate} className="space-y-4">
              {(() => {
                const hold = isClientCreditHold(ascForm.clientId);
                if (!hold.hold) return null;
                return (
                  <div className="rounded-xl border border-rose-500/60 bg-rose-500/15 p-3 text-xs text-rose-200 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-extrabold text-rose-300">CLIENT ON CREDIT HOLD — {mappedCli.name}</div>
                      <div>{hold.reason}. Obtain Finance Checker clearance before deploying additional headcount.</div>
                    </div>
                  </div>
                );
              })()}
              {dnrHit && (
                <div className="rounded-xl border border-rose-500/60 bg-rose-500/15 p-3 text-xs text-rose-200 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-extrabold text-rose-300">
                      DO-NOT-REHIRE (DNR) MATCH DETECTED — {dnrHit.fullName}
                    </div>
                    <div>
                      Matches DNR Watchlist (Flagged {dnrHit.flaggedOn}): <strong>{dnrHit.reason}</strong>. Verify with Compliance before proceeding.
                    </div>
                  </div>
                </div>
              )}
              {!ascModal.editId && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setOnboardAsPreJoining(true)}
                    className={`rounded-xl border p-2.5 text-left cursor-pointer ${
                      onboardAsPreJoining
                        ? 'border-violet-500 bg-violet-500/15 text-violet-200'
                        : `${bdr} ${muted}`
                    }`}
                  >
                    <div className="font-extrabold text-xs">1. Pre-Joining / Offer Phase (Recommended)</div>
                    <div className="text-[10px] opacity-80">
                      Mints <span className="font-mono">APP-YYMM-N</span> • Associate ID allotted on Day-1
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnboardAsPreJoining(false)}
                    className={`rounded-xl border p-2.5 text-left cursor-pointer ${
                      !onboardAsPreJoining
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                        : `${bdr} ${muted}`
                    }`}
                  >
                    <div className="font-extrabold text-xs">2. Direct Confirmed Joiner (Instant ID)</div>
                    <div className="text-[10px] opacity-80">
                      Mints Associate ID <span className="font-mono font-bold">{idSequences.lastAssociateSeq + 1}</span> now
                    </div>
                  </button>
                </div>
              )}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['personal', 'Personal, DOJ & Bank'],
                    ['insurance', 'Insurance & Benefits'],
                    ['family', 'Family & Nominee'],
                    ['salary', 'Salary Structure'],
                    ...(ascModal.editId && ascForm.status !== 'Pre-Joining'
                      ? ([['extension', 'Contract & Extension']] as const)
                      : []),
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    type="button"
                    key={k}
                    onClick={() => setAscModal((m) => ({ ...m, tab: k }))}
                    className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                      ascModal.tab === k ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              {ascModal.editId &&
                ascForm.status !== 'Pre-Joining' &&
                ascForm.status !== 'Onboarding' &&
                isCycleLocked && (
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                      activeUser.role === 'Super Admin'
                        ? 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                        : 'border-cyan-500/45 bg-cyan-500/10 text-cyan-200'
                    }`}
                  >
                    {activeUser.role === 'Super Admin'
                      ? `Payroll Locked (${activeCycle}) — Super Admin Override Active. All profile & salary fields editable.`
                      : `Payroll Locked (${activeCycle}) — HR Ops can edit Personal, Family, KYC Vault & Letters freely. Salary, Bank & Statutory fields require Super Admin or switching to an open cycle.`}
                  </div>
                )}
              {/* TAB 1: PERSONAL, DOJ, ADDRESS & STRICT KYC / FULL BANK */}
              {ascModal.tab === 'personal' && (
                <div className="space-y-3">
                  <details open className={`rounded-xl border overflow-hidden ${bdr}`}>
                    <summary className={`px-3.5 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-400 cursor-pointer select-none flex items-center justify-between ${dark ? 'bg-slate-900/60' : 'bg-slate-50/80'}`}>
                      <span>1. Identity, Role &amp; Residential Address</span>
                      <span className={`font-sans normal-case font-semibold text-[10px] ${muted}`}>Click to collapse/expand</span>
                    </summary>
                    <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className={fieldLabelCls}>First Name *</label>
                        <input
                          required
                          placeholder="e.g. Rohan"
                          value={nameParts.firstName}
                          onChange={(e) => {
                            const nextParts = { ...nameParts, firstName: e.target.value };
                            setNameParts(nextParts);
                            setAscForm({ ...ascForm, fullName: composeFullName(nextParts) });
                          }}
                          className={`w-full rounded-xl border px-3 py-2 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 ${inp}`}
                        />
                      </div>
                      <div>
                        <label className={fieldLabelCls}>Middle Name *</label>
                        <input
                          placeholder="e.g. Rajesh"
                          value={nameParts.middleName}
                          onChange={(e) => {
                            const nextParts = { ...nameParts, middleName: e.target.value };
                            setNameParts(nextParts);
                            setAscForm({ ...ascForm, fullName: composeFullName(nextParts) });
                          }}
                          className={`w-full rounded-xl border px-3 py-2 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 ${inp}`}
                        />
                      </div>
                      <div>
                        <label className={fieldLabelCls}>Last Name *</label>
                        <input
                          placeholder="e.g. Vishwakarma"
                          value={nameParts.lastName}
                          onChange={(e) => {
                            const nextParts = { ...nameParts, lastName: e.target.value };
                            setNameParts(nextParts);
                            setAscForm({ ...ascForm, fullName: composeFullName(nextParts) });
                          }}
                          className={`w-full rounded-xl border px-3 py-2 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 ${inp}`}
                        />
                      </div>
                    </div>
                    {requiresSuperAdminNameApproval(nameParts) && (() => {
                      const rec = getNameApprovalRec(ascForm.id);
                      const approved = Boolean(rec?.superAdminApproved);
                      return (
                        <div
                          className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                            approved
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                              : 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                          }`}
                        >
                          <div>
                            {approved ? (
                              <span>
                                <strong>✓ Super Admin Name Exception Approved</strong> by {rec?.approvedBy} on {rec?.approvedOn} — onboarding unlocked.
                              </span>
                            ) : (
                              <span>
                                <strong>Super Admin Approval Required:</strong> Middle Name or Last Name is missing. Onboarding / Day-1 confirmation is gated until Super Admin approves.
                                {rec?.linkedFlagTicketNo ? ` (Ticket ${rec.linkedFlagTicketNo} raised)` : ''}
                              </span>
                            )}
                          </div>
                          {!approved && (
                            activeUser.role === 'Super Admin' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  approveNameException(ascForm.id, nameParts, activeUser.fullName, getTodayIso());
                                  toast('Name Exception Approved', `Super Admin unlocked onboarding for ${composeFullName(nameParts) || 'candidate'}.`);
                                }}
                                className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1 text-[10px] font-bold text-white cursor-pointer shrink-0"
                              >
                                Approve Exception (Super Admin)
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  const nm = composeFullName(nameParts) || 'Unnamed Candidate';
                                  const flg = raiseFlag({
                                    channel: 'Internal Flag',
                                    category: 'BGV / Document Discrepancy',
                                    priority: 'High',
                                    title: `Super Admin Name Approval Needed: ${nm}`,
                                    description: `Missing Middle Name (${nameParts.middleName || 'Empty'}) or Last Name (${nameParts.lastName || 'Empty'}). Approval required for onboarding.`,
                                    assignedToRole: 'Super Admin',
                                    linkedModule: 'associates',
                                    linkedEntityRef: ascForm.applicationRef || ascForm.empCode || ascForm.id,
                                    linkedEntityName: nm,
                                    clientName: mappedCli.name,
                                  });
                                  markNameExceptionRequested(ascForm.id, nameParts, flg.ticketNo, getTodayIso());
                                  toast('Requested Super Admin Approval', `Escalated ${nm} via Ticket ${flg.ticketNo}.`);
                                }}
                                className="rounded-lg bg-amber-600 hover:bg-amber-500 px-3 py-1 text-[10px] font-bold text-white cursor-pointer shrink-0"
                              >
                                Request Super Admin Approval
                              </button>
                            )
                          )}
                        </div>
                      );
                    })()}
                  </div>
                  {ascModal.editId && ascForm.status !== 'Pre-Joining' && (
                    <div>
                      <label className={fieldLabelCls}>
                        {activeUser.role === 'Super Admin'
                          ? 'Associate ID (Auto / Super Admin Custom)'
                          : 'Associate ID (Auto-Allotted)'}
                      </label>
                      <input
                        value={ascForm.empCode}
                        disabled={activeUser.role !== 'Super Admin'}
                        onChange={(e) => {
                          if (activeUser.role !== 'Super Admin') return;
                          setAscForm({ ...ascForm, empCode: e.target.value.toUpperCase() });
                        }}
                        className={`w-full rounded-xl border px-3 py-2 font-mono disabled:opacity-60 ${inp}`}
                      />
                    </div>
                  )}
                  <div>
                    <label className={fieldLabelCls}>Designation / Role *</label>
                    <input
                      required
                      list="master-assoc-roles"
                      placeholder="e.g. Field KYC Executive"
                      value={ascForm.role}
                      onChange={(e) => setAscForm({ ...ascForm, role: e.target.value })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    />
                    {masterAssocRoles.length > 0 && (
                      <datalist id="master-assoc-roles">
                        {masterAssocRoles.map((r) => (
                          <option key={r} value={r} />
                        ))}
                      </datalist>
                    )}
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Department / Cost Center</label>
                    <input
                      list="master-assoc-depts"
                      placeholder="e.g. Field Ops / HR / Finance"
                      value={ascForm.department ?? ''}
                      onChange={(e) => setAscForm({ ...ascForm, department: e.target.value })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    />
                    {masterAssocDepts.length > 0 && (
                      <datalist id="master-assoc-depts">
                        {masterAssocDepts.map((d) => (
                          <option key={d} value={d} />
                        ))}
                      </datalist>
                    )}
                  </div>
                  {ascModal.editId && ascForm.status !== 'Pre-Joining' && (
                    <div>
                      <label className={fieldLabelCls}>Operational Status</label>
                      <select
                        value={ascForm.status}
                        onChange={(e) =>
                          setAscForm({ ...ascForm, status: e.target.value as Associate['status'] })
                        }
                        className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
                      >
                        {CONFIRMED_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className={fieldLabelCls}>Date of Birth (For Form 2 / Insurance TPA)</label>
                    <DatePicker
                      value={ascForm.dob ?? ''}
                      onChange={(iso) => setAscForm({ ...ascForm, dob: iso })}
                      dark={dark}
                      placeholder="Select DOB..."
                      clearable
                    />
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Father / Spouse Name (EPF Form 2 / 11)</label>
                    <input
                      placeholder="e.g. Rajesh Vishwakarma"
                      value={ascForm.fatherOrSpouseName ?? ''}
                      onChange={(e) => setAscForm({ ...ascForm, fatherOrSpouseName: e.target.value })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={fieldLabelCls}>Residential Address (For Letters &amp; Form 1)</label>
                    <input
                      placeholder="Full current / permanent residential address"
                      value={ascForm.residentialAddress ?? ''}
                      onChange={(e) => setAscForm({ ...ascForm, residentialAddress: e.target.value })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    />
                  </div>
                    </div>
                  </details>
                  <details open className={`rounded-xl border overflow-hidden ${bdr}`}>
                    <summary className={`px-3.5 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-400 cursor-pointer select-none flex items-center justify-between ${dark ? 'bg-slate-900/60' : 'bg-slate-50/80'}`}>
                      <span>2. Joining Dates, Contact, Client Deployment &amp; PO</span>
                      <span className={`font-sans normal-case font-semibold text-[10px] ${muted}`}>Click to collapse/expand</span>
                    </summary>
                    <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold mb-1 text-emerald-400">
                      {isPreJoiningProfile ? 'Expected Date of Joining (Target DOJ) *' : 'Date of Joining (DOJ) *'}
                    </label>
                    <DatePicker
                      value={ascForm.joiningDate}
                      onChange={(newDoj) =>
                        setAscForm((prev) => ({
                          ...prev,
                          joiningDate: newDoj,
                          contractEndDate: !ascModal.editId && newDoj ? addMonths(newDoj, 12) : prev.contractEndDate,
                        }))
                      }
                      dark={dark}
                    />
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Contract End Date *</label>
                    <DatePicker
                      value={ascForm.contractEndDate}
                      min={ascForm.joiningDate}
                      onChange={(iso) => setAscForm({ ...ascForm, contractEndDate: iso })}
                      dark={dark}
                    />
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Mobile Number (10-Digit Primary Key) *</label>
                    <input
                      placeholder="e.g. 9820111223"
                      value={ascForm.mobileNumber ?? ''}
                      onChange={(e) =>
                        setAscForm({ ...ascForm, mobileNumber: normalizeMobile(e.target.value) })
                      }
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Email Address</label>
                    <input
                      type="email"
                      placeholder="e.g. name@gmail.com"
                      value={ascForm.email ?? ''}
                      onChange={(e) => setAscForm({ ...ascForm, email: e.target.value })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Engagement Model</label>
                    <select
                      value={ascForm.engagementType}
                      onChange={(e) =>
                        setAscForm({ ...ascForm, engagementType: e.target.value as EngagementType })
                      }
                      className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
                    >
                      <option value="Sourcing">Sourcing (ATS + Replacement Guarantee)</option>
                      <option value="Transfer">Transfer / Payrolling</option>
                    </select>
                  </div>
                  <div className="flex items-end">
                    <label className={`w-full flex items-center gap-2 rounded-xl border px-3 py-2 cursor-pointer ${bdr}`}>
                      <input
                        type="checkbox"
                        checked={ascForm.isFixedTerm !== false}
                        onChange={(e) => setAscForm({ ...ascForm, isFixedTerm: e.target.checked })}
                      />
                      <span>
                        Fixed-Term Employee (FTE) <span className={`text-[10px] ${muted}`}>(1-Yr Gratuity)</span>
                      </span>
                    </label>
                  </div>
                  {ascForm.engagementType === 'Transfer' && (
                    <>
                      <div>
                        <label className={fieldLabelCls}>Transfer Source</label>
                        <select
                          value={ascForm.transferSource ?? 'Client-Referred'}
                          onChange={(e) =>
                            setAscForm({ ...ascForm, transferSource: e.target.value as TransferSource })
                          }
                          className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                        >
                          <option value="Client-Referred">Client-Referred</option>
                          <option value="Vendor Takeover">Vendor Takeover</option>
                        </select>
                      </div>
                      <div>
                        <label className={fieldLabelCls}>Previous Vendor Name</label>
                        <input
                          placeholder="e.g. TeamLease / Quess"
                          value={ascForm.previousVendorName ?? ''}
                          onChange={(e) => setAscForm({ ...ascForm, previousVendorName: e.target.value })}
                          className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className={fieldLabelCls}>
                          Continuity of Service DOJ (Optional — Used for Gratuity Tenure in F&amp;F)
                        </label>
                        <DatePicker
                          value={ascForm.continuityDoj ?? ''}
                          onChange={(iso) => setAscForm({ ...ascForm, continuityDoj: iso })}
                          dark={dark}
                          placeholder="Optional..."
                          clearable
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label className={fieldLabelCls}>Gender (MH Women PT ≤₹25k)</label>
                    <select
                      value={ascForm.gender}
                      onChange={(e) => setAscForm({ ...ascForm, gender: e.target.value as Gender })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female (MH PT Exempt ≤ ₹25k)</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div className="flex items-end">
                    <label className={`w-full flex items-center gap-2 rounded-xl border px-3 py-2 cursor-pointer ${bdr}`}>
                      <input
                        type="checkbox"
                        checked={Boolean(ascForm.isPwd)}
                        onChange={(e) => setAscForm({ ...ascForm, isPwd: e.target.checked })}
                      />
                      <span>
                        Person with Disability (PwD) <span className={`text-[10px] ${muted}`}>(ESIC ₹25k &amp; KA PT Exempt)</span>
                      </span>
                    </label>
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Client Account</label>
                    <select
                      value={ascForm.clientId}
                      onChange={(e) => {
                        const c = clients.find((x) => x.id === e.target.value) ?? clients[0];
                        const l0 = c.workLocations[0];
                        setAscForm({
                          ...ascForm,
                          clientId: c.id,
                          clientName: c.name,
                          location: l0?.label ?? 'Main Site',
                          state: l0?.state ?? c.state,
                          poNumber: l0?.pos[0]?.poNumber ?? '',
                        });
                      }}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    >
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Work Location &amp; State</label>
                    <select
                      value={ascForm.location}
                      onChange={(e) => {
                        const l =
                          mappedCli.workLocations.find((x) => x.label === e.target.value) ??
                          mappedCli.workLocations[0];
                        setAscForm({
                          ...ascForm,
                          location: l?.label ?? 'Main Site',
                          state: l?.state ?? mappedCli.state,
                          poNumber: l?.pos[0]?.poNumber ?? '',
                        });
                      }}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    >
                      {mappedCli.workLocations.map((l) => (
                        <option key={l.id} value={l.label}>
                          {l.label} ({l.state})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Mapped Client PO / SOW</label>
                    <select
                      value={ascForm.poNumber}
                      onChange={(e) => setAscForm({ ...ascForm, poNumber: e.target.value })}
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                    >
                      {availablePos.length === 0 ? (
                        <option value="">No PO Mapped</option>
                      ) : (
                        availablePos.map((po) => (
                          <option key={po.id} value={po.poNumber}>
                            {po.poNumber}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Skill Category (Basic+DA Min Wage)</label>
                    <select
                      value={ascForm.skillLevel}
                      onChange={(e) => setAscForm({ ...ascForm, skillLevel: e.target.value as SkillLevel })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    >
                      {SKILL_LEVELS.map((sk) => (
                        <option key={sk} value={sk}>
                          {sk} (MW {inr((minWagesConfig.table[ascForm.state] ?? DEFAULT_MIN_WAGES_TABLE[ascForm.state])[sk])})
                        </option>
                      ))}
                    </select>
                  </div>
                    </div>
                  </details>
                  {/* STRICT STATUTORY KYC & FULL BANK ACCOUNT SECTION */}
                  <details open className={`rounded-xl border overflow-hidden ${bdr}`}>
                    <summary className={`px-3.5 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-cyan-400 cursor-pointer select-none flex items-center justify-between ${dark ? 'bg-slate-900/60' : 'bg-slate-50/80'}`}>
                      <span>3. Statutory KYC &amp; Full Bank Disbursement Details</span>
                      <span className={`font-sans normal-case font-semibold text-[10px] ${muted}`}>Strict Format Enforced</span>
                    </summary>
                    <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold">
                        PAN Number (5L–4D–1L) {!isPreJoiningProfile && '*'}
                      </label>
                      <span className="inline-flex items-center gap-2">
                        {ascForm.panNumber && (
                          <PiiValue
                            kind="pan"
                            value={ascForm.panNumber}
                            className="text-[10px]"
                            onReveal={() => logAudit(activeUser.fullName, `Revealed PAN in 360° modal for ${ascForm.fullName}`)}
                          />
                        )}
                        <span className={`font-mono text-[10px] font-bold ${panStatus.valid ? 'text-emerald-400' : muted}`}>
                          {ascForm.panNumber.length}/10
                        </span>
                      </span>
                    </div>
                    <input
                      required={!isPreJoiningProfile}
                      maxLength={10}
                      placeholder="e.g. ABCDE1234F"
                      value={ascForm.panNumber}
                      onChange={(e) =>
                        setAscForm({
                          ...ascForm,
                          panNumber: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10),
                        })
                      }
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp} ${
                        ascForm.panNumber.length > 0 && !panStatus.valid ? 'border-rose-500/70' : ''
                      }`}
                    />
                    {ascForm.panNumber.length > 0 && !panStatus.valid && (
                      <div className="mt-1 text-[10px] font-semibold text-rose-400">{panStatus.error}</div>
                    )}
                    {panStatus.valid && panStatus.warning && (
                      <div className="mt-1 text-[10px] font-semibold text-amber-400">⚠ {panStatus.warning}</div>
                    )}
                    {panStatus.valid && !panStatus.warning && (
                      <div className="mt-1 text-[10px] font-semibold text-emerald-400 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Valid Individual PAN
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold">
                        EPFO UAN (12 Digits Only) {!isPreJoiningProfile && '*'}
                      </label>
                      <span className={`font-mono text-[10px] font-bold ${uanStatus.valid ? 'text-emerald-400' : muted}`}>
                        {ascForm.uanNumber.length}/12
                      </span>
                    </div>
                    <input
                      required={!isPreJoiningProfile}
                      maxLength={12}
                      inputMode="numeric"
                      placeholder="e.g. 101482910384"
                      value={ascForm.uanNumber}
                      onChange={(e) =>
                        setAscForm({ ...ascForm, uanNumber: digitsOnly(e.target.value, 12) })
                      }
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp} ${
                        ascForm.uanNumber.length > 0 && !uanStatus.valid ? 'border-rose-500/70' : ''
                      }`}
                    />
                    {ascForm.uanNumber.length > 0 && !uanStatus.valid && (
                      <div className="mt-1 text-[10px] font-semibold text-rose-400">{uanStatus.error}</div>
                    )}
                    {uanStatus.valid && (
                      <div className="mt-1 text-[10px] font-semibold text-emerald-400 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Valid 12-Digit UAN
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">
                      PF Member ID <span className={`font-normal text-[10px] ${muted}`}>(Est. Code + 7-digit suffix; distinct from UAN)</span>
                    </label>
                    <input
                      placeholder="e.g. MHBAN21849200000000001"
                      value={ascForm.pfMemberId ?? ''}
                      onChange={(e) => setAscForm({ ...ascForm, pfMemberId: e.target.value.toUpperCase() })}
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold">
                        Full Bank Account No. (9–18 Digits) {!isPreJoiningProfile && '*'}
                      </label>
                      <span className={`font-mono text-[10px] font-bold ${bankAccStatus.valid ? 'text-emerald-400' : muted}`}>
                        {(ascForm.bankAccountNumber ?? '').length} digits
                      </span>
                    </div>
                    <input
                      required={!isPreJoiningProfile}
                      maxLength={18}
                      inputMode="numeric"
                      placeholder={
                        ascForm.bankAccountLast4
                          ? `Enter full account ending ${ascForm.bankAccountLast4}`
                          : 'e.g. 50100284719284'
                      }
                      value={ascForm.bankAccountNumber ?? ''}
                      onChange={(e) => {
                        const clean = digitsOnly(e.target.value, 18);
                        setAscForm({
                          ...ascForm,
                          bankAccountNumber: clean,
                          bankAccountLast4: clean.length >= 4 ? clean.slice(-4) : ascForm.bankAccountLast4,
                        });
                      }}
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp} ${
                        ((ascForm.bankAccountNumber ?? '').length > 0 || !isPreJoiningProfile) &&
                        !bankAccStatus.valid
                          ? 'border-rose-500/70'
                          : ''
                      }`}
                    />
                    {!bankAccStatus.valid &&
                      ((ascForm.bankAccountNumber ?? '').length > 0 || (!isPreJoiningProfile && ascModal.editId)) && (
                        <div className="mt-1 text-[10px] font-semibold text-rose-400">
                          {bankAccStatus.error}
                        </div>
                      )}
                    {bankAccStatus.valid && (
                      <div className="mt-1 text-[10px] font-semibold text-emerald-400 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Full A/C Recorded (Masked:{' '}
                        <span className="font-mono">{maskBankAccount(ascForm.bankAccountNumber)}</span>)
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold">
                        Bank IFSC Code (11 Alphanumeric) {!isPreJoiningProfile && '*'}
                      </label>
                      <span className={`font-mono text-[10px] font-bold ${ifscStatus.valid ? 'text-emerald-400' : muted}`}>
                        {ascForm.ifscCode.length}/11
                      </span>
                    </div>
                    <input
                      required={!isPreJoiningProfile}
                      maxLength={11}
                      placeholder="e.g. HDFC0000240"
                      value={ascForm.ifscCode}
                      onChange={(e) =>
                        setAscForm({
                          ...ascForm,
                          ifscCode: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 11),
                        })
                      }
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp} ${
                        ascForm.ifscCode.length > 0 && !ifscStatus.valid ? 'border-rose-500/70' : ''
                      }`}
                    />
                    {ascForm.ifscCode.length > 0 && !ifscStatus.valid && (
                      <div className="mt-1 text-[10px] font-semibold text-rose-400">{ifscStatus.error}</div>
                    )}
                    {ifscStatus.valid && (
                      <div className="mt-1 text-[10px] font-semibold text-emerald-400 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Valid RBI 11-Char IFSC
                      </div>
                    )}
                  </div>
                    </div>
                  </details>
                </div>
              )}
              {/* TAB 2: DETAILED LOCKED INSURANCE & STANDARD LEAVE BALANCE CARDS */}
              {ascModal.tab === 'insurance' && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-fuchsia-500/35 bg-fuchsia-500/10 p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-sm text-fuchsia-300 flex items-center gap-1.5">
                          <HeartPulse className="w-4 h-4 text-fuchsia-400" />
                          Client-Governed Group Insurance — {mappedCli.name}
                        </div>
                        <p className={`text-[11px] mt-0.5 ${muted}`}>
                          100% Employer-Funded Benefit • Auto-synced from Client 360° • ₹0 deducted from Associate Take-Home
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full border border-fuchsia-500/40 bg-fuchsia-500/15 px-2.5 py-0.5 text-[10px] font-bold text-fuchsia-300">
                        <Lock className="w-3 h-3" /> Locked (Client 360°)
                      </span>
                    </div>
                    {insItems.length === 0 ? (
                      <div className={`rounded-xl border p-3 text-xs ${bdr} ${muted}`}>
                        No group insurance policies are currently enabled on {mappedCli.name}.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {insItems.map((item) => (
                          <div
                            key={item.title}
                            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                              dark ? 'bg-slate-950/60 border-fuchsia-500/20' : 'bg-white/80 border-fuchsia-200'
                            }`}
                          >
                            <div>
                              <div className="font-bold text-xs">{item.title}</div>
                              <div className={`text-[10px] ${muted}`}>{item.detail}</div>
                            </div>
                            <div className="text-right font-mono">
                              <div className="font-bold text-fuchsia-400">{inr(item.monthly)}/mo</div>
                              <div className={`text-[10px] ${muted}`}>{inr(item.monthly * 12)}/yr</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-fuchsia-500/20 text-xs">
                      <span className={`text-[11px] ${muted}`}>
                        Effective from DOJ (<strong className="font-mono">{ascForm.joiningDate}</strong>) • Included in Employer CTC
                      </span>
                      <span className="font-mono font-extrabold text-sm text-fuchsia-300">
                        Total: {inr(ins.total)}/mo ({inr(ins.total * 12)}/yr)
                      </span>
                    </div>
                  </div>
                  <div className="rounded-2xl border border-cyan-500/35 bg-cyan-500/10 p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-sm text-cyan-300 flex items-center gap-1.5">
                          <CalendarDays className="w-4 h-4 text-cyan-400" />
                          Standard Leave Entitlement &amp; Live Balance — {mappedCli.name}
                        </div>
                        <p className={`text-[11px] mt-0.5 ${muted}`}>
                          Policy Basis: <strong>{mappedCli.leavePolicy.mode}</strong> • Synced with Leave Tracker &amp; F&amp;F EL Encashment
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-bold text-cyan-300">
                        <Lock className="w-3 h-3" /> Locked (Client 360°)
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {(
                        [
                          ['Casual Leave (CL)', clQuota, lvRec.clUsed, clBal, 'Personal / urgent absence (non-encashable)'],
                          ['Sick Leave (SL)', slQuota, lvRec.slUsed, slBal, 'Medical / health recovery leave'],
                          ['Earned Leave (EL)', elQuota, lvRec.elUsed, elBal, 'Accrued privilege leave (encashed in F&F)'],
                        ] as const
                      ).map(([label, quota, used, bal, desc]) => (
                        <div
                          key={label}
                          className={`rounded-xl border p-3 space-y-1 ${
                            dark ? 'bg-slate-950/60 border-cyan-500/20' : 'bg-white/80 border-cyan-200'
                          }`}
                        >
                          <div className="font-bold text-xs">{label}</div>
                          <div className="flex items-baseline justify-between font-mono">
                            <span className="text-lg font-extrabold text-emerald-400">{bal}d</span>
                            <span className={`text-[10px] ${muted}`}>
                              Used {used} / {quota}d
                            </span>
                          </div>
                          <div className={`text-[10px] leading-snug ${muted}`}>{desc}</div>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-cyan-500/20 text-[11px]">
                      <span className={muted}>
                        OSH Code 2020: Annual EL eligibility triggers after <strong>180 working days</strong>
                      </span>
                      <span className="font-mono font-extrabold text-cyan-300">
                        Total Balance: {clBal + slBal + elBal} / {clQuota + slQuota + elQuota} Days
                      </span>
                    </div>
                  </div>
                </div>
              )}
              {/* TAB 3: FAMILY & NOMINEE */}
              {ascModal.tab === 'family' && (
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="font-bold">
                      Family &amp; Nominee Allocation:{' '}
                      <strong className={nomPct === 100 || nomPct === 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {nomPct}%
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAscForm({
                          ...ascForm,
                          familyMembers: [
                            ...ascForm.familyMembers,
                            {
                              id: `fam-${Date.now()}`,
                              name: '',
                              relationship: 'Spouse',
                              dob: '1992-01-01',
                              isNominee: true,
                              nomineePercent: nomPct === 0 ? 100 : 0,
                            },
                          ],
                        })
                      }
                      className="rounded-lg bg-indigo-500/15 px-3 py-1 font-bold text-indigo-400 cursor-pointer"
                    >
                      + Add Member
                    </button>
                  </div>
                  {ascForm.familyMembers.map((fm) => (
                    <div key={fm.id} className={`grid grid-cols-12 gap-2 items-center rounded-xl border p-2.5 ${bdr}`}>
                      <input
                        placeholder="Name"
                        value={fm.name}
                        onChange={(e) =>
                          setAscForm({
                            ...ascForm,
                            familyMembers: ascForm.familyMembers.map((x) =>
                              x.id === fm.id ? { ...x, name: e.target.value } : x
                            ),
                          })
                        }
                        className={`col-span-4 rounded-lg border px-2 py-1 ${inp}`}
                      />
                      <select
                        value={fm.relationship}
                        onChange={(e) =>
                          setAscForm({
                            ...ascForm,
                            familyMembers: ascForm.familyMembers.map((x) =>
                              x.id === fm.id
                                ? { ...x, relationship: e.target.value as FamilyMember['relationship'] }
                                : x
                            ),
                          })
                        }
                        className={`col-span-3 rounded-lg border px-2 py-1 ${inp}`}
                      >
                        <option>Spouse</option>
                        <option>Father</option>
                        <option>Mother</option>
                        <option>Child</option>
                        <option>Sibling</option>
                      </select>
                      <label className="col-span-2 inline-flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={fm.isNominee}
                          onChange={(e) =>
                            setAscForm({
                              ...ascForm,
                              familyMembers: ascForm.familyMembers.map((x) =>
                                x.id === fm.id
                                  ? { ...x, isNominee: e.target.checked, nomineePercent: e.target.checked ? x.nomineePercent : 0 }
                                  : x
                              ),
                            })
                          }
                        />
                        Nom
                      </label>
                      <NumberInput
                        disabled={!fm.isNominee}
                        value={fm.nomineePercent}
                        onValueChange={(__num) =>
                          setAscForm({
                            ...ascForm,
                            familyMembers: ascForm.familyMembers.map((x) =>
                              x.id === fm.id ? { ...x, nomineePercent: __num || 0 } : x
                            ),
                          })
                        }
                        className={`col-span-2 rounded-lg border px-2 py-1 font-mono ${inp}`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setAscForm({
                            ...ascForm,
                            familyMembers: ascForm.familyMembers.filter((x) => x.id !== fm.id),
                          })
                        }
                        className="col-span-1 text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {/* TAB 4: REDESIGNED SALARY STRUCTURE (GROSS — NTH — CTC) */}
              {ascModal.tab === 'salary' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/10 p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold text-indigo-300 flex items-center gap-1.5">
                        <Wand2 className="w-4 h-4" /> Salary Auto-Builder (CTC / Gross / NTH • Auto-Complies with MW &amp; MH/WB HRA)
                      </span>
                      <span className="font-mono text-[10px] text-cyan-300">
                        EPF Cap: {inr(epfCeiling)} (₹{Math.round(epfCeiling * 0.12)})
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`text-[10px] font-bold mr-1 ${muted}`}>Calculate From:</span>
                      {(
                        [
                          ['ctc', 'Monthly CTC'],
                          ['gross', 'Monthly Gross'],
                          ['net', 'Net Take-Home (NTH)'],
                        ] as const
                      ).map(([mKey, mLabel]) => (
                        <button
                          key={mKey}
                          type="button"
                          onClick={() => setSalaryBuilderMode(mKey)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                            salaryBuilderMode === mKey
                              ? 'bg-indigo-600 text-white shadow'
                              : `border ${bdr} ${muted} hover:text-indigo-300`
                          }`}
                        >
                          {mLabel}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-4">
                        <label className={fieldLabelCls}>
                          {salaryBuilderMode === 'ctc'
                            ? 'Target Monthly CTC (₹)'
                            : salaryBuilderMode === 'gross'
                            ? 'Target Monthly Gross (₹)'
                            : 'Target Net Take-Home / NTH (₹)'}
                        </label>
                        <NumberInput
                          min={0}
                          step={500}
                          value={ctcBuilderTarget}
                          onValueChange={(__num) => setCtcBuilderTarget(Math.max(0, __num || 0))}
                          className={`w-full rounded-lg border px-2.5 py-1.5 font-mono font-bold ${inp}`}
                        />
                      </div>
                      <div className="sm:col-span-5">
                        <label className={fieldLabelCls}>Basic % of CTC (Customizable 51%–100%)</label>
                        <div className="flex items-center gap-2">
                          <input
                            type="range"
                            min={51}
                            max={100}
                            value={ctcBuilderPct}
                            onChange={(e) =>
                              setCtcBuilderPct(Math.max(51, Math.min(100, Number(e.target.value) || 51)))
                            }
                            className="flex-1 cursor-pointer"
                          />
                          <NumberInput
                            min={51}
                            max={100}
                            value={ctcBuilderPct}
                            onValueChange={(__num) =>
                              setCtcBuilderPct(Math.max(51, Math.min(100, __num || 51)))
                            }
                            className={`w-16 rounded-lg border px-2 py-1 font-mono text-center font-bold ${inp}`}
                          />
                        </div>
                      </div>
                      <div className="sm:col-span-3">
                        <button
                          type="button"
                          onClick={() => applyCtcAutoBuilder(mappedCli)}
                          className="w-full rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                        >
                          Build Structure
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-inherit">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-cyan-400">
                        Statutory Settings &amp; Client-Optional CTC Provisions
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          isEsicLockedActive
                            ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                            : isDirectlyEsicCovered
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : 'bg-slate-500/15 text-slate-400 border border-slate-700'
                        }`}
                      >
                        <ShieldCheck className="w-3 h-3" />
                        {isEsicLockedActive
                          ? `ESIC Auto-Locked till ${ascForm.esicLockedUntil}`
                          : isDirectlyEsicCovered
                          ? `ESIC Auto-Locked till ${getActiveEsicLockExpiryIso(todayIso)}`
                          : `ESIC N/A (>${inr(esicLimit)})`}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-cyan-300">
                          <span>Statutory Gratuity (Mandatory by Law)</span>
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] text-emerald-400">
                            CoSS Sec. 53 • {ascForm.isFixedTerm !== false ? '1-Yr FTE' : '5-Yr Perm'}
                          </span>
                        </div>
                        <select
                          aria-label="Gratuity Provisioning Mode"
                          value={
                            ascForm.gratuityProvisionMode ??
                            (ascForm.includeMonthlyGratuity ? 'monthly_ctc_bill' : 'actuals_on_exit')
                          }
                          onChange={(e) => {
                            const mode = e.target.value as 'monthly_ctc_bill' | 'actuals_on_exit' | 'agency_reserve';
                            setAscForm({
                              ...ascForm,
                              gratuityProvisionMode: mode,
                              includeMonthlyGratuity: mode !== 'actuals_on_exit',
                            });
                          }}
                          className={`w-full rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold ${inp}`}
                        >
                          <option value="monthly_ctc_bill">Monthly Provision (4.81% in CTC &amp; Client Bill)</option>
                          <option value="actuals_on_exit">At-Actuals on Exit (F&amp;F Pass-Through)</option>
                          <option value="agency_reserve">Agency Reserve Only (Internal JV Accrual)</option>
                        </select>
                      </div>
                      {statutoryBonusEligible ? (
                        <label className="inline-flex items-start gap-2 cursor-pointer font-semibold text-emerald-400">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={Boolean(ascForm.includeMonthlyBonus)}
                            onChange={(e) => setAscForm({ ...ascForm, includeMonthlyBonus: e.target.checked })}
                          />
                          <span>
                            Show &amp; Include Statutory Bonus (8.33%)
                            <span className={`block text-[10px] font-normal ${muted}`}>
                              Eligible (Wages {inr(fullMonthStatutoryWage)} ≤ ₹21k) • Calc on max(₹7k, MW)
                            </span>
                          </span>
                        </label>
                      ) : (
                        <div className="space-y-1">
                          <div className={`text-[10px] font-semibold ${muted}`}>
                            Statutory Bonus: <strong className="text-slate-400">Not Applicable</strong> (Wages {inr(fullMonthStatutoryWage)} &gt; ₹21,000)
                          </div>
                          <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-amber-300">
                            <input
                              type="checkbox"
                              checked={Boolean(ascForm.includeContractualExGratia)}
                              onChange={(e) =>
                                setAscForm({ ...ascForm, includeContractualExGratia: e.target.checked })
                              }
                            />
                            Show Optional Contractual Ex-Gratia (8.33% of Basic)
                          </label>
                        </div>
                      )}
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ascForm.pfOnActuals}
                          onChange={(e) => setAscForm({ ...ascForm, pfOnActuals: e.target.checked })}
                        />
                        PF on Actuals <span className={`text-[10px] ${muted}`}>(else ₹25k / ₹3k cap)</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ascForm.epsEligible}
                          onChange={(e) => setAscForm({ ...ascForm, epsEligible: e.target.checked })}
                        />
                        <span>
                          EPS 8.33% Mandatory{' '}
                          <span className={`text-[10px] ${muted}`}>(uncheck only if exempt / age ≥ 58)</span>
                        </span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer text-cyan-300">
                        <input
                          type="checkbox"
                          checked={Boolean(ascForm.lwwApplicable)}
                          onChange={(e) => setAscForm({ ...ascForm, lwwApplicable: e.target.checked })}
                        />
                        LWW Provision Applicable <span className={`text-[10px] ${muted}`}>(opt-in monthly billing)</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer text-amber-300">
                        <input
                          type="checkbox"
                          checked={Boolean(ascForm.isInternationalWorker)}
                          onChange={(e) =>
                            setAscForm({ ...ascForm, isInternationalWorker: e.target.checked })
                          }
                        />
                        International Worker (IW — Uncapped PF)
                      </label>
                      <div className="inline-flex items-center gap-2">
                        <span className="font-semibold text-indigo-300">Voluntary PF (VPF %):</span>
                        <NumberInput
                          min={0}
                          max={100}
                          step={1}
                          value={ascForm.vpfPercent ?? 0}
                          onValueChange={(__num) =>
                            setAscForm({
                              ...ascForm,
                              vpfPercent: Math.min(100, Math.max(0, __num || 0)),
                            })
                          }
                          className={`w-16 rounded-lg border px-2 py-0.5 font-mono font-bold text-center ${inp}`}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className={fieldLabelCls}>Basic + DA (₹/mo)</label>
                      <NumberInput
                        value={ascForm.salaryStructure.basic}
                        onValueChange={(__num) =>
                          setAscForm({
                            ...ascForm,
                            salaryStructure: { ...ascForm.salaryStructure, basic: Math.max(0, __num || 0) },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>House Rent Allowance — HRA (₹/mo)</label>
                      <NumberInput
                        value={ascForm.salaryStructure.hra}
                        onValueChange={(__num) =>
                          setAscForm({
                            ...ascForm,
                            salaryStructure: { ...ascForm.salaryStructure, hra: Math.max(0, __num || 0) },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                      />
                    </div>
                    <div>
                      <label className={fieldLabelCls}>Special Allowance (₹/mo)</label>
                      <NumberInput
                        value={ascForm.salaryStructure.specialAllowance}
                        onValueChange={(__num) =>
                          setAscForm({
                            ...ascForm,
                            salaryStructure: {
                              ...ascForm.salaryStructure,
                              specialAllowance: Math.max(0, __num || 0),
                            },
                          })
                        }
                        className={`w-full rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between items-center font-bold">
                      <span>Custom Allowances (Meal / Conveyance / Shift)</span>
                      <button
                        type="button"
                        onClick={() =>
                          setAscForm({
                            ...ascForm,
                            salaryStructure: {
                              ...ascForm.salaryStructure,
                              customComponents: [
                                ...ascForm.salaryStructure.customComponents,
                                { id: `cc-${Date.now()}`, name: 'Meal Allowance', amount: 2_200 },
                              ],
                            },
                          })
                        }
                        className="rounded-lg bg-indigo-500/15 px-2.5 py-1 text-indigo-400 cursor-pointer"
                      >
                        + Add Component
                      </button>
                    </div>
                    {ascForm.salaryStructure.customComponents.map((cc) => (
                      <div key={cc.id} className="flex gap-2 items-center">
                        <input
                          value={cc.name}
                          onChange={(e) =>
                            setAscForm({
                              ...ascForm,
                              salaryStructure: {
                                ...ascForm.salaryStructure,
                                customComponents: ascForm.salaryStructure.customComponents.map((x) =>
                                  x.id === cc.id ? { ...x, name: e.target.value } : x
                                ),
                              },
                            })
                          }
                          className={`flex-1 rounded-lg border px-2.5 py-1.5 ${inp}`}
                        />
                        <NumberInput
                          value={cc.amount}
                          onValueChange={(__num) =>
                            setAscForm({
                              ...ascForm,
                              salaryStructure: {
                                ...ascForm.salaryStructure,
                                customComponents: ascForm.salaryStructure.customComponents.map((x) =>
                                  x.id === cc.id ? { ...x, amount: Math.max(0, __num || 0) } : x
                                ),
                              },
                            })
                          }
                          className={`w-28 rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setAscForm({
                              ...ascForm,
                              salaryStructure: {
                                ...ascForm.salaryStructure,
                                customComponents: ascForm.salaryStructure.customComponents.filter(
                                  (x) => x.id !== cc.id
                                ),
                              },
                            })
                          }
                          className="text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className={`rounded-xl border overflow-hidden ${bdr}`}>
                    <div className={`px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2 ${bdr} ${dark ? 'bg-slate-900/80' : 'bg-slate-50'}`}>
                      <span className="font-extrabold text-xs">
                        Detailed Salary Breakup — Gross • Net Take-Home (NTH) • Employer CTC
                      </span>
                      <span className="font-mono text-[10px] text-emerald-400 font-bold">
                        Basic {liveBasicPctCtc}% of CTC • {ascForm.state} ({ascForm.skillLevel})
                      </span>
                    </div>
                    <table className="w-full text-left text-[11px] font-mono">
                      <thead className={`border-b font-sans ${bdr} ${muted}`}>
                        <tr>
                          <th className="px-3.5 py-2">Component</th>
                          <th className="px-3 py-2 text-right">Monthly (₹)</th>
                          <th className="px-3.5 py-2 text-right">Annual (₹)</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                        <tr><td className="px-3.5 py-1.5 font-sans">Basic + DA (State MW Floor: {inr(minWageFloor)})</td><td className="px-3 py-1.5 text-right">{inr(livePreviewPr.basic)}</td><td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.basic * 12)}</td></tr>
                        <tr><td className="px-3.5 py-1.5 font-sans">House Rent Allowance (HRA)</td><td className="px-3 py-1.5 text-right">{inr(livePreviewPr.hra)}</td><td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.hra * 12)}</td></tr>
                        <tr><td className="px-3.5 py-1.5 font-sans">Special Allowance</td><td className="px-3 py-1.5 text-right">{inr(livePreviewPr.specialAllowance)}</td><td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.specialAllowance * 12)}</td></tr>
                        {livePreviewPr.customComponents.map((cc) => (
                          <tr key={cc.id}><td className="px-3.5 py-1.5 font-sans">{cc.name}</td><td className="px-3 py-1.5 text-right">{inr(cc.amount)}</td><td className="px-3.5 py-1.5 text-right">{inr(cc.amount * 12)}</td></tr>
                        ))}
                        <tr className="bg-slate-800/30 font-extrabold">
                          <td className="px-3.5 py-2 font-sans">Total Monthly Gross (A)</td>
                          <td className="px-3 py-2 text-right">{inr(livePreviewPr.earnedGross)}</td>
                          <td className="px-3.5 py-2 text-right">{inr(livePreviewPr.earnedGross * 12)}</td>
                        </tr>
                        <tr className="text-rose-300"><td className="px-3.5 py-1.5 font-sans">Less: Employee EPF (12% on {inr(livePreviewPr.pfWage)})</td><td className="px-3 py-1.5 text-right">-{inr(livePreviewPr.epfEmployee)}</td><td className="px-3.5 py-1.5 text-right">-{inr(livePreviewPr.epfEmployee * 12)}</td></tr>
                        {(livePreviewPr.vpfEmployee ?? 0) > 0 && (
                          <tr className="text-indigo-300"><td className="px-3.5 py-1.5 font-sans">Less: Voluntary PF (VPF {ascForm.vpfPercent ?? 0}%)</td><td className="px-3 py-1.5 text-right">-{inr(livePreviewPr.vpfEmployee ?? 0)}</td><td className="px-3.5 py-1.5 text-right">-{inr((livePreviewPr.vpfEmployee ?? 0) * 12)}</td></tr>
                        )}
                        {livePreviewPr.esicEmployee > 0 && (
                          <tr className="text-rose-300"><td className="px-3.5 py-1.5 font-sans">Less: Employee ESIC (0.75% on {inr(livePreviewPr.esicWage)})</td><td className="px-3 py-1.5 text-right">-{inr(livePreviewPr.esicEmployee)}</td><td className="px-3.5 py-1.5 text-right">-{inr(livePreviewPr.esicEmployee * 12)}</td></tr>
                        )}
                        <tr className="text-rose-300"><td className="px-3.5 py-1.5 font-sans">Less: Professional Tax ({ascForm.state}{livePreviewPr.ptNote ? ` — ${livePreviewPr.ptNote}` : ''})</td><td className="px-3 py-1.5 text-right">-{inr(livePreviewPr.professionalTax)}</td><td className="px-3.5 py-1.5 text-right">-{inr(livePreviewPr.professionalTax * 12)}</td></tr>
                        {livePreviewPr.lwfEmployee > 0 && (
                          <tr className="text-rose-300"><td className="px-3.5 py-1.5 font-sans">Less: Employee LWF ({activeCycle})</td><td className="px-3 py-1.5 text-right">-₹{livePreviewPr.lwfEmployee}</td><td className="px-3.5 py-1.5 text-right">-₹{livePreviewPr.lwfEmployee}</td></tr>
                        )}
                        {livePreviewPr.tdsEstimated > 0 && (
                          <tr className="text-rose-300"><td className="px-3.5 py-1.5 font-sans">Less: Est. Income Tax TDS (115BAC)</td><td className="px-3 py-1.5 text-right">-{inr(livePreviewPr.tdsEstimated)}</td><td className="px-3.5 py-1.5 text-right">-{inr(livePreviewPr.tdsEstimated * 12)}</td></tr>
                        )}
                        <tr className="bg-emerald-500/10 text-emerald-400 font-extrabold">
                          <td className="px-3.5 py-2 font-sans">Estimated Net Take-Home Pay (NTH = A − B)</td>
                          <td className="px-3 py-2 text-right">{inr(livePreviewPr.netTakeHome)}</td>
                          <td className="px-3.5 py-2 text-right">{inr(livePreviewPr.netTakeHome * 12)}</td>
                        </tr>
                        <tr><td className="px-3.5 py-1.5 font-sans">Employer EPF (12% — EPS {inr(livePreviewPr.epsEmployer)} + Diff {inr(livePreviewPr.epfDiffEmployer)})</td><td className="px-3 py-1.5 text-right">{inr(livePreviewPr.epfEmployer)}</td><td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.epfEmployer * 12)}</td></tr>
                        <tr><td className="px-3.5 py-1.5 font-sans">Employer EDLI &amp; Admin Charges (1%)</td><td className="px-3 py-1.5 text-right">{inr(livePreviewPr.edliAndAdmin)}</td><td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.edliAndAdmin * 12)}</td></tr>
                        {livePreviewPr.esicEmployer > 0 && (
                          <tr><td className="px-3.5 py-1.5 font-sans">Employer ESIC (3.25% on {inr(livePreviewPr.esicWage)})</td><td className="px-3 py-1.5 text-right">{inr(livePreviewPr.esicEmployer)}</td><td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.esicEmployer * 12)}</td></tr>
                        )}
                        {livePreviewPr.lwfEmployer > 0 && (
                          <tr><td className="px-3.5 py-1.5 font-sans">Employer LWF ({activeCycle})</td><td className="px-3 py-1.5 text-right">₹{livePreviewPr.lwfEmployer}</td><td className="px-3.5 py-1.5 text-right">₹{livePreviewPr.lwfEmployer}</td></tr>
                        )}
                        <tr className="text-fuchsia-300 bg-fuchsia-500/5">
                          <td className="px-3.5 py-1.5 font-sans font-semibold">
                            Insurance Benefits ({ins.tags.join(', ') || 'None Mapped'})
                          </td>
                          <td className="px-3 py-1.5 text-right font-bold">{inr(livePreviewPr.insuranceCost)}</td>
                          <td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.insuranceCost * 12)}</td>
                        </tr>
                        {livePreviewPr.bonusProvision > 0 && (
                          <tr className="text-amber-300">
                            <td className="px-3.5 py-1.5 font-sans font-semibold">
                              {livePreviewPr.bonusLabel ?? 'Monthly Bonus (8.33%)'}
                            </td>
                            <td className="px-3 py-1.5 text-right font-bold">{inr(livePreviewPr.bonusProvision)}</td>
                            <td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.bonusProvision * 12)}</td>
                          </tr>
                        )}
                        {livePreviewPr.gratuityProvision > 0 && (
                          <tr className="text-cyan-300">
                            <td className="px-3.5 py-1.5 font-sans font-semibold">
                              Provisional Gratuity (4.81% Employer Accrual)
                            </td>
                            <td className="px-3 py-1.5 text-right font-bold">{inr(livePreviewPr.gratuityProvision)}</td>
                            <td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.gratuityProvision * 12)}</td>
                          </tr>
                        )}
                        <tr className="bg-cyan-500/10 text-cyan-300 font-extrabold">
                          <td className="px-3.5 py-2 font-sans">Total Cost to Company (CTC = A + C)</td>
                          <td className="px-3 py-2 text-right">{inr(livePreviewPr.totalEmployerCTC)}</td>
                          <td className="px-3.5 py-2 text-right">{inr(livePreviewPr.totalEmployerCTC * 12)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  {belowMinWage && (
                    <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-400 font-semibold flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Code on Wages Violation: Basic+DA ({inr(ascForm.salaryStructure.basic)}) is below {ascForm.state}{' '}
                      {ascForm.skillLevel} Minimum Wage ({inr(minWageFloor)}).
                    </div>
                  )}
                  {belowMandatoryHra && stateHraAct && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-300 font-semibold flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Mandatory State HRA Alert ({stateHraAct.actName}): HRA ({inr(ascForm.salaryStructure.hra)}) must be ≥ {inr(mandatoryHra)}.
                    </div>
                  )}
                  {below51Ctc && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-400 font-semibold flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      CTC Policy Alert: Basic ({inr(ascForm.salaryStructure.basic)}) is {liveBasicPctCtc}% of CTC (Policy requires ≥51% of CTC).
                    </div>
                  )}
                  <div className={`rounded-xl border border-indigo-500/30 p-3.5 space-y-2.5 ${dark ? 'bg-slate-950/70' : 'bg-indigo-50/50'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5" /> Internal Agency Commercials (Hidden from Associate Offers &amp; Payslips)
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {rateCards.filter((rc) => rc.clientId === mappedCli.id).length > 0 && (
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              const rc = rateCards.find((x) => x.id === e.target.value);
                              if (!rc) return;
                              const computedRate =
                                rc.unit === 'Hourly Rate (₹/hr)' || rc.unit === 'Shift Rate (₹/shift)'
                                  ? Math.round(rc.rateValue * rc.standardUnitsPerMonth)
                                  : rc.unit === 'Fixed Monthly / Asc'
                                  ? Math.round(rc.rateValue)
                                  : Math.round(livePreviewPr.totalEmployerCTC * (1 + rc.rateValue / 100));
                              setAscForm((prev) => ({ ...prev, monthlyBillRate: computedRate }));
                              toast('Role Rate Card Applied', `${rc.roleOrGrade} (${rc.unit}) → ${inr(computedRate)}/mo.`);
                              e.target.value = '';
                            }}
                            className={`rounded-lg border px-2 py-1 text-[10px] font-bold ${inp}`}
                          >
                            <option value="">Apply Saved Role Rate Card...</option>
                            {rateCards
                              .filter((rc) => rc.clientId === mappedCli.id)
                              .map((rc) => (
                                <option key={rc.id} value={rc.id}>
                                  {rc.roleOrGrade} ({rc.unit === '% Markup on CTC' ? `${rc.rateValue}%` : `${inr(rc.rateValue)} × ${rc.standardUnitsPerMonth}`})
                                </option>
                              ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setAscForm((prev) => ({ ...prev, monthlyBillRate: suggestedBill }));
                            toast('Bill Rate Synced', `Applied ${mappedCli.name} ${ascForm.engagementType} rate card: ${inr(suggestedBill)}/mo.`);
                          }}
                          className="rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 py-1 text-[10px] font-bold text-indigo-300 cursor-pointer"
                        >
                          Auto-Calc from Rate Card ({inr(suggestedBill)})
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                      <div>
                        <label className={fieldLabelCls}>Client Monthly Bill Rate (Pre-GST ₹)</label>
                        <NumberInput
                          min={0}
                          value={ascForm.monthlyBillRate}
                          onValueChange={(__num) =>
                            setAscForm({ ...ascForm, monthlyBillRate: Math.max(0, __num || 0) })
                          }
                          className={`w-full rounded-lg border px-2.5 py-1.5 font-mono font-bold ${inp}`}
                        />
                      </div>
                      <div className={`rounded-lg border px-3 py-1.5 ${bdr}`}>
                        <div className={`text-[10px] ${muted}`}>Monthly Gross Margin</div>
                        <div
                          className={`font-mono font-extrabold text-sm ${
                            internalMarginAmt >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {inr(internalMarginAmt)} ({internalMarginPct}%)
                        </div>
                      </div>
                      <div className={`rounded-lg border px-3 py-1.5 ${bdr}`}>
                        <div className={`text-[10px] ${muted}`}>Client Fee Basis ({ascForm.engagementType})</div>
                        <div className="font-mono font-bold text-indigo-400 text-xs truncate">
                          {mappedCli.serviceFeeType === 'Fixed Fee / Associate'
                            ? `${inr(
                                ascForm.engagementType === 'Transfer'
                                  ? mappedCli.transferServiceFeeFixed
                                  : mappedCli.serviceFeeFixed
                              )} / Asc`
                            : `${
                                ascForm.engagementType === 'Transfer'
                                  ? mappedCli.transferMarkupPercent
                                  : mappedCli.markupPercent
                              }% (${mappedCli.serviceFeeType})`}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
              {/* TAB 6: CONTRACT & EXTENSION */}
              {ascModal.tab === 'extension' &&
                ascModal.editId &&
                renderExtensionControls(
                  [ascModal.editId],
                  [ascForm.clientId],
                  `Apply ${extPreset.toUpperCase()} Extension`,
                  () => setAscModal({ open: false, editId: null, tab: 'personal' })
                )}
              {ascModal.tab !== 'extension' && (
                <div className="flex justify-end pt-2 border-t border-inherit">
                  <button
                    type="submit"
                    className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
                  >
                    {ascModal.editId
                      ? 'Save Changes'
                      : onboardAsPreJoining
                      ? 'Save to Pre-Joining Queue'
                      : `Onboard & Mint ID ${idSequences.lastAssociateSeq + 1}`}
                  </button>
                </div>
              )}
            </form>
          </Modal>
        );
      })()}
      {/* INTERACTIVE LETTER & JOINING KIT STUDIO MODAL */}
      {docStudio?.open && (() => {
        const asc = associates.find((a) => a.id === docStudio.associateId) ?? ascForm;
        const isCustomDoc = docStudio.isLetter && isCustomLetterKey(docStudio.docKey);
        const title = docStudio.isLetter
          ? isCustomDoc
            ? docStudio.customTitle || 'Custom Letter'
            : LETTER_META.find((l) => l.key === docStudio.docKey)?.title ?? 'Letter'
          : JOINING_KIT_META.find((k) => k.key === docStudio.docKey)?.title ?? 'Joining Kit Document';
        const refTag = asc.empCode || asc.applicationRef || 'DRAFT';
        return (
          <Modal
            title={`${title} — ${asc.fullName || refTag}`}
            subtitle={
              docStudio.isLetter
                ? 'Quick-Edit key terms with Live Branded PDF Preview, or switch to Master Template Editor'
                : 'Auto-filled compliance joining kit form ready for editing, printing & download'
            }
            onClose={() => setDocStudio(null)}
            dark={dark}
            maxW={docStudio.isLetter && docStudio.mode === 'preview' ? 'max-w-6xl' : 'max-w-3xl'}
          >
            {docStudio.isLetter && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDocStudio({ ...docStudio, mode: 'preview' })}
                    className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                      docStudio.mode === 'preview' ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                    }`}
                  >
                    Auto-Filled Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocStudio({ ...docStudio, mode: 'template' })}
                    className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                      docStudio.mode === 'template' ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                    }`}
                  >
                    Edit Master Format
                  </button>
                </div>
                {docStudio.mode === 'template' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (isCustomDoc) {
                          toast('Custom Template', 'Edit your custom consent letter text directly or re-upload a .docx/.txt file.');
                          return;
                        }
                        const lKey = docStudio.docKey as LetterTemplateKey;
                        const defTpl = DEFAULT_LETTER_TEMPLATES[lKey];
                        setDocStudio({ ...docStudio, templateDraft: defTpl });
                        toast('Default Restored (Unsaved)', 'Click "Save Master Format" to apply permanently.');
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold cursor-pointer ${bdr}`}
                    >
                      <RefreshCw className="w-3 h-3 text-amber-400" /> Reset Default
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isCustomDoc) {
                          const cid = docStudio.docKey.slice('custom:'.length);
                          upsertCustomLetterTpl({
                            id: cid,
                            title: docStudio.customTitle || 'Custom Letter',
                            subtitle: docStudio.customSubtitle || 'Associate Consent & Acknowledgement',
                            bodyTemplate: docStudio.templateDraft,
                            requiresConsent: docStudio.requiresConsent ?? true,
                            createdBy: activeUser.fullName,
                          });
                        } else {
                          const lKey = docStudio.docKey as LetterTemplateKey;
                          setLetterTemplates((p) => ({ ...p, [lKey]: docStudio.templateDraft }));
                        }
                      setDocStudio({
                        ...docStudio,
                        mode: 'preview',
                        draftText: renderAutoFilledLetter(
                          docStudio.templateDraft,
                          asc,
                          clients,
                          fnfs,
                          activeCycle,
                          minWagesConfig.table,
                          getClientBillingOffice(asc.clientId)
                        ),
                      });
                      toast('Master Format Saved', `${title} template updated for all future associates.`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" /> Save Master Format
                  </button>
                  </div>
                )}
              </div>
            )}
            {docStudio.isLetter && docStudio.mode === 'preview' ? (() => {
              const effAgency = getClientBillingOffice(asc.clientId);
              const qRole = docStudio.quickRole ?? asc.role;
              const qLocation = docStudio.quickLocation ?? asc.location;
              const qDoj = docStudio.quickDoj ?? asc.joiningDate;
              const qGross = docStudio.quickGross ?? asc.monthlyGross;
              const selClauses = docStudio.selectedClauses ?? [];
              const customNote = docStudio.customClauseNote ?? '';
              const rebuildQuickDraft = (overrides: {
                quickRole?: string;
                quickLocation?: string;
                quickDoj?: string;
                quickGross?: number;
                selectedClauses?: string[];
                customClauseNote?: string;
              }): void => {
                const nextRole = overrides.quickRole ?? qRole;
                const nextLocation = overrides.quickLocation ?? qLocation;
                const nextDoj = overrides.quickDoj ?? qDoj;
                const nextGross = overrides.quickGross ?? qGross;
                const nextClauses = overrides.selectedClauses ?? selClauses;
                const nextNote = overrides.customClauseNote ?? customNote;
                const patchedAsc: Associate = {
                  ...asc,
                  role: nextRole,
                  location: nextLocation,
                  joiningDate: nextDoj,
                  monthlyGross: nextGross,
                };
                const lKey = docStudio.docKey as LetterTemplateKey;
                const baseText = renderAutoFilledLetter(
                  isCustomDoc ? docStudio.templateDraft : letterTemplates[lKey],
                  patchedAsc,
                  clients,
                  fnfs,
                  activeCycle,
                  minWagesConfig.table,
                  effAgency
                );
                const clauseLines: string[] = STUDIO_CLAUSE_CHIPS.filter((c) => nextClauses.includes(c.id)).map(
                  (c) => c.clause
                );
                if (nextNote.trim()) {
                  clauseLines.push(`• Special Note: ${nextNote.trim()}`);
                }
                const nextDraft =
                  clauseLines.length > 0
                    ? `${baseText}${STUDIO_ADDENDUM_MARKER}${clauseLines.join('\n')}`
                    : baseText;
                setDocStudio((prev) =>
                  prev
                    ? {
                        ...prev,
                        quickRole: nextRole,
                        quickLocation: nextLocation,
                        quickDoj: nextDoj,
                        quickGross: nextGross,
                        selectedClauses: nextClauses,
                        customClauseNote: nextNote,
                        draftText: nextDraft,
                      }
                    : prev
                );
              };
              const previewAsc: Associate = {
                ...asc,
                role: qRole,
                location: qLocation,
                joiningDate: qDoj,
                monthlyGross: qGross,
              };
              const livePdfHtml = buildBrandedLetterHtml({
                letterKey: docStudio.docKey as AnyLetterKey,
                renderedText: docStudio.draftText,
                associate: previewAsc,
                cycle: activeCycle,
                agency: effAgency,
                fnfLwd: fnfLwdMap.get(asc.id),
                minWagesTable: minWagesConfig.table,
                clickwrap: findClickwrapSignature(asc.id, 'letter', docStudio.docKey),
                customTitle: isCustomDoc ? docStudio.customTitle : undefined,
                customSubtitle: isCustomDoc ? docStudio.customSubtitle : undefined,
                requiresAcceptance: isCustomDoc ? docStudio.requiresConsent : undefined,
              });
              return (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs items-start">
                  {/* LEFT PANE: Structured Quick-Edit + Clause Chips */}
                  <div className={`lg:col-span-5 rounded-xl border p-3.5 space-y-3 ${bdr}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-indigo-400">Quick-Edit Terms (Live Sync)</span>
                      <button
                        type="button"
                        onClick={() =>
                          setDocStudio((prev) =>
                            prev ? { ...prev, showRawEditor: !prev.showRawEditor } : prev
                          )
                        }
                        className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer ${bdr} hover:border-indigo-500`}
                      >
                        {docStudio.showRawEditor ? 'Hide Raw Text' : 'Advanced Text Edit'}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Designation / Role</label>
                        <input
                          value={qRole}
                          onChange={(e) => rebuildQuickDraft({ quickRole: e.target.value })}
                          className={`w-full rounded-lg border px-2.5 py-1.5 text-xs ${inp}`}
                        />
                      </div>
                      <div>
                        <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Work Location / Site</label>
                        <input
                          value={qLocation}
                          onChange={(e) => rebuildQuickDraft({ quickLocation: e.target.value })}
                          className={`w-full rounded-lg border px-2.5 py-1.5 text-xs ${inp}`}
                        />
                      </div>
                      <div>
                        <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Target / Actual DOJ</label>
                        <DatePicker
                          value={qDoj}
                          onChange={(iso) => rebuildQuickDraft({ quickDoj: iso })}
                          dark={dark}
                        />
                      </div>
                      <div>
                        <label className={`block text-[10px] font-bold mb-1 ${muted}`}>Monthly Gross (₹)</label>
                        <NumberInput
                          min={0}
                          value={qGross}
                          onValueChange={(v) => rebuildQuickDraft({ quickGross: Math.max(0, v) })}
                          className={`w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs ${inp}`}
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <div className={`text-[10px] font-bold ${muted}`}>One-Click Legal Clause Chips</div>
                      <div className="flex flex-wrap gap-1.5">
                        {STUDIO_CLAUSE_CHIPS.map((chip) => {
                          const active = selClauses.includes(chip.id);
                          return (
                            <button
                              key={chip.id}
                              type="button"
                              onClick={() => {
                                const next = active
                                  ? selClauses.filter((id) => id !== chip.id)
                                  : [...selClauses, chip.id];
                                rebuildQuickDraft({ selectedClauses: next });
                              }}
                              className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition cursor-pointer ${
                                active
                                  ? 'bg-indigo-600 text-white shadow'
                                  : `border ${bdr} ${muted} hover:border-indigo-500`
                              }`}
                            >
                              {active ? '✓ ' : '+ '}
                              {chip.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div>
                      <label className={`block text-[10px] font-bold mb-1 ${muted}`}>
                        Custom Clause / Special Note (Appended Cleanly)
                      </label>
                      <textarea
                        rows={2}
                        placeholder="e.g. Shift allowance ₹2,000/mo payable on night roster deployment..."
                        value={customNote}
                        onChange={(e) => rebuildQuickDraft({ customClauseNote: e.target.value })}
                        className={`w-full rounded-lg border p-2 text-xs ${inp}`}
                      />
                    </div>
                    <label className="flex items-center gap-2 text-[11px] font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(docStudio.syncProfile)}
                        onChange={(e) =>
                          setDocStudio((prev) =>
                            prev ? { ...prev, syncProfile: e.target.checked } : prev
                          )
                        }
                      />
                      <span>Sync Role, Site, DOJ &amp; Gross changes back to Associate Profile on Save/Send</span>
                    </label>
                    {docStudio.showRawEditor && (
                      <div className="space-y-1.5 pt-1 border-t border-inherit">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className={`text-[10px] font-bold ${muted}`}>Rich Format Editor</span>
                          <div className="flex flex-wrap gap-1">
                            {([
                              ['B', '**Bold text**', 'Bold'],
                              ['I', '*Italic text*', 'Italic'],
                              ['U', '__Underlined__', 'Underline'],
                              ['Callout', '\n> **Important:** Highlighted clause text', 'Callout box'],
                              ['+ Table', '\n| Field | Particulars |\n| Detail | Value |', '2-column table'],
                              ['+ CTC', '\n{{SALARY_TABLE}}', 'Insert Full 3-Part Salary Table'],
                            ] as const).map(([lbl, snippet, tip]) => (
                              <button
                                key={lbl}
                                type="button"
                                title={tip}
                                onClick={() =>
                                  setDocStudio((prev) =>
                                    prev ? { ...prev, draftText: `${prev.draftText}${snippet}` } : prev
                                  )
                                }
                                className={`rounded border px-1.5 py-0.5 text-[9px] font-bold cursor-pointer hover:border-indigo-500 ${bdr}`}
                              >
                                {lbl}
                              </button>
                            ))}
                          </div>
                        </div>
                        <textarea
                          rows={8}
                          value={docStudio.draftText}
                          onChange={(e) =>
                            setDocStudio((prev) => (prev ? { ...prev, draftText: e.target.value } : prev))
                          }
                          className={`w-full rounded-lg border p-2.5 font-mono text-[10px] leading-relaxed outline-none ${inp}`}
                        />
                      </div>
                    )}
                  </div>
                  {/* RIGHT PANE: Live Branded PDF Preview */}
                  <div className="lg:col-span-7 rounded-xl border border-slate-700/60 bg-white overflow-hidden shadow-inner">
                    <iframe
                      title={`Live Branded PDF Preview — ${title}`}
                      srcDoc={livePdfHtml}
                      className="w-full h-[62vh] bg-white"
                    />
                  </div>
                </div>
              );
            })() : (
              <div className="space-y-2">
                {docStudio.mode === 'template' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                    <div className="flex flex-wrap gap-1">
                      {([
                        ['**B**', '**Bold sentence**'],
                        ['*I*', '*Italic text*'],
                        ['__U__', '__Underlined__'],
                        ['> Callout', '\n> **Note:** Key legal/consent highlight'],
                        ['| Table |', '\n| Field | Factual Particulars |\n| Item | Detail |'],
                        ['+ Full CTC Table', '\n{{SALARY_TABLE}}'],
                      ] as const).map(([lbl, snippet]) => (
                        <button
                          key={lbl}
                          type="button"
                          onClick={() =>
                            setDocStudio((prev) =>
                              prev ? { ...prev, templateDraft: `${prev.templateDraft}${snippet}` } : prev
                            )
                          }
                          className={`rounded-lg border px-2 py-1 font-bold cursor-pointer hover:border-indigo-500 ${bdr}`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const tok = e.target.value;
                        if (!tok) return;
                        setDocStudio((prev) =>
                          prev ? { ...prev, templateDraft: `${prev.templateDraft} ${tok}` } : prev
                        );
                        e.target.value = '';
                      }}
                      className={`rounded-lg border px-2 py-1 text-[10px] ${inp}`}
                    >
                      <option value="">+ Insert Merge Field...</option>
                      {LETTER_MERGE_TOKENS.map((t) => (
                        <option key={t.token} value={t.token}>
                          {t.group}: {t.label} ({t.token})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <textarea
                  rows={16}
                  value={docStudio.mode === 'template' ? docStudio.templateDraft : docStudio.draftText}
                  onChange={(e) =>
                    setDocStudio(
                      docStudio.mode === 'template'
                        ? { ...docStudio, templateDraft: e.target.value }
                        : { ...docStudio, draftText: e.target.value }
                    )
                  }
                  className={`w-full rounded-xl border p-3.5 font-mono text-[11px] leading-relaxed outline-none ${inp}`}
                />
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {docStudio.isLetter && (
                <>
                {!(docStudio.docKey === 'offer' && asc.status === 'Pre-Joining') && (
                  <button
                    type="button"
                    onClick={() => {
                      const lKey = docStudio.docKey as AnyLetterKey;
                      const issued = issueOrReissueLetter({
                        associateId: asc.id,
                        empCodeOrRef: asc.empCode || asc.applicationRef || 'DRAFT',
                        associateName: asc.fullName,
                        clientId: asc.clientId,
                        clientName: asc.clientName,
                        letterKey: lKey,
                        letterTitle: title,
                        issuedBy: activeUser.fullName,
                        issuedText: docStudio.draftText,
                        note: 'Issued with edited copy from Letter Studio',
                        mode: isCustomDoc ? 'new_issue' : 'revise',
                        customSubtitle: isCustomDoc ? docStudio.customSubtitle : undefined,
                        requiresConsent: isCustomDoc ? docStudio.requiresConsent : undefined,
                      });
                      toast(
                        `${title} Issued (v${issued.version})`,
                        `Updated letter pushed to ${asc.fullName}'s Associate ESS (${issued.status}).`
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 font-bold text-white shadow cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Issue / Re-issue to ESS
                  </button>
                )}
                {docStudio.docKey === 'offer' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (docStudio.syncProfile) {
                        setAssociates((prev) =>
                          prev.map((a) =>
                            a.id === asc.id
                              ? {
                                  ...a,
                                  role: docStudio.quickRole ?? a.role,
                                  location: docStudio.quickLocation ?? a.location,
                                  joiningDate: docStudio.quickDoj ?? a.joiningDate,
                                  monthlyGross: docStudio.quickGross ?? a.monthlyGross,
                                }
                              : a
                          )
                        );
                      }
                      const existingWf = getLetterWf(asc.id, 'offer');
                      const isRevisionOrFlag =
                        existingWf?.status === 'Revision Requested' ||
                        existingWf?.status === 'Discrepancy Flagged' ||
                        existingWf?.status === 'Rejected';
                      if (existingWf && isRevisionOrFlag) {
                        resolveOfferRevision({
                          recordId: existingWf.id,
                          associateId: asc.id,
                          issuedBy: activeUser.fullName,
                          issuedText: docStudio.draftText,
                          note:
                            existingWf.status === 'Revision Requested'
                              ? 'Revised offer submitted for client approval'
                              : `Resolved candidate ${existingWf.status.toLowerCase()} — sent v${existingWf.version + 1} for client approval`,
                        });
                        if (existingWf.linkedFlagTicketNo) {
                          const linkedFlag = flags.find((f) => f.ticketNo === existingWf.linkedFlagTicketNo);
                          if (linkedFlag) {
                            updateFlagStatus(linkedFlag.id, 'Resolved', 'Revised offer submitted to Client Portal for final approval.');
                          }
                        }
                        toast(
                          `Offer v${existingWf.version + 1} → Client Review`,
                          `Revision saved; awaiting ${asc.clientName} approval before releasing to ESS.`
                        );
                      } else {
                        submitDraftOfferForClientReview({
                          associateId: asc.id,
                          empCodeOrRef: asc.empCode || asc.applicationRef || 'PRE-JOIN',
                          associateName: asc.fullName,
                          clientId: asc.clientId,
                          clientName: asc.clientName,
                          issuedBy: activeUser.fullName,
                          issuedText: docStudio.draftText,
                          note: 'Sent from HR Letter Studio for client review',
                        });
                        toast(
                          `Offer v${(existingWf?.version ?? 0) + 1} Sent to Client Portal`,
                          `Queued for ${asc.clientName} review prior to ESS release.`
                        );
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white shadow cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />{' '}
                    {(() => {
                      const wfOffer = getLetterWf(asc.id, 'offer');
                      if (wfOffer?.status === 'Revision Requested') return `Save v${wfOffer.version + 1} & Resolve Ticket`;
                      if (wfOffer?.status === 'Discrepancy Flagged' || wfOffer?.status === 'Rejected') {
                        return `Save v${wfOffer.version + 1} & Send to Client Review`;
                      }
                      return wfOffer && wfOffer.version > 0
                        ? `Send v${wfOffer.version + 1} to Client Review`
                        : 'Send to Client Review';
                    })()}
                  </button>
                )}
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  const effAgency = getClientBillingOffice(asc.clientId);
                  if (docStudio.isLetter) {
                    const html = buildBrandedLetterHtml({
                      letterKey: docStudio.docKey as AnyLetterKey,
                      renderedText: docStudio.draftText,
                      associate: asc,
                      cycle: activeCycle,
                      agency: effAgency,
                      fnfLwd: fnfLwdMap.get(asc.id),
                      minWagesTable: minWagesConfig.table,
                      clickwrap: findClickwrapSignature(asc.id, 'letter', docStudio.docKey),
                      customTitle: isCustomDoc ? docStudio.customTitle : undefined,
                      customSubtitle: isCustomDoc ? docStudio.customSubtitle : undefined,
                      requiresAcceptance: isCustomDoc ? docStudio.requiresConsent : undefined,
                    });
                    openBrandedPrintWindow(html);
                  } else {
                    void openOfficialJoiningKitPdf({
                      docKey: docStudio.docKey as JoiningKitDocKey,
                      associate: asc,
                      clients,
                      agency: effAgency,
                      clickwrap: findClickwrapSignature(asc.id, 'joiningKit', docStudio.docKey),
                    });
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 font-bold text-white shadow cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Official PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadFile(`Apxio_${docStudio.docKey}_${refTag}.txt`, docStudio.draftText, 'text/plain');
                  toast('Document Downloaded', `${title} saved for ${asc.fullName || refTag}.`);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download (.txt)
              </button>
            </div>
          </Modal>
        );
      })()}
      {/* SMART FLEXIBLE BULK ASSOCIATE UPLOAD & UPSERT MODAL */}
      {bulkAscOpen && (
        <SmartBulkUploadModal
          dark={dark}
          title="Smart Bulk Associates Upload (Create-Only — Existing Data Protected)"
          subtitle="Required: FullName, Mobile, ClientId • Security guard: existing associates (matching EmpCode, Mobile, PAN, or UAN) are blocked and never overwritten"
          filePrefix="Apxio_Associates"
          allowUpsertModes={false}
          schema={ASSOCIATE_BULK_SCHEMA}
          dynamicOptions={{
            ClientId: clients.map((c) => c.id),
            PONumber: Array.from(new Set(clients.flatMap((c) => c.workLocations.flatMap((l) => l.pos.map((p) => p.poNumber))))),
            Location: Array.from(new Set(clients.flatMap((c) => c.workLocations.map((l) => l.label)))),
          }}
          exportCurrentRows={filteredAssociates.map((a) => ({
            EmpCode: a.empCode,
            ApplicationRef: a.applicationRef ?? '',
            FullName: a.fullName,
            Mobile: a.mobileNumber ?? '',
            ClientId: a.clientId,
            Email: a.email ?? '',
            Gender: a.gender,
            DOB: a.dob ?? '',
            ResidentialAddress: a.residentialAddress ?? '',
            JoiningDate: a.joiningDate,
            ContractEndDate: a.contractEndDate,
            Role: a.role,
            Category: a.category,
            SkillLevel: a.skillLevel,
            EngagementType: a.engagementType,
            Location: a.location,
            PONumber: a.poNumber,
            State: a.state,
            MonthlyGross: a.monthlyGross,
            MonthlyBillRate: a.monthlyBillRate,
            PAN: a.panNumber,
            Department: a.department ?? '',
            UAN: a.uanNumber,
            PFMemberID: a.pfMemberId ?? '',
            ESICNumber: a.esicNumber ?? '',
            BankAccountNumber: a.bankAccountNumber ?? '',
            IFSC: a.ifscCode,
            PFOnActuals: a.pfOnActuals ? 'true' : 'false',
            VPFPercent: a.vpfPercent ?? 0,
            IsInternationalWorker: a.isInternationalWorker ? 'true' : 'false',
            IsPwd: a.isPwd ? 'true' : 'false',
            LWFApplicable: a.lwfApplicable ? 'true' : 'false',
            LWWApplicable: a.lwwApplicable ? 'true' : 'false',
            IncludeMonthlyBonus: a.includeMonthlyBonus ? 'true' : 'false',
            IncludeContractualExGratia: a.includeContractualExGratia ? 'true' : 'false',
            IncludeMonthlyGratuity: a.includeMonthlyGratuity ? 'true' : 'false',
            ClientManager: a.clientManager ?? '',
            Status: a.status,
          }))}
          headerSlot={
            <div className={`rounded-xl border p-2.5 flex flex-wrap items-center gap-2 ${bdr}`}>
              <span className="text-[11px] font-bold">Default Client (blank ClientId only):</span>
              <select
                value={bulkDefaultClientId}
                onChange={(e) => setBulkDefaultClientId(e.target.value)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${inp}`}
              >
                <option value="">— Require Valid ClientId / Name in CSV —</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.id})</option>
                ))}
              </select>
            </div>
          }
          onEvaluateRow={(row) => {
            const v = row.values;
            const empCode = v.EmpCode?.trim();
            const mobCheck = normalizeMobile(v.Mobile || '');
            const panCheck = (v.PAN || '').trim().toUpperCase();
            const uanCheck = (v.UAN || '').replace(/\D/g, '');
            const existing = associates.find(
              (a) =>
                (empCode && a.empCode.toLowerCase() === empCode.toLowerCase()) ||
                (mobCheck.length === 10 && normalizeMobile(a.mobileNumber || '') === mobCheck) ||
                (panCheck.length === 10 && (a.panNumber || '').toUpperCase() === panCheck) ||
                (uanCheck.length === 12 && (a.uanNumber || '').replace(/\D/g, '') === uanCheck)
            );
            const notes: string[] = [];
            let blocked = false;
            if (existing) {
              return {
                rowNumber: row.rowNumber,
                action: 'skip',
                status: 'blocked',
                primaryLabel: existing.fullName,
                secondaryLabel: `${existing.empCode || 'Pre-Join'} • ${existing.clientName}`,
                changedFields: [],
                notes: ['Blocked: Existing associate record cannot be overwritten via bulk upload'],
              };
            }
            if (!v.FullName) { blocked = true; notes.push('Missing FullName'); }
            const cliMatch = resolveCsvClientMatch(v.ClientId, clients, bulkDefaultClientId || undefined);
            if (!cliMatch.client) { blocked = true; notes.push(cliMatch.error || 'Client not found'); }
            const mob = normalizeMobile(v.Mobile || '');
            const pan = (v.PAN || '').toUpperCase();
            if (mob.length < 10) notes.push('Mobile < 10 digits');
            if (pan && !validatePan(pan, 'individual').valid) notes.push(`Invalid PAN (${pan})`);
            const dnrHit = checkDnrMatch(mob, pan);
            if (dnrHit) { blocked = true; notes.push(`DNR MATCH (${dnrHit.reason})`); }
            return {
              rowNumber: row.rowNumber,
              action: 'create',
              status: blocked ? 'blocked' : notes.length > 0 ? 'warning' : 'valid',
              primaryLabel: v.FullName || `Row ${row.rowNumber}`,
              secondaryLabel: `${cliMatch.client?.name || v.ClientId || '—'} • ${v.Role || 'Associate'}`,
              changedFields: Object.keys(v),
              notes,
            };
          }}
          onCommit={(rows) => {
            let created = 0;
            let skipped = 0;
            const nextAscs = [...associates];
            rows.forEach((row) => {
              const v = row.values;
              const empCode = v.EmpCode?.trim();
              const mobCheck = normalizeMobile(v.Mobile || '');
              const panCheck = (v.PAN || '').trim().toUpperCase();
              const uanCheck = (v.UAN || '').replace(/\D/g, '');
              const exists = nextAscs.some(
                (a) =>
                  (empCode && a.empCode.toLowerCase() === empCode.toLowerCase()) ||
                  (mobCheck.length === 10 && normalizeMobile(a.mobileNumber || '') === mobCheck) ||
                  (panCheck.length === 10 && (a.panNumber || '').toUpperCase() === panCheck) ||
                  (uanCheck.length === 12 && (a.uanNumber || '').replace(/\D/g, '') === uanCheck)
              );
              if (exists) {
                skipped += 1;
                return;
              }
              const gross = parseNumCell(v.MonthlyGross);
              const bill = parseNumCell(v.MonthlyBillRate);
              const doj = parseDateCell(v.JoiningDate);
              const endDt = parseDateCell(v.ContractEndDate);
              const dob = parseDateCell(v.DOB);
              const vpf = parseNumCell(v.VPFPercent);
              {
                const cliMatch = resolveCsvClientMatch(v.ClientId, clients, bulkDefaultClientId || undefined);
                if (!cliMatch.client || !v.FullName) return;
                const cli = cliMatch.client;
                const l0 = cli.workLocations[0];
                const effState = (v.State as IndianState) || l0?.state || cli.state;
                const effGross = gross !== undefined ? Math.max(0, gross) : 25_000;
                const effDoj = doj || getTodayIso();
                const ins = getInsuranceSummary(cli.insurance);
                nextAscs.unshift({
                  ...SEED_ASSOCIATES[0],
                  id: mintId('asc'),
                  empCode: v.EmpCode || mintAssociateId(),
                  applicationRef: v.ApplicationRef || mintApplicationRef(),
                  mobileNumber: normalizeMobile(v.Mobile || ''),
                  fullName: v.FullName,
                  email: v.Email ?? '',
                  gender: (v.Gender as Associate['gender']) || 'Male',
                  dob,
                  residentialAddress: v.ResidentialAddress,
                  joiningDate: effDoj,
                  contractEndDate: endDt || addMonths(effDoj, 12),
                  role: v.Role || 'Associate',
                  category: (v.Category as StaffingCategory) || 'General Staffing',
                  skillLevel: (v.SkillLevel as Associate['skillLevel']) || 'Skilled',
                  engagementType: (v.EngagementType?.toLowerCase() === 'transfer' ? 'Transfer' : 'Sourcing') as EngagementType,
                  clientId: cli.id,
                  clientName: cli.name,
                  location: v.Location || l0?.label || 'Main Site',
                  poNumber: v.PONumber || l0?.pos[0]?.poNumber || '',
                  state: effState,
                  status: (v.Status as Associate['status']) || 'Active',
                  monthlyGross: effGross,
                  monthlyBillRate: bill !== undefined ? Math.max(0, bill) : Math.round(effGross * 1.25),
                  salaryStructure: defaultStructure(effGross, effState),
                  panNumber: (v.PAN || '').toUpperCase(),
                  department: v.Department || undefined,
                  uanNumber: (v.UAN || '').replace(/\D/g, ''),
                  pfMemberId: v.PFMemberID ? v.PFMemberID.toUpperCase() : undefined,
                  esicNumber: v.ESICNumber || null,
                  bankAccountNumber: (v.BankAccountNumber || '').replace(/\D/g, ''),
                  bankAccountLast4: (v.BankAccountNumber || '').replace(/\D/g, '').slice(-4),
                  ifscCode: (v.IFSC || '').toUpperCase(),
                  pfOnActuals: parseBoolCell(v.PFOnActuals) ?? false,
                  vpfPercent: vpf !== undefined ? Math.min(100, Math.max(0, vpf)) : 0,
                  isInternationalWorker: parseBoolCell(v.IsInternationalWorker) ?? false,
                  isPwd: parseBoolCell(v.IsPwd) ?? false,
                  lwfApplicable: true,
                  lwwApplicable: parseBoolCell(v.LWWApplicable) ?? false,
                  includeMonthlyBonus: parseBoolCell(v.IncludeMonthlyBonus) ?? false,
                  includeContractualExGratia: parseBoolCell(v.IncludeContractualExGratia) ?? false,
                  includeMonthlyGratuity: parseBoolCell(v.IncludeMonthlyGratuity) ?? false,
                  clientManager: v.ClientManager ?? cli.contactName,
                  insuranceMonthlyCost: ins.total,
                  insuranceTags: ins.tags,
                });
                created += 1;
              }
            });
            setAssociates(nextAscs);
            setBulkAscOpen(false);
            setWorkspaceTab('confirmed');
            logAudit(activeUser.fullName, `Bulk uploaded ${created} new associate(s)${skipped > 0 ? ` (${skipped} existing blocked)` : ''}`);
            toast('Bulk Associates Imported', `${created} created${skipped > 0 ? ` • ${skipped} existing skipped (overwrite blocked)` : ''}.`);
          }}
          onClose={() => setBulkAscOpen(false)}
        />
      )}
      {bulkExtOpen && (() => {
        const selectedClientIds = Array.from(
          new Set(associates.filter((a) => selExtIds.includes(a.id)).map((a) => a.clientId))
        );
        return (
          <Modal
            title={`Bulk Contract Extension (${selExtIds.length} Associates)`}
            onClose={() => setBulkExtOpen(false)}
            dark={dark}
            maxW="max-w-lg"
          >
            {renderExtensionControls(selExtIds, selectedClientIds, 'Apply Bulk Extension', () => {
              setBulkExtOpen(false);
              setSelExtIds([]);
            })}
          </Modal>
        );
      })()}
            {idCardAsc && (
        <DigitalIdCardModal
          associate={idCardAsc}
          agencyProfile={getClientBillingOffice(idCardAsc.clientId)}
          dark={dark}
          onClose={() => setIdCardAsc(null)}
        />
      )}
            {maternityOpen && (
        <MaternityTrackerModal dark={dark} onClose={() => setMaternityOpen(false)} />
      )}
      {assetsOpen && (
     <AssetRegisterModal dark={dark} onClose={() => setAssetsOpen(false)} />
      )}
      {governanceOpen && (
        <OpsGovernanceModal dark={dark} onClose={() => setGovernanceOpen(false)} />
      )}
      {takeoverOpen && (
        <VendorTakeoverModal dark={dark} onClose={() => setTakeoverOpen(false)} />
      )}
      {customLetterModal?.open && (() => {
        const targetAsc = associates.find((a) => a.id === customLetterModal.targetAscId) ?? associates[0];
        return (
          <Modal
            title={customLetterModal.editId ? `Edit Custom Letter — ${customLetterModal.title}` : 'New / Upload Custom Consent Letter'}
            subtitle="Upload Word (.docx) or .txt/.md (bold/italic/tables preserved!) — {{MERGE_TOKENS}} auto-sync to every associate"
            onClose={() => setCustomLetterModal(null)}
            dark={dark}
            maxW="max-w-3xl"
          >
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Letter Title * (e.g. Salary Reduction Consent Letter)</label>
                  <input
                    value={customLetterModal.title}
                    onChange={(e) => setCustomLetterModal({ ...customLetterModal, title: e.target.value })}
                    placeholder="e.g. Salary Reduction Consent Letter"
                    className={`w-full rounded-xl border px-3 py-2 outline-none ${inp}`}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-bold mb-1 ${muted}`}>Banner Subtitle</label>
                  <input
                    value={customLetterModal.subtitle}
                    onChange={(e) => setCustomLetterModal({ ...customLetterModal, subtitle: e.target.value })}
                    placeholder="Associate Consent & Acknowledgement"
                    className={`w-full rounded-xl border px-3 py-2 outline-none ${inp}`}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customLetterModal.requiresConsent}
                    onChange={(e) => setCustomLetterModal({ ...customLetterModal, requiresConsent: e.target.checked })}
                  />
                  Require Associate Consent / e-Sign Block (enables Clickwrap e-Sign in ESS)
                </label>
                <label className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> Upload .docx / .txt / .md
                  <input
                    type="file"
                    accept=".docx,.txt,.md"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      void extractLetterTemplateFromFile(file)
                        .then((parsed) => {
                          const inferredTitle =
                            customLetterModal.title.trim() ||
                            file.name.replace(/\.(docx|txt|md)$/i, '').replace(/[_-]+/g, ' ').trim();
                          setCustomLetterModal((prev) =>
                            prev ? { ...prev, title: inferredTitle, bodyTemplate: parsed } : prev
                          );
                          toast('Format Imported', `Loaded "${file.name}" — formatting & tables preserved. Insert {{MERGE_TOKENS}} for auto-sync.`);
                        })
                        .catch((err) => {
                          toast('Upload Failed', err instanceof Error ? err.message : 'Could not parse file.', 'warning');
                        });
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <div className="flex flex-wrap gap-1">
                  {([
                    ['**B**', '**Bold sentence**'],
                    ['*I*', '*Italic text*'],
                    ['__U__', '__Underlined__'],
                    ['> Consent Box', '\n> **Consent:** I voluntarily agree to the above terms.'],
                    ['| Table |', '\n| Field | Particulars |\n| Item | Detail |'],
                    ['+ Full CTC Table', '\n{{SALARY_TABLE}}'],
                  ] as const).map(([lbl, snip]) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() =>
                        setCustomLetterModal((prev) =>
                          prev ? { ...prev, bodyTemplate: `${prev.bodyTemplate}${snip}` } : prev
                        )
                      }
                      className={`rounded-lg border px-2 py-1 font-bold cursor-pointer hover:border-indigo-500 ${bdr}`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const tok = e.target.value;
                    if (!tok) return;
                    setCustomLetterModal((prev) =>
                      prev ? { ...prev, bodyTemplate: `${prev.bodyTemplate} ${tok}` } : prev
                    );
                    e.target.value = '';
                  }}
                  className={`rounded-lg border px-2 py-1 text-[10px] ${inp}`}
                >
                  <option value="">+ Insert Merge Field...</option>
                  {LETTER_MERGE_TOKENS.map((t) => (
                    <option key={t.token} value={t.token}>
                      {t.group}: {t.label} ({t.token})
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={12}
                value={customLetterModal.bodyTemplate}
                onChange={(e) => setCustomLetterModal({ ...customLetterModal, bodyTemplate: e.target.value })}
                className={`w-full rounded-xl border p-3 font-mono text-[11px] leading-relaxed outline-none ${inp}`}
              />
              <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
                <button
                  type="button"
                  onClick={() => setCustomLetterModal(null)}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!customLetterModal.title.trim()) {
                      toast('Title Required', 'Enter a letter title (e.g. Salary Reduction Consent Letter).', 'warning');
                      return;
                    }
                    const saved = upsertCustomLetterTpl({
                      id: customLetterModal.editId,
                      title: customLetterModal.title,
                      subtitle: customLetterModal.subtitle,
                      bodyTemplate: customLetterModal.bodyTemplate.replace(/\{\{TITLE_UPPER\}\}/g, customLetterModal.title.trim().toUpperCase()),
                      requiresConsent: customLetterModal.requiresConsent,
                      createdBy: activeUser.fullName,
                    });
                    setCustomLetterModal(null);
                    toast('Custom Letter Saved', `"${saved.title}" is now reusable for all associates with auto data sync.`);
                  }}
                  className={`rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-4 py-2 font-bold text-emerald-300 cursor-pointer`}
                >
                  Save Template
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!customLetterModal.title.trim()) {
                      toast('Title Required', 'Enter a letter title before previewing.', 'warning');
                      return;
                    }
                    const saved = upsertCustomLetterTpl({
                      id: customLetterModal.editId,
                      title: customLetterModal.title,
                      subtitle: customLetterModal.subtitle,
                      bodyTemplate: customLetterModal.bodyTemplate.replace(/\{\{TITLE_UPPER\}\}/g, customLetterModal.title.trim().toUpperCase()),
                      requiresConsent: customLetterModal.requiresConsent,
                      createdBy: activeUser.fullName,
                    });
                    setCustomLetterModal(null);
                    if (targetAsc) openCustomLetterStudio(targetAsc, saved);
                  }}
                  className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white shadow cursor-pointer"
                >
                  Save &amp; Preview with Data
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}
      {bulkDelOpen && (() => {
        const toDelete = associates.filter((a) => selAscIds.includes(a.id));
        return (
          <Modal
            title={`Confirm Bulk Delete (${toDelete.length} Associate${toDelete.length === 1 ? '' : 's'})`}
            subtitle="Permanent removal from the active roster — this action is logged to Audit Trail"
            onClose={() => setBulkDelOpen(false)}
            dark={dark}
            maxW="max-w-lg"
          >
            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-rose-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <strong>Are you sure?</strong> Selected associates will be permanently removed from Associate 360° and Payroll. Consider exporting a JSON backup first in <strong>Settings → Backup</strong>.
                </div>
              </div>
              <div className={`rounded-xl border p-2.5 max-h-44 overflow-auto space-y-1 font-mono text-[11px] ${bdr}`}>
                {toDelete.map((a) => (
                  <div key={a.id} className="flex justify-between gap-2">
                    <span className="font-sans font-bold truncate">{a.fullName}</span>
                    <span className={muted}>{a.empCode || a.applicationRef} • {a.clientName}</span>
                  </div>
                ))}
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setBulkDelOpen(false)}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const count = toDelete.length;
                    deleteAssociates(selAscIds);
                    logAudit(
                      activeUser.fullName,
                      `Bulk deleted ${count} associate entr${count === 1 ? 'y' : 'ies'}: ${toDelete.map((a) => a.empCode || a.fullName).slice(0, 5).join(', ')}${count > 5 ? '…' : ''}`
                    );
                    setSelAscIds([]);
                    setBulkDelOpen(false);
                    toast('Bulk Deleted', `Removed ${count} associate entr${count === 1 ? 'y' : 'ies'}.`, 'warning');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 font-bold text-white cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Confirm Delete ({toDelete.length})
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}
      {hrRevTicketModal && (
        <Modal
          title={`Raise Salary Revision Ticket to Client — ${hrRevTicketModal.asc.fullName}`}
          subtitle={`${hrRevTicketModal.asc.clientName} • Salary updates automatically only after Client Portal approval`}
          onClose={() => setHrRevTicketModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const a = hrRevTicketModal.asc;
              const newGross = Math.max(1_000, Math.round(hrRevTicketModal.proposedGross));
              const newBill = Math.max(a.monthlyBillRate, Math.round(hrRevTicketModal.proposedBillRate));
              const ratio = a.monthlyGross > 0 ? newGross / a.monthlyGross : 1;
              const newBasic = Math.round(a.salaryStructure.basic * ratio);
              const newHra = Math.round(a.salaryStructure.hra * ratio);
              const custSum = a.salaryStructure.customComponents.reduce((s, c) => s + c.amount, 0);
              const newSpecial = Math.max(0, newGross - newBasic - newHra - custSum);
              const cleanReason = hrRevTicketModal.reason.trim() || 'Candidate-requested salary revision';
              const flag = raiseFlag({
                channel: 'Internal Flag',
                category: 'Client Billing / Rate Card',
                priority: 'High',
                title: `HR Ops Salary Revision Ticket: ${a.fullName} (${a.empCode || a.applicationRef})`,
                description: `Proposed Gross ${inr(a.monthlyGross)} → ${inr(newGross)}, Bill Rate ${inr(a.monthlyBillRate)} → ${inr(newBill)}. Reason: ${cleanReason}`,
                assignedToRole: 'Payroll Maker',
                linkedModule: 'associates',
                linkedEntityRef: a.empCode || a.applicationRef,
                linkedEntityName: a.fullName,
                clientName: a.clientName,
              });
              enqueueSalaryRevisions([
                {
                  clientId: a.clientId,
                  clientName: a.clientName,
                  associateId: a.id,
                  empCode: a.empCode || a.applicationRef || 'PRE-JOIN',
                  associateName: a.fullName,
                  state: a.state,
                  skillLevel: a.skillLevel,
                  effectiveCycle: activeCycle,
                  modeLabel: `HR Ticket (${flag.ticketNo})`,
                  reason: cleanReason,
                  requestedBy: activeUser.fullName,
                  oldBasic: a.salaryStructure.basic,
                  oldHra: a.salaryStructure.hra,
                  oldSpecial: a.salaryStructure.specialAllowance,
                  oldGross: a.monthlyGross,
                  oldBillRate: a.monthlyBillRate,
                  newBasic,
                  newHra,
                  newSpecial,
                  newGross,
                  newBillRate: newBill,
                  billRateDelta: newBill - a.monthlyBillRate,
                },
              ]);
              logAudit(activeUser.fullName, `Raised Salary Revision Ticket (${flag.ticketNo}) to ${a.clientName} for ${a.fullName}`);
              setHrRevTicketModal(null);
            }}
            className="space-y-3 text-xs"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={fieldLabelCls}>Current Gross (₹)</label>
                <div className={`rounded-xl border px-3 py-2 font-mono ${bdr} ${muted}`}>{inr(hrRevTicketModal.asc.monthlyGross)}</div>
              </div>
              <div>
                <label className={fieldLabelCls}>Proposed Gross (₹) *</label>
                <NumberInput
                  min={1000}
                  value={hrRevTicketModal.proposedGross}
                  onValueChange={(v) => setHrRevTicketModal({ ...hrRevTicketModal, proposedGross: Math.max(0, v || 0) })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Current Bill Rate (₹)</label>
                <div className={`rounded-xl border px-3 py-2 font-mono ${bdr} ${muted}`}>{inr(hrRevTicketModal.asc.monthlyBillRate)}</div>
              </div>
              <div>
                <label className={fieldLabelCls}>Proposed Bill Rate (₹) *</label>
                <NumberInput
                  min={1000}
                  value={hrRevTicketModal.proposedBillRate}
                  onValueChange={(v) => setHrRevTicketModal({ ...hrRevTicketModal, proposedBillRate: Math.max(0, v || 0) })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                />
              </div>
            </div>
            <div>
              <label className={fieldLabelCls}>Candidate / HR Remarks *</label>
              <textarea
                required
                rows={2}
                value={hrRevTicketModal.reason}
                onChange={(e) => setHrRevTicketModal({ ...hrRevTicketModal, reason: e.target.value })}
                className={`w-full rounded-xl border p-2.5 ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setHrRevTicketModal(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2 font-bold text-white cursor-pointer">Send Ticket to Client Portal</button>
            </div>
          </form>
        </Modal>
      )}
      {reSignModal && (
        <Modal
          title={`Request Fresh e-Sign — ${reSignModal.docTitle}`}
          subtitle={`${reSignModal.associateName} (${reSignModal.empCodeOrRef}) • Prior signature & timestamp are preserved in audit history`}
          onClose={() => setReSignModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!reSignModal.reason.trim()) return;
              requestClickwrapReSign({
                associateId: reSignModal.associateId,
                empCodeOrRef: reSignModal.empCodeOrRef,
                signerName: reSignModal.associateName,
                docKind: 'joiningKit',
                docKey: reSignModal.docKey,
                docTitle: reSignModal.docTitle,
                reason: reSignModal.reason,
                requestedBy: activeUser.fullName,
              });
              setAssociates((prev) =>
                prev.map((a) =>
                  a.id === reSignModal.associateId
                    ? {
                        ...a,
                        joiningKitCollected: {
                          ...a.joiningKitCollected,
                          [reSignModal.docKey]: false,
                        },
                      }
                    : a
                )
              );
              logAudit(
                activeUser.fullName,
                `Requested fresh e-Sign on ${reSignModal.docTitle} for ${reSignModal.associateName}: ${reSignModal.reason.trim()}`
              );
              toast('Re-Sign Unlocked', `${reSignModal.associateName} can now submit a fresh one-time e-Sign in ESS.`);
              setReSignModal(null);
            }}
            className="space-y-3 text-xs"
          >
            <div className="space-y-1.5">
              <div className={`text-[10px] font-bold ${muted}`}>Quick Trigger Reason (Archives v1 → Unlocks v2):</div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Bank Details Changed',
                  'Nominee Details Changed',
                  'Name as per Aadhaar Changed',
                  'Mobile Number Changed',
                  'Residential Address Changed',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setReSignModal({ ...reSignModal, reason: `${preset} — verified & updated in profile` })}
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold cursor-pointer hover:border-amber-500/60 ${bdr}`}
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className={fieldLabelCls}>Mandatory Reason for Requesting Re-Sign *</label>
              <textarea
                required
                rows={3}
                placeholder="e.g. Bank Details / Nominee / Name as per Aadhaar / Mobile / Residential Address updated"
                value={reSignModal.reason}
                onChange={(e) => setReSignModal({ ...reSignModal, reason: e.target.value })}
                className={`w-full rounded-xl border p-2.5 ${inp}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReSignModal(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
              <button type="submit" className="rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2 font-bold text-white cursor-pointer">
                Unlock Re-Sign
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
};