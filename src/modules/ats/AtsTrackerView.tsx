import React, { useMemo, useState } from 'react';
import {
  Layers,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Flag,
  LayoutGrid,
  Phone,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Table2,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
} from 'lucide-react';
import type {
  AtsCandidate,
  AtsSalaryMode,
  AtsStage,
  EngagementType,
  FlagPriority,
  Gender,
  IndianState,
  SkillLevel,
  UserRole,
} from '../../types/hrms.types';
import {
  ATS_STAGES,
  DEFAULT_MIN_WAGES_TABLE,
  SKILL_LEVELS,
  STATES,
  getTodayIso,
} from '../../config/statutory.config';
import { INTERNAL_FLAG_CATEGORIES, USER_ROLES } from '../../config/rbac.config';
import {
  compareApplicationRefAsc,
  downloadFile,
  inr,
  normalizeMobile,
} from '../../engine/formatters';
import { solveSalaryCalculation, solveUnifiedSalaryBuilder } from '../../engine/salaryCalculator.engine';
import {
  checkCandidateDuplicateAndCooldown,
  evaluateOfferWarmth,
  evaluateRequisitionPoHeadroom,
} from '../../engine/atsGuards.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { KpiCard } from '../../components/ui/KpiCard';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { RequisitionsPanel } from './RequisitionsPanel';
import { useRequisitions } from '../../services/requisitions.store';
import { useInternalStaff } from '../../services/internalStaff.store';
import { mintId } from '../../engine/idGenerator';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { SmartBulkUploadModal } from '../../components/ui/SmartBulkUploadModal';
import {
  ATS_BULK_SCHEMA,
  parseDateCell,
  parseNumCell,
} from '../../engine/flexibleCsv.engine';
import { ScorecardAndIncentivesPanel } from './ScorecardAndIncentivesPanel';
import { useCommercialExtras } from '../../services/finance.store';
import { getInvoiceFinancials } from '../../engine/billing.engine';
import { validatePan } from '../../engine/validators.engine';
import { resolveCsvClientMatch } from '../../engine/csvClientMatcher';
import { DatePicker } from '../../components/ui/DatePicker';
import { NumberInput } from '../../components/ui/NumberInput';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
const DROP_REASONS = [
  'Candidate Declined Offer',
  'Salary / CTC Mismatch',
  'Notice Period Too Long',
  'Client Interview Rejected',
  'Day-1 No-Show',
  'Joined Another Offer',
  'Position Closed / On Hold',
  'BGV / Document Discrepancy',
];
const addDaysIso = (isoDate: string, days: number): string => {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
};
interface CandidateFormState {
  fullName: string;
  mobileNumber: string;
  panNumber: string;
  email: string;
  gender: Gender;
  requisitionId: string;
  requisitionCode: string;
  role: string;
  skillLevel: SkillLevel;
  hiringTrack: 'client' | 'internal';
  engagementType: EngagementType;
  clientId: string;
  location: string;
  poNumber: string;
  state: IndianState;
  recruiterName: string;
  initiatedBy: string;
  expectedDoj: string;
  offerValidUntil: string;
  experienceYears: number;
  noticePeriodDays: number;
  salaryMode: AtsSalaryMode;
  offeredSalaryAmount: number;
  basicPctOfCtc: number;
  dropReason: string;
  notes: string;
}
export const AtsTrackerView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    clients,
    associates,
    candidates,
    setCandidates,
    invoices,
    notes,
    payrollRows,
    recruiters,
    addRecruiter,
    removeRecruiter,
    minWagesConfig,
    mintApplicationRef,
    sendCandidateToPreJoining,
    updateCandidate,
    confirmCandidateDay1,
    markPreJoinerNoShow,
    checkDnrMatch,
    activeUser,
    logAudit,
    effectivePermissions,
    flags,
    raiseFlag,
    idSequences,
    mintCoreTeamId,
    toast,
  } = useWorkspace();
  const { requisitions } = useRequisitions();
  const { staff: coreStaff, updateBundle: updateCoreStaffBundle } = useInternalStaff();
  const { creditLimits } = useCommercialExtras();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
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
      return { hold: true, reason: `Manual Credit Hold active on Corporate PAN ${pan}` };
    }
    if (utilPct >= 100) {
      return {
        hold: true,
        reason: `Credit Limit exhausted (${utilPct}% — ${inr(exposure)} / ${inr(cfg.creditLimitInr)} on PAN ${pan})`,
      };
    }
    return { hold: false, reason: '' };
  };
  const isOwnScope = activeUser.dataScope === 'own';
  const allowedClients = useMemo(() => {
    if (activeUser.dataScope === 'all' || activeUser.assignedClientIds.length === 0) {
      return clients;
    }
    const filtered = clients.filter((c) => activeUser.assignedClientIds.includes(c.id));
    return filtered.length > 0 ? filtered : clients;
  }, [clients, activeUser]);
  const [viewMode, setViewMode] = useState<'table' | 'board'>('table');
  const [stageTab, setStageTab] = useState<'ALL' | AtsStage>('ALL');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 180);
  const [recruiterFilter, setRecruiterFilter] = useState('ALL');
  const [clientFilter, setClientFilter] = useState('ALL');
  const [trackFilter, setTrackFilter] = useState<'ALL' | 'client' | 'internal'>('ALL');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkStage, setBulkStage] = useState<AtsStage>('Client Interview');
  const [bulkRecruiter, setBulkRecruiter] = useState<string>(recruiters[0] ?? '');
  // Modals
  const [candModalOpen, setCandModalOpen] = useState(false);
  const [scorecardOpen, setScorecardOpen] = useState(false);
  const [editingCandId, setEditingCandId] = useState<string | null>(null);
  const [recMgrOpen, setRecMgrOpen] = useState(false);
  const [newRecruiterInput, setNewRecruiterInput] = useState('');
  const [inlineNewRecruiter, setInlineNewRecruiter] = useState('');
  const [showInlineAddRec, setShowInlineAddRec] = useState(false);
  const [day1Modal, setDay1Modal] = useState<{ cand: AtsCandidate; actualDoj: string } | null>(null);
  const [dropModal, setDropModal] = useState<{ cand: AtsCandidate; reason: string } | null>(null);
  // Bulk Candidate CSV Upload Modal (with Failure Flagging + Manual Fallback)
  const [bulkUploadOpen, setBulkUploadOpen] = useState(false);
  // Contextual 1-Click Raise Flag Modal (🚩)
  const [flagModal, setFlagModal] = useState<{
    cand: AtsCandidate;
    category: string;
    priority: FlagPriority;
    assignedToRole: UserRole;
    title: string;
    description: string;
  } | null>(null);
  const todayIso = getTodayIso();
  const buildFreshForm = (): CandidateFormState => {
    const cli = allowedClients[0];
    const loc = cli?.workLocations[0];
    return {
      fullName: '',
      mobileNumber: '',
      panNumber: '',
      email: '',
      gender: 'Male',
      requisitionId: '',
      requisitionCode: '',
      role: '',
      skillLevel: 'Skilled',
      hiringTrack: 'client',
      engagementType: 'Sourcing',
      clientId: cli?.id ?? '',
      location: loc?.label ?? '',
      poNumber: loc?.pos[0]?.poNumber ?? '',
      state: loc?.state ?? 'Maharashtra',
      recruiterName: isOwnScope ? activeUser.fullName : recruiters[0] ?? activeUser.fullName,
      initiatedBy: isOwnScope ? activeUser.fullName : 'Onboarding Team',
      expectedDoj: addDaysIso(todayIso, 7),
      offerValidUntil: addDaysIso(todayIso, 3),
      experienceYears: 3,
      noticePeriodDays: 15,
      salaryMode: 'ctc',
      offeredSalaryAmount: 35_000,
      basicPctOfCtc: 51,
      dropReason: '',
      notes: '',
    };
  };
  const [candForm, setCandForm] = useState<CandidateFormState>(() => buildFreshForm());
  // Role-Scoped Candidate Pool (Own vs Assigned Clients vs All)
  const roleScopedCandidates = useMemo(() => {
    return candidates.filter((c) => {
      if (isOwnScope && c.recruiterName.toLowerCase() !== activeUser.fullName.toLowerCase()) {
        return false;
      }
      if (
        activeUser.dataScope === 'clients' &&
        activeUser.assignedClientIds.length > 0 &&
        !activeUser.assignedClientIds.includes(c.clientId)
      ) {
        return false;
      }
      return true;
    });
  }, [candidates, isOwnScope, activeUser]);
  // Recruiter / Pipeline KPI Metrics
  const kpiStats = useMemo(() => {
    const activePipe = roleScopedCandidates.filter(
      (c) => c.stage === 'Screening' || c.stage === 'Client Interview' || c.stage === 'Offer Released'
    ).length;
    const offered = roleScopedCandidates.filter((c) => c.stage === 'Offer Released').length;
    const joined = roleScopedCandidates.filter((c) => c.stage === 'Joined').length;
    const dropped = roleScopedCandidates.filter((c) => c.stage === 'Dropped').length;
    const convPct = offered + joined > 0 ? Math.round((joined / (offered + joined)) * 100) : 0;
    const next7Iso = addDaysIso(todayIso, 7);
    const upcoming7d = roleScopedCandidates.filter(
      (c) =>
        c.stage === 'Offer Released' &&
        c.expectedDoj &&
        c.expectedDoj >= todayIso &&
        c.expectedDoj <= next7Iso
    ).length;
    const expiringOffers = roleScopedCandidates.filter(
      (c) =>
        c.stage === 'Offer Released' &&
        c.offerValidUntil &&
        c.offerValidUntil <= addDaysIso(todayIso, 2)
    ).length;
    const myOpenFlags = flags.filter(
      (f) =>
        (isOwnScope ? f.raisedByUserId === activeUser.id : f.linkedModule === 'ats') &&
        f.status !== 'Resolved' &&
        f.status !== 'Closed'
    ).length;
    return { activePipe, offered, joined, dropped, convPct, upcoming7d, expiringOffers, myOpenFlags };
  }, [roleScopedCandidates, todayIso, flags, isOwnScope, activeUser.id]);
  const openAddModal = (): void => {
    if (allowedClients.length === 0) {
      setEditingCandId(null);
      setShowInlineAddRec(false);
      setCandForm({ ...buildFreshForm(), hiringTrack: 'internal', clientId: 'INTERNAL' });
      setCandModalOpen(true);
      return;
    }
    setEditingCandId(null);
    setShowInlineAddRec(false);
    setCandForm(buildFreshForm());
    setCandModalOpen(true);
  };
  const openEditModal = (cand: AtsCandidate): void => {
    const cli = clients.find((c) => c.id === cand.clientId) ?? allowedClients[0];
    const loc = cli?.workLocations.find((l) => l.label === cand.location) ?? cli?.workLocations[0];
    setEditingCandId(cand.id);
    setShowInlineAddRec(false);
    setCandForm({
      fullName: cand.fullName,
      mobileNumber: cand.mobileNumber,
      panNumber: cand.panNumber ?? '',
      email: cand.email ?? '',
      gender: cand.gender ?? 'Male',
      requisitionId: cand.requisitionId ?? '',
      requisitionCode: cand.requisitionCode ?? '',
      role: cand.role,
      skillLevel: cand.skillLevel ?? 'Skilled',
      hiringTrack: cand.clientId === 'INTERNAL' ? 'internal' : 'client',
      engagementType: cand.engagementType ?? 'Sourcing',
      clientId: cand.clientId === 'INTERNAL' ? 'INTERNAL' : (cli?.id ?? cand.clientId),
      location: cand.location || loc?.label || '',
      poNumber: cand.poNumber || loc?.pos[0]?.poNumber || '',
      state: cand.state,
      recruiterName: isOwnScope
        ? activeUser.fullName
        : recruiters.includes(cand.recruiterName)
        ? cand.recruiterName
        : recruiters[0] ?? cand.recruiterName,
      initiatedBy: cand.initiatedBy || 'Onboarding Team',
      expectedDoj: cand.expectedDoj || todayIso,
      offerValidUntil: cand.offerValidUntil || addDaysIso(todayIso, 3),
      experienceYears: cand.experienceYears ?? 0,
      noticePeriodDays: cand.noticePeriodDays ?? 0,
      salaryMode: cand.salaryMode ?? 'gross',
      offeredSalaryAmount: cand.offeredSalaryAmount ?? cand.expectedMonthlyGross,
      basicPctOfCtc: Math.max(51, cand.basicPctOfCtc ?? 51),
      dropReason: cand.dropReason ?? '',
      notes: cand.notes ?? '',
    });
    setCandModalOpen(true);
  };
  const modalSelectedClient = clients.find((c) => c.id === candForm.clientId) ?? allowedClients[0] ?? null;
  const modalSalaryPreview = useMemo(() => {
    return solveUnifiedSalaryBuilder({
      mode: candForm.salaryMode,
      inputAmount: Math.max(0, candForm.offeredSalaryAmount || 0),
      client: modalSelectedClient,
      state: candForm.state,
      skillLevel: candForm.skillLevel,
      engagementType: candForm.engagementType,
      gender: candForm.gender,
      basicPercent: candForm.basicPctOfCtc,
      pfOnActuals: false,
      epsEligible: true,
      lwfApplicable: true,
      includeMonthlyBonus: false,
      includeMonthlyGratuity: false,
      gratuityProvisionMode: 'actuals_on_exit',
      isPwd: false,
      cycle: activeCycle,
      minWagesTable: minWagesConfig.table,
    });
  }, [
    candForm.salaryMode,
    candForm.offeredSalaryAmount,
    candForm.state,
    candForm.skillLevel,
    candForm.engagementType,
    candForm.gender,
    candForm.basicPctOfCtc,
    modalSelectedClient,
    activeCycle,
    minWagesConfig.table,
  ]);
  const dnrMatch = useMemo(
    () => checkDnrMatch(candForm.mobileNumber, candForm.panNumber),
    [candForm.mobileNumber, candForm.panNumber, checkDnrMatch]
  );
  const duplicateMobileMatch = useMemo(() => {
    const clean = normalizeMobile(candForm.mobileNumber);
    if (clean.length < 10) return null;
    const dupCand = candidates.find(
      (c) => c.id !== editingCandId && normalizeMobile(c.mobileNumber) === clean
    );
    if (dupCand) {
      return `Matches ATS ${dupCand.fullName} (${dupCand.applicationRef} • ${dupCand.stage})`;
    }
    const dupAsc = associates.find(
      (a) => a.mobileNumber && normalizeMobile(a.mobileNumber) === clean
    );
    if (dupAsc) {
      return `Matches Associate ${dupAsc.fullName} (${dupAsc.empCode || dupAsc.applicationRef} • ${dupAsc.status})`;
    }
    return null;
  }, [candForm.mobileNumber, candidates, associates, editingCandId]);
  const baseFiltered = useMemo(() => {
    return roleScopedCandidates
      .filter((c) => {
        if (!isOwnScope && recruiterFilter !== 'ALL' && c.recruiterName !== recruiterFilter) return false;
        if (trackFilter === 'internal' && c.clientId !== 'INTERNAL') return false;
        if (trackFilter === 'client' && c.clientId === 'INTERNAL') return false;
        if (clientFilter !== 'ALL' && c.clientId !== clientFilter) return false;
        if (!debouncedSearch.trim()) return true;
        const q = debouncedSearch.toLowerCase();
        const qDigits = normalizeMobile(debouncedSearch);
        return (
          `${c.fullName} ${c.applicationRef} ${c.mobileNumber} ${c.email ?? ''} ${c.role} ${c.clientName} ${c.location ?? ''} ${c.poNumber ?? ''} ${c.recruiterName} ${c.initiatedBy}`
            .toLowerCase()
            .includes(q) ||
          (qDigits.length >= 4 && normalizeMobile(c.mobileNumber).includes(qDigits))
        );
      })
      .sort((a, b) => compareApplicationRefAsc(a.applicationRef, b.applicationRef));
  }, [roleScopedCandidates, isOwnScope, recruiterFilter, clientFilter, trackFilter, debouncedSearch]);
  const visibleCandidates = useMemo(() => {
    if (viewMode === 'board' || stageTab === 'ALL') return baseFiltered;
    return baseFiltered.filter((c) => c.stage === stageTab);
  }, [baseFiltered, stageTab, viewMode]);
  const totalPages = Math.max(1, Math.ceil(visibleCandidates.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedCandidates = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return visibleCandidates.slice(start, start + pageSize);
  }, [visibleCandidates, safePage, pageSize]);
  const moveCandidateStage = (cand: AtsCandidate, nextStage: AtsStage): void => {
    if (nextStage === cand.stage) return;
    if (nextStage === 'Joined') {
      if (!effectivePermissions.canConfirmDay1) {
        toast(
          'Day-1 Confirmation Restricted',
          'Send the candidate to Pre-Joining or raise a 🚩 Flag for HR Ops / Lead to confirm Day-1 ID.',
          'warning'
        );
        return;
      }
      setDay1Modal({
        cand,
        actualDoj: cand.expectedDoj || todayIso,
      });
      return;
    }
    if (nextStage === 'Dropped') {
      setDropModal({
        cand,
        reason: cand.dropReason || DROP_REASONS[0],
      });
      return;
    }
    setCandidates((p) => p.map((x) => (x.id === cand.id ? { ...x, stage: nextStage } : x)));
    toast('Status Updated', `${cand.fullName} (${cand.applicationRef}) → ${nextStage}.`);
  };
  const confirmDropCandidate = (): void => {
    if (!dropModal) return;
    const { cand, reason } = dropModal;
    const linked = associates.find(
      (a) =>
        a.status === 'Pre-Joining' &&
        ((cand.linkedAssociateId && a.id === cand.linkedAssociateId) ||
          a.applicationRef === cand.applicationRef)
    );
    if (linked) {
      markPreJoinerNoShow(linked.id, reason);
    } else {
      setCandidates((p) =>
        p.map((x) => (x.id === cand.id ? { ...x, stage: 'Dropped', dropReason: reason } : x))
      );
      toast('Candidate Marked Dropped', `${cand.fullName} — ${reason}.`, 'warning');
    }
    setDropModal(null);
  };
  const sendCandidateToPreJoiningRouted = (candId: string, silent = false): boolean => {
    const cand = candidates.find((c) => c.id === candId);
    if (!cand) return false;
    if (cand.clientId !== 'INTERNAL') {
      return Boolean(sendCandidateToPreJoining(candId, silent));
    }
    const already = coreStaff.find(
      (m) => (cand.linkedAssociateId && m.id === cand.linkedAssociateId) || m.applicationRef === cand.applicationRef
    );
    if (already) {
      if (!silent) toast('Already in Core Team', `${cand.fullName} is already in Core Team (${already.empCode || already.status}).`, 'warning');
      return false;
    }
    const gross = Math.max(0, Math.round(cand.expectedMonthlyGross || cand.offeredSalaryAmount || 35_000));
    const basic = Math.round((gross * 0.51) / 100) * 100;
    const hra = Math.round((basic * 0.4) / 100) * 100;
    const special = Math.max(0, gross - basic - hra);
    const newId = mintId('core');
    const newMember = {
      id: newId,
      empCode: '',
      applicationRef: cand.applicationRef,
      mobileNumber: cand.mobileNumber,
      email: cand.email || '',
      panNumber: cand.panNumber || '',
      fullName: cand.fullName,
      gender: cand.gender || 'Male',
      role: cand.role,
      department: cand.location || 'HR Ops',
      category: 'General Staffing' as const,
      skillLevel: cand.skillLevel || 'Highly Skilled',
      engagementType: 'Sourcing' as const,
      employmentClass: 'Internal Staff' as const,
      epsEligible: true,
      clientId: 'INTERNAL',
      clientName: 'Apxio Internal',
      location: `${cand.state} HQ`,
      poNumber: '',
      state: cand.state,
      status: 'Pre-Joining' as const,
      joiningDate: cand.expectedDoj || todayIso,
      contractEndDate: '2029-12-31',
      monthlyGross: gross,
      monthlyBillRate: 0,
      salaryStructure: { basic, hra, specialAllowance: special, customComponents: [] },
      familyMembers: [],
      aadhaarMasked: '',
      uanNumber: '',
      esicNumber: null,
      esicLockedUntil: null,
      bankAccountLast4: '',
      bankAccountNumber: '',
      ifscCode: '',
      pfOnActuals: false,
      lwfApplicable: true,
      lwwApplicable: false,
      insuranceMonthlyCost: 950,
      insuranceTags: ['GMC', 'GPA'],
      docs: { aadhaar: false, panCard: false, cancelledCheque: false, educationCert: false, bgvCleared: false },
      joiningKitCollected: { form2: false, form11: false, formF: false, esicForm1: false, ndaBgv: false },
      salaryHold: false,
      salaryHoldReason: '',
      arrearsAmount: 0,
      arrearsReason: '',
      payableDays: 0,
      totalDays: 31,
      overtimeHours: 0,
      timesheetStatus: 'Approved' as const,
      clientManager: activeUser.fullName,
    };
    updateCoreStaffBundle((prev) => ({ ...prev, staff: [newMember, ...prev.staff] }));
    setCandidates((prev) =>
      prev.map((c) => (c.id === cand.id ? { ...c, stage: 'Offer Released', linkedAssociateId: newId } : c))
    );
    logAudit(activeUser.fullName, `Moved Internal ATS candidate ${cand.fullName} (${cand.applicationRef}) to Core Team Pre-Joining`);
    if (!silent) toast('Sent to Core Team Pre-Joining', `${cand.fullName} added to Core Team Pre-Joining queue.`);
    return true;
  };
  const confirmCandidateDay1Routed = (candId: string, actualDoj: string): void => {
    const cand = candidates.find((c) => c.id === candId);
    if (!cand) return;
    if (cand.clientId !== 'INTERNAL') {
      confirmCandidateDay1(candId, actualDoj);
      return;
    }
    const nextCoreCode = mintCoreTeamId(coreStaff.map((m) => m.empCode));
    const existing = coreStaff.find(
      (m) => (cand.linkedAssociateId && m.id === cand.linkedAssociateId) || m.applicationRef === cand.applicationRef
    );
    if (existing) {
      updateCoreStaffBundle((prev) => ({
        ...prev,
        staff: prev.staff.map((m) =>
          m.id === existing.id
            ? { ...m, empCode: m.empCode || nextCoreCode, status: 'Active', joiningDate: actualDoj, payableDays: 31 }
            : m
        ),
      }));
    } else {
      const gross = Math.max(0, Math.round(cand.expectedMonthlyGross || cand.offeredSalaryAmount || 35_000));
      const basic = Math.round((gross * 0.51) / 100) * 100;
      const hra = Math.round((basic * 0.4) / 100) * 100;
      const special = Math.max(0, gross - basic - hra);
      const newId = mintId('core');
      updateCoreStaffBundle((prev) => ({
        ...prev,
        staff: [
          {
            id: newId,
            empCode: nextCoreCode,
            applicationRef: cand.applicationRef,
            mobileNumber: cand.mobileNumber,
            email: cand.email || '',
            panNumber: cand.panNumber || '',
            fullName: cand.fullName,
            gender: cand.gender || 'Male',
            role: cand.role,
            department: cand.location || 'HR Ops',
            category: 'General Staffing',
            skillLevel: cand.skillLevel || 'Highly Skilled',
            engagementType: 'Sourcing',
            employmentClass: 'Internal Staff',
            epsEligible: true,
            clientId: 'INTERNAL',
            clientName: 'Apxio Internal',
            location: `${cand.state} HQ`,
            poNumber: '',
            state: cand.state,
            status: 'Active',
            joiningDate: actualDoj,
            contractEndDate: '2029-12-31',
            monthlyGross: gross,
            monthlyBillRate: 0,
            salaryStructure: { basic, hra, specialAllowance: special, customComponents: [] },
            familyMembers: [],
            aadhaarMasked: '',
            uanNumber: '',
            esicNumber: null,
            esicLockedUntil: null,
            bankAccountLast4: '',
            bankAccountNumber: '',
            ifscCode: '',
            pfOnActuals: false,
            lwfApplicable: true,
            lwwApplicable: false,
            insuranceMonthlyCost: 950,
            insuranceTags: ['GMC', 'GPA'],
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
            clientManager: activeUser.fullName,
          },
          ...prev.staff,
        ],
      }));
    }
    setCandidates((prev) => prev.map((c) => (c.id === cand.id ? { ...c, stage: 'Joined', expectedDoj: actualDoj } : c)));
    logAudit(activeUser.fullName, `Confirmed Internal Day-1 for ${cand.fullName} → Core Team ID ${existing?.empCode || nextCoreCode}`);
    toast('Core Team Day-1 Confirmed', `${cand.fullName} activated in Core Team (${existing?.empCode || nextCoreCode}).`);
  };
  const saveCandidateModal = (): void => {
    const chosenRec = isOwnScope ? activeUser.fullName : candForm.recruiterName || recruiters[0];
    if (!candForm.fullName.trim() || candForm.mobileNumber.length < 10 || !chosenRec) {
      toast(
        'Missing Mandatory Fields',
        'Full Name, 10-digit Mobile Number & Assigned Recruiter are required.',
        'warning'
      );
      return;
    }
    const isInternalTrack = candForm.hiringTrack === 'internal';
    const cli = isInternalTrack ? null : (clients.find((c) => c.id === candForm.clientId) ?? allowedClients[0]);
    if (!isInternalTrack && !cli) {
      toast('No Client Selected', 'Onboard a Client in Client 360° first, or switch Hiring Track to Internal Hiring (Core Team).', 'warning');
      return;
    }
    const payload: Omit<AtsCandidate, 'id' | 'applicationRef' | 'stage'> = {
      fullName: candForm.fullName.trim(),
      mobileNumber: normalizeMobile(candForm.mobileNumber),
      panNumber: candForm.panNumber.trim().toUpperCase() || undefined,
      email: candForm.email.trim(),
      gender: candForm.gender,
      requisitionId: isInternalTrack ? undefined : (candForm.requisitionId || undefined),
      requisitionCode: isInternalTrack ? undefined : (candForm.requisitionCode || undefined),
      role: candForm.role.trim() || (isInternalTrack ? 'Core Team Executive' : 'Staffing Associate'),
      skillLevel: candForm.skillLevel,
      engagementType: isInternalTrack ? 'Sourcing' : candForm.engagementType,
      clientId: isInternalTrack ? 'INTERNAL' : cli!.id,
      clientName: isInternalTrack ? 'Apxio Internal (Core Team)' : cli!.name,
      location: isInternalTrack ? (candForm.location || 'HR Ops') : (candForm.location || cli!.workLocations[0]?.label || ''),
      poNumber: isInternalTrack ? '' : (candForm.poNumber || cli!.workLocations[0]?.pos[0]?.poNumber || ''),
      state: candForm.state,
      recruiterName: chosenRec,
      initiatedBy: candForm.initiatedBy.trim() || activeUser.fullName,
      expectedDoj: candForm.expectedDoj,
      offerValidUntil: candForm.offerValidUntil,
      experienceYears: Math.max(0, Number(candForm.experienceYears) || 0),
      noticePeriodDays: Math.max(0, Number(candForm.noticePeriodDays) || 0),
      salaryMode: candForm.salaryMode,
      offeredSalaryAmount: Math.max(0, Number(candForm.offeredSalaryAmount) || 0),
      basicPctOfCtc: Math.min(100, Math.max(51, Number(candForm.basicPctOfCtc) || 51)),
      expectedMonthlyGross: modalSalaryPreview.monthlyGross,
      computedMonthlyCtc: modalSalaryPreview.effectiveEmployerCtc,
      computedMonthlyNet: modalSalaryPreview.payroll.netTakeHome,
      dropReason: candForm.dropReason.trim() || undefined,
      notes: candForm.notes.trim() || undefined,
    };
    // Phase 2 Guard: Duplicate Candidate & 90-Day Recruiter Ownership Cooldown
    const dupCheck = checkCandidateDuplicateAndCooldown({
      mobileNumber: payload.mobileNumber,
      panNumber: payload.panNumber,
      clientId: payload.clientId,
      recruiterName: payload.recruiterName,
      candidates,
      associates,
      editingCandidateId: editingCandId,
      todayIso,
    });
    if (dupCheck.isDuplicate && activeUser.role !== 'Super Admin') {
      toast('Duplicate / Ownership Lock', dupCheck.message, 'warning');
      return;
    }
    if (editingCandId) {
      updateCandidate(editingCandId, payload);
      setCandModalOpen(false);
      setEditingCandId(null);
      return;
    }
    const appRef = mintApplicationRef();
    setCandidates((p) => [
      ...p,
      {
        id: `cand-${Date.now()}`,
        applicationRef: appRef,
        createdAt: todayIso,
        stage: 'Screening',
        ...payload,
      },
    ]);
    setCandModalOpen(false);
    toast(
      `Created ${appRef} in Screening`,
      `${payload.fullName} • ${payload.salaryMode?.toUpperCase()} ${inr(
        payload.offeredSalaryAmount ?? 0
      )}.`
    );
  };
  const exportAtsCsv = (subset?: AtsCandidate[]): void => {
    const targetList = subset ?? visibleCandidates;
    if (targetList.length === 0) {
      toast('No Candidates to Export', 'Add candidates to ATS first.', 'warning');
      return;
    }
    const esc = (v: string | number | undefined): string =>
      `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = [
      'ApplicationRef',
      'FullName',
      'MobileNumber',
      'Role',
      'ClientName',
      'Location',
      'PONumber',
      'State',
      'AssignedRecruiter',
      'Stage',
      'ExpectedDOJ',
      'SalaryMode',
      'OfferedAmountINR',
      'SolvedGrossINR',
      'SolvedCTCINR',
      'SolvedNTHINR',
      'AllottedAssociateID',
    ].join(',');
    const rows = targetList.map((c) => {
      const linked = associates.find(
        (a) =>
          (c.linkedAssociateId && a.id === c.linkedAssociateId) ||
          a.applicationRef === c.applicationRef
      );
      return [
        esc(c.applicationRef),
        esc(c.fullName),
        esc(c.mobileNumber),
        esc(c.role),
        esc(c.clientName),
        esc(c.location),
        esc(c.poNumber),
        esc(c.state),
        esc(c.recruiterName),
        esc(c.stage),
        esc(c.expectedDoj),
        esc((c.salaryMode ?? 'gross').toUpperCase()),
        c.offeredSalaryAmount ?? c.expectedMonthlyGross,
        c.expectedMonthlyGross,
        c.computedMonthlyCtc ?? '',
        c.computedMonthlyNet ?? '',
        esc(linked?.empCode || ''),
      ].join(',');
    });
    downloadFile(`Apxio_ATS_${todayIso}.csv`, [header, ...rows].join('\n'), 'text/csv');
    toast('ATS Data Downloaded', `Exported ${targetList.length} candidate record(s).`);
  };
  const handleBulkDeleteCandidates = (): void => {
    if (selectedIds.length === 0) return;
    const toRemove = candidates.filter((c) => selectedIds.includes(c.id));
    if (toRemove.length === 0) return;
    const delSet = new Set(toRemove.map((c) => c.id));
    setCandidates((prev) => prev.filter((c) => !delSet.has(c.id)));
    logAudit(
      activeUser.fullName,
      `Bulk deleted ${toRemove.length} ATS candidate(s): ${toRemove.map((c) => c.applicationRef || c.fullName).slice(0, 5).join(', ')}`
    );
    toast('Candidates Deleted', `Removed ${toRemove.length} candidate record(s).`, 'warning');
    setSelectedIds([]);
  };
  const applyBulkStage = (): void => {
    if (selectedIds.length === 0) return;
    if (bulkStage === 'Joined') {
      toast('Confirm Day-1 Individually', 'Confirm Day-1 joiners individually to verify DOJ.', 'warning');
      return;
    }
    setCandidates((prev) =>
      prev.map((c) =>
        selectedIds.includes(c.id) && c.stage !== 'Joined' ? { ...c, stage: bulkStage } : c
      )
    );
    toast('Bulk Stage Updated', `Moved ${selectedIds.length} candidate(s) to ${bulkStage}.`);
    setSelectedIds([]);
  };
  const applyBulkRecruiter = (): void => {
    if (selectedIds.length === 0 || !bulkRecruiter) return;
    setCandidates((prev) =>
      prev.map((c) => (selectedIds.includes(c.id) ? { ...c, recruiterName: bulkRecruiter } : c))
    );
    toast('Bulk Recruiter Reassigned', `Assigned ${selectedIds.length} candidate(s) to ${bulkRecruiter}.`);
    setSelectedIds([]);
  };
  const applyBulkPreJoining = (): void => {
    let queued = 0;
    selectedIds.forEach((id) => {
      if (sendCandidateToPreJoiningRouted(id, true)) queued += 1;
    });
    toast(
      'Sent to Associate 360° → Pre-Joining',
      queued > 0
        ? `Transferred ${queued} candidate(s) to Pre-Joining Queue.`
        : 'No candidates could be transferred.',
      queued > 0 ? 'success' : 'warning'
    );
    setSelectedIds([]);
  };
  const openContextualFlag = (cand: AtsCandidate): void => {
    setFlagModal({
      cand,
      category: INTERNAL_FLAG_CATEGORIES[0],
      priority: 'High',
      assignedToRole: 'HR Ops',
      title: `${cand.fullName} (${cand.applicationRef}) — Action Needed`,
      description: '',
    });
  };
  const salaryModeTag = (mode?: AtsSalaryMode): string =>
    mode === 'ctc' ? 'CTC' : mode === 'net' ? 'NTH' : 'Gross';
  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;
  const allPagedSelected =
    pagedCandidates.length > 0 && pagedCandidates.every((c) => selectedIds.includes(c.id));
  return (
    <>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">
            {isOwnScope ? `My Recruiting Pipeline (${activeUser.fullName})` : 'ATS Tracker'}
          </h1>
          <PageInfoPopover
            dark={dark}
            summary={
              isOwnScope
                ? 'Your assigned hiring pipeline'
                : `Candidate pipeline • Next Day-1 ID: ${idSequences.lastAssociateSeq + 1}`
            }
            items={[
              'Live CTC / NTH / Gross salary structuring per candidate',
              'Smart flexible CSV / Excel bulk upload with DNR watchlist check',
              '1-click Pre-Joining handoff & Day-1 Associate ID minting',
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className={`inline-flex items-center rounded-xl border p-1 ${bdr}`}>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                viewMode === 'table' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              <Table2 className="w-3.5 h-3.5" /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                viewMode === 'board' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Board
            </button>
          </div>
          {!isOwnScope && (
            <button
              type="button"
              onClick={() => setRecMgrOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr}`}
            >
              <UserCog className="w-4 h-4 text-amber-400" /> Recruiters ({recruiters.length})
            </button>
          )}
          <ActionMenu
            label={selectedIds.length > 0 ? `Batch Studio (${selectedIds.length})` : 'Batch Studio'}
            icon={<Layers className="w-3.5 h-3.5 text-cyan-400" />}
            dark={dark}
            items={[
              ...(effectivePermissions.canBulkUploadAts
                ? [
                    {
                      label: 'Import New Candidates (CSV)',
                      subtitle: 'Bulk upload applicants into ATS pipeline',
                      icon: <Upload className="w-3.5 h-3.5 text-cyan-400" />,
                      onClick: () => setBulkUploadOpen(true),
                    },
                  ]
                : []),
              {
                label: `Export Candidates (${visibleCandidates.length})`,
                subtitle: 'Download current filtered pipeline (.csv)',
                icon: <Download className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => exportAtsCsv(),
              },
              {
                label: selectedIds.length > 0 ? `Delete Selected (${selectedIds.length})` : 'Delete Selected (Select rows first)',
                subtitle: 'Remove selected candidate records from ATS',
                icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                disabled: selectedIds.length === 0,
                onClick: handleBulkDeleteCandidates,
              },
            ]}
          />
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Initiate Sourcing
          </button>
        </div>
      </div>
      {/* RECRUITER / PIPELINE KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard
          label={isOwnScope ? 'My Active Pipeline' : 'Active Hiring Pipeline'}
          value={`${kpiStats.activePipe}`}
          sub={`${kpiStats.offered} Offer Released • ${roleScopedCandidates.length} Total`}
          accent="text-indigo-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Confirmed Joiners & Conversion"
          value={`${kpiStats.joined} (${kpiStats.convPct}%)`}
          sub="Offer-to-Day-1 Join Rate"
          accent="text-emerald-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Upcoming Day-1s (7d)"
          value={`${kpiStats.upcoming7d}`}
          sub={
            kpiStats.expiringOffers > 0
              ? `⚠ ${kpiStats.expiringOffers} offer(s) expiring ≤48h`
              : 'All active offers valid'
          }
          accent={kpiStats.expiringOffers > 0 ? 'text-amber-400' : 'text-cyan-400'}
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label={isOwnScope ? 'My Open Flags (🚩)' : 'Open ATS Flags & Drops'}
          value={`${kpiStats.myOpenFlags} Flag${kpiStats.myOpenFlags === 1 ? '' : 's'}`}
          sub={`${kpiStats.dropped} Dropped candidate(s)`}
          accent={kpiStats.myOpenFlags > 0 ? 'text-rose-400' : 'text-emerald-400'}
          cardCls={card}
          mutedCls={muted}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`text-[11px] font-semibold ${muted}`}>
          Track Time-to-Fill, Offer-to-Join %, Early Attrition &amp; guarantee-gated Recruiter / Sub-Vendor commissions live.
        </span>
        <button
          type="button"
          onClick={() => setScorecardOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-300 cursor-pointer"
        >
          SLA Scorecard &amp; Incentives
        </button>
      </div>
      <RequisitionsPanel dark={dark} />
      {/* Stage Filter Pills */}
      {viewMode === 'table' && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setStageTab('ALL');
              setPage(1);
              setSelectedIds([]);
            }}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
              stageTab === 'ALL' ? 'bg-indigo-600 text-white shadow' : `${card} border ${muted}`
            }`}
          >
            All Stages ({baseFiltered.length})
          </button>
          {ATS_STAGES.map((st) => {
            const cnt = baseFiltered.filter((c) => c.stage === st).length;
            return (
              <button
                type="button"
                key={st}
                onClick={() => {
                  setStageTab(st);
                  setPage(1);
                  setSelectedIds([]);
                }}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                  stageTab === st
                    ? st === 'Dropped'
                      ? 'bg-rose-600 text-white shadow'
                      : st === 'Joined'
                      ? 'bg-emerald-600 text-white shadow'
                      : 'bg-indigo-600 text-white shadow'
                    : `${card} border ${muted}`
                }`}
              >
                {st} ({cnt})
              </button>
            );
          })}
        </div>
      )}
      {/* Search + Filters */}
      <div className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3.5 ${card}`}>
        <div className="relative flex-1 min-w-[220px]">
          <Search className={`w-4 h-4 absolute left-3 top-2.5 ${muted}`} />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search Mobile No, APP-2612-1, Name, Client, PO or Role..."
            className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs outline-none ${inp}`}
          />
        </div>
        {!isOwnScope && (
          <select
            value={recruiterFilter}
            onChange={(e) => {
              setRecruiterFilter(e.target.value);
              setPage(1);
            }}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold outline-none ${inp}`}
          >
            <option value="ALL">All Recruiters ({roleScopedCandidates.length})</option>
            {recruiters.map((r) => (
              <option key={r} value={r}>
                Recruiter: {r} ({roleScopedCandidates.filter((c) => c.recruiterName === r).length})
              </option>
            ))}
          </select>
        )}
        <select
          value={trackFilter}
          onChange={(e) => {
            setTrackFilter(e.target.value as 'ALL' | 'client' | 'internal');
            setPage(1);
          }}
          className={`rounded-xl border px-3 py-2 text-xs font-semibold outline-none ${inp}`}
        >
          <option value="ALL">All Hiring Tracks</option>
          <option value="client">Client Staffing</option>
          <option value="internal">Internal Hiring (Core Team)</option>
        </select>
        <select
          value={clientFilter}
          onChange={(e) => {
            setClientFilter(e.target.value);
            setPage(1);
          }}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
        >
          <option value="ALL">All Clients</option>
          {allowedClients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {/* Bulk Action Bar */}
      {viewMode === 'table' && selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/40 bg-indigo-600/10 px-4 py-3 text-xs">
          <div className="font-extrabold text-blue-400">
            {selectedIds.length} candidate{selectedIds.length === 1 ? '' : 's'} selected
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkStage}
              onChange={(e) => setBulkStage(e.target.value as AtsStage)}
              className={`rounded-lg border px-2 py-1 text-xs ${inp}`}
            >
              {ATS_STAGES.filter((s) => s !== 'Joined').map((s) => (
                <option key={s} value={s}>
                  Move to: {s}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={applyBulkStage}
              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-bold text-white cursor-pointer"
            >
              Bulk Stage
            </button>
            {!isOwnScope && (
              <>
                <select
                  value={bulkRecruiter || recruiters[0]}
                  onChange={(e) => setBulkRecruiter(e.target.value)}
                  className={`rounded-lg border px-2 py-1 text-xs ${inp}`}
                >
                  {recruiters.map((r) => (
                    <option key={r} value={r}>
                      Reassign: {r}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={applyBulkRecruiter}
                  className="rounded-lg bg-amber-600 hover:bg-amber-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                >
                  Reassign
                </button>
              </>
            )}
            <button
              type="button"
              onClick={applyBulkPreJoining}
              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-bold text-white cursor-pointer"
            >
              Send to Pre-Joining
            </button>
            <button
              type="button"
              onClick={() =>
                exportAtsCsv(visibleCandidates.filter((c) => selectedIds.includes(c.id)))
              }
              className={`rounded-lg border px-2.5 py-1.5 font-bold cursor-pointer ${bdr}`}
            >
              Export Selected
            </button>
            <button
              type="button"
              onClick={handleBulkDeleteCandidates}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 font-bold text-white cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete ({selectedIds.length})
            </button>
          </div>
        </div>
      )}
      {/* VIEW 1: HIGH-VOLUME PAGINATED OPERATIONS TABLE */}
      {viewMode === 'table' ? (
        <div className={`rounded-2xl border overflow-hidden ${card}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className={`border-b ${bdr} ${muted}`}>
                <tr>
                  <th className="pl-4 py-3.5 w-8">
                    <input
                      type="checkbox"
                      checked={allPagedSelected}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? pagedCandidates.map((c) => c.id) : [])
                      }
                    />
                  </th>
                  <th className="px-3 py-3.5">Ref / Status ID</th>
                  <th className="px-3 py-3.5">Candidate &amp; Mobile</th>
                  <th className="px-3 py-3.5">Client, Site &amp; Role</th>
                  <th className="px-3 py-3.5">Recruiter &amp; DOJ</th>
                  <th className="px-3 py-3.5">Offer Package</th>
                  <th className="px-3 py-3.5">Stage Toggle</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {pagedCandidates.length === 0 ? (
                  <tr>
                    <td colSpan={8} className={`px-4 py-10 text-center ${muted}`}>
                      {roleScopedCandidates.length === 0
                        ? 'No candidates assigned yet. Click "+ Initiate Sourcing" or "Bulk Upload CSV".'
                        : 'No candidates match your current stage or filters.'}
                    </td>
                  </tr>
                ) : (
                  pagedCandidates.map((cand) => {
                    const linkedAsc = associates.find(
                      (a) =>
                        (cand.linkedAssociateId && a.id === cand.linkedAssociateId) ||
                        a.applicationRef === cand.applicationRef
                    );
                    const inPreJoining = linkedAsc?.status === 'Pre-Joining';
                    const assignedEmpCode = linkedAsc?.empCode;
                    const offerExpired = Boolean(
                      cand.stage === 'Offer Released' &&
                        cand.offerValidUntil &&
                        cand.offerValidUntil < todayIso
                    );
                    const offeredVal = cand.offeredSalaryAmount ?? cand.expectedMonthlyGross;
                    return (
                      <tr key={cand.id} className="hover:bg-indigo-500/5">
                        <td className="pl-4 py-3.5">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(cand.id)}
                            onChange={(e) =>
                              setSelectedIds((p) =>
                                e.target.checked ? [...p, cand.id] : p.filter((x) => x !== cand.id)
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-3.5 font-mono">
                          <div className="font-bold text-indigo-300">{cand.applicationRef}</div>
                          {assignedEmpCode ? (
                            <span className="inline-block mt-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-400">
                              ID: {assignedEmpCode}
                            </span>
                          ) : inPreJoining ? (
                            <span className="inline-block mt-0.5 rounded bg-violet-500/15 px-1.5 py-0.5 font-sans text-[9px] font-bold text-violet-300">
                              In Pre-Joining ✓
                            </span>
                          ) : null}
                          {offerExpired && (
                            <span className="block mt-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 font-sans text-[9px] font-bold text-rose-400">
                              Offer Expired
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold">{cand.fullName}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                cand.engagementType === 'Transfer'
                                  ? 'bg-teal-500/15 text-teal-400'
                                  : 'bg-indigo-500/15 text-indigo-400'
                              }`}
                            >
                              {cand.engagementType ?? 'Sourcing'}
                            </span>
                          </div>
                          <div className="font-mono text-[10px] text-cyan-400 inline-flex items-center gap-1 mt-0.5">
                            <Phone className="w-2.5 h-2.5" /> +91 {cand.mobileNumber || '—'}
                          </div>
                          {cand.dropReason && cand.stage === 'Dropped' && (
                            <div className="text-[10px] text-rose-400 mt-0.5">
                              Drop: {cand.dropReason}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="font-semibold flex flex-wrap items-center gap-1.5">
                            <span>{cand.clientName}</span>
                            {cand.clientId === 'INTERNAL' && (
                              <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                                Core Team
                              </span>
                            )}
                          </div>
                          <div className={`text-[11px] ${muted}`}>
                            {cand.requisitionCode && (
                              <span className="mr-1 rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-indigo-300">
                                {cand.requisitionCode}
                              </span>
                            )}
                            {cand.role} • {cand.location ? `${cand.location} (${cand.state})` : cand.state}
                          </div>
                          {cand.poNumber && (
                            <div className={`font-mono text-[10px] ${muted}`}>PO: {cand.poNumber}</div>
                          )}
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="font-bold text-amber-300 inline-flex items-center gap-1">
                            <UserCheck className="w-3 h-3" /> {cand.recruiterName}
                          </div>
                          <div className="font-mono text-[10px] text-emerald-400 mt-0.5">
                            DOJ: {cand.expectedDoj || '—'}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 font-mono">
                          <div className="flex items-center gap-1.5">
                            <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-sans text-[9px] font-bold text-cyan-300">
                              {salaryModeTag(cand.salaryMode)}
                            </span>
                            <span className="font-bold">{inr(offeredVal)}</span>
                          </div>
                          <div className={`text-[10px] mt-0.5 ${muted}`}>
                            Gross {inr(cand.expectedMonthlyGross)}
                            {cand.computedMonthlyNet ? ` • NTH ${inr(cand.computedMonthlyNet)}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          <select
                            disabled={cand.stage === 'Joined'}
                            value={cand.stage}
                            onChange={(e) => moveCandidateStage(cand, e.target.value as AtsStage)}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-bold outline-none ${inp} ${
                              cand.stage === 'Joined' ? 'opacity-60 cursor-not-allowed' : ''
                            }`}
                          >
                            {ATS_STAGES.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {effectivePermissions.canRaiseFlags && (
                              <button
                                type="button"
                                onClick={() => openContextualFlag(cand)}
                                className="rounded-lg bg-amber-500/15 hover:bg-amber-500/25 p-1.5 text-amber-400 cursor-pointer"
                                title="Raise Internal Flag (🚩) to Ops / Lead / Finance"
                              >
                                <Flag className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(cand)}
                              className={`rounded-lg border p-1.5 cursor-pointer hover:bg-indigo-500/15 ${bdr}`}
                              title="Edit Candidate Details & Salary"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
                            </button>
                            {(cand.stage !== 'Joined' || activeUser.role === 'Super Admin') && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCandidates((prev) => prev.filter((x) => x.id !== cand.id));
                                  logAudit(activeUser.fullName, `Deleted ATS candidate ${cand.fullName} (${cand.applicationRef})`);
                                  toast('Candidate Deleted', `Removed ${cand.fullName} (${cand.applicationRef}).`, 'warning');
                                }}
                                className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 p-1.5 text-rose-400 cursor-pointer"
                                title="Delete Candidate"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {cand.stage !== 'Joined' && cand.stage !== 'Dropped' && !inPreJoining && !assignedEmpCode && (
                              <button
                                type="button"
                                onClick={() => sendCandidateToPreJoiningRouted(cand.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 px-2 py-1 text-[10px] font-bold text-violet-300 cursor-pointer"
                                title="Send to Associate 360° → Pre-Joining Queue"
                              >
                                <Send className="w-3 h-3" /> Pre-Join
                              </button>
                            )}
                            {effectivePermissions.canConfirmDay1 &&
                              cand.stage !== 'Joined' &&
                              cand.stage !== 'Dropped' && (
                                <button
                                  type="button"
                                  onClick={() => moveCandidateStage(cand, 'Joined')}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                                  title="Confirm Day-1 Joining & Allot Associate ID"
                                >
                                  <BadgeCheck className="w-3 h-3" /> Day-1 ID
                                </button>
                              )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t text-xs ${bdr}`}>
            <div className={muted}>
              Showing{' '}
              <strong className="font-mono">
                {visibleCandidates.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
                {Math.min(safePage * pageSize, visibleCandidates.length)}
              </strong>{' '}
              of <strong className="font-mono">{visibleCandidates.length}</strong> candidates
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
                className={`rounded-lg border p-1.5 ${safePage <= 1 ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'} ${bdr}`}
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
                className={`rounded-lg border p-1.5 ${safePage >= totalPages ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'} ${bdr}`}
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* VIEW 2: OPTIONAL 5-STAGE KANBAN BOARD */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
          {ATS_STAGES.map((st, stageIdx) => {
            const colCands = baseFiltered.filter((c) => c.stage === st);
            return (
              <div key={st} className={`rounded-2xl border p-3 space-y-2.5 ${card}`}>
                <div className="flex justify-between items-center text-xs font-extrabold pb-1 border-b border-inherit">
                  <span className={st === 'Dropped' ? 'text-rose-400' : ''}>{st}</span>
                  <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-indigo-400 font-mono text-[10px]">
                    {colCands.length}
                  </span>
                </div>
                {colCands.length === 0 && (
                  <div className={`py-6 text-center text-[11px] ${muted}`}>No candidates</div>
                )}
                {colCands.map((cand) => {
                  const isDropped = cand.stage === 'Dropped';
                  const prevStage: AtsStage | null = isDropped
                    ? 'Screening'
                    : stageIdx > 0
                    ? ATS_STAGES[stageIdx - 1]
                    : null;
                  const nextStage: AtsStage | null =
                    !isDropped && stageIdx < ATS_STAGES.length - 2 ? ATS_STAGES[stageIdx + 1] : null;
                  const linkedAsc = associates.find(
                    (a) =>
                      (cand.linkedAssociateId && a.id === cand.linkedAssociateId) ||
                      a.applicationRef === cand.applicationRef
                  );
                  const inPreJoining = linkedAsc?.status === 'Pre-Joining';
                  const assignedEmpCode = linkedAsc?.empCode;
                  const offeredVal = cand.offeredSalaryAmount ?? cand.expectedMonthlyGross;
                  return (
                    <div key={cand.id} className={`rounded-xl border p-2.5 text-xs space-y-2 ${bdr}`}>
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-300">
                          {cand.applicationRef}
                        </span>
                        <div className="flex items-center gap-1">
                          {effectivePermissions.canRaiseFlags && (
                            <button
                              type="button"
                              onClick={() => openContextualFlag(cand)}
                              className="rounded p-1 hover:bg-amber-500/15 text-amber-400 cursor-pointer"
                              title="Raise Flag (🚩)"
                            >
                              <Flag className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(cand)}
                            className="rounded p-1 hover:bg-indigo-500/15 text-indigo-400 cursor-pointer"
                            title="Edit Candidate"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div>
                        <div className="font-bold">{cand.fullName}</div>
                        <div className={`text-[11px] ${muted}`}>
                          {cand.role} • {cand.clientName}
                        </div>
                        {cand.mobileNumber && (
                          <div className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] text-cyan-400">
                            <Phone className="w-2.5 h-2.5" /> +91 {cand.mobileNumber}
                          </div>
                        )}
                      </div>
                      <div className={`rounded-lg border px-2 py-1.5 text-[10px] space-y-0.5 ${bdr}`}>
                        <div className="flex justify-between">
                          <span className={muted}>{salaryModeTag(cand.salaryMode)}:</span>
                          <span className="font-mono font-bold text-cyan-300">{inr(offeredVal)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className={muted}>Recruiter:</span>
                          <span className="font-bold text-amber-300">{cand.recruiterName}</span>
                        </div>
                      </div>
                      <select
                        disabled={cand.stage === 'Joined'}
                        value={cand.stage}
                        onChange={(e) => moveCandidateStage(cand, e.target.value as AtsStage)}
                        className={`w-full rounded-lg border px-2 py-1 text-[11px] font-semibold outline-none ${inp}`}
                      >
                        {ATS_STAGES.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                      {cand.stage === 'Offer Released' ? (
                        <div className="space-y-1.5">
                          {(() => {
                            const warmth = evaluateOfferWarmth(cand, todayIso);
                            return (
                              <div
                                title={warmth.recommendedAction}
                                className={`rounded-lg border px-2 py-1 text-[10px] font-bold flex items-center justify-between gap-1 ${
                                  warmth.riskLevel === 'High'
                                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                                    : warmth.riskLevel === 'Medium'
                                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                }`}
                              >
                                <span>Warmth: {warmth.warmthScore}%</span>
                                <span>{warmth.riskLevel} Drop Risk</span>
                              </div>
                            );
                          })()}
                          <div className={`grid grid-cols-2 gap-1 rounded-lg border p-1.5 text-[9px] ${bdr}`}>
                            {(
                              [
                                ['offerAccepted', 'Offer Accepted'],
                                ['resignationProofUploaded', 'Resig. Proof'],
                                ['kycCompleted', 'KYC & Bank'],
                                ['t7Confirmed', 'T-7 Confirmed'],
                              ] as const
                            ).map(([k, lbl]) => (
                              <label key={k} className="inline-flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(cand.offerWarmth?.[k])}
                                  onChange={(e) => {
                                    const nextWarmth = { ...(cand.offerWarmth ?? {}), [k]: e.target.checked };
                                    updateCandidate(cand.id, { offerWarmth: nextWarmth });
                                  }}
                                />
                                <span className="truncate">{lbl}</span>
                              </label>
                            ))}
                          </div>
                          {!inPreJoining && !assignedEmpCode && (
                            <button
                              type="button"
                              onClick={() => sendCandidateToPreJoiningRouted(cand.id)}
                              className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 py-1 text-[10px] font-bold text-violet-300 cursor-pointer"
                            >
                              <Send className="w-3 h-3" /> Send to Pre-Joining
                            </button>
                          )}
                          {effectivePermissions.canConfirmDay1 && (
                            <button
                              type="button"
                              onClick={() => moveCandidateStage(cand, 'Joined')}
                              className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              <BadgeCheck className="w-3 h-3" /> Confirm Day-1 &amp; ID
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-1.5">
                          <button
                            type="button"
                            disabled={!prevStage || cand.stage === 'Joined'}
                            onClick={() => prevStage && moveCandidateStage(cand, prevStage)}
                            className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg border py-1 text-[10px] font-bold ${
                              prevStage && cand.stage !== 'Joined'
                                ? `${bdr} hover:bg-indigo-500/15 cursor-pointer`
                                : 'opacity-30 cursor-not-allowed border-slate-800'
                            }`}
                          >
                            <ArrowLeft className="w-3 h-3" /> {isDropped ? 'Re-open' : 'Prev'}
                          </button>
                          <button
                            type="button"
                            disabled={!nextStage}
                            onClick={() => nextStage && moveCandidateStage(cand, nextStage)}
                            className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg border py-1 text-[10px] font-bold ${
                              nextStage
                                ? `${bdr} hover:bg-indigo-500/15 cursor-pointer`
                                : 'opacity-30 cursor-not-allowed border-slate-800'
                            }`}
                          >
                            Next <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
      {/* SMART FLEXIBLE BULK CANDIDATE UPLOAD & UPSERT MODAL */}
      {bulkUploadOpen && (
        <SmartBulkUploadModal
          dark={dark}
          title="Smart Bulk Candidate Upload (Create-Only — Existing Data Protected)"
          subtitle="Required: FullName, Mobile, ClientId • Security guard: existing candidates (ApplicationRef, Mobile, or PAN) are blocked and never overwritten"
          filePrefix="Apxio_ATS_Candidates"
          allowUpsertModes={false}
          schema={ATS_BULK_SCHEMA}
          exportCurrentRows={visibleCandidates.map((c) => ({
            ApplicationRef: c.applicationRef,
            FullName: c.fullName,
            Mobile: c.mobileNumber,
            ClientId: c.clientId,
            PAN: c.panNumber ?? '',
            Email: c.email ?? '',
            Gender: c.gender,
            Role: c.role,
            SkillLevel: c.skillLevel,
            EngagementType: c.engagementType,
            Location: c.location,
            PONumber: c.poNumber,
            State: c.state,
            RecruiterName: c.recruiterName,
            ExpectedDoj: c.expectedDoj,
            OfferValidUntil: c.offerValidUntil,
            ExperienceYears: c.experienceYears,
            NoticePeriodDays: c.noticePeriodDays,
            SalaryMode: c.salaryMode,
            OfferedSalaryAmount: c.offeredSalaryAmount,
            BasicPctOfCtc: c.basicPctOfCtc,
            Stage: c.stage,
            DropReason: c.dropReason ?? '',
            Notes: c.notes ?? '',
          }))}
          onEvaluateRow={(row) => {
            const v = row.values;
            const appRef = v.ApplicationRef?.trim();
            const mobCheck = normalizeMobile(v.Mobile || '');
            const panCheck = (v.PAN || '').trim().toUpperCase();
            const existing = candidates.find(
              (c) =>
                (appRef && c.applicationRef.toLowerCase() === appRef.toLowerCase()) ||
                (mobCheck.length === 10 && normalizeMobile(c.mobileNumber || '') === mobCheck) ||
                (panCheck.length === 10 && (c.panNumber || '').toUpperCase() === panCheck)
            );
            if (existing) {
              return {
                rowNumber: row.rowNumber,
                action: 'skip',
                status: 'blocked',
                primaryLabel: existing.fullName,
                secondaryLabel: `${existing.applicationRef} • ${existing.clientName}`,
                changedFields: [],
                notes: ['Blocked: Existing candidate record cannot be overwritten via bulk upload'],
              };
            }
            const notes: string[] = [];
            let blocked = false;
            const mob = normalizeMobile(v.Mobile || '');
            if (!v.FullName) { blocked = true; notes.push('Missing FullName'); }
            if (mob.length < 10) { blocked = true; notes.push('Mobile < 10 digits'); }
            const isIntBulk = (v.ClientId || '').trim().toUpperCase() === 'INTERNAL';
            const cliMatch = isIntBulk ? { client: null, error: '' } : resolveCsvClientMatch(v.ClientId, allowedClients);
            if (!isIntBulk && !cliMatch.client) { blocked = true; notes.push(cliMatch.error || 'Client not found'); }
            const dnr = checkDnrMatch(mob, v.PAN);
            if (dnr) { blocked = true; notes.push(`DNR MATCH (${dnr.reason})`); }
            return {
              rowNumber: row.rowNumber,
              action: 'create',
              status: blocked ? 'blocked' : 'valid',
              primaryLabel: v.FullName || `Row ${row.rowNumber}`,
              secondaryLabel: `${cliMatch.client?.name || v.ClientId || '—'} • ${v.Role || 'Associate'}`,
              changedFields: Object.keys(v),
              notes,
            };
          }}
          onCommit={(rows) => {
            let created = 0;
            let skipped = 0;
            const nextCands = [...candidates];
            rows.forEach((row, idx) => {
              const v = row.values;
              const appRef = v.ApplicationRef?.trim();
              const mobCheck = normalizeMobile(v.Mobile || '');
              const panCheck = (v.PAN || '').trim().toUpperCase();
              const exists = nextCands.some(
                (c) =>
                  (appRef && c.applicationRef.toLowerCase() === appRef.toLowerCase()) ||
                  (mobCheck.length === 10 && normalizeMobile(c.mobileNumber || '') === mobCheck) ||
                  (panCheck.length === 10 && (c.panNumber || '').toUpperCase() === panCheck)
              );
              if (exists) {
                skipped += 1;
                return;
              }
              {
                const isIntBulk = (v.ClientId || '').trim().toUpperCase() === 'INTERNAL';
                const cliMatch = isIntBulk
                  ? { client: null, error: '' }
                  : resolveCsvClientMatch(v.ClientId, allowedClients);
                const mob = normalizeMobile(v.Mobile || '');
                if ((!isIntBulk && !cliMatch.client) || !v.FullName || mob.length < 10) return;
                const cli = cliMatch.client;
                const loc = cli?.workLocations[0];
                const safeState: IndianState = v.State && STATES.includes(v.State as IndianState)
                  ? (v.State as IndianState)
                  : loc?.state ?? cli?.state ?? 'Maharashtra';
                const salaryMode: AtsSalaryMode =
                  v.SalaryMode?.toLowerCase() === 'net' ? 'net'
                    : v.SalaryMode?.toLowerCase() === 'gross' ? 'gross' : 'ctc';
                const amt = Math.max(0, parseNumCell(v.OfferedSalaryAmount) ?? 25_000);
                const solved = solveSalaryCalculation({
                  mode: salaryMode,
                  inputAmount: amt,
                  client: cli,
                  state: safeState,
                  skillLevel: 'Skilled',
                  engagementType: v.EngagementType?.toLowerCase() === 'transfer' ? 'Transfer' : 'Sourcing',
                  gender: (v.Gender as AtsCandidate['gender']) || 'Male',
                  pfOnActuals: false,
                  epsEligible: true,
                  lwfApplicable: true,
                  includeConveyanceExclusion: false,
                  basicBasis: 'ctc',
                  basicPercent: 51,
                  enforceMinWageOnBasic: true,
                  enforceMandatoryHra: true,
                  includeBonus833: false,
                  includeGratuity481: false,
                  isPwd: false,
                  cycle: activeCycle,
                  minWagesTable: minWagesConfig.table,
                });
                nextCands.unshift({
                  id: `cand-b-${Date.now()}-${idx}`,
                  applicationRef: v.ApplicationRef || mintApplicationRef(),
                  createdAt: todayIso,
                  fullName: v.FullName,
                  mobileNumber: mob,
                  email: v.Email ?? '',
                  panNumber: v.PAN ? v.PAN.toUpperCase() : undefined,
                  gender: (v.Gender as AtsCandidate['gender']) || 'Male',
                  role: v.Role || 'Staffing Associate',
                  skillLevel: (v.SkillLevel as AtsCandidate['skillLevel']) || 'Skilled',
                  engagementType: v.EngagementType?.toLowerCase() === 'transfer' ? 'Transfer' : 'Sourcing',
                  clientId: isIntBulk ? 'INTERNAL' : cli!.id,
                  clientName: isIntBulk ? 'Apxio Internal (Core Team)' : cli!.name,
                  location: isIntBulk ? (v.Location || 'HR Ops') : (v.Location || loc?.label || ''),
                  poNumber: isIntBulk ? '' : (v.PONumber || loc?.pos[0]?.poNumber || ''),
                  state: safeState,
                  recruiterName: v.RecruiterName || (isOwnScope ? activeUser.fullName : recruiters[0] ?? activeUser.fullName),
                  initiatedBy: activeUser.fullName,
                  expectedDoj: parseDateCell(v.ExpectedDoj) || addDaysIso(todayIso, 7),
                  offerValidUntil: parseDateCell(v.OfferValidUntil) || addDaysIso(todayIso, 3),
                  experienceYears: Math.max(0, parseNumCell(v.ExperienceYears) ?? 2),
                  noticePeriodDays: Math.max(0, parseNumCell(v.NoticePeriodDays) ?? 0),
                  salaryMode,
                  offeredSalaryAmount: amt,
                  basicPctOfCtc: Math.min(100, Math.max(51, parseNumCell(v.BasicPctOfCtc) ?? 51)),
                  expectedMonthlyGross: solved.monthlyGross,
                  computedMonthlyCtc: solved.effectiveEmployerCtc,
                  computedMonthlyNet: solved.payroll.netTakeHome,
                  stage: (v.Stage as AtsCandidate['stage']) || 'Screening',
                  dropReason: v.DropReason,
                  notes: v.Notes,
                });
                created += 1;
              }
            });
            setCandidates(nextCands);
            setBulkUploadOpen(false);
            logAudit(activeUser.fullName, `Bulk uploaded ${created} new ATS candidate(s)${skipped > 0 ? ` (${skipped} existing blocked)` : ''}`);
            toast('Bulk Candidates Imported', `${created} created${skipped > 0 ? ` • ${skipped} existing skipped (overwrite blocked)` : ''}.`);
          }}
          onClose={() => setBulkUploadOpen(false)}
        />
      )}
      {/* CONTEXTUAL 1-CLICK RAISE FLAG MODAL (🚩) */}
      {flagModal && (
        <Modal
          title={`🚩 Raise Flag — ${flagModal.cand.fullName}`}
          subtitle={`Auto-Linked: ${flagModal.cand.applicationRef} • ${flagModal.cand.clientName} • Raised by ${activeUser.fullName}`}
          onClose={() => setFlagModal(null)}
          dark={dark}
          maxW="max-w-lg"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              raiseFlag({
                channel: 'Internal Flag',
                category: flagModal.category,
                priority: flagModal.priority,
                title: flagModal.title,
                description: flagModal.description,
                assignedToRole: flagModal.assignedToRole,
                linkedModule: 'ats',
                linkedEntityRef: flagModal.cand.applicationRef,
                linkedEntityName: flagModal.cand.fullName,
                clientName: flagModal.cand.clientName,
              });
              setFlagModal(null);
            }}
            className="space-y-3"
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className={fieldLabelCls}>Flag Category *</label>
                <select
                  value={flagModal.category}
                  onChange={(e) => setFlagModal({ ...flagModal, category: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  {INTERNAL_FLAG_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>Priority</label>
                <select
                  value={flagModal.priority}
                  onChange={(e) => setFlagModal({ ...flagModal, priority: e.target.value as FlagPriority })}
                  className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
                >
                  <option value="Normal">Normal</option>
                  <option value="High">High</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>Route To Role</label>
                <select
                  value={flagModal.assignedToRole}
                  onChange={(e) => setFlagModal({ ...flagModal, assignedToRole: e.target.value as UserRole })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                >
                  {USER_ROLES.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className={fieldLabelCls}>Subject *</label>
                <input
                  required
                  value={flagModal.title}
                  onChange={(e) => setFlagModal({ ...flagModal, title: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>
              <div className="col-span-2">
                <label className={fieldLabelCls}>Details / Action Needed</label>
                <textarea
                  rows={3}
                  placeholder="Describe the exception, client delay, or manual support needed..."
                  value={flagModal.description}
                  onChange={(e) => setFlagModal({ ...flagModal, description: e.target.value })}
                  className={`w-full rounded-xl border p-3 ${inp}`}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setFlagModal(null)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-amber-600 hover:bg-amber-500 px-5 py-2 font-bold text-white cursor-pointer"
              >
                Submit Flag
              </button>
            </div>
          </form>
        </Modal>
      )}
      {/* MANAGE RECRUITERS MODAL */}
      {recMgrOpen && (
        <Modal
          title="Manage Recruiters Directory"
          subtitle="Users with Recruiter / Lead role also auto-sync here from Users & Access"
          onClose={() => setRecMgrOpen(false)}
          dark={dark}
          maxW="max-w-md"
        >
          <div className="flex gap-2">
            <input
              placeholder="Enter new recruiter full name..."
              value={newRecruiterInput}
              onChange={(e) => setNewRecruiterInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (addRecruiter(newRecruiterInput)) setNewRecruiterInput('');
                }
              }}
              className={`flex-1 rounded-xl border px-3 py-2 ${inp}`}
            />
            <button
              type="button"
              onClick={() => {
                if (addRecruiter(newRecruiterInput)) setNewRecruiterInput('');
              }}
              className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 font-bold text-white cursor-pointer"
            >
              + Add
            </button>
          </div>
          <div className="space-y-2 pt-1">
            {recruiters.map((r) => {
              const count = candidates.filter((c) => c.recruiterName === r).length;
              return (
                <div key={r} className={`flex items-center justify-between rounded-xl border px-3 py-2 ${bdr}`}>
                  <div>
                    <div className="font-bold">{r}</div>
                    <div className={`text-[10px] ${muted}`}>
                      {count} active candidate{count === 1 ? '' : 's'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={recruiters.length <= 1}
                    onClick={() => removeRecruiter(r)}
                    className={`p-1.5 rounded-lg ${
                      recruiters.length <= 1
                        ? 'opacity-30 cursor-not-allowed'
                        : 'text-rose-400 hover:bg-rose-500/15 cursor-pointer'
                    }`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </Modal>
      )}
      {scorecardOpen && (
        <ScorecardAndIncentivesPanel dark={dark} onClose={() => setScorecardOpen(false)} />
      )}
      {/* UNIFIED ADD / EDIT CANDIDATE MODAL */}
      {candModalOpen && (() => {
        const selectedCli = clients.find((c) => c.id === candForm.clientId) ?? allowedClients[0];
        const workLocations = selectedCli?.workLocations ?? [];
        const selectedLoc =
          workLocations.find((l) => l.label === candForm.location) ?? workLocations[0];
        const availablePos = selectedLoc?.pos ?? [];
        const p = modalSalaryPreview.payroll;
        const canSeeMargins = effectivePermissions.viewCommercialMargins;
        return (
          <Modal
            title={
              editingCandId
                ? `Edit Candidate — ${candForm.fullName || 'ATS Record'}`
                : 'Initiate Candidate Sourcing (Enters Screening)'
            }
            subtitle={
              editingCandId
                ? 'All edits auto-sync to Associate 360° → Pre-Joining Queue if linked'
                : 'Mints next ascending APP-YYMM-N ref with live CTC / NTH / Gross statutory solver'
            }
            onClose={() => {
              setCandModalOpen(false);
              setEditingCandId(null);
              setShowInlineAddRec(false);
            }}
            dark={dark}
            maxW="max-w-3xl"
          >
            <div className="space-y-4">
              {(() => {
                const hold = isClientCreditHold(candForm.clientId);
                if (!hold.hold) return null;
                return (
                  <div className="rounded-xl border border-rose-500/60 bg-rose-500/15 p-3 text-xs text-rose-200 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-rose-300">CLIENT ON CREDIT HOLD:</strong> {hold.reason}. Confirm with Finance before releasing offers or deploying fresh headcount.
                    </div>
                  </div>
                );
              })()}
              {dnrMatch && (
                <div className="rounded-xl border border-rose-500/60 bg-rose-500/15 p-3 text-xs text-rose-200 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-rose-300">DO-NOT-REHIRE (DNR) ALERT:</strong> Mobile / PAN matches{' '}
                    <strong>{dnrMatch.fullName}</strong> ({dnrMatch.reason}).
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className={fieldLabelCls}>Candidate Full Name *</label>
                  <input
                    placeholder="e.g. Rahul Sharma"
                    value={candForm.fullName}
                    onChange={(e) => setCandForm({ ...candForm, fullName: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Gender (MH PT Rule)</label>
                  <select
                    value={candForm.gender}
                    onChange={(e) => setCandForm({ ...candForm, gender: e.target.value as Gender })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>Mobile Number (10-Digit) *</label>
                  <input
                    placeholder="e.g. 9820111223"
                    value={candForm.mobileNumber}
                    onChange={(e) =>
                      setCandForm({ ...candForm, mobileNumber: normalizeMobile(e.target.value) })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Email Address</label>
                  <input
                    type="email"
                    placeholder="e.g. rahul@gmail.com"
                    value={candForm.email}
                    onChange={(e) => setCandForm({ ...candForm, email: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>PAN Number (Optional — DNR Check)</label>
                  <input
                    maxLength={10}
                    placeholder="e.g. ABCDE1234F"
                    value={candForm.panNumber}
                    onChange={(e) =>
                      setCandForm({
                        ...candForm,
                        panNumber: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10),
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                  {candForm.panNumber.length > 0 && !validatePan(candForm.panNumber, 'individual').valid && (
                    <div className="mt-0.5 text-[10px] text-rose-400">Must be 10 chars (5L-4D-1L)</div>
                  )}
                </div>
                <div>
                  <label className={fieldLabelCls}>Engagement Model</label>
                  <select
                    value={candForm.engagementType}
                    onChange={(e) =>
                      setCandForm({ ...candForm, engagementType: e.target.value as EngagementType })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
                  >
                    <option value="Sourcing">Sourcing (ATS)</option>
                    <option value="Transfer">Transfer / Payrolling</option>
                  </select>
                </div>
              </div>
              {duplicateMobileMatch && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  Duplicate Mobile Alert: {duplicateMobileMatch}
                </div>
              )}
              <div className={`rounded-xl border p-3.5 space-y-3 ${bdr}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-400">
                    {candForm.hiringTrack === 'internal'
                      ? 'Internal Hiring — Apxio Core Team Department & HQ'
                      : 'Client Deployment, Work Location & PO Binding'}
                  </div>
                  <div className={`inline-flex rounded-lg border p-0.5 text-[10px] font-bold ${bdr}`}>
                    <button
                      type="button"
                      onClick={() => {
                        const cli0 = allowedClients[0];
                        const loc0 = cli0?.workLocations[0];
                        setCandForm({
                          ...candForm,
                          hiringTrack: 'client',
                          clientId: cli0?.id ?? '',
                          location: loc0?.label ?? '',
                          poNumber: loc0?.pos[0]?.poNumber ?? '',
                        });
                      }}
                      className={`rounded-lg px-2.5 py-1 cursor-pointer ${
                        candForm.hiringTrack === 'client' ? 'bg-indigo-600 text-white' : muted
                      }`}
                    >
                      Client Staffing
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCandForm({
                          ...candForm,
                          hiringTrack: 'internal',
                          clientId: 'INTERNAL',
                          location: 'HR Ops',
                          poNumber: '',
                        })
                      }
                      className={`rounded-lg px-2.5 py-1 cursor-pointer ${
                        candForm.hiringTrack === 'internal' ? 'bg-indigo-600 text-white' : muted
                      }`}
                    >
                      Internal Hiring (Core Team)
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={fieldLabelCls}>Client Account *</label>
                    <select
                      value={candForm.clientId}
                      onChange={(e) => {
                        const nextCli = clients.find((c) => c.id === e.target.value);
                        const nextLoc = nextCli?.workLocations[0];
                        setCandForm({
                          ...candForm,
                          clientId: e.target.value,
                          location: nextLoc?.label ?? '',
                          state: nextLoc?.state ?? candForm.state,
                          poNumber: nextLoc?.pos[0]?.poNumber ?? '',
                        });
                      }}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    >
                      {allowedClients.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Client Work Location</label>
                    <select
                      value={candForm.location}
                      onChange={(e) => {
                        const nextLoc = workLocations.find((l) => l.label === e.target.value);
                        setCandForm({
                          ...candForm,
                          location: e.target.value,
                          state: nextLoc?.state ?? candForm.state,
                          poNumber: nextLoc?.pos[0]?.poNumber ?? '',
                        });
                      }}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    >
                      {workLocations.length === 0 ? (
                        <option value="">Default Site</option>
                      ) : (
                        workLocations.map((l) => (
                          <option key={l.id} value={l.label}>
                            {l.label} ({l.state})
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Mapped PO / SOW</label>
                    <select
                      value={candForm.poNumber}
                      onChange={(e) => setCandForm({ ...candForm, poNumber: e.target.value })}
                      className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                    >
                      {availablePos.length === 0 ? (
                        <option value="">No PO Mapped</option>
                      ) : (
                        availablePos.map((po) => (
                          <option key={po.id} value={po.poNumber}>{po.poNumber}</option>
                        ))
                      )}
                    </select>
                    {(() => {
                      const activeCli = clients.find((c) => c.id === candForm.clientId);
                      if (!activeCli || !candForm.poNumber) return null;
                      const hr = evaluateRequisitionPoHeadroom(
                        activeCli,
                        candForm.poNumber,
                        (modalSalaryPreview.effectiveEmployerCtc || 0) * 12,
                        todayIso
                      );
                      if (!hr) return null;
                      return (
                        <div
                          className={`mt-1 text-[10px] font-semibold ${
                            hr.canReleaseOffer ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {hr.warning || `PO Headroom OK: ${inr(hr.remainingBudget)} left (${hr.utilizationPct}% utilized)`}
                        </div>
                      );
                    })()}
                  </div>
                  <div className="sm:col-span-2">
                    <label className={fieldLabelCls}>Linked Hiring Request / Requisition (Optional)</label>
                    <select
                      value={candForm.requisitionId}
                      onChange={(e) => {
                        const req = requisitions.find((r) => r.id === e.target.value);
                        if (req) {
                          setCandForm({
                            ...candForm,
                            requisitionId: req.id,
                            requisitionCode: req.reqCode,
                            role: req.roleTitle,
                            location: req.location || candForm.location,
                            recruiterName: req.assignedRecruiter || candForm.recruiterName,
                          });
                        } else {
                          setCandForm({ ...candForm, requisitionId: '', requisitionCode: '' });
                        }
                      }}
                      className={`w-full rounded-xl border px-3 py-2 text-xs ${inp}`}
                    >
                      <option value="">— Direct Sourcing (No Linked Request) —</option>
                      {requisitions
                        .filter((r) => r.clientId === candForm.clientId && r.status === 'Open')
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.reqCode} — {r.roleTitle} ({r.location}, {r.openings} seats)
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Target Role *</label>
                    <input
                      placeholder="e.g. Relationship Officer"
                      value={candForm.role}
                      onChange={(e) => setCandForm({ ...candForm, role: e.target.value })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Deployment State</label>
                    <select
                      value={candForm.state}
                      onChange={(e) => setCandForm({ ...candForm, state: e.target.value as IndianState })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    >
                      {STATES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Skill Level (Min Wage Check)</label>
                    <select
                      value={candForm.skillLevel}
                      onChange={(e) => setCandForm({ ...candForm, skillLevel: e.target.value as SkillLevel })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    >
                      {SKILL_LEVELS.map((sk) => {
                        const mw = (minWagesConfig.table[candForm.state] ?? DEFAULT_MIN_WAGES_TABLE[candForm.state])[sk];
                        return (
                          <option key={sk} value={sk}>
                            {sk} (MW {inr(mw)})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>
              </div>
              <div className={`rounded-xl border p-3.5 space-y-3 ${bdr}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400">
                    Offer Compensation (CTC / NTH / Gross — ≥51% Basic of CTC)
                  </span>
                  <div className={`inline-flex rounded-lg border p-0.5 ${bdr}`}>
                    {(
                      [
                        ['ctc', 'Monthly CTC'],
                        ['gross', 'Monthly Gross'],
                        ['net', 'Net Take-Home (NTH)'],
                      ] as const
                    ).map(([mode, lbl]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setCandForm({ ...candForm, salaryMode: mode })}
                        className={`rounded-lg px-2.5 py-1 text-[10px] font-bold cursor-pointer ${
                          candForm.salaryMode === mode ? 'bg-indigo-600 text-white' : muted
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={fieldLabelCls}>
                      {candForm.salaryMode === 'ctc'
                        ? 'Offered Monthly CTC (₹) *'
                        : candForm.salaryMode === 'net'
                        ? 'Desired Monthly NTH (₹) *'
                        : 'Offered Monthly Gross (₹) *'}
                    </label>
                    <NumberInput
                      min={0}
                      step={500}
                      value={candForm.offeredSalaryAmount}
                      onValueChange={(__num) =>
                        setCandForm({
                          ...candForm,
                          offeredSalaryAmount: Math.max(0, __num || 0),
                        })
                      }
                      className={`w-full rounded-xl border px-3 py-2 font-mono font-bold ${inp}`}
                    />
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Basic % of CTC (51%–100%)</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={51}
                        max={100}
                        value={candForm.basicPctOfCtc}
                        onChange={(e) =>
                          setCandForm({
                            ...candForm,
                            basicPctOfCtc: Math.max(51, Math.min(100, Number(e.target.value) || 51)),
                          })
                        }
                        className="flex-1 cursor-pointer"
                      />
                      <NumberInput
                        min={51}
                        max={100}
                        value={candForm.basicPctOfCtc}
                        onValueChange={(__num) =>
                          setCandForm({
                            ...candForm,
                            basicPctOfCtc: Math.max(51, Math.min(100, __num || 51)),
                          })
                        }
                        className={`w-16 rounded-lg border px-2 py-1.5 font-mono text-center font-bold ${inp}`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className={fieldLabelCls}>Notice Period (Days) / Exp (Yrs)</label>
                    <div className="grid grid-cols-2 gap-2">
                      <NumberInput
                        min={0}
                        value={candForm.noticePeriodDays}
                        onValueChange={(__num) =>
                          setCandForm({
                            ...candForm,
                            noticePeriodDays: Math.max(0, __num || 0),
                          })
                        }
                        className={`w-full rounded-xl border px-2.5 py-2 font-mono ${inp}`}
                      />
                      <NumberInput
                        min={0}
                        value={candForm.experienceYears}
                        onValueChange={(__num) =>
                          setCandForm({
                            ...candForm,
                            experienceYears: Math.max(0, __num || 0),
                          })
                        }
                        className={`w-full rounded-xl border px-2.5 py-2 font-mono ${inp}`}
                      />
                    </div>
                  </div>
                </div>
                {/* Live Solved Preview (Margin-Masked Automatically for Recruiters!) */}
                <div className={`grid grid-cols-2 ${canSeeMargins ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5 font-mono text-[11px]`}>
                  <div>
                    <span className={`block font-sans text-[10px] ${muted}`}>Monthly Gross</span>
                    <strong className="text-slate-100">{inr(modalSalaryPreview.monthlyGross)}</strong>
                    <span className={`block font-sans text-[9px] ${muted}`}>
                      Basic {inr(p.basic)} ({modalSalaryPreview.effectiveBasicPctCtc}% CTC)
                    </span>
                  </div>
                  <div>
                    <span className={`block font-sans text-[10px] ${muted}`}>Net Take-Home (NTH)</span>
                    <strong className="text-emerald-400">{inr(p.netTakeHome)}</strong>
                    <span className={`block font-sans text-[9px] ${muted}`}>
                      EPF {inr(p.epfEmployee)} • PT {inr(p.professionalTax)}
                    </span>
                  </div>
                  <div>
                    <span className={`block font-sans text-[10px] ${muted}`}>Employer CTC</span>
                    <strong className="text-cyan-400">{inr(modalSalaryPreview.effectiveEmployerCtc)}</strong>
                    <span className={`block font-sans text-[9px] ${muted}`}>
                      {modalSalaryPreview.belowMinWage ? '⚠ Below State MW!' : '✓ MW Compliant'}
                    </span>
                  </div>
                  {canSeeMargins && (
                    <div>
                      <span className={`block font-sans text-[10px] ${muted}`}>Client Bill (Pre-GST)</span>
                      <strong className="text-indigo-400">{inr(modalSalaryPreview.clientBillPreGst)}</strong>
                      <span className={`block font-sans text-[9px] ${muted}`}>Commercial Rate</span>
                    </div>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold">Assigned Recruiter *</label>
                    {!isOwnScope && (
                      <button
                        type="button"
                        onClick={() => setShowInlineAddRec((v) => !v)}
                        className="text-[10px] font-bold text-indigo-400 hover:underline cursor-pointer"
                      >
                        {showInlineAddRec ? 'Cancel' : '+ Add'}
                      </button>
                    )}
                  </div>
                  {isOwnScope ? (
                    <input
                      disabled
                      value={activeUser.fullName}
                      className={`w-full rounded-xl border px-3 py-2 opacity-75 ${inp}`}
                    />
                  ) : showInlineAddRec ? (
                    <div className="flex gap-1">
                      <input
                        placeholder="Name"
                        value={inlineNewRecruiter}
                        onChange={(e) => setInlineNewRecruiter(e.target.value)}
                        className={`flex-1 rounded-lg border px-2 py-1.5 ${inp}`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const clean = inlineNewRecruiter.trim();
                          if (addRecruiter(clean)) {
                            setCandForm((f) => ({ ...f, recruiterName: clean }));
                            setInlineNewRecruiter('');
                            setShowInlineAddRec(false);
                          }
                        }}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1.5 font-bold text-white cursor-pointer"
                      >
                        OK
                      </button>
                    </div>
                  ) : (
                    <select
                      value={candForm.recruiterName}
                      onChange={(e) => setCandForm({ ...candForm, recruiterName: e.target.value })}
                      className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                    >
                      {recruiters.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  )}
                </div>
                <div>
                  <label className={fieldLabelCls}>Sourcing Initiated By</label>
                  <input
                    value={candForm.initiatedBy}
                    onChange={(e) => setCandForm({ ...candForm, initiatedBy: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Expected DOJ</label>
                  <DatePicker
                    value={candForm.expectedDoj}
                    onChange={(iso) => setCandForm({ ...candForm, expectedDoj: iso })}
                    dark={dark}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3 text-amber-400" /> Offer Valid Until
                    </span>
                  </label>
                  <DatePicker
                    value={candForm.offerValidUntil}
                    onChange={(iso) => setCandForm({ ...candForm, offerValidUntil: iso })}
                    dark={dark}
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className={fieldLabelCls}>Interview / Recruiter Notes</label>
                  <input
                    placeholder="e.g. Client round cleared; buyout / relocation notes..."
                    value={candForm.notes}
                    onChange={(e) => setCandForm({ ...candForm, notes: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-inherit">
                <button
                  type="button"
                  onClick={() => {
                    setCandModalOpen(false);
                    setEditingCandId(null);
                  }}
                  className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveCandidateModal}
                  className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
                >
                  {editingCandId ? 'Save Candidate Changes' : 'Add to Screening & Mint Ref'}
                </button>
              </div>
            </div>
          </Modal>
          );
        })()}
      {/* DAY-1 JOINING CONFIRMATION MODAL (WITH BLANK-KYC READINESS WARNING) */}
      {day1Modal && (
        <Modal
          title="Confirm Day-1 Joining & Allot Associate ID"
          subtitle={`${day1Modal.cand.fullName} • ${day1Modal.cand.applicationRef} • Recruiter: ${day1Modal.cand.recruiterName}`}
          onClose={() => setDay1Modal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <div className={`rounded-xl border p-3.5 space-y-2 ${bdr}`}>
            <div className="flex justify-between">
              <span className={muted}>Application Ref:</span>
              <span className="font-mono font-bold text-indigo-400">{day1Modal.cand.applicationRef}</span>
            </div>
            <div className="flex justify-between">
              <span className={muted}>Next Permanent Associate ID:</span>
              <span className="font-mono font-extrabold text-emerald-400">
                {idSequences.lastAssociateSeq + 1}
              </span>
            </div>
            <div className="flex justify-between">
              <span className={muted}>Client &amp; Site:</span>
              <span className="font-bold">{day1Modal.cand.clientName}</span>
            </div>
          </div>
          {(() => {
            const hold = isClientCreditHold(day1Modal.cand.clientId);
            if (!hold.hold) return null;
            return (
              <div className="rounded-xl border border-rose-500/60 bg-rose-500/15 p-3 text-[11px] text-rose-200 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <strong className="text-rose-300">CLIENT ON CREDIT HOLD:</strong> {hold.reason}. Proceed only with Finance Checker approval.
                </div>
              </div>
            );
          })()}
          {(() => {
            const linkedPre = associates.find(
              (a) =>
                (day1Modal.cand.linkedAssociateId && a.id === day1Modal.cand.linkedAssociateId) ||
                a.applicationRef === day1Modal.cand.applicationRef
            );
            const missing: string[] = [];
            if (!linkedPre?.panNumber) missing.push('PAN');
            if (!linkedPre?.uanNumber || linkedPre.uanNumber.length !== 12) missing.push('12-Digit UAN');
            if (!linkedPre?.bankAccountNumber || linkedPre.bankAccountNumber.length < 9) missing.push('Full Bank A/C');
            if (!linkedPre?.ifscCode || linkedPre.ifscCode.length !== 11) missing.push('11-Char IFSC');
            if (missing.length === 0) return null;
            return (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-[11px] text-amber-300 space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-amber-400">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Pre-Payroll KYC Readiness Warning ({missing.length} Pending)
                </div>
                <div>
                  Missing: <strong className="font-mono">{missing.join(', ')}</strong>. Complete KYC in Associate 360° before running Payroll NEFT / ECR.
                </div>
              </div>
            );
          })()}
          <div>
            <label className={fieldLabelCls}>Actual Date of Joining (Day-1 Verified) *</label>
            <DatePicker
              value={day1Modal.actualDoj}
              onChange={(iso) => setDay1Modal({ ...day1Modal, actualDoj: iso })}
              dark={dark}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDay1Modal(null)}
              className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                confirmCandidateDay1Routed(day1Modal.cand.id, day1Modal.actualDoj);
                setDay1Modal(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 font-bold text-white cursor-pointer"
            >
              <BadgeCheck className="w-4 h-4" /> Confirm Day-1 &amp; Mint {idSequences.lastAssociateSeq + 1}
            </button>
          </div>
        </Modal>
      )}
      {/* STRUCTURED DROP REASON MODAL */}
      {dropModal && (
        <Modal
          title={`Mark Dropped — ${dropModal.cand.fullName}`}
          subtitle={`${dropModal.cand.applicationRef} • Captures structured drop reason`}
          onClose={() => setDropModal(null)}
          dark={dark}
          maxW="max-w-md"
        >
          <div className="space-y-3">
            <div>
              <label className={fieldLabelCls}>Drop / Rejection Reason *</label>
              <select
                value={DROP_REASONS.includes(dropModal.reason) ? dropModal.reason : DROP_REASONS[0]}
                onChange={(e) => setDropModal({ ...dropModal, reason: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {DROP_REASONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDropModal(null)}
                className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDropCandidate}
                className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 font-bold text-white cursor-pointer"
              >
                Confirm Drop
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
};