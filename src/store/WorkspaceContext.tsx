// ============================================================================
// Apxio HRMS — Centralized State Bridge, RBAC Users, Flags & ATS Handoff
// ============================================================================
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AgencyOffice,
  AgencyProfile,
  Associate,
  AssociateLeaveRecord,
  AtsCandidate,
  AuditLogEntry,
  ClientAccount,
  ClientInvoice,
  ComplianceFiling,
  CreditDebitNote,
  CycleAssociateOverride,
  CycleOverridesMap,
  DnrBlacklistEntry,
  ExtensionRecord,
  FlagChannel,
  FlagPriority,
  FlagStatus,
  FnfRecord,
  IdSequences,
  IndianState,
  LetterTemplateKey,
  MinWagesConfig,
  NavSection,
  PayrollCycle,
  PayrollCycleStatus,
  PayrollRow,
  RedeploymentRecord,
  ReimbursementClaim,
  SalaryAdvance,
  SalaryRevisionRecord,
  SupportFlag,
  ToastMessage,
  UserAccount,
  UserPermissions,
  UserRole,
  WorkspaceSnapshot,
} from '../types/hrms.types';
import {
  AGENCY_PROFILE,
  CYCLE_META,
  DEFAULT_MIN_WAGES_CONFIG,
  DEFAULT_MIN_WAGES_TABLE,
  createDefaultAgencyOffice,
  getCurrentCycle,
  getFinancialYearShortCode,
  getTodayIso,
  resolveBillingOffice,
} from '../config/statutory.config';
import { DEFAULT_LETTER_TEMPLATES } from '../config/documents.config';
import { SEED_USERS, canDeleteRecord, getEffectivePermissions } from '../config/rbac.config';
import {
  SEED_ASSOCIATES,
  SEED_AUDIT_LOGS,
  SEED_CANDIDATES,
  SEED_CLIENTS,
  SEED_COMPLIANCE,
  SEED_CYCLE_OVERRIDES,
  SEED_CYCLE_STATUS,
  SEED_EXTENSIONS,
  SEED_FNF,
  SEED_ID_SEQUENCES,
  SEED_INVOICES,
  SEED_LEAVES,
  SEED_NOTES,
  SEED_REIMBURSEMENTS,
} from '../data/seed.data';
import {
  addMonths,
  defaultStructure,
  formatApplicationRef,
  getInsuranceSummary,
  getYearMonthKey,
  normalizeMobile,
  sumStructure,
} from '../engine/formatters';
import { computePayroll, resolveCycleAssociate } from '../engine/payroll.engine';
import { mintId } from '../engine/idGenerator';
import { computeJanuaryEncashmentForCycle } from '../engine/leavePolicyLink.engine';
import { buildCtcCompliantStructure, solveSalaryCalculation } from '../engine/salaryCalculator.engine';
import { CURRENT_SCHEMA_VERSION, migrateWorkspaceSnapshot } from '../engine/migrations.engine';
import { hydrateServerSession, setAuthSessionFromUser, validateImpersonationTransition } from '../services/authSession.service';
import { activeDataAdapter, workspaceAdapter, type StorageUsageStats } from '../services/dataAdapter';
import { payrollRepo, supportRepo, usersRepo } from '../services/domainRepositories';
import { computeFyYtdTaxSummary } from '../engine/tax.engine';
import {
  AUX_UPDATED_EVENT,
  clearAuxiliaryStores,
  getLockedClientIdsForCycle,
  isClientCycleLocked,
  readAuxiliaryStores,
  readLastBackupIso,
  readTaxDeclarations,
  writeAuxiliaryStores,
  writeLastBackupIso,
} from '../services/auxiliaryStore';
import { loadMaternityCases } from '../services/ops.store';
import { readMasterRules } from '../services/masterRules.store';
import { loadLetterWorkflows, persistLetterWorkflows, useLetterWorkflow } from '../services/letterWorkflow.store';
import { renderAutoFilledLetter } from '../engine/documents.engine';
import { resolveStateAlpha2 } from '../engine/invoicePrint.engine';
import { storageRepo } from '../services/storageRepository';
import {
  BLANK_ID_SEQUENCES,
  backfillClientId,
  DEFAULT_RECRUITERS,
  computeLastAssociateSeq,
  computeNextUnusedAssociateId,
  getNextClientCode,
  getThemeClasses,
  hydrateCandidates,
  hydrateClientCodes,
  hydrateRecruiters,
  hydrateSequences,
  isInvalidRecruiter,
  sanitizeAssociates,
  sanitizeClients,
  sanitizeExtensions,
  type ThemeClasses,
} from './workspaceHelpers';
export { DEFAULT_RECRUITERS, getNextClientCode, getThemeClasses, type ThemeClasses };
const loadStoredWorkspace = (): Partial<WorkspaceSnapshot> | null => workspaceAdapter.load();
export interface ExecutiveStats {
  billing: number;
  ctc: number;
  net: number;
  insurance: number;
  margin: number;
  marginPct: number;
  active: number;
}
export interface WorkspaceContextValue {
  activeCycle: PayrollCycle;
  setActiveCycle: (cycle: PayrollCycle) => void;
  cycleStatusMap: Record<PayrollCycle, PayrollCycleStatus>;
  setCycleStatusMap: React.Dispatch<React.SetStateAction<Record<PayrollCycle, PayrollCycleStatus>>>;
  currentCycleStatus: PayrollCycleStatus;
  isCycleLocked: boolean;
  partialClientLockCount: number;
  cycleOverrides: CycleOverridesMap;
  setCycleOverrides: React.Dispatch<React.SetStateAction<CycleOverridesMap>>;
  patchCycleOverride: (
    ascId: string,
    patch: Partial<CycleAssociateOverride>,
    cycle?: PayrollCycle
  ) => void;
  auditLogs: AuditLogEntry[];
  logAudit: (actor: string, action: string) => void;
  // Core Domain Collections
  clients: ClientAccount[];
  setClients: React.Dispatch<React.SetStateAction<ClientAccount[]>>;
  associates: Associate[];
  setAssociates: React.Dispatch<React.SetStateAction<Associate[]>>;
  extensions: ExtensionRecord[];
  setExtensions: React.Dispatch<React.SetStateAction<ExtensionRecord[]>>;
  salaryRevisions: SalaryRevisionRecord[];
  setSalaryRevisions: React.Dispatch<React.SetStateAction<SalaryRevisionRecord[]>>;
  redeployments: RedeploymentRecord[];
  setRedeployments: React.Dispatch<React.SetStateAction<RedeploymentRecord[]>>;
  dnrList: DnrBlacklistEntry[];
  setDnrList: React.Dispatch<React.SetStateAction<DnrBlacklistEntry[]>>;
  claims: ReimbursementClaim[];
  setClaims: React.Dispatch<React.SetStateAction<ReimbursementClaim[]>>;
  fnfs: FnfRecord[];
  setFnfs: React.Dispatch<React.SetStateAction<FnfRecord[]>>;
  compliance: ComplianceFiling[];
  setCompliance: React.Dispatch<React.SetStateAction<ComplianceFiling[]>>;
  invoices: ClientInvoice[];
  setInvoices: React.Dispatch<React.SetStateAction<ClientInvoice[]>>;
  notes: CreditDebitNote[];
  setNotes: React.Dispatch<React.SetStateAction<CreditDebitNote[]>>;
  candidates: AtsCandidate[];
  setCandidates: React.Dispatch<React.SetStateAction<AtsCandidate[]>>;
  leavesMap: Record<string, AssociateLeaveRecord>;
  setLeavesMap: React.Dispatch<React.SetStateAction<Record<string, AssociateLeaveRecord>>>;
  letterTemplates: Record<LetterTemplateKey, string>;
  setLetterTemplates: React.Dispatch<React.SetStateAction<Record<LetterTemplateKey, string>>>;
  minWagesConfig: MinWagesConfig;
  setMinWagesConfig: React.Dispatch<React.SetStateAction<MinWagesConfig>>;
  // Editable Corporate & Brand Identity + Multi-Office Branch Support
  agencyProfile: AgencyProfile;
  setAgencyProfile: React.Dispatch<React.SetStateAction<AgencyProfile>>;
  agencyOffices: AgencyOffice[];
  setAgencyOffices: React.Dispatch<React.SetStateAction<AgencyOffice[]>>;
  getClientBillingOffice: (clientId?: string | null) => AgencyProfile;
  // Stage 2: Multi-User RBAC (Create -> Delete + Handover) & Support Flags
  users: UserAccount[];
  activeUser: UserAccount;
  impersonatedByUserId: string | null;
  setActiveUserId: (userId: string) => void;
  exitImpersonation: () => void;
  effectivePermissions: UserPermissions;
  createUser: (user: Omit<UserAccount, 'id' | 'status' | 'createdOn' | 'lastActiveAt'>) => boolean;
  updateUser: (userId: string, patch: Partial<UserAccount>) => void;
  toggleSuspendUser: (userId: string) => void;
  deleteOrArchiveUser: (userId: string, handoverToUserId?: string) => void;
  restoreUser: (userId: string) => void;
  flags: SupportFlag[];
  setFlags: React.Dispatch<React.SetStateAction<SupportFlag[]>>;
  openFlagsCount: number;
  raiseFlag: (params: {
    channel?: FlagChannel;
    category: string;
    priority: FlagPriority;
    title: string;
    description: string;
    assignedToRole?: UserRole;
    linkedModule: NavSection;
    linkedEntityRef?: string;
    linkedEntityName?: string;
    clientId?: string;
    clientName?: string;
  }) => SupportFlag;
  updateFlagStatus: (flagId: string, status: FlagStatus, resolutionNote?: string) => void;
  addFlagReply: (flagId: string, message: string) => void;
  // Salary Advances / Field Imprest Ledger
  advances: SalaryAdvance[];
  setAdvances: React.Dispatch<React.SetStateAction<SalaryAdvance[]>>;
  activeAdvanceEmiMap: Map<string, number>;
  addAdvance: (adv: Omit<SalaryAdvance, 'id' | 'recoveredAmount' | 'status'>) => void;
  recordAdvanceEmi: (advanceId: string, amountOverride?: number) => void;
  settleAdvance: (advanceId: string) => void;
  // Managed Recruiter Master
  recruiters: string[];
  addRecruiter: (name: string) => boolean;
  removeRecruiter: (name: string) => void;
  // Stage 1 Actions: Bulk Salary Revision, Client-to-Client Redeployment & DNR Blacklist
  applyBulkSalaryRevision: (params: {
    ids: string[];
    mode: 'percent' | 'vda_snap' | 'detailed';
    hikePercent: number;
    basicPctOfCtc: number;
    effectiveDate: string;
    reason: string;
    componentAdjustments?: {
      basicMode: 'pct' | 'flat';
      basicDelta: number;
      hraMode: 'pct' | 'flat';
      hraDelta: number;
      specialMode: 'pct' | 'flat';
      specialDelta: number;
      customName?: string;
      customAmount?: number;
      billRateHikePct?: number;
    };
  }) => void;
  deleteAssociates: (ids: string[]) => void;
  /** Safely deletes invoices, un-stamps linked claims/F&Fs & reclaims sequence numbers without gaps */
  deleteInvoices: (ids: string[]) => { deleted: ClientInvoice[]; skippedFinal: number };
  /** Safely deletes CN/DN entries & reclaims note sequence numbers without gaps */
  deleteNotes: (ids: string[]) => number;
  redeployAssociate: (params: {
    associateId: string;
    toClientId: string;
    toLocation: string;
    toState: IndianState;
    toPoNumber: string;
    effectiveDate: string;
    revisedBillRate: number;
    notes: string;
  }) => void;
  flagAssociateDnr: (associateId: string, reason: string) => void;
  removeDnr: (dnrId: string) => void;
  checkDnrMatch: (mobile?: string, pan?: string) => DnrBlacklistEntry | null;
  // Atomic Ascending ID Generators & Bulletproof ATS <-> Associate 360° Bridge
  idSequences: IdSequences;
  mintApplicationRef: (dateIso?: string) => string;
  mintAssociateId: () => string;
  mintCoreTeamId: (existingCodes?: string[]) => string;
  mintAdvisorId: (existingCodes?: string[]) => string;
  mintInvoiceNo: (category: 'Payroll' | 'Reimbursement' | 'F&F' | 'Advisor', cycle?: PayrollCycle, stateOrGstin?: string) => string;
  mintNoteNo: (type: 'CN' | 'DN', cycle?: PayrollCycle, stateOrGstin?: string) => string;
  mintFlagNo: () => string;
  mintRequisitionCode: (dateIso?: string) => string;
  apiDriver: 'local' | 'http';
  storageSaveFailed: boolean;
  storageUsage: StorageUsageStats;
  lastBackupAt: string | null;
  recordBackupExported: () => void;
  sendCandidateToPreJoining: (candId: string, silent?: boolean) => Associate | null;
  updateCandidate: (candId: string, patch: Partial<AtsCandidate>) => void;
  confirmCandidateDay1: (candId: string, actualDoj: string) => string | null;
  confirmDay1Joining: (
    associateId: string,
    actualDoj: string,
    draftIfNew?: Associate
  ) => string | null;
  markPreJoinerNoShow: (associateId: string, reason?: string) => void;
  // Shared Derived Selectors
  fnfLwdMap: Map<string, string>;
  resolvedAssociates: Associate[];
  resolvedMap: Map<string, Associate>;
  payrollRows: PayrollRow[];
  payrollMap: Map<string, PayrollRow>;
  stats: ExecutiveStats;
  // Shared Actions & Persistence
  applyExtensions: (
    ids: string[],
    preset: '3m' | '6m' | '12m' | 'custom',
    customEnd: string,
    poRef: string
  ) => void;
  buildSnapshot: () => WorkspaceSnapshot;
  restoreSnapshot: (parsed: Partial<WorkspaceSnapshot>) => boolean;
  resetDemoData: () => void;
  clearAllData: () => void;
  lastSavedAt: string;
  toasts: ToastMessage[];
  toast: (title: string, desc: string, tone?: ToastMessage['tone']) => void;
}
const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);
export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialStored = useMemo(() => loadStoredWorkspace(), []);
  const initialUsers = useMemo<UserAccount[]>(
    () => (initialStored?.users && initialStored.users.length > 0 ? initialStored.users : SEED_USERS),
    [initialStored]
  );
  const initialRecruiters = useMemo(
    () => hydrateRecruiters(initialStored?.recruiters, initialStored?.candidates, initialUsers),
    [initialStored, initialUsers]
  );
  const [activeCycle, setActiveCycle] = useState<PayrollCycle>(
    initialStored?.activeCycle ?? getCurrentCycle()
  );
  const [cycleStatusMap, setCycleStatusMap] = useState<Record<PayrollCycle, PayrollCycleStatus>>(
    initialStored?.cycleStatusMap ?? SEED_CYCLE_STATUS
  );
  const [cycleOverrides, setCycleOverrides] = useState<CycleOverridesMap>(
    initialStored?.cycleOverrides ?? SEED_CYCLE_OVERRIDES
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(
    initialStored?.auditLogs ?? SEED_AUDIT_LOGS
  );
  const [lastSavedAt, setLastSavedAt] = useState<string>(
    initialStored?.savedAt ?? 'Auto-save active'
  );
  // Domain Collections (auto-sanitized on load so existing localStorage records self-heal)
  const initialClients = useMemo(
    () => sanitizeClients(initialStored?.clients ?? SEED_CLIENTS),
    [initialStored]
  );
  const initialAssociates = useMemo(
    () => sanitizeAssociates(initialStored?.associates ?? SEED_ASSOCIATES),
    [initialStored]
  );
  const [clients, setClients] = useState<ClientAccount[]>(initialClients);
  const [associates, setAssociates] = useState<Associate[]>(initialAssociates);
  const [extensions, setExtensions] = useState<ExtensionRecord[]>(() =>
    backfillClientId(
      sanitizeExtensions(initialStored?.extensions ?? SEED_EXTENSIONS),
      initialClients,
      initialAssociates
    )
  );
  const [salaryRevisions, setSalaryRevisions] = useState<SalaryRevisionRecord[]>(() =>
    backfillClientId(initialStored?.salaryRevisions ?? [], initialClients, initialAssociates)
  );
  const [redeployments, setRedeployments] = useState<RedeploymentRecord[]>(
    initialStored?.redeployments ?? []
  );
  const [dnrList, setDnrList] = useState<DnrBlacklistEntry[]>(initialStored?.dnrList ?? []);
  const [claims, setClaims] = useState<ReimbursementClaim[]>(() =>
    backfillClientId(initialStored?.claims ?? SEED_REIMBURSEMENTS, initialClients, initialAssociates)
  );
  const [fnfs, setFnfs] = useState<FnfRecord[]>(() =>
    backfillClientId(initialStored?.fnfs ?? SEED_FNF, initialClients, initialAssociates)
  );
  const [compliance, setCompliance] = useState<ComplianceFiling[]>(
    initialStored?.compliance ?? SEED_COMPLIANCE
  );
  const [invoices, setInvoices] = useState<ClientInvoice[]>(
    initialStored?.invoices ?? SEED_INVOICES
  );
  const [notes, setNotes] = useState<CreditDebitNote[]>(initialStored?.notes ?? SEED_NOTES);
  const [users, setUsers] = useState<UserAccount[]>(initialUsers);
  const [activeUserId, setActiveUserIdState] = useState<string>(
    initialStored?.activeUserId && initialUsers.some((u) => u.id === initialStored.activeUserId && u.status === 'Active')
      ? initialStored.activeUserId
      : initialUsers.find((u) => u.status === 'Active')?.id ?? SEED_USERS[0].id
  );
  const [impersonatedByUserId, setImpersonatedByUserId] = useState<string | null>(null);
  const [flags, setFlags] = useState<SupportFlag[]>(() => backfillClientId(initialStored?.flags ?? [], initialClients, initialAssociates));
  const [recruiters, setRecruiters] = useState<string[]>(initialRecruiters);
  const [candidates, setCandidates] = useState<AtsCandidate[]>(() =>
    hydrateCandidates(initialStored?.candidates, initialRecruiters)
  );
  const [leavesMap, setLeavesMap] = useState<Record<string, AssociateLeaveRecord>>(
    initialStored?.leavesMap ?? SEED_LEAVES
  );
  const sanitizeLetterTemplates = (
    raw?: Partial<Record<string, string>>
  ): Record<LetterTemplateKey, string> => {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_LETTER_TEMPLATES };
    // Auto-upgrade pre-v42 caches that lack the new v42 Warning / 2nd SCN / Termination-for-Cause keys
    if (!raw.warning || !raw.secondShowCause || !raw.terminationForCause) {
      return { ...DEFAULT_LETTER_TEMPLATES };
    }
    const next = { ...DEFAULT_LETTER_TEMPLATES };
    (Object.keys(DEFAULT_LETTER_TEMPLATES) as LetterTemplateKey[]).forEach((k) => {
      if (typeof raw[k] === 'string' && raw[k]!.trim().length > 0) {
        next[k] = raw[k]!;
      }
    });
    return next;
  };
  const [letterTemplates, setLetterTemplates] = useState<Record<LetterTemplateKey, string>>(() =>
    sanitizeLetterTemplates(initialStored?.letterTemplates as Partial<Record<string, string>> | undefined)
  );
  const [minWagesConfig, setMinWagesConfig] = useState<MinWagesConfig>(() =>
    initialStored?.minWagesConfig
      ? {
          ...DEFAULT_MIN_WAGES_CONFIG,
          ...initialStored.minWagesConfig,
          table: {
            ...DEFAULT_MIN_WAGES_TABLE,
            ...initialStored.minWagesConfig.table,
          },
        }
      : DEFAULT_MIN_WAGES_CONFIG
  );
  const [idSequences, setIdSequences] = useState<IdSequences>(() =>
    hydrateSequences(initialStored?.idSequences, initialAssociates)
  );
  const idSeqRef = useRef<IdSequences>(idSequences);
  useEffect(() => {
    idSeqRef.current = idSequences;
  }, [idSequences]);
  const pendingMintedIdsRef = useRef<Set<number>>(new Set());
  // Keep lastAssociateSeq permanently synced to (lowest unused ID - 1) so gaps fill & Next ID jumps cleanly
  useEffect(() => {
    pendingMintedIdsRef.current.clear();
    const targetLastSeq = computeLastAssociateSeq(associates);
    if (idSeqRef.current.lastAssociateSeq !== targetLastSeq) {
      const synced: IdSequences = {
        ...idSeqRef.current,
        lastAssociateSeq: targetLastSeq,
      };
      idSeqRef.current = synced;
      setIdSequences(synced);
    }
  }, [associates]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [storageSaveFailed, setStorageSaveFailed] = useState<boolean>(false);
  const [storageUsage, setStorageUsage] = useState<StorageUsageStats>(() => workspaceAdapter.getUsage());
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => readLastBackupIso());
  const quotaAlertedRef = useRef(false);
  const { submitDraftOfferForClientReview } = useLetterWorkflow();
  const recordBackupExported = (): void => {
    const today = getTodayIso();
    writeLastBackupIso(today);
    setLastBackupAt(today);
  };
  const [advances, setAdvances] = useState<SalaryAdvance[]>(() => backfillClientId(initialStored?.advances ?? [], initialClients, initialAssociates));
  const [agencyProfile, setAgencyProfile] = useState<AgencyProfile>(() => ({
    ...AGENCY_PROFILE,
    ...(initialStored?.agencyProfile ?? {}),
  }));
  const [agencyOffices, setAgencyOffices] = useState<AgencyOffice[]>(() =>
    initialStored?.agencyOffices && initialStored.agencyOffices.length > 0
      ? initialStored.agencyOffices
      : [createDefaultAgencyOffice({ ...AGENCY_PROFILE, ...(initialStored?.agencyProfile ?? {}) })]
  );
  const getClientBillingOffice = useCallback(
    (clientId?: string | null): AgencyProfile => {
      const cli = clientId ? clients.find((c) => c.id === clientId) : undefined;
      return resolveBillingOffice(agencyProfile, agencyOffices, cli?.billingOfficeId);
    },
    [clients, agencyProfile, agencyOffices]
  );
  const activeUser = useMemo<UserAccount>(
    () =>
      users.find((u) => u.id === activeUserId && u.status === 'Active') ??
      users.find((u) => u.status === 'Active') ??
      SEED_USERS[0],
    [users, activeUserId]
  );
  const effectivePermissions = useMemo<UserPermissions>(
    () => getEffectivePermissions(activeUser),
    [activeUser]
  );
  // Retroactive & always-on data sync:
  // 1) Heal any stale clientId on existing associates by matching clientName.
  // 2) Auto-backfill Draft Conditional Offer Letters ('Client Review Pending')
  //    for all Pre-Joining associates (including records created prior to updates
  //    or restored from older backups) without overwriting active/approved offers.
  useEffect(() => {
    if (clients.length === 0 || associates.length === 0) return;
    const clientById = new Map(clients.map((c) => [c.id, c]));
    const clientByName = new Map(clients.map((c) => [c.name.trim().toLowerCase(), c]));
    let needsClientHeal = false;
    const healedAssociates = associates.map((a) => {
      if (clientById.has(a.clientId)) return a;
      const matched = clientByName.get((a.clientName ?? '').trim().toLowerCase());
      if (!matched) return a;
      needsClientHeal = true;
      return { ...a, clientId: matched.id, clientName: matched.name };
    });
    if (needsClientHeal) {
      setAssociates(healedAssociates);
      return;
    }
    const rawLetters = loadLetterWorkflows();
    const preJoinerIds = new Set(
      healedAssociates.filter((a) => a.status === 'Pre-Joining').map((a) => a.id)
    );
    // Retroactive gate sync: any Pre-Joining offer v2+ that was directly re-issued
    // ('Updated - Action Required') before this patch is routed to Client Review Pending
    let needsOfferGateSync = false;
    const syncedLetters = rawLetters.map((r) => {
      if (
        r.letterKey === 'offer' &&
        preJoinerIds.has(r.associateId) &&
        r.status === 'Updated - Action Required'
      ) {
        needsOfferGateSync = true;
        return {
          ...r,
          status: 'Client Review Pending' as const,
          history: [
            {
              version: r.version,
              occurrenceNo: 1,
              action: `Synced Offer v${r.version} to Client Portal Review`,
              actor: 'System Sync',
              timestampIso: new Date().toISOString(),
            },
            ...r.history,
          ],
        };
      }
      return r;
    });
    if (needsOfferGateSync) {
      persistLetterWorkflows(syncedLetters);
    }
    const existingLetters = syncedLetters;
    const preJoinersNeedingOffer = healedAssociates.filter((a) => {
      if (a.status !== 'Pre-Joining') return false;
      const existingOffer = existingLetters.find(
        (r) => r.associateId === a.id && r.letterKey === 'offer'
      );
      return !existingOffer || (existingOffer.status === 'Requested' && !existingOffer.issuedText);
    });
    if (preJoinersNeedingOffer.length === 0) return;
    preJoinersNeedingOffer.forEach((pj) => {
      const renderedOfferText = renderAutoFilledLetter(
        letterTemplates.offer,
        pj,
        clients,
        fnfs,
        activeCycle,
        minWagesConfig.table,
        getClientBillingOffice(pj.clientId)
      );
      submitDraftOfferForClientReview({
        associateId: pj.id,
        empCodeOrRef: pj.applicationRef || 'PRE-JOIN',
        associateName: pj.fullName,
        clientId: pj.clientId,
        clientName: pj.clientName,
        issuedBy: activeUser.fullName,
        issuedText: renderedOfferText,
        note: 'Auto-synced draft offer for Client Portal review',
      });
    });
  }, [associates, clients, letterTemplates.offer, activeCycle, minWagesConfig.table, fnfs, getClientBillingOffice, activeUser.fullName, submitDraftOfferForClientReview]);
  // Retroactive sync: normalize hyphenated numbers AND migrate legacy APX/STREAM/YY-YY/SEQ
  // invoice & CN/DN numbers into the active compact format (<ST><STREAM><5-DIGIT><FY>)
  // while keeping linked Credit/Debit Notes, Claims & F&F billedInvoiceNo refs 100% synced.
  useEffect(() => {
    const invHyphenRe = /^([A-Z]{2}(?:PAY|RMB|FNF|ADV)\d{5})(\d{2})-(\d{2})$/;
    const noteHyphenRe = /^([A-Z]{2}(?:CN|DN)\d{5})(\d{2})-(\d{2})$/;
    const legacyInvRe = /^APX\/(PAY|RMB|FNF|ADV)\/(\d{2})-(\d{2})\/(\d+)$/i;
    const legacyNoteRe = /^APX\/(CN|DN)\/(\d{2})-(\d{2})\/(\d+)$/i;
    const agRec = agencyProfile as unknown as Record<string, string | undefined>;
    const defaultSt = resolveStateAlpha2(agRec.gstin || agRec.state || 'Maharashtra');
    const usedInvNos = new Set<string>(invoices.map((i) => i.invoiceNo));
    const usedNoteNos = new Set<string>(notes.map((n) => n.noteNo));
    const allocSeqNo = (used: Set<string>, prefix: string, fy: string, rawSeq: number): string => {
      let seq = rawSeq >= 10001 ? rawSeq : 10000 + Math.max(1, rawSeq);
      let cand = `${prefix}${String(seq).padStart(5, '0')}${fy}`;
      while (used.has(cand)) {
        seq += 1;
        cand = `${prefix}${String(seq).padStart(5, '0')}${fy}`;
      }
      used.add(cand);
      return cand;
    };
    const renamedMap = new Map<string, string>();
    let invChanged = false;
    const nextInvoices = invoices.map((inv) => {
      const mh = invHyphenRe.exec(inv.invoiceNo);
      if (mh) {
        const cleanNo = `${mh[1]}${mh[2]}${mh[3]}`;
        renamedMap.set(inv.invoiceNo, cleanNo);
        usedInvNos.add(cleanNo);
        invChanged = true;
        return { ...inv, invoiceNo: cleanNo };
      }
      const ml = legacyInvRe.exec(inv.invoiceNo);
      if (ml) {
        const stream = ml[1].toUpperCase();
        const fy = `${ml[2]}${ml[3]}`;
        const office = getClientBillingOffice(inv.clientId);
        const st = resolveStateAlpha2(office?.gstin || office?.state || defaultSt);
        const cleanNo = allocSeqNo(usedInvNos, `${st}${stream}`, fy, Number(ml[4]) || 1);
        renamedMap.set(inv.invoiceNo, cleanNo);
        invChanged = true;
        return { ...inv, invoiceNo: cleanNo };
      }
      return inv;
    });
    let noteChanged = false;
    const nextNotes = notes.map((n) => {
      let nextNo = n.noteNo;
      let nextInvNo = n.invoiceNo;
      const mn = noteHyphenRe.exec(n.noteNo);
      if (mn) {
        nextNo = `${mn[1]}${mn[2]}${mn[3]}`;
        usedNoteNos.add(nextNo);
      } else {
        const mln = legacyNoteRe.exec(n.noteNo);
        if (mln) {
          const nType = mln[1].toUpperCase();
          const fy = `${mln[2]}${mln[3]}`;
          const office = getClientBillingOffice(n.clientId);
          const st = resolveStateAlpha2(office?.gstin || office?.state || defaultSt);
          nextNo = allocSeqNo(usedNoteNos, `${st}${nType}`, fy, Number(mln[4]) || 1);
        }
      }
      if (renamedMap.has(n.invoiceNo)) {
        nextInvNo = renamedMap.get(n.invoiceNo)!;
      } else {
        const mi = invHyphenRe.exec(n.invoiceNo);
        if (mi) nextInvNo = `${mi[1]}${mi[2]}${mi[3]}`;
      }
      if (nextNo !== n.noteNo || nextInvNo !== n.invoiceNo) {
        noteChanged = true;
        return { ...n, noteNo: nextNo, invoiceNo: nextInvNo };
      }
      return n;
    });
    if (invChanged) {
      setInvoices(nextInvoices);
      if (renamedMap.size > 0) {
        setClaims((prev) =>
          prev.some((c) => c.billedInvoiceNo && renamedMap.has(c.billedInvoiceNo))
            ? prev.map((c) =>
                c.billedInvoiceNo && renamedMap.has(c.billedInvoiceNo)
                  ? { ...c, billedInvoiceNo: renamedMap.get(c.billedInvoiceNo)! }
                  : c
              )
            : prev
        );
        setFnfs((prev) =>
          prev.some((f) => f.billedInvoiceNo && renamedMap.has(f.billedInvoiceNo))
            ? prev.map((f) =>
                f.billedInvoiceNo && renamedMap.has(f.billedInvoiceNo)
                  ? { ...f, billedInvoiceNo: renamedMap.get(f.billedInvoiceNo)! }
                  : f
              )
            : prev
        );
      }
    }
    if (noteChanged) setNotes(nextNotes);
  }, [invoices, notes, agencyProfile, getClientBillingOffice]);
  useEffect(() => {
    if (activeDataAdapter.driver === 'http' && activeDataAdapter.baseUrl) {
      void hydrateServerSession(activeDataAdapter.baseUrl);
    }
  }, []);
  useEffect(() => {
    setAuthSessionFromUser({
      user: activeUser,
      impersonatedByUserId: impersonatedByUserId ?? undefined,
    });
  }, [activeUser, impersonatedByUserId]);
  const setActiveUserId = (userId: string): void => {
    const target = users.find((u) => u.id === userId);
    if (!target) {
      toast('User Unavailable', 'Only Active users can be switched into.', 'warning');
      return;
    }
    const transition = validateImpersonationTransition({
      currentUser: activeUser,
      targetUser: target,
      existingImpersonatorId: impersonatedByUserId,
    });
    if (!transition.allowed) {
      toast('Access Restricted', transition.reason || 'Impersonation not permitted.', 'warning');
      return;
    }
    const prevActorName = activeUser.fullName;
    if (activeDataAdapter.driver === 'http') {
      void usersRepo.requestImpersonation(target.id, () => undefined);
    }
    setImpersonatedByUserId(transition.nextImpersonatorId);
    setActiveUserIdState(target.id);
    setAuditLogs((p) => [
      {
        id: mintId('aud'),
        timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        actorUserId: target.id,
        impersonatedByUserId: transition.nextImpersonatorId ?? undefined,
        actor: prevActorName,
        action: transition.nextImpersonatorId
          ? `Started audited View-As impersonation of ${target.fullName} (${target.role})`
          : `Exited View-As impersonation back to ${target.fullName} (${target.role})`,
        cycle: activeCycle,
      },
      ...p,
    ]);
    toast(
      transition.nextImpersonatorId ? `Previewing As: ${target.fullName}` : `Restored Session: ${target.fullName}`,
      `Active Role: ${target.role} (Scope: ${target.dataScope.toUpperCase()})`
    );
  };
  const exitImpersonation = (): void => {
    if (!impersonatedByUserId) return;
    setActiveUserId(impersonatedByUserId);
  };
  const toast = (title: string, desc: string, tone: ToastMessage['tone'] = 'success'): void => {
    const id = `t-${Date.now()}-${Math.random()}`;
    setToasts((p) => [...p, { id, title, desc, tone }]);
    window.setTimeout(() => setToasts((p) => p.filter((x) => x.id !== id)), 3500);
  };
  const logAudit = (actor: string, action: string): void => {
    setAuditLogs((p) => [
      {
        id: mintId('aud'),
        timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        actorUserId: activeUser.id,
        impersonatedByUserId: impersonatedByUserId ?? undefined,
        actor: actor || activeUser.fullName,
        action,
        cycle: activeCycle,
      },
      ...p,
    ]);
  };
  // ==========================================================================
  // STAGE 2: USERS & ACCESS CONTROL (CREATE -> EDIT -> SUSPEND -> HANDOVER -> DELETE)
  // ==========================================================================
  const createUser = (
    draft: Omit<UserAccount, 'id' | 'status' | 'createdOn' | 'lastActiveAt'>
  ): boolean => {
    const cleanName = draft.fullName.trim();
    const cleanEmail = draft.email.trim().toLowerCase();
    if (!cleanName || !cleanEmail) {
      toast('Missing User Details', 'Full Name and Work Email are required.', 'warning');
      return false;
    }
    if (users.some((u) => u.email.toLowerCase() === cleanEmail && u.status !== 'Archived')) {
      toast('Email Already Exists', `A user with email ${cleanEmail} is already active.`, 'warning');
      return false;
    }
    const created: UserAccount = {
      ...draft,
      id: mintId('usr'),
      fullName: cleanName,
      email: cleanEmail,
      mobile: normalizeMobile(draft.mobile || ''),
      status: 'Active',
      createdOn: getTodayIso(),
      lastActiveAt: 'Just Created',
    };
    setUsers((prev) => [created, ...prev]);
    // Auto-sync Recruiter / Recruitment Lead users into ATS Recruiter Directory
    if (
      (created.role === 'Recruiter' || created.role === 'Recruitment Lead') &&
      !recruiters.some((r) => r.toLowerCase() === cleanName.toLowerCase())
    ) {
      setRecruiters((prev) => [...prev, cleanName]);
    }
    logAudit(activeUser.fullName, `Created user ${cleanName} (${created.role}, scope: ${created.dataScope})`);
    toast('User Created', `${cleanName} added as ${created.role}.`);
    return true;
  };
  const updateUser = (userId: string, patch: Partial<UserAccount>): void => {
    const prevUser = users.find((u) => u.id === userId);
    if (!prevUser) return;
    const nextName = patch.fullName?.trim() || prevUser.fullName;
    const nextRole = patch.role ?? prevUser.role;
    setUsers((prev) =>
      prev.map((u) =>
        u.id === userId
          ? {
              ...u,
              ...patch,
              fullName: nextName,
              email: patch.email ? patch.email.trim().toLowerCase() : u.email,
              mobile: patch.mobile !== undefined ? normalizeMobile(patch.mobile) : u.mobile,
            }
          : u
      )
    );
    // Sync renamed recruiter across ATS candidates & directory
    if (nextName !== prevUser.fullName) {
      setRecruiters((prev) => prev.map((r) => (r === prevUser.fullName ? nextName : r)));
      setCandidates((prev) =>
        prev.map((c) => (c.recruiterName === prevUser.fullName ? { ...c, recruiterName: nextName } : c))
      );
    }
    if (
      (nextRole === 'Recruiter' || nextRole === 'Recruitment Lead') &&
      !recruiters.some((r) => r.toLowerCase() === nextName.toLowerCase())
    ) {
      setRecruiters((prev) => [...prev, nextName]);
    }
    logAudit(activeUser.fullName, `Updated user access for ${nextName} (${nextRole})`);
    toast('User Access Updated', `${nextName} permissions & scope saved.`);
  };
  const toggleSuspendUser = (userId: string): void => {
    const target = users.find((u) => u.id === userId);
    if (!target || target.status === 'Archived') return;
    const activeAdmins = users.filter((u) => u.role === 'Super Admin' && u.status === 'Active');
    if (target.role === 'Super Admin' && target.status === 'Active' && activeAdmins.length <= 1) {
      toast('Action Blocked', 'At least one active Super Admin must remain.', 'warning');
      return;
    }
    const nextStatus: UserAccount['status'] = target.status === 'Active' ? 'Suspended' : 'Active';
    setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, status: nextStatus } : u)));
    if (nextStatus === 'Suspended' && activeUserId === userId) {
      const fallback = users.find((u) => u.id !== userId && u.status === 'Active');
      if (fallback) setActiveUserIdState(fallback.id);
    }
    logAudit(activeUser.fullName, `${nextStatus === 'Suspended' ? 'Suspended' : 'Reactivated'} user ${target.fullName}`);
    toast(
      nextStatus === 'Suspended' ? 'User Suspended' : 'User Reactivated',
      `${target.fullName} is now ${nextStatus}.`,
      nextStatus === 'Suspended' ? 'warning' : 'success'
    );
  };
  /**
   * Safe Create-to-Delete User Lifecycle:
   * - If user owns ATS candidates or open flags -> transfers ownership to `handoverToUserId` and Soft-Archives (preserves audit trail).
   * - If user has 0 dependencies & 0 audit history -> Permanently Hard Deletes cleanly.
   */
  const deleteOrArchiveUser = (userId: string, handoverToUserId?: string): void => {
    if (!canDeleteRecord(activeUser)) {
      toast('Super Admin Required', 'Only Super Admin can delete or archive user accounts.', 'warning');
      return;
    }
    const target = users.find((u) => u.id === userId);
    if (!target) return;
    const activeAdmins = users.filter((u) => u.role === 'Super Admin' && u.status === 'Active');
    if (target.role === 'Super Admin' && target.status === 'Active' && activeAdmins.length <= 1) {
      toast('Cannot Delete Last Super Admin', 'Create another Super Admin first.', 'warning');
      return;
    }
    const ownedCands = candidates.filter(
      (c) => c.recruiterUserId === target.id || (!c.recruiterUserId && c.recruiterName === target.fullName)
    );
    const ownedFlags = flags.filter(
      (f) => f.raisedByUserId === target.id || f.assignedToUserId === target.id
    );
    const hasAuditHistory = auditLogs.some(
      (a) => a.actorUserId === target.id || (!a.actorUserId && a.actor === target.fullName)
    );
    const hasDependencies = ownedCands.length > 0 || ownedFlags.length > 0 || hasAuditHistory;
    if (hasDependencies) {
      const handoverTarget =
        users.find((u) => u.id === handoverToUserId && u.id !== target.id && u.status === 'Active') ??
        users.find((u) => u.id !== target.id && u.status === 'Active');
      if (handoverTarget) {
        if (ownedCands.length > 0) {
          setCandidates((prev) =>
            prev.map((c) =>
              c.recruiterUserId === target.id || (!c.recruiterUserId && c.recruiterName === target.fullName)
                ? { ...c, recruiterUserId: handoverTarget.id, recruiterName: handoverTarget.fullName }
                : c
            )
          );
        }
        if (ownedFlags.length > 0) {
          setFlags((prev) =>
            prev.map((f) =>
              f.assignedToUserId === target.id
                ? { ...f, assignedToUserId: handoverTarget.id }
                : f
            )
          );
        }
      }
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, status: 'Archived' } : u))
      );
      setRecruiters((prev) => {
        const filtered = prev.filter((r) => r !== target.fullName);
        return filtered.length > 0 ? filtered : prev;
      });
      if (activeUserId === userId && handoverTarget) {
        setActiveUserIdState(handoverTarget.id);
      }
      logAudit(
        activeUser.fullName,
        `Archived user ${target.fullName} (Handover → ${handoverTarget?.fullName ?? 'Admin'}: ${ownedCands.length} ATS, ${ownedFlags.length} Flags)`
      );
      toast(
        'User Archived & Handed Over',
        `${target.fullName} archived. ${ownedCands.length} candidate(s) transferred to ${handoverTarget?.fullName ?? 'Admin'}.`,
        'warning'
      );
      return;
    }
    // Zero historical dependencies -> clean permanent deletion
    setUsers((prev) => prev.filter((u) => u.id !== userId));
    setRecruiters((prev) => {
      const filtered = prev.filter((r) => r !== target.fullName);
      return filtered.length > 0 ? filtered : prev;
    });
    if (activeUserId === userId) {
      const next = users.find((u) => u.id !== userId && u.status === 'Active');
      if (next) setActiveUserIdState(next.id);
    }
    logAudit(activeUser.fullName, `Permanently deleted unused user account ${target.fullName}`);
    toast('User Deleted Permanently', `${target.fullName} had zero history and was removed cleanly.`);
  };
  const restoreUser = (userId: string): void => {
    const target = users.find((u) => u.id === userId);
    if (!target) return;
    setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, status: 'Active' } : u)));
    if (
      (target.role === 'Recruiter' || target.role === 'Recruitment Lead') &&
      !recruiters.some((r) => r.toLowerCase() === target.fullName.toLowerCase())
    ) {
      setRecruiters((prev) => [...prev, target.fullName]);
    }
    logAudit(activeUser.fullName, `Restored archived user ${target.fullName}`);
    toast('User Restored', `${target.fullName} is Active again.`);
  };
  // ==========================================================================
  // STAGE 2: UNIFIED SUPPORT & INTERNAL FLAG SYSTEM (🚩)
  // ==========================================================================
  const raiseFlag = (params: {
    channel?: FlagChannel;
    category: string;
    priority: FlagPriority;
    title: string;
    description: string;
    assignedToRole?: UserRole;
    linkedModule: NavSection;
    linkedEntityRef?: string;
    linkedEntityName?: string;
    clientId?: string;
    clientName?: string;
  }): SupportFlag => {
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const ticketNo = mintFlagNo();
    const matchedClient = params.clientId
      ? clients.find((c) => c.id === params.clientId)
      : params.clientName
      ? clients.find((c) => c.name.trim().toLowerCase() === params.clientName!.trim().toLowerCase())
      : undefined;
    const created: SupportFlag = {
      id: mintId('flg'),
      ticketNo,
      channel: params.channel ?? 'Internal Flag',
      category: params.category,
      priority: params.priority,
      status: 'Open',
      title: params.title.trim(),
      description: params.description.trim(),
      raisedByUserId: activeUser.id,
      raisedByName: activeUser.fullName,
      raisedByRole: activeUser.role,
      assignedToRole: params.assignedToRole ?? 'HR Ops',
      linkedModule: params.linkedModule,
      linkedEntityRef: params.linkedEntityRef,
      linkedEntityName: params.linkedEntityName,
      clientId: params.clientId || matchedClient?.id,
      clientName: matchedClient?.name ?? params.clientName,
      createdAt: nowStr,
      updatedAt: nowStr,
      comments: [],
    };
    setFlags((prev) => [created, ...prev]);
    if (activeDataAdapter.driver === 'http') {
      void supportRepo.createFlag(
        {
          channel: created.channel,
          category: created.category,
          priority: created.priority,
          title: created.title,
          description: created.description,
          assignedToRole: created.assignedToRole,
          linkedModule: created.linkedModule,
          linkedEntityRef: created.linkedEntityRef,
          clientId: created.clientId,
          clientName: created.clientName,
        },
        () => created
      );
    }
    logAudit(activeUser.fullName, `Raised ${created.ticketNo} (${created.category}): ${created.title}`);
    toast(`Flag Raised — ${ticketNo}`, `${created.title} routed to ${created.assignedToRole}.`, 'warning');
    return created;
  };
  const updateFlagStatus = (flagId: string, status: FlagStatus, resolutionNote?: string): void => {
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    setFlags((prev) =>
      prev.map((f) => {
        if (f.id !== flagId) return f;
        const nextComments = resolutionNote?.trim()
          ? [
              ...f.comments,
              {
                id: mintId('cmt'),
                authorName: activeUser.fullName,
                authorRole: activeUser.role,
                timestamp: nowStr,
                message: `[${status}] ${resolutionNote.trim()}`,
              },
            ]
          : f.comments;
        return { ...f, status, updatedAt: nowStr, comments: nextComments };
      })
    );
    toast('Flag Status Updated', `Marked as ${status}.`);
  };
  const addFlagReply = (flagId: string, message: string): void => {
    const clean = message.trim();
    if (!clean) return;
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    setFlags((prev) =>
      prev.map((f) =>
        f.id === flagId
          ? {
              ...f,
              updatedAt: nowStr,
              comments: [
                ...f.comments,
                {
                  id: mintId('cmt'),
                  authorName: activeUser.fullName,
                  authorRole: activeUser.role,
                  timestamp: nowStr,
                  message: clean,
                },
              ],
            }
          : f
      )
    );
  };
  const openFlagsCount = useMemo(
    () => flags.filter((f) => f.status !== 'Resolved' && f.status !== 'Closed').length,
    [flags]
  );
  // ==========================================================================
  // STAGE 1: BULK SALARY REVISIONS, CLIENT REDEPLOYMENT & DNR BLACKLIST
  // ==========================================================================
  const deleteAssociates = (ids: string[]): void => {
    if (!canDeleteRecord(activeUser)) {
      toast('Super Admin Required', 'Only Super Admin can delete associate records.', 'warning');
      return;
    }
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const remaining = associates.filter((a) => !idSet.has(a.id));
    setAssociates(remaining);
    pendingMintedIdsRef.current.clear();
    const nextLastSeq = computeLastAssociateSeq(remaining);
    const nextSeq: IdSequences = {
      ...idSeqRef.current,
      lastAssociateSeq: nextLastSeq,
    };
    idSeqRef.current = nextSeq;
    setIdSequences(nextSeq);
  };
  const deleteInvoices = (
    ids: string[]
  ): { deleted: ClientInvoice[]; skippedFinal: number } => {
    if (!canDeleteRecord(activeUser)) {
      toast('Super Admin Required', 'Only Super Admin can delete invoices.', 'warning');
      return { deleted: [], skippedFinal: ids.length };
    }
    if (ids.length === 0) return { deleted: [], skippedFinal: 0 };
    const idSet = new Set(ids);
    const selected = invoices.filter((i) => idSet.has(i.id));
    const isSa = activeUser.role === 'Super Admin';
    const deletable = selected.filter((inv) => {
      const stage = inv.workflowStage ?? (inv.irnStatus === 'IRN Generated' ? 'Final IRN' : 'Proforma');
      if (stage === 'Final IRN') return false;
      if (stage === 'Client Approved' && !isSa) return false;
      return true;
    });
    const skippedFinal = selected.length - deletable.length;
    if (deletable.length === 0) return { deleted: [], skippedFinal };
    const delIdSet = new Set(deletable.map((i) => i.id));
    const delNoSet = new Set(deletable.map((i) => i.invoiceNo));
    const remaining = invoices.filter((i) => !delIdSet.has(i.id));
    setInvoices(remaining);
    setClaims((prev) =>
      prev.map((c) => (c.billedInvoiceNo && delNoSet.has(c.billedInvoiceNo) ? { ...c, billedInvoiceNo: undefined } : c))
    );
    setFnfs((prev) =>
      prev.map((f) => (f.billedInvoiceNo && delNoSet.has(f.billedInvoiceNo) ? { ...f, billedInvoiceNo: undefined } : f))
    );
    const recomputed: Record<string, number> = {};
    remaining.forEach((inv) => {
      const m = /^([A-Z]{2})(PAY|RMB|FNF|ADV)(\d{5})(\d{4})$/.exec(inv.invoiceNo);
      if (m) {
        const key = `${m[1]}${m[2]}${m[4]}`;
        recomputed[key] = Math.max(recomputed[key] ?? 10000, Number(m[3]));
      }
    });
    const nextSeq: IdSequences = {
      ...idSeqRef.current,
      invoiceSeqByFy: recomputed,
    };
    idSeqRef.current = nextSeq;
    setIdSequences(nextSeq);
    return { deleted: deletable, skippedFinal };
  };
  const deleteNotes = (ids: string[]): number => {
    if (!canDeleteRecord(activeUser)) {
      toast('Super Admin Required', 'Only Super Admin can delete Credit/Debit Notes.', 'warning');
      return 0;
    }
    if (ids.length === 0) return 0;
    const idSet = new Set(ids);
    const remaining = notes.filter((n) => !idSet.has(n.id));
    const removedCount = notes.length - remaining.length;
    if (removedCount === 0) return 0;
    setNotes(remaining);
    const recomputed: Record<string, number> = {};
    remaining.forEach((n) => {
      const m = /^([A-Z]{2})(CN|DN)(\d{5})(\d{4})$/.exec(n.noteNo);
      if (m) {
        const key = `${m[1]}${m[2]}${m[4]}`;
        recomputed[key] = Math.max(recomputed[key] ?? 10000, Number(m[3]));
      }
    });
    const nextSeq: IdSequences = {
      ...idSeqRef.current,
      noteSeqByFy: recomputed,
    };
    idSeqRef.current = nextSeq;
    setIdSequences(nextSeq);
    return removedCount;
  };
  const applyBulkSalaryRevision = (params: {
    ids: string[];
    mode: 'percent' | 'vda_snap' | 'detailed';
    hikePercent: number;
    basicPctOfCtc: number;
    effectiveDate: string;
    reason: string;
    componentAdjustments?: {
      basicMode: 'pct' | 'flat';
      basicDelta: number;
      hraMode: 'pct' | 'flat';
      hraDelta: number;
      specialMode: 'pct' | 'flat';
      specialDelta: number;
      customName?: string;
      customAmount?: number;
      billRateHikePct?: number;
    };
  }): void => {
    const { ids, mode, hikePercent, basicPctOfCtc, effectiveDate, reason, componentAdjustments } = params;
    if (ids.length === 0) return;
    const logs: SalaryRevisionRecord[] = [];
    const safePct = Math.min(100, Math.max(51, Math.round(basicPctOfCtc) || 51));
    const todayIso = getTodayIso();
    setAssociates((prev) =>
      prev.map((a) => {
        if (!ids.includes(a.id) || a.status === 'Pre-Joining') return a;
        const cli = clients.find((c) => c.id === a.clientId) ?? null;
        const prevGross = sumStructure(a.salaryStructure) || a.monthlyGross;
        const cycleDays = CYCLE_META[activeCycle].daysInMonth;
        const prevPr = computePayroll(
          { ...a, payableDays: cycleDays, billableDays: cycleDays, totalDays: cycleDays, overtimeHours: 0, arrearsAmount: 0 },
          activeCycle,
          undefined,
          minWagesConfig.table
        );
        const prevCtc = prevPr.totalEmployerCTC;
        if (mode === 'detailed' && componentAdjustments) {
          const adj = componentAdjustments;
          const nextBasic = Math.max(
            0,
            Math.round(
              adj.basicMode === 'pct'
                ? a.salaryStructure.basic * (1 + adj.basicDelta / 100)
                : a.salaryStructure.basic + adj.basicDelta
            )
          );
          const nextHra = Math.max(
            0,
            Math.round(
              adj.hraMode === 'pct'
                ? a.salaryStructure.hra * (1 + adj.hraDelta / 100)
                : a.salaryStructure.hra + adj.hraDelta
            )
          );
          const nextSpecial = Math.max(
            0,
            Math.round(
              adj.specialMode === 'pct'
                ? a.salaryStructure.specialAllowance * (1 + adj.specialDelta / 100)
                : a.salaryStructure.specialAllowance + adj.specialDelta
            )
          );
          const nextCustom = [...a.salaryStructure.customComponents];
          if (adj.customName?.trim() && (adj.customAmount ?? 0) > 0) {
            const cleanName = adj.customName.trim();
            const existingIdx = nextCustom.findIndex(
              (c) => c.name.toLowerCase() === cleanName.toLowerCase()
            );
            if (existingIdx >= 0) {
              nextCustom[existingIdx] = {
                ...nextCustom[existingIdx],
                amount: nextCustom[existingIdx].amount + Math.round(adj.customAmount ?? 0),
              };
            } else {
              nextCustom.push({
                id: mintId('cmp-rev'),
                name: cleanName,
                amount: Math.round(adj.customAmount ?? 0),
              });
            }
          }
          const nextStruct = {
            basic: nextBasic,
            hra: nextHra,
            specialAllowance: nextSpecial,
            customComponents: nextCustom,
          };
          const nextGross = sumStructure(nextStruct);
          const nextPr = computePayroll(
            {
              ...a,
              monthlyGross: nextGross,
              salaryStructure: nextStruct,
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
          const nextCtc = nextPr.totalEmployerCTC;
          const billPct = adj.billRateHikePct ?? (prevCtc > 0 ? ((nextCtc - prevCtc) / prevCtc) * 100 : 0);
          const nextBill = Math.max(nextCtc, Math.round(a.monthlyBillRate * (1 + billPct / 100)));
          const actualHikePct =
            prevCtc > 0 ? Number((((nextCtc - prevCtc) / prevCtc) * 100).toFixed(1)) : 0;
          logs.push({
            id: mintId('rev'),
            associateId: a.id,
            empCode: a.empCode,
            associateName: a.fullName,
            clientName: a.clientName,
            effectiveDate: effectiveDate || todayIso,
            previousGross: prevGross,
            revisedGross: nextGross,
            previousCtc: prevCtc,
            revisedCtc: nextCtc,
            revisedBillRate: nextBill,
            hikePercent: actualHikePct,
            reason: reason.trim() || 'Detailed Component Salary Revision',
            approvedOn: todayIso,
          });
          return {
            ...a,
            monthlyGross: nextGross,
            monthlyBillRate: nextBill,
            salaryStructure: nextStruct,
          };
        }
        let targetCtc = prevCtc;
        if (mode === 'percent') {
          targetCtc = Math.round(prevCtc * (1 + hikePercent / 100));
        } else {
          const mwFloor = (minWagesConfig.table[a.state] ?? DEFAULT_MIN_WAGES_TABLE[a.state])[a.skillLevel];
          const neededCtc = Math.ceil((mwFloor * 100) / safePct);
          targetCtc = Math.max(prevCtc, neededCtc);
        }
        const built = buildCtcCompliantStructure({
          targetMonthlyCtc: targetCtc,
          basicPctOfCtc: safePct,
          client: cli,
          state: a.state,
          skillLevel: a.skillLevel,
          engagementType: a.engagementType,
          gender: a.gender,
          pfOnActuals: a.pfOnActuals,
          epsEligible: a.epsEligible,
          lwfApplicable: a.lwfApplicable,
          includeMonthlyBonus: Boolean(a.includeMonthlyBonus),
          includeMonthlyGratuity: Boolean(a.includeMonthlyGratuity),
          isPwd: Boolean(a.isPwd),
          cycle: activeCycle,
          minWagesTable: minWagesConfig.table,
        });
        const actualHikePct =
          prevCtc > 0 ? Number((((built.employerCtc - prevCtc) / prevCtc) * 100).toFixed(1)) : 0;
        logs.push({
          id: mintId('rev'),
          associateId: a.id,
          empCode: a.empCode,
          associateName: a.fullName,
          clientName: a.clientName,
          effectiveDate: effectiveDate || todayIso,
          previousGross: prevGross,
          revisedGross: built.monthlyGross,
          previousCtc: prevCtc,
          revisedCtc: built.employerCtc,
          revisedBillRate: built.suggestedBillRate,
          hikePercent: actualHikePct,
          reason: reason.trim() || (mode === 'vda_snap' ? 'State VDA / Min Wage Revision' : 'Annual Appraisal'),
          approvedOn: todayIso,
        });
        return {
          ...a,
          monthlyGross: built.monthlyGross,
          monthlyBillRate: built.suggestedBillRate,
          salaryStructure: {
            basic: built.basic,
            hra: built.hra,
            specialAllowance: built.specialAllowance,
            customComponents: a.salaryStructure.customComponents,
          },
        };
      })
    );
    if (logs.length > 0) {
      setSalaryRevisions((p) => [...logs, ...p]);
      logAudit(
        activeUser.fullName,
        `Applied ${mode === 'vda_snap' ? 'VDA Min-Wage Snap' : `${hikePercent}% Salary Revision`} to ${logs.length} associate(s) effective ${effectiveDate}`
      );
      toast(
        'Salary Revisions Applied',
        `Updated ${logs.length} associate(s) & logged immutable revision history.`
      );
    }
  };
  const redeployAssociate = (params: {
    associateId: string;
    toClientId: string;
    toLocation: string;
    toState: IndianState;
    toPoNumber: string;
    effectiveDate: string;
    revisedBillRate: number;
    notes: string;
  }): void => {
    const asc = associates.find((a) => a.id === params.associateId);
    const toCli = clients.find((c) => c.id === params.toClientId);
    if (!asc || !toCli) {
      toast('Redeployment Failed', 'Selected associate or destination client was not found.', 'warning');
      return;
    }
    const ins = getInsuranceSummary(toCli.insurance);
    const rec: RedeploymentRecord = {
      id: mintId('red'),
      associateId: asc.id,
      empCode: asc.empCode,
      associateName: asc.fullName,
      fromClientId: asc.clientId,
      fromClientName: asc.clientName,
      fromLocation: asc.location,
      toClientId: toCli.id,
      toClientName: toCli.name,
      toLocation: params.toLocation || toCli.workLocations[0]?.label || 'Main Site',
      toState: params.toState,
      toPoNumber: params.toPoNumber || toCli.workLocations[0]?.pos[0]?.poNumber || '',
      effectiveDate: params.effectiveDate || getTodayIso(),
      revisedBillRate: Math.max(0, Math.round(params.revisedBillRate) || asc.monthlyBillRate),
      notes: params.notes.trim(),
    };
    setAssociates((prev) =>
      prev.map((a) =>
        a.id === asc.id
          ? {
              ...a,
              clientId: toCli.id,
              clientName: toCli.name,
              location: rec.toLocation,
              state: rec.toState,
              poNumber: rec.toPoNumber,
              clientManager: toCli.contactName,
              monthlyBillRate: rec.revisedBillRate,
              insuranceMonthlyCost: ins.total,
              insuranceTags: ins.tags,
              status: 'Active',
              continuityDoj: a.continuityDoj || a.joiningDate,
            }
          : a
      )
    );
    setRedeployments((prev) => [rec, ...prev]);
    logAudit(
      activeUser.fullName,
      `Redeployed ${asc.fullName} (${asc.empCode}) from ${asc.clientName} → ${toCli.name} (${rec.toLocation})`
    );
    toast(
      'Associate Redeployed (Zero F&F)',
      `${asc.fullName} moved to ${toCli.name}. EmpCode, UAN, Continuity DOJ & Leave Balance preserved.`
    );
  };
  const flagAssociateDnr = (associateId: string, reason: string): void => {
    const asc = associates.find((a) => a.id === associateId);
    if (!asc) return;
    const cleanReason = reason.trim() || 'Integrity / Absconding — Do Not Rehire';
    const entry: DnrBlacklistEntry = {
      id: mintId('dnr'),
      associateId: asc.id,
      empCode: asc.empCode,
      fullName: asc.fullName,
      panNumber: (asc.panNumber || '').toUpperCase(),
      mobileNumber: normalizeMobile(asc.mobileNumber || ''),
      reason: cleanReason,
      flaggedOn: getTodayIso(),
      flaggedBy: activeUser.fullName,
    };
    setDnrList((prev) => [entry, ...prev.filter((d) => d.associateId !== asc.id)]);
    setAssociates((prev) =>
      prev.map((a) => (a.id === asc.id ? { ...a, isDnr: true, dnrReason: cleanReason } : a))
    );
    logAudit(activeUser.fullName, `Flagged ${asc.fullName} (${asc.empCode}) as Do-Not-Rehire (DNR): ${cleanReason}`);
    toast('Flagged Do-Not-Rehire (DNR)', `${asc.fullName} added to PAN/Mobile DNR watchlist.`, 'warning');
  };
  const removeDnr = (dnrId: string): void => {
    if (!canDeleteRecord(activeUser)) {
      toast('Super Admin Required', 'Only Super Admin can delete DNR watchlist entries.', 'warning');
      return;
    }
    const target = dnrList.find((d) => d.id === dnrId);
    setDnrList((prev) => prev.filter((d) => d.id !== dnrId));
    if (target?.associateId) {
      setAssociates((prev) =>
        prev.map((a) => (a.id === target.associateId ? { ...a, isDnr: false, dnrReason: '' } : a))
      );
    }
    toast('DNR Cleared', 'Entry removed from Do-Not-Rehire watchlist.');
  };
  const checkDnrMatch = (mobile?: string, pan?: string): DnrBlacklistEntry | null => {
    const cleanMob = normalizeMobile(mobile ?? '');
    const cleanPan = (pan ?? '').trim().toUpperCase();
    if (!cleanMob && !cleanPan) return null;
    return (
      dnrList.find(
        (d) =>
          (cleanMob.length === 10 && d.mobileNumber === cleanMob) ||
          (cleanPan.length === 10 && d.panNumber === cleanPan)
      ) ?? null
    );
  };
  // ==========================================================================
  // ADVANCES, RECRUITERS & ATS <-> ASSOCIATE 360° BRIDGE
  // ==========================================================================
  const addAdvance = (adv: Omit<SalaryAdvance, 'id' | 'recoveredAmount' | 'status'>): void => {
    const principal = Math.max(1, Math.round(adv.principalAmount));
    const emi = Math.min(principal, Math.max(1, Math.round(adv.monthlyEmi)));
    const created: SalaryAdvance = {
      ...adv,
      id: mintId('adv'),
      principalAmount: principal,
      monthlyEmi: emi,
      recoveredAmount: 0,
      status: 'Active',
    };
    setAdvances((prev) => [created, ...prev]);
    logAudit(activeUser.fullName, `Logged ${adv.type} (${principal}) for ${adv.associateName} — EMI ${emi}/mo`);
    toast(
      'Advance Logged',
      `${adv.associateName}: ₹${principal.toLocaleString('en-IN')} (EMI ₹${emi.toLocaleString('en-IN')}/mo).`
    );
  };
  const recordAdvanceEmi = (advanceId: string, amountOverride?: number): void => {
    setAdvances((prev) =>
      prev.map((a) => {
        if (a.id !== advanceId || a.status === 'Settled') return a;
        const remaining = Math.max(0, a.principalAmount - a.recoveredAmount);
        const step = amountOverride !== undefined ? Math.max(0, Math.round(amountOverride)) : a.monthlyEmi;
        const nextRecovered = Math.min(a.principalAmount, a.recoveredAmount + Math.min(remaining, step));
        const isDone = nextRecovered >= a.principalAmount;
        return {
          ...a,
          recoveredAmount: nextRecovered,
          status: isDone ? 'Settled' : 'Active',
        };
      })
    );
    toast('EMI Recovery Recorded', 'Advance balance updated.');
  };
  const settleAdvance = (advanceId: string): void => {
    setAdvances((prev) =>
      prev.map((a) =>
        a.id === advanceId ? { ...a, recoveredAmount: a.principalAmount, status: 'Settled' } : a
      )
    );
    toast('Advance Marked Settled', 'Remaining balance cleared.');
  };
  const addRecruiter = (rawName: string): boolean => {
    const clean = rawName.trim();
    if (isInvalidRecruiter(clean)) {
      toast('Invalid Recruiter Name', 'Please enter a valid recruiter name.', 'warning');
      return false;
    }
    if (recruiters.some((r) => r.toLowerCase() === clean.toLowerCase())) {
      toast('Already Exists', `Recruiter "${clean}" is already in the directory.`, 'warning');
      return false;
    }
    setRecruiters((prev) => [...prev, clean]);
    toast('Recruiter Added', `${clean} added to the ATS recruiter master list.`);
    return true;
  };
  const removeRecruiter = (name: string): void => {
    if (!canDeleteRecord(activeUser)) {
      toast('Super Admin Required', 'Only Super Admin can delete recruiters from directory.', 'warning');
      return;
    }
    if (recruiters.length <= 1) {
      toast('Cannot Remove Last Recruiter', 'At least one active recruiter must remain.', 'warning');
      return;
    }
    const remaining = recruiters.filter((r) => r !== name);
    const fallback = remaining[0];
    setRecruiters(remaining);
    setCandidates((prev) =>
      prev.map((c) => (c.recruiterName === name ? { ...c, recruiterName: fallback } : c))
    );
    toast(
      'Recruiter Removed',
      `Removed ${name}. Any mapped candidates were reassigned to ${fallback}.`,
      'warning'
    );
  };
  const mintApplicationRef = (dateIso?: string): string => {
    const yymm = getYearMonthKey(dateIso);
    const used = new Set<number>();
    const reApp = new RegExp(`^APP-${yymm}-(\\d+)$`, 'i');
    associates.forEach((a) => {
      const m = reApp.exec((a.applicationRef ?? '').trim());
      if (m) used.add(Number(m[1]));
    });
    candidates.forEach((c) => {
      const m = reApp.exec((c.applicationRef ?? '').trim());
      if (m) used.add(Number(m[1]));
    });
    let nextNum = 1;
    while (used.has(nextNum)) nextNum += 1;
    const nextSeq: IdSequences = {
      ...idSeqRef.current,
      appSeqByMonth: {
        ...idSeqRef.current.appSeqByMonth,
        [yymm]: nextNum,
      },
    };
    idSeqRef.current = nextSeq;
    setIdSequences(nextSeq);
    return formatApplicationRef(yymm, nextNum);
  };
  const mintAssociateId = (): string => {
    const nextId = computeNextUnusedAssociateId(associates, pendingMintedIdsRef.current);
    pendingMintedIdsRef.current.add(nextId);
    const followingLastSeq = computeLastAssociateSeq(associates, pendingMintedIdsRef.current);
    const nextSeq: IdSequences = {
      ...idSeqRef.current,
      lastAssociateSeq: followingLastSeq,
    };
    idSeqRef.current = nextSeq;
    setIdSequences(nextSeq);
    return String(nextId);
  };
  const mintCoreTeamId = (existingCodes: string[] = []): string => {
    const existingMax = existingCodes.reduce((acc, code) => {
      const m = /^APX(\d+)$/i.exec(String(code || '').trim());
      return m ? Math.max(acc, Number(m[1])) : acc;
    }, 100);
    const storedSeq =
      idSeqRef.current.lastCoreTeamSeq && idSeqRef.current.lastCoreTeamSeq < 900_000
        ? idSeqRef.current.lastCoreTeamSeq
        : 100;
    const nextCoreId = Math.max(storedSeq, existingMax) + 1;
    const nextSeq: IdSequences = {
      ...idSeqRef.current,
      lastCoreTeamSeq: nextCoreId,
    };
    idSeqRef.current = nextSeq;
    setIdSequences(nextSeq);
    return `APX${nextCoreId}`;
  };
  const mintAdvisorId = (existingCodes: string[] = []): string => {
    const existingMax = existingCodes.reduce((acc, code) => {
      const m = /^ADV(\d+)$/i.exec(String(code || '').trim());
      return m ? Math.max(acc, Number(m[1])) : acc;
    }, 100);
    const nextAdvId = Math.max(idSeqRef.current.lastAdvisorSeq ?? 100, existingMax) + 1;
    const nextSeq: IdSequences = {
      ...idSeqRef.current,
      lastAdvisorSeq: nextAdvId,
    };
    idSeqRef.current = nextSeq;
    setIdSequences(nextSeq);
    return `ADV${nextAdvId}`;
  };
  const computeNextUnusedDocSeq = (
    docNumbers: string[],
    prefix: string,
    suffix: string,
    startAt = 10001
  ): number => {
    const used = new Set<number>();
    const reDoc = new RegExp(`^${prefix}(\\d{5})${suffix}$`);
    docNumbers.forEach((no) => {
      const m = reDoc.exec((no ?? '').trim());
      if (m) used.add(Number(m[1]));
    });
    let candidate = startAt;
    while (used.has(candidate)) {
      candidate += 1;
    }
    return candidate;
  };
  const mintInvoiceNo = (
    category: 'Payroll' | 'Reimbursement' | 'F&F' | 'Advisor',
    cycle: PayrollCycle = activeCycle,
    stateOrGstin?: string
  ): string => {
    const fy = getFinancialYearShortCode(cycle).replace(/\D/g, '');
    const stream = category === 'Payroll' ? 'PAY' : category === 'Reimbursement' ? 'RMB' : category === 'Advisor' ? 'ADV' : 'FNF';
    const agRec = agencyProfile as unknown as Record<string, string | undefined>;
    const st = resolveStateAlpha2(stateOrGstin || agRec.gstin || agRec.state || 'Maharashtra');
    const key = `${st}${stream}${fy}`;
    const nextNum = computeNextUnusedDocSeq(
      invoices.map((i) => i.invoiceNo),
      `${st}${stream}`,
      fy,
      10001
    );
    const nextSeq: IdSequences = {
      ...idSeqRef.current,
      invoiceSeqByFy: {
        ...(idSeqRef.current.invoiceSeqByFy ?? {}),
        [key]: nextNum,
      },
    };
    idSeqRef.current = nextSeq;
    setIdSequences(nextSeq);
    return `${st}${stream}${String(nextNum).padStart(5, '0')}${fy}`;
  };
  const mintNoteNo = (
    type: 'CN' | 'DN',
    cycle: PayrollCycle = activeCycle,
    stateOrGstin?: string
  ): string => {
    const fy = getFinancialYearShortCode(cycle).replace(/\D/g, '');
    const agRec = agencyProfile as unknown as Record<string, string | undefined>;
    const st = resolveStateAlpha2(stateOrGstin || agRec.gstin || agRec.state || 'Maharashtra');
    const key = `${st}${type}${fy}`;
    const nextNum = computeNextUnusedDocSeq(
      notes.map((n) => n.noteNo),
      `${st}${type}`,
      fy,
      10001
    );
    const nextSeq: IdSequences = {
      ...idSeqRef.current,
      noteSeqByFy: {
        ...(idSeqRef.current.noteSeqByFy ?? {}),
        [key]: nextNum,
      },
    };
    idSeqRef.current = nextSeq;
    setIdSequences(nextSeq);
    return `${st}${type}${String(nextNum).padStart(5, '0')}${fy}`;
  };
  const mintFlagNo = (): string => {
    const used = new Set<number>();
    flags.forEach((f) => {
      const m = /^FLG-(\d+)$/i.exec((f.ticketNo ?? '').trim());
      if (m) used.add(Number(m[1]));
    });
    let nextNum = 101;
    while (used.has(nextNum)) nextNum += 1;
    const nextSeq: IdSequences = {
      ...idSeqRef.current,
      flagSeq: nextNum,
    };
    idSeqRef.current = nextSeq;
    setIdSequences(nextSeq);
    return `FLG-${nextNum}`;
  };
  const mintRequisitionCode = (dateIso?: string): string => {
    const yymm = getYearMonthKey(dateIso);
    const prev = idSeqRef.current.reqSeqByMonth?.[yymm] ?? 0;
    const nextNum = prev + 1;
    const nextSeq: IdSequences = {
      ...idSeqRef.current,
      reqSeqByMonth: {
        ...(idSeqRef.current.reqSeqByMonth ?? {}),
        [yymm]: nextNum,
      },
    };
    idSeqRef.current = nextSeq;
    setIdSequences(nextSeq);
    return `REQ-${yymm}-${nextNum}`;
  };
  const buildAssociateFromCandidate = (cand: AtsCandidate, existingId?: string): Associate | null => {
    const cli = clients.find((c) => c.id === cand.clientId) ?? clients[0];
    if (!cli) {
      toast(
        'No Client Account Mapped',
        'Onboard at least one Client in Client 360° before moving candidates to Associate 360°.',
        'warning'
      );
      return null;
    }
    const matchedLoc =
      cli.workLocations.find((l) => l.label === cand.location) ?? cli.workLocations[0];
    const locationLabel = cand.location || matchedLoc?.label || 'Client Site';
    const poNumber = cand.poNumber || matchedLoc?.pos?.[0]?.poNumber || '';
    const ins = getInsuranceSummary(cli.insurance);
    const doj = cand.expectedDoj || getTodayIso();
    const skillLevel = cand.skillLevel ?? 'Skilled';
    const engagementType = cand.engagementType ?? 'Sourcing';
    const gender = cand.gender ?? 'Male';
    const salaryMode = cand.salaryMode ?? 'gross';
    const inputAmt = Math.max(0, cand.offeredSalaryAmount ?? cand.expectedMonthlyGross ?? 0);
    const basicPct = Math.min(100, Math.max(51, cand.basicPctOfCtc ?? 51));
    const solved = solveSalaryCalculation({
      mode: salaryMode,
      inputAmount: inputAmt,
      client: cli,
      state: cand.state,
      skillLevel,
      engagementType,
      gender,
      pfOnActuals: false,
      epsEligible: true,
      lwfApplicable: true,
      includeConveyanceExclusion: false,
      basicBasis: 'ctc',
      basicPercent: basicPct,
      enforceMinWageOnBasic: true,
      enforceMandatoryHra: true,
      includeBonus833: false,
      includeGratuity481: false,
      isPwd: false,
      cycle: activeCycle,
      minWagesTable: minWagesConfig.table,
    });
    const monthlyGross = solved.monthlyGross || cand.expectedMonthlyGross;
    const structure = {
      basic: solved.payroll.basic,
      hra: solved.payroll.hra,
      specialAllowance: solved.payroll.specialAllowance,
      customComponents: solved.payroll.customComponents,
    };
    return {
      id: existingId ?? `asc-pre-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      empCode: '',
      applicationRef: cand.applicationRef,
      mobileNumber: normalizeMobile(cand.mobileNumber || ''),
      email: cand.email ?? '',
      recruiterName: cand.recruiterName,
      initiatedBy: cand.initiatedBy,
      fullName: cand.fullName,
      gender,
      role: cand.role || 'Staffing Associate',
      category: engagementType === 'Transfer' ? 'General Staffing' : 'IT Contract',
      skillLevel,
      engagementType,
      epsEligible: true,
      isFixedTerm: true,
      isPwd: false,
      includeMonthlyBonus: false,
      includeMonthlyGratuity: false,
      clientId: cli.id,
      clientName: cli.name,
      location: locationLabel,
      poNumber,
      state: cand.state,
      status: 'Pre-Joining',
      joiningDate: doj,
      contractEndDate: addMonths(doj, 12),
      monthlyGross,
      monthlyBillRate: solved.clientBillPreGst || Math.round(monthlyGross * 1.25),
      salaryStructure:
        structure.basic > 0 ? structure : defaultStructure(monthlyGross, cand.state),
      familyMembers: [],
      panNumber: (cand.panNumber ?? '').trim().toUpperCase(),
      aadhaarMasked: '',
      uanNumber: '',
      esicNumber: null,
      esicLockedUntil: null,
      bankAccountLast4: '',
      ifscCode: '',
      pfOnActuals: false,
      lwfApplicable: true,
      insuranceMonthlyCost: ins.total,
      insuranceTags: ins.tags,
      docs: {
        aadhaar: false,
        panCard: false,
        cancelledCheque: false,
        educationCert: false,
        bgvCleared: false,
      },
      joiningKitCollected: {
        form2: false,
        form11: false,
        formF: false,
        esicForm1: false,
        ndaBgv: false,
      },
      salaryHold: false,
      salaryHoldReason: '',
      arrearsAmount: 0,
      arrearsReason: '',
      payableDays: 31,
      totalDays: 31,
      overtimeHours: 0,
      timesheetStatus: 'Approved',
      clientManager: cli.contactName,
    };
  };
  const sendCandidateToPreJoining = (candId: string, silent = false): Associate | null => {
    const cand = candidates.find((c) => c.id === candId);
    if (!cand) return null;
    const existing = associates.find(
      (a) =>
        (cand.linkedAssociateId && a.id === cand.linkedAssociateId) ||
        (cand.applicationRef && a.applicationRef === cand.applicationRef)
    );
    if (existing) {
      setCandidates((prev) =>
        prev.map((c) =>
          c.id === candId
            ? {
                ...c,
                stage: c.stage === 'Joined' ? 'Joined' : 'Offer Released',
                linkedAssociateId: existing.id,
              }
            : c
        )
      );
      if (!silent) {
        toast(
          'Already in Associate 360°',
          `${cand.fullName} is already in Associate 360° (${
            existing.status === 'Pre-Joining' ? 'Pre-Joining Queue' : `ID: ${existing.empCode}`
          }).`
        );
      }
      return existing;
    }
    const draft = buildAssociateFromCandidate(cand);
    if (!draft) return null;
    setAssociates((prev) => [draft, ...prev]);
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === candId
          ? {
              ...c,
              stage: c.stage === 'Joined' ? 'Joined' : 'Offer Released',
              linkedAssociateId: draft.id,
              expectedMonthlyGross: draft.monthlyGross,
            }
          : c
      )
    );
    // Auto-render & queue Draft Conditional Offer Letter for Client Portal review
    const renderedOfferText = renderAutoFilledLetter(
      letterTemplates.offer,
      draft,
      clients,
      fnfs,
      activeCycle,
      minWagesConfig.table,
      getClientBillingOffice(draft.clientId)
    );
    submitDraftOfferForClientReview({
      associateId: draft.id,
      empCodeOrRef: draft.applicationRef || 'PRE-JOIN',
      associateName: draft.fullName,
      clientId: draft.clientId,
      clientName: draft.clientName,
      issuedBy: activeUser.fullName,
      issuedText: renderedOfferText,
      note: 'Auto-generated on Pre-Joining handoff from ATS Tracker',
    });
    logAudit(
      activeUser.fullName,
      `Queued ${cand.fullName} (${cand.applicationRef}) in Associate 360° → Pre-Joining Queue (+ auto-queued Offer Letter draft)`
    );
    if (!silent) {
      toast(
        'Moved to Associate 360° → Pre-Joining',
        `${cand.fullName} (${cand.applicationRef}) is now ready in Associate 360° → Pre-Joining Queue.`
      );
    }
    return draft;
  };
  const updateCandidate = (candId: string, patch: Partial<AtsCandidate>): void => {
    const prevCand = candidates.find((c) => c.id === candId);
    if (!prevCand) return;
    const merged: AtsCandidate = {
      ...prevCand,
      ...patch,
      mobileNumber:
        patch.mobileNumber !== undefined
          ? normalizeMobile(patch.mobileNumber)
          : prevCand.mobileNumber,
    };
    setCandidates((prev) => prev.map((c) => (c.id === candId ? merged : c)));
    const linked = associates.find(
      (a) =>
        a.status === 'Pre-Joining' &&
        ((merged.linkedAssociateId && a.id === merged.linkedAssociateId) ||
          (merged.applicationRef && a.applicationRef === merged.applicationRef))
    );
    if (linked) {
      const rebuilt = buildAssociateFromCandidate(merged, linked.id);
      if (rebuilt) {
        setAssociates((prev) =>
          prev.map((a) =>
            a.id === linked.id
              ? {
                  ...a,
                  fullName: rebuilt.fullName,
                  mobileNumber: rebuilt.mobileNumber,
                  email: rebuilt.email,
                  gender: rebuilt.gender,
                  role: rebuilt.role,
                  skillLevel: rebuilt.skillLevel,
                  engagementType: rebuilt.engagementType,
                  clientId: rebuilt.clientId,
                  clientName: rebuilt.clientName,
                  location: rebuilt.location,
                  poNumber: rebuilt.poNumber,
                  state: rebuilt.state,
                  joiningDate: rebuilt.joiningDate,
                  contractEndDate: rebuilt.contractEndDate,
                  monthlyGross: rebuilt.monthlyGross,
                  monthlyBillRate: rebuilt.monthlyBillRate,
                  salaryStructure: rebuilt.salaryStructure,
                  insuranceMonthlyCost: rebuilt.insuranceMonthlyCost,
                  insuranceTags: rebuilt.insuranceTags,
                  recruiterName: rebuilt.recruiterName,
                  initiatedBy: rebuilt.initiatedBy,
                  clientManager: rebuilt.clientManager,
                }
              : a
          )
        );
      }
    }
    toast(
      'Candidate Updated',
      `${merged.fullName} (${merged.applicationRef}) saved${
        linked ? ' & synced to Pre-Joining Queue' : ''
      }.`
    );
  };
  const confirmDay1Joining = (
    associateId: string,
    actualDoj: string,
    draftIfNew?: Associate
  ): string | null => {
    const existing = associates.find((a) => a.id === associateId);
    const target = existing ?? draftIfNew;
    if (!target) return null;
    if (existing && existing.status !== 'Pre-Joining' && existing.empCode) {
      return existing.empCode;
    }
    const newEmpCode = mintAssociateId();
    const safeDoj = actualDoj || target.joiningDate || getTodayIso();
    const nextContractEnd =
      target.contractEndDate > safeDoj ? target.contractEndDate : addMonths(safeDoj, 12);
    const confirmedRecord: Associate = {
      ...target,
      empCode: newEmpCode,
      status: 'Active',
      joiningDate: safeDoj,
      contractEndDate: nextContractEnd,
    };
    if (existing) {
      setAssociates((prev) => prev.map((a) => (a.id === associateId ? confirmedRecord : a)));
    } else {
      setAssociates((prev) => [confirmedRecord, ...prev]);
    }
    if (target.applicationRef) {
      setCandidates((prev) =>
        prev.map((c) =>
          c.applicationRef === target.applicationRef || c.linkedAssociateId === associateId
            ? { ...c, stage: 'Joined', linkedAssociateId: target.id }
            : c
        )
      );
    }
    logAudit(
      activeUser.fullName,
      `Confirmed Day-1 Joining for ${target.fullName} (${target.applicationRef ?? 'Direct'}) → Allotted Associate ID ${newEmpCode}`
    );
    toast(
      `Associate ID ${newEmpCode} Allotted!`,
      `${target.fullName} is now Active in Associate 360° (DOJ: ${safeDoj}). Payroll & Appointment Letter unlocked.`
    );
    return newEmpCode;
  };
  const confirmCandidateDay1 = (candId: string, actualDoj: string): string | null => {
    const cand = candidates.find((c) => c.id === candId);
    if (!cand) return null;
    const existing = associates.find(
      (a) =>
        (cand.linkedAssociateId && a.id === cand.linkedAssociateId) ||
        (cand.applicationRef && a.applicationRef === cand.applicationRef)
    );
    if (existing) {
      const empId = confirmDay1Joining(existing.id, actualDoj);
      setCandidates((prev) =>
        prev.map((c) =>
          c.id === candId ? { ...c, stage: 'Joined', linkedAssociateId: existing.id } : c
        )
      );
      return empId;
    }
    const draft = buildAssociateFromCandidate(cand);
    if (!draft) return null;
    const empId = confirmDay1Joining(draft.id, actualDoj, draft);
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === candId ? { ...c, stage: 'Joined', linkedAssociateId: draft.id } : c
      )
    );
    return empId;
  };
  const markPreJoinerNoShow = (associateId: string, reason = 'Day-1 No-Show'): void => {
    const target = associates.find((a) => a.id === associateId);
    if (!target || target.status !== 'Pre-Joining') return;
    setAssociates((prev) => prev.filter((a) => a.id !== associateId));
    if (target.applicationRef) {
      setCandidates((prev) =>
        prev.map((c) =>
          c.applicationRef === target.applicationRef || c.linkedAssociateId === associateId
            ? { ...c, stage: 'Dropped', dropReason: reason, linkedAssociateId: undefined }
            : c
        )
      );
    }
    logAudit(
      activeUser.fullName,
      `Marked Pre-Joiner ${target.fullName} (${target.applicationRef ?? 'Direct'}) as ${reason} — 0 Associate IDs consumed`
    );
    toast(
      'Pre-Joiner Marked No-Show',
      `${target.fullName} removed cleanly from Pre-Joining Queue. Zero Associate IDs wasted.`,
      'warning'
    );
  };
  const patchCycleOverride = (
    ascId: string,
    patch: Partial<CycleAssociateOverride>,
    cycle: PayrollCycle = activeCycle
  ): void => {
    const ascObj = associates.find((a) => a.id === ascId);
    const lockedGlobal = cycleStatusMap[cycle] === 'Locked';
    const lockedClient = isClientCycleLocked(cycle, ascObj?.clientId);
    const lockedTarget = lockedGlobal || lockedClient;
    if (lockedTarget && activeUser.role !== 'Super Admin') {
      toast(
        'Payroll Locked — Super Admin Only',
        `${cycle} payroll is locked${lockedClient && ascObj ? ` for ${ascObj.clientName}` : ''}. Only Super Admin can edit locked cycle details.`,
        'warning'
      );
      return;
    }
    setCycleOverrides((prev) => ({
      ...prev,
      [cycle]: {
        ...(prev[cycle] ?? {}),
        [ascId]: {
          ...(prev[cycle]?.[ascId] ?? {}),
          ...patch,
        },
      },
    }));
    if (activeDataAdapter.driver === 'http') {
      void payrollRepo.patchOverride(
        cycle,
        ascId,
        patch,
        CYCLE_META[cycle].daysInMonth,
        () => undefined
      );
    }
    if (lockedTarget && activeUser.role === 'Super Admin') {
      logAudit(
        activeUser.fullName,
        `Super Admin Override on Locked ${cycle} payroll for ${ascObj?.fullName ?? ascId}`
      );
    }
  };
  const buildSnapshot = (): WorkspaceSnapshot => ({
    version: CURRENT_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    activeCycle,
    cycleStatusMap,
    cycleOverrides,
    auditLogs,
    clients,
    associates,
    extensions,
    salaryRevisions,
    redeployments,
    dnrList,
    claims,
    fnfs,
    compliance,
    invoices,
    notes,
    candidates,
    leavesMap,
    letterTemplates,
    minWagesConfig,
    idSequences: idSeqRef.current,
    recruiters,
    advances,
    agencyProfile,
    agencyOffices,
    users,
    activeUserId,
    flags,
    auxiliaryStores: readAuxiliaryStores(),
  });
  useEffect(() => {
    try {
      const nowStr = new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const snapshot: WorkspaceSnapshot = {
        version: CURRENT_SCHEMA_VERSION,
        savedAt: nowStr,
        activeCycle,
        cycleStatusMap,
        cycleOverrides,
        auditLogs,
        clients,
        associates,
        extensions,
        salaryRevisions,
        redeployments,
        dnrList,
        claims,
        fnfs,
        compliance,
        invoices,
        notes,
        candidates,
        leavesMap,
        letterTemplates,
        minWagesConfig,
        idSequences,
        recruiters,
        advances,
        agencyProfile,
        agencyOffices,
        users,
        activeUserId,
        flags,
      };
      const savedOk = workspaceAdapter.save(snapshot);
      setStorageUsage(workspaceAdapter.getUsage());
      if (savedOk) {
        setStorageSaveFailed(false);
        quotaAlertedRef.current = false;
        setLastSavedAt(nowStr);
      } else {
        setStorageSaveFailed(true);
        if (!quotaAlertedRef.current) {
          quotaAlertedRef.current = true;
          toast(
            'Browser Storage Full — Auto-Save Paused!',
            'Export a JSON backup immediately in Settings → Backup before closing this tab.',
            'warning'
          );
        }
      }
    } catch {
      setStorageSaveFailed(true);
    }
  }, [
    activeCycle,
    cycleStatusMap,
    cycleOverrides,
    auditLogs,
    clients,
    associates,
    extensions,
    salaryRevisions,
    redeployments,
    dnrList,
    claims,
    fnfs,
    compliance,
    invoices,
    notes,
    candidates,
    leavesMap,
    letterTemplates,
    minWagesConfig,
    idSequences,
    recruiters,
    advances,
    agencyProfile,
    agencyOffices,
    users,
    activeUserId,
    flags,
  ]);
  const restoreSnapshot = (parsed: Partial<WorkspaceSnapshot>): boolean => {
    const migrated = migrateWorkspaceSnapshot(parsed);
    if (!migrated || !Array.isArray(migrated.clients) || !Array.isArray(migrated.associates)) {
      toast('Invalid Backup File', 'JSON is missing clients or associates data.', 'warning');
      return false;
    }
    const nextUsers =
      Array.isArray(migrated.users) && migrated.users.length > 0 ? migrated.users : SEED_USERS;
    const nextRecs = hydrateRecruiters(migrated.recruiters, migrated.candidates, nextUsers);
    setUsers(nextUsers);
    setActiveUserIdState(
      migrated.activeUserId && nextUsers.some((u) => u.id === migrated.activeUserId && u.status === 'Active')
        ? migrated.activeUserId
        : nextUsers.find((u) => u.status === 'Active')?.id ?? SEED_USERS[0].id
    );
    setFlags(Array.isArray(migrated.flags) ? migrated.flags : []);
    if (migrated.auxiliaryStores) {
      writeAuxiliaryStores(migrated.auxiliaryStores);
    }
    // Restore all `apxio_*` auxiliary keys (client locks, holidays, leaves, attendance, name approvals)
    const rawAux = (parsed as { auxiliaryStores?: Record<string, unknown> }).auxiliaryStores;
    if (rawAux && typeof rawAux === 'object') {
      try {
        Object.entries(rawAux).forEach(([k, val]) => {
          if (!k.startsWith('apxio_') || val === undefined || val === null) return;
          const serialized = typeof val === 'string' ? val : JSON.stringify(val);
          storageRepo.setItem(k, serialized);
        });
        window.dispatchEvent(new CustomEvent(AUX_UPDATED_EVENT, { detail: 'restore' }));
      } catch {
        // ignore storage quota errors
      }
    }
    setRecruiters(nextRecs);
    const cleanAscs = sanitizeAssociates(migrated.associates);
    setClients(sanitizeClients(migrated.clients));
    setAssociates(cleanAscs);
    if (migrated.activeCycle) setActiveCycle(migrated.activeCycle);
    if (migrated.cycleStatusMap) setCycleStatusMap(migrated.cycleStatusMap);
    if (migrated.cycleOverrides) setCycleOverrides(migrated.cycleOverrides);
    if (migrated.auditLogs) setAuditLogs(migrated.auditLogs);
    if (migrated.extensions) setExtensions(sanitizeExtensions(migrated.extensions));
    setSalaryRevisions(Array.isArray(migrated.salaryRevisions) ? migrated.salaryRevisions : []);
    setRedeployments(Array.isArray(migrated.redeployments) ? migrated.redeployments : []);
    setDnrList(Array.isArray(migrated.dnrList) ? migrated.dnrList : []);
    if (migrated.claims) setClaims(migrated.claims);
    if (migrated.fnfs) setFnfs(migrated.fnfs);
    if (migrated.compliance) setCompliance(migrated.compliance);
    if (migrated.invoices) setInvoices(migrated.invoices);
    if (migrated.notes) setNotes(migrated.notes);
    if (migrated.candidates) setCandidates(hydrateCandidates(migrated.candidates, nextRecs));
    if (migrated.leavesMap) setLeavesMap(migrated.leavesMap);
    if (migrated.letterTemplates) {
      setLetterTemplates(
        sanitizeLetterTemplates(migrated.letterTemplates as Partial<Record<string, string>>)
      );
    }
    setAdvances(Array.isArray(migrated.advances) ? migrated.advances : []);
    if (migrated.agencyProfile) {
      const nextProf = { ...AGENCY_PROFILE, ...migrated.agencyProfile };
      setAgencyProfile(nextProf);
      setAgencyOffices(
        Array.isArray(migrated.agencyOffices) && migrated.agencyOffices.length > 0
          ? migrated.agencyOffices
          : [createDefaultAgencyOffice(nextProf)]
      );
    }
    if (migrated.minWagesConfig) {
      setMinWagesConfig({
        ...DEFAULT_MIN_WAGES_CONFIG,
        ...migrated.minWagesConfig,
        table: {
          ...DEFAULT_MIN_WAGES_TABLE,
          ...migrated.minWagesConfig.table,
        },
      });
    }
    const hydratedSeq = hydrateSequences(migrated.idSequences, cleanAscs);
    idSeqRef.current = hydratedSeq;
    setIdSequences(hydratedSeq);
    toast(
      'Workspace Restored',
      `Imported ${migrated.associates.length} associates & ${migrated.clients.length} clients.`
    );
    return true;
  };
  const resetDemoData = (): void => {
    workspaceAdapter.clear();
    clearAuxiliaryStores(true);
    setActiveCycle(getCurrentCycle());
    setCycleStatusMap(SEED_CYCLE_STATUS);
    setCycleOverrides(SEED_CYCLE_OVERRIDES);
    setAuditLogs(SEED_AUDIT_LOGS);
    setClients(hydrateClientCodes(SEED_CLIENTS));
    setAssociates(SEED_ASSOCIATES);
    setExtensions(SEED_EXTENSIONS);
    setSalaryRevisions([]);
    setRedeployments([]);
    setDnrList([]);
    setClaims(SEED_REIMBURSEMENTS);
    setFnfs(SEED_FNF);
    setCompliance(SEED_COMPLIANCE);
    setInvoices(SEED_INVOICES);
    setNotes(SEED_NOTES);
    setUsers(SEED_USERS);
    setActiveUserIdState(SEED_USERS[0].id);
    setFlags([]);
    setRecruiters([...DEFAULT_RECRUITERS]);
    setCandidates(SEED_CANDIDATES);
    setLeavesMap(SEED_LEAVES);
    setLetterTemplates(DEFAULT_LETTER_TEMPLATES);
    setMinWagesConfig(DEFAULT_MIN_WAGES_CONFIG);
    setAdvances([]);
    setAgencyProfile({ ...AGENCY_PROFILE });
    setAgencyOffices([createDefaultAgencyOffice(AGENCY_PROFILE)]);
    idSeqRef.current = SEED_ID_SEQUENCES;
    setIdSequences(SEED_ID_SEQUENCES);
    toast('Demo Data Restored', 'Workspace reset to initial demo seed state.');
  };
  const clearAllData = (): void => {
    const freshCycle = getCurrentCycle();
    setActiveCycle(freshCycle);
    setCycleStatusMap({ [freshCycle]: 'Draft' });
    setCycleOverrides({});
    setAuditLogs([
      {
        id: mintId('aud-fresh'),
        timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        actor: activeUser.fullName,
        action: 'Cleared all demo records — started clean test workspace',
        cycle: freshCycle,
      },
    ]);
    setClients([]);
    setAssociates([]);
    setExtensions([]);
    setSalaryRevisions([]);
    setRedeployments([]);
    setDnrList([]);
    setClaims([]);
    setFnfs([]);
    setCompliance([]);
    setInvoices([]);
    setNotes([]);
    setCandidates([]);
    setLeavesMap({});
    setAdvances([]);
    setFlags([]);
    clearAuxiliaryStores(false);
    idSeqRef.current = { ...BLANK_ID_SEQUENCES, appSeqByMonth: {} };
    setIdSequences({ ...BLANK_ID_SEQUENCES, appSeqByMonth: {} });
    toast(
      'Clean Slate Ready!',
      'All demo clients, associates, ATS & transactions cleared. Users, Apxio Profile & Min Wages preserved.'
    );
  };
  const applyExtensions = (
    ids: string[],
    preset: '3m' | '6m' | '12m' | 'custom',
    customEnd: string,
    poRef: string
  ): void => {
    const cleanPo = (poRef ?? '').replace(/\uFFFD/g, '').trim();
    const logs: ExtensionRecord[] = [];
    setAssociates((p) =>
      p.map((a) => {
        if (!ids.includes(a.id) || a.status === 'Pre-Joining') return a;
        const nextEnd =
          preset === '3m'
            ? addMonths(a.contractEndDate, 3)
            : preset === '6m'
            ? addMonths(a.contractEndDate, 6)
            : preset === '12m'
            ? addMonths(a.contractEndDate, 12)
            : customEnd;
        const resolvedPo = cleanPo || (a.poNumber ?? '').replace(/\uFFFD/g, '').trim();
        logs.push({
          id: mintId('ext'),
          associateId: a.id,
          empCode: a.empCode,
          associateName: a.fullName,
          clientId: a.clientId,
          clientName: a.clientName,
          previousEndDate: a.contractEndDate,
          newEndDate: nextEnd,
          revisedGross: a.monthlyGross,
          revisedBillRate: a.monthlyBillRate,
          poReference: resolvedPo,
          approvedOn: getTodayIso(),
        });
        return {
          ...a,
          contractEndDate: nextEnd,
          poNumber: resolvedPo,
          status: a.status === 'Notice Period' ? 'Active' : a.status,
        };
      })
    );
    setExtensions((p) => [...logs, ...p]);
    logAudit(
      activeUser.fullName,
      `Extended contract (${preset.toUpperCase()}) for ${logs.length} associate(s)${cleanPo ? ` • PO ${cleanPo}` : ''}`
    );
    toast(
      'Contract Extended',
      `Extended ${logs.length} associate(s) (${preset.toUpperCase()}). Salary untouched — use Salary Revisions for pay changes.`
    );
  };
  const fnfLwdMap = useMemo(() => new Map(fnfs.map((f) => [f.associateId, f.lastWorkingDay])), [fnfs]);
  const confirmedAssociates = useMemo(
    () => associates.filter((a) => a.status !== 'Pre-Joining'),
    [associates]
  );
  const currentCycleStatus: PayrollCycleStatus = cycleStatusMap[activeCycle] ?? 'Draft';
  const [auxRevision, setAuxRevision] = useState(0);
  useEffect(() => {
    const onAux = (): void => setAuxRevision((v) => v + 1);
    window.addEventListener(AUX_UPDATED_EVENT, onAux);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, onAux);
  }, []);
  const partialClientLockCount = useMemo(() => {
    void auxRevision;
    if (currentCycleStatus === 'Locked' || clients.length === 0) return 0;
    const lockedIds = getLockedClientIdsForCycle(activeCycle);
    return clients.filter((c) => lockedIds.has(c.id)).length;
  }, [auxRevision, currentCycleStatus, clients, activeCycle]);
  const resolvedAssociates = useMemo(() => {
    void auxRevision;
    const meta = CYCLE_META[activeCycle];
    const matCases = loadMaternityCases();
    return confirmedAssociates.map((a) => {
      const resolved = resolveCycleAssociate(a, activeCycle, cycleOverrides, fnfLwdMap.get(a.id));
      const hasExplicitBillOverride =
        cycleOverrides[activeCycle]?.[a.id]?.billableDays !== undefined;
      if (!hasExplicitBillOverride) {
        const activeMatNonBillable = matCases.some(
          (mc) =>
            mc.associateId === a.id &&
            mc.status === 'Active' &&
            !mc.clientPassThroughBilling &&
            mc.startDate <= meta.lastDayIso &&
            mc.expectedReturnDate >= meta.firstDayIso
        );
        if (activeMatNonBillable) {
          return { ...resolved, billableDays: 0 };
        }
      }
      return resolved;
    });
  }, [confirmedAssociates, activeCycle, cycleOverrides, fnfLwdMap, auxRevision]);
  const resolvedMap = useMemo(
    () => new Map(resolvedAssociates.map((a) => [a.id, a])),
    [resolvedAssociates]
  );
  const activeAdvanceEmiMap = useMemo(() => {
    const map = new Map<string, number>();
    advances.forEach((adv) => {
      if (adv.status !== 'Active') return;
      const remaining = Math.max(0, adv.principalAmount - adv.recoveredAmount);
      if (remaining <= 0) return;
      const emiThisMonth = Math.min(remaining, adv.monthlyEmi);
      map.set(adv.associateId, (map.get(adv.associateId) ?? 0) + emiThisMonth);
    });
    return map;
  }, [advances]);
  const taxTdsOverrideMap = useMemo(() => {
    void auxRevision;
    const decls = readTaxDeclarations();
    const map = new Map<string, number>();
    const declaredAscs = confirmedAssociates.filter((a) => Boolean(decls[a.id]));
    if (declaredAscs.length === 0) return map;
    const summary = computeFyYtdTaxSummary({
      associates: declaredAscs,
      activeCycle,
      cycleOverrides,
      fnfLwdMap,
      minWagesTable: minWagesConfig.table,
      declarations: decls,
    });
    summary.forEach((row) => map.set(row.associateId, row.tax.recommendedMonthlyTds));
    return map;
  }, [confirmedAssociates, activeCycle, cycleOverrides, fnfLwdMap, minWagesConfig.table, auxRevision]);
  const approvedWithPayrollReimbMap = useMemo(() => {
    const map = new Map<string, number>();
    claims.forEach((c) => {
      if (c.status === 'Approved' && c.payoutMode === 'With Payroll') {
        map.set(c.associateId, (map.get(c.associateId) ?? 0) + c.amount + c.gstAmount);
      }
    });
    return map;
  }, [claims]);
  const payrollRows = useMemo(() => {
    void auxRevision;
    const activeMasterRules = readMasterRules();
    const clientById = new Map(clients.map((c) => [c.id, c]));
    return resolvedAssociates.map((a) => {
      const lwd = fnfLwdMap.get(a.id);
      const advEmi = activeAdvanceEmiMap.get(a.id) ?? 0;
      const reimb = approvedWithPayrollReimbMap.get(a.id) ?? 0;
      const tdsOvr = taxTdsOverrideMap.get(a.id);
      const mappedCli = clientById.get(a.clientId);
      const janEnc = computeJanuaryEncashmentForCycle({
        associate: a,
        client: mappedCli,
        leaveRecord: leavesMap[a.id],
        cycle: activeCycle,
      });
      return computePayroll(
        a,
        activeCycle,
        lwd,
        minWagesConfig.table,
        advEmi,
        reimb,
        tdsOvr,
        mappedCli,
        janEnc.amount > 0 ? { days: janEnc.days, amount: janEnc.amount } : undefined,
        activeMasterRules
      );
    });
  }, [
    resolvedAssociates,
    activeCycle,
    fnfLwdMap,
    minWagesConfig.table,
    activeAdvanceEmiMap,
    approvedWithPayrollReimbMap,
    taxTdsOverrideMap,
    clients,
    leavesMap,
    auxRevision,
  ]);
  const payrollMap = useMemo(
    () => new Map(payrollRows.map((r) => [r.associateId, r])),
    [payrollRows]
  );
  const isCycleLocked = currentCycleStatus === 'Locked';
  const stats = useMemo<ExecutiveStats>(() => {
    const billing = payrollRows.reduce((s, r) => s + r.billAmount, 0);
    const ctc = payrollRows.reduce((s, r) => s + r.totalEmployerCTC, 0);
    const net = payrollRows.reduce((s, r) => s + r.netTakeHome, 0);
    const insurance = payrollRows.reduce((s, r) => s + r.insuranceCost, 0);
    const margin = billing - ctc;
    return {
      billing,
      ctc,
      net,
      insurance,
      margin,
      marginPct: billing > 0 ? Number(((margin / billing) * 100).toFixed(1)) : 0,
      active: confirmedAssociates.filter((a) => a.status === 'Active').length,
    };
  }, [payrollRows, confirmedAssociates]);
  const value: WorkspaceContextValue = {
    activeCycle,
    setActiveCycle,
    cycleStatusMap,
    setCycleStatusMap,
    currentCycleStatus,
    isCycleLocked,
    partialClientLockCount,
    cycleOverrides,
    setCycleOverrides,
    patchCycleOverride,
    auditLogs,
    logAudit,
    clients,
    setClients,
    associates,
    setAssociates,
    extensions,
    setExtensions,
    salaryRevisions,
    setSalaryRevisions,
    redeployments,
    setRedeployments,
    dnrList,
    setDnrList,
    claims,
    setClaims,
    fnfs,
    setFnfs,
    compliance,
    setCompliance,
    invoices,
    setInvoices,
    notes,
    setNotes,
    candidates,
    setCandidates,
    leavesMap,
    setLeavesMap,
    letterTemplates,
    setLetterTemplates,
    minWagesConfig,
    setMinWagesConfig,
    agencyProfile,
    setAgencyProfile,
    agencyOffices,
    setAgencyOffices,
    getClientBillingOffice,
    users,
    activeUser,
    impersonatedByUserId,
    setActiveUserId,
    exitImpersonation,
    effectivePermissions,
    createUser,
    updateUser,
    toggleSuspendUser,
    deleteOrArchiveUser,
    restoreUser,
    flags,
    setFlags,
    openFlagsCount,
    raiseFlag,
    updateFlagStatus,
    addFlagReply,
    advances,
    setAdvances,
    activeAdvanceEmiMap,
    addAdvance,
    recordAdvanceEmi,
    settleAdvance,
    recruiters,
    addRecruiter,
    removeRecruiter,
    applyBulkSalaryRevision,
    deleteAssociates,
    deleteInvoices,
    deleteNotes,
    redeployAssociate,
    flagAssociateDnr,
    removeDnr,
    checkDnrMatch,
    idSequences,
    mintApplicationRef,
    mintAssociateId,
    mintCoreTeamId,
    mintAdvisorId,
    mintInvoiceNo,
    mintNoteNo,
    mintFlagNo,
    mintRequisitionCode,
    apiDriver: activeDataAdapter.driver,
    storageSaveFailed,
    storageUsage,
    lastBackupAt,
    recordBackupExported,
    sendCandidateToPreJoining,
    updateCandidate,
    confirmCandidateDay1,
    confirmDay1Joining,
    markPreJoinerNoShow,
    fnfLwdMap,
    resolvedAssociates,
    resolvedMap,
    payrollRows,
    payrollMap,
    stats,
    applyExtensions,
    buildSnapshot,
    restoreSnapshot,
    resetDemoData,
    clearAllData,
    lastSavedAt,
    toasts,
    toast,
  };
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
};
export const useWorkspace = (): WorkspaceContextValue => {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside <WorkspaceProvider>');
  }
  return ctx;
};
