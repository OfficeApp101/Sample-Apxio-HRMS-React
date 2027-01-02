import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  HeartPulse,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
  Wand2,
} from 'lucide-react';
import type {
  Associate,
  FamilyMember,
  Gender,
  IndianState,
  SkillLevel,
} from '../../types/hrms.types';
import {
  DEFAULT_MIN_WAGES_TABLE,
  MANDATORY_HRA_RULES,
  STATES,
  STATUTORY_2026,
  getCycleMeta,
  getEpfoCeiling,
  getActiveEsicLockExpiryIso,
  getMandatoryHra,
  getTodayIso,
} from '../../config/statutory.config';
import { calculateCodeWages } from '../../engine/codeWages';
import { buildSalaryComponentsForCodeWages } from '../../engine/leavePolicyLink.engine';
import { computePayroll } from '../../engine/payroll.engine';
import { solveSalaryCalculation } from '../../engine/salaryCalculator.engine';
import {
  digitsOnly,
  validateBankAccount,
  validateIfsc,
  validatePan,
  validateUan,
} from '../../engine/validators.engine';
import { inr, sumStructure } from '../../engine/formatters';
import {
  useInternalStaff,
  type CoreMemberInsuranceConfig,
  type CoreMemberLeavePolicy,
} from '../../services/internalStaff.store';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { useMasterRules } from '../../services/masterRules.store';
import {
  composeFullName,
  requiresSuperAdminNameApproval,
  useNameApprovals,
  type NameParts,
} from '../../services/approvals.store';
import { DatePicker } from '../../components/ui/DatePicker';
import { Modal } from '../../components/ui/Modal';
import { NumberInput } from '../../components/ui/NumberInput';
import { PiiValue } from '../../components/ui/PiiMask';
import {
  CORE_DEPARTMENTS,
  buildInternalEmployerClient,
  buildReportingManagerOptions,
  getCoreUnifiedLeaveUsage,
  getCoreMemberInsuranceConfig,
  getCoreMemberLeavePolicy,
  summarizeCoreInsurance,
  validateMobile10,
} from './coreTeamHelpers';
export type CoreProfileTab = 'personal' | 'salary' | 'leaves_insurance' | 'kyc' | 'family' | 'vault_kit';
interface CoreTeamProfileModalProps {
  dark: boolean;
  isEditing: boolean;
  initial: Associate;
  initialTab?: CoreProfileTab;
  onClose: () => void;
  onSave: (
    member: Associate,
    leavePolicy: CoreMemberLeavePolicy,
    insuranceConfig: CoreMemberInsuranceConfig
  ) => void;
}
const STATUS_OPTIONS: Associate['status'][] = [
  'Pre-Joining',
  'Onboarding',
  'Active',
  'Notice Period',
  'Bench',
  'Maternity Leave',
  'Absconding',
  'Exited',
];
const CUSTOM_MANAGER_SENTINEL = '__CUSTOM__';
export const CoreTeamProfileModal: React.FC<CoreTeamProfileModalProps> = ({
  dark,
  isEditing,
  initial,
  initialTab = 'personal',
  onClose,
  onSave,
}) => {
  const { activeCycle, minWagesConfig, agencyProfile, agencyOffices, users, activeUser, checkDnrMatch, raiseFlag, logAudit, toast } = useWorkspace();
  const { getPartsForAssociate, getRecord: getNameApprovalRec, saveNameParts, markNameExceptionRequested, approveNameException } = useNameApprovals();
  const {
    staff,
    leavesMap,
    leaveEntries,
    memberLeavePolicies,
    memberInsuranceMap,
    hqInsurancePolicy,
    hqLeavePolicy,
    cycleStatusMap,
  } = useInternalStaff();
  const { bdr, muted, inp } = getThemeClasses(dark);
  const isCoreCycleLocked = (cycleStatusMap[activeCycle] ?? 'Draft') === 'Locked';
  const [tab, setTab] = useState<CoreProfileTab>(initialTab === 'vault_kit' ? 'personal' : initialTab);
  const [nameParts, setNameParts] = useState<NameParts>(() =>
    getPartsForAssociate(initial.id, initial.fullName)
  );
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Associate>(() => ({
    ...initial,
    salaryStructure: {
      ...initial.salaryStructure,
      customComponents: [...(initial.salaryStructure.customComponents ?? [])],
    },
    familyMembers: [...(initial.familyMembers ?? [])],
    docs: { ...initial.docs },
    joiningKitCollected: { ...initial.joiningKitCollected },
    insuranceTags: [...(initial.insuranceTags ?? ['GMC', 'GPA'])],
  }));
  const dnrHit = useMemo(
    () => checkDnrMatch(draft.mobileNumber, draft.panNumber),
    [draft.mobileNumber, draft.panNumber, checkDnrMatch]
  );
  const missingMidOrLast = requiresSuperAdminNameApproval(nameParts);
  const nameApprovalRec = getNameApprovalRec(draft.id);
  const nameApproved = Boolean(nameApprovalRec?.superAdminApproved);
  const leavePol = useMemo<CoreMemberLeavePolicy>(
    () => getCoreMemberLeavePolicy(memberLeavePolicies, draft.id, draft.gender, hqLeavePolicy, draft.state),
    [memberLeavePolicies, draft.id, draft.gender, hqLeavePolicy, draft.state]
  );
  const insCfg = useMemo<CoreMemberInsuranceConfig>(
    () => getCoreMemberInsuranceConfig(memberInsuranceMap, draft, hqInsurancePolicy),
    [memberInsuranceMap, draft, hqInsurancePolicy]
  );
  const { rules: masterRules } = useMasterRules();
  const departmentOptions = useMemo(() => {
    const customVar = masterRules.customVariables.find(
      (v) => v.key.toUpperCase() === 'CORE_DEPARTMENTS' && typeof v.value === 'string' && v.value.trim()
    );
    const extra = customVar
      ? String(customVar.value)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    return Array.from(new Set([...CORE_DEPARTMENTS, ...extra]));
  }, [masterRules.customVariables]);
  const managerOptions = useMemo(() => {
    const base = buildReportingManagerOptions(users, staff, isEditing ? initial.id : undefined);
    const customVar = masterRules.customVariables.find(
      (v) => v.key.toUpperCase() === 'CORE_REPORTING_MANAGERS' && typeof v.value === 'string' && v.value.trim()
    );
    if (!customVar) return base;
    const seen = new Set(base.map((o) => o.value.toLowerCase()));
    const extra = String(customVar.value)
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !seen.has(s.toLowerCase()))
      .map((name) => ({
        value: name,
        label: `${name} (Master Rules)`,
        group: 'Leadership & Approvers' as const,
      }));
    return [...extra, ...base];
  }, [users, staff, isEditing, initial.id, masterRules.customVariables]);
  const isPresetManager = managerOptions.some((o) => o.value === draft.clientManager);
  const [useCustomManager, setUseCustomManager] = useState<boolean>(
    () => Boolean(initial.clientManager) && !managerOptions.some((o) => o.value === initial.clientManager)
  );
  // Associate-parity Salary Auto-Builder state
  const [salaryBuilderMode, setSalaryBuilderMode] = useState<'ctc' | 'gross' | 'net'>('ctc');
  const [ctcBuilderTarget, setCtcBuilderTarget] = useState<number>(initial.monthlyGross || 50_000);
  const [ctcBuilderPct, setCtcBuilderPct] = useState<number>(51);
  const [famForm, setFamForm] = useState<Omit<FamilyMember, 'id'>>({
    name: '',
    relationship: 'Spouse',
    dob: '1994-01-01',
    isNominee: true,
    nomineePercent: 100,
  });
  // Live Salary, MW, HRA, ESIC & Statutory Computations (exact Associate 360° parity)
  const structGross = sumStructure(draft.salaryStructure);
  const minWageFloor = (minWagesConfig.table[draft.state] ?? DEFAULT_MIN_WAGES_TABLE[draft.state])[
    draft.skillLevel
  ];
  const mandatoryHra = getMandatoryHra(draft.state, draft.salaryStructure.basic);
  const stateHraAct = MANDATORY_HRA_RULES[draft.state];
  const epfCeiling = getEpfoCeiling(activeCycle);
  const fullMonthStatutoryWage = Math.round(
    calculateCodeWages(buildSalaryComponentsForCodeWages(draft, 1)).codeWages
  );
  const statutoryBonusEligible = fullMonthStatutoryWage <= STATUTORY_2026.BONUS_ELIGIBILITY_WAGE;
  const esicLimit = draft.isPwd
    ? STATUTORY_2026.ESIC_PWD_CEILING
    : STATUTORY_2026.ESIC_GENERAL_CEILING;
  const todayIso = getTodayIso();
  const activePeriodLockIso = getActiveEsicLockExpiryIso(todayIso);
  const isEsicLockedActive = Boolean(draft.esicLockedUntil && draft.esicLockedUntil >= todayIso);
  const isDirectlyEsicCovered = fullMonthStatutoryWage > 0 && fullMonthStatutoryWage <= esicLimit;
  const effectiveEsicLockDisplay = isDirectlyEsicCovered
    ? activePeriodLockIso
    : isEsicLockedActive
    ? draft.esicLockedUntil
    : null;
  const isEsicApplicable = isDirectlyEsicCovered || isEsicLockedActive;
  const insSummary = useMemo(
    () => summarizeCoreInsurance(insCfg, isEsicApplicable),
    [insCfg, isEsicApplicable]
  );
  const internalClient = useMemo(
    () => buildInternalEmployerClient(agencyProfile, insCfg, leavePol),
    [agencyProfile, insCfg, leavePol]
  );
  const cycleDays = getCycleMeta(activeCycle).daysInMonth;
  const livePreviewPr = useMemo(
    () =>
      computePayroll(
        {
          ...draft,
          employmentClass: 'Internal Staff',
          monthlyGross: structGross,
          monthlyBillRate: 0,
          insuranceMonthlyCost: insSummary.total,
          insuranceTags: insSummary.tags,
          includeMonthlyBonus: statutoryBonusEligible ? Boolean(draft.includeMonthlyBonus) : false,
          includeContractualExGratia: !statutoryBonusEligible
            ? Boolean(draft.includeContractualExGratia)
            : false,
          payableDays: cycleDays,
          billableDays: 0,
          totalDays: cycleDays,
          overtimeHours: 0,
          arrearsAmount: 0,
        },
        activeCycle,
        undefined,
        minWagesConfig.table,
        0,
        0,
        undefined,
        internalClient
      ),
    [
      draft,
      structGross,
      insSummary.total,
      insSummary.tags,
      statutoryBonusEligible,
      cycleDays,
      activeCycle,
      minWagesConfig.table,
      internalClient,
    ]
  );
  const liveBasicPctCtc =
    livePreviewPr.totalEmployerCTC > 0
      ? Math.round((draft.salaryStructure.basic / livePreviewPr.totalEmployerCTC) * 100)
      : 0;
  const belowMinWage = draft.salaryStructure.basic < minWageFloor;
  const belowMandatoryHra = mandatoryHra > 0 && draft.salaryStructure.hra < mandatoryHra;
  const below51Ctc =
    livePreviewPr.totalEmployerCTC > 0 &&
    draft.salaryStructure.basic < Math.floor(livePreviewPr.totalEmployerCTC * 0.51);
  // Live Field Validations (10-digit Mobile only; NO email validator; strict PAN/UAN/Bank/IFSC)
  const mobileCheck = validateMobile10(draft.mobileNumber ?? '');
  const panClean = (draft.panNumber ?? '').trim().toUpperCase();
  const panCheck = panClean ? validatePan(panClean, 'individual') : { valid: true };
  const uanClean = digitsOnly(draft.uanNumber ?? '', 12);
  const uanCheck = uanClean ? validateUan(uanClean) : { valid: true };
  const bankClean = digitsOnly(draft.bankAccountNumber ?? '', 18);
  const bankCheck = bankClean ? validateBankAccount(bankClean) : { valid: true };
  const ifscClean = (draft.ifscCode ?? '').trim().toUpperCase();
  const ifscCheck = ifscClean ? validateIfsc(ifscClean) : { valid: true };
  const applyCtcAutoBuilder = () => {
    const safePct = Math.min(100, Math.max(51, Math.round(ctcBuilderPct) || 51));
    const solved = solveSalaryCalculation({
      mode: salaryBuilderMode,
      inputAmount: Math.max(1_000, Math.round(ctcBuilderTarget) || 0),
      client: internalClient,
      state: draft.state,
      skillLevel: draft.skillLevel,
      engagementType: 'Sourcing',
      gender: draft.gender,
      pfOnActuals: draft.pfOnActuals,
      epsEligible: draft.epsEligible,
      lwfApplicable: true,
      includeConveyanceExclusion: false,
      basicBasis: 'ctc',
      basicPercent: safePct,
      enforceMinWageOnBasic: true,
      enforceMandatoryHra: true,
      includeBonus833: Boolean(draft.includeMonthlyBonus),
      includeGratuity481: Boolean(draft.includeMonthlyGratuity),
      vpfPercent: draft.vpfPercent ?? 0,
      isInternationalWorker: Boolean(draft.isInternationalWorker),
      includeContractualExGratia: Boolean(draft.includeContractualExGratia),
      isPwd: Boolean(draft.isPwd),
      cycle: activeCycle,
      minWagesTable: minWagesConfig.table,
      agencyState: agencyProfile.state,
    });
    const p = solved.payroll;
    setDraft((prev) => ({
      ...prev,
      monthlyGross: solved.monthlyGross,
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
      `CTC ${inr(solved.effectiveEmployerCtc)} • Gross ${inr(solved.monthlyGross)} • NTH ${inr(p.netTakeHome)}`
    );
  };
  const addFamilyMember = () => {
    if (!famForm.name.trim()) return;
    const item: FamilyMember = {
      id: `fam-${Date.now()}`,
      ...famForm,
      name: famForm.name.trim(),
    };
    setDraft((prev) => ({ ...prev, familyMembers: [...prev.familyMembers, item] }));
    setFamForm({ name: '', relationship: 'Child', dob: '2018-01-01', isNominee: false, nomineePercent: 0 });
  };
  const totalNomineePct = draft.familyMembers
    .filter((f) => f.isNominee)
    .reduce((s, f) => s + (f.nomineePercent || 0), 0);
  const handleSave = () => {
    if (saving) return;
    const composedName = composeFullName(nameParts) || draft.fullName.trim();
    if (!composedName) {
      setTab('personal');
      toast('Missing Name', 'Please enter First Name (As per Aadhaar Card) before saving.', 'warning');
      return;
    }
    if (
      draft.status !== 'Pre-Joining' &&
      missingMidOrLast &&
      !nameApproved &&
      activeUser.role !== 'Super Admin'
    ) {
      setTab('personal');
      toast(
        'Super Admin Name Approval Required',
        'Middle Name or Last Name is blank. Request Super Admin Approval or save as Pre-Joining.',
        'warning'
      );
      return;
    }
    saveNameParts(draft.id, nameParts);
    if (draft.status !== 'Pre-Joining' && missingMidOrLast && activeUser.role === 'Super Admin' && !nameApproved) {
      approveNameException(draft.id, nameParts, activeUser.fullName, getTodayIso());
    }
    if (!mobileCheck.valid) {
      setTab('personal');
      toast('Invalid Mobile Number', mobileCheck.message || 'Mobile number must be 10 digits.', 'warning');
      return;
    }
    if (panClean && !panCheck.valid) {
      setTab('kyc');
      toast('Invalid PAN Number', 'Individual PAN must be 10 characters: 5 letters (4th letter P), 4 digits, 1 letter.', 'warning');
      return;
    }
    if (uanClean && !uanCheck.valid) {
      setTab('kyc');
      toast('Invalid EPFO UAN', 'EPFO UAN must be strictly 12 numeric digits.', 'warning');
      return;
    }
    if (bankClean && !bankCheck.valid) {
      setTab('kyc');
      toast('Invalid Bank Account', 'Bank Account Number must be 9–18 numeric digits.', 'warning');
      return;
    }
    if (ifscClean && !ifscCheck.valid) {
      setTab('kyc');
      toast('Invalid IFSC Code', 'IFSC must be 11 alphanumeric characters (e.g. HDFC0000240).', 'warning');
      return;
    }
    setSaving(true);
    const cleanEsic = draft.esicNumber?.trim() ? draft.esicNumber.trim() : null;
    const finalGross = sumStructure(draft.salaryStructure);
    const prevStatWage = initial
      ? Math.round(calculateCodeWages(buildSalaryComponentsForCodeWages(initial, 1)).codeWages)
      : 0;
    const wasEsicCovered = Boolean(
      initial &&
        (initial.esicNumber ||
          (initial.esicLockedUntil && initial.esicLockedUntil >= todayIso) ||
          (prevStatWage > 0 && prevStatWage <= esicLimit))
    );
    const isContributionPeriodStart = todayIso.endsWith('-04-01') || todayIso.endsWith('-10-01');
    let nextEsicLockedUntil: string | null =
      draft.esicLockedUntil && draft.esicLockedUntil >= todayIso ? draft.esicLockedUntil : null;
    if (isDirectlyEsicCovered) {
      nextEsicLockedUntil = activePeriodLockIso;
    } else if (wasEsicCovered && !isContributionPeriodStart) {
      nextEsicLockedUntil = nextEsicLockedUntil ?? activePeriodLockIso;
    } else if (wasEsicCovered && isContributionPeriodStart) {
      nextEsicLockedUntil = null;
    }
    const cleaned: Associate = {
      ...draft,
      fullName: composedName,
      mobileNumber: mobileCheck.clean,
      email: (draft.email ?? '').trim(),
      role: draft.role.trim() || 'Executive',
      clientManager: (draft.clientManager || '').trim() || 'Smith Dhavan (CEO & Founder — Super Admin)',
      employmentClass: 'Internal Staff',
      clientId: 'INTERNAL',
      clientName: agencyProfile.tradeName ? `${agencyProfile.tradeName} Internal` : 'Apxio Internal',
      monthlyGross: finalGross,
      monthlyBillRate: 0,
      includeMonthlyBonus: statutoryBonusEligible ? Boolean(draft.includeMonthlyBonus) : false,
      includeContractualExGratia: !statutoryBonusEligible
        ? Boolean(draft.includeContractualExGratia)
        : false,
      insuranceMonthlyCost: insSummary.total,
      insuranceTags: insSummary.tags,
      panNumber: panClean,
      uanNumber: uanClean,
      esicNumber: cleanEsic,
      esicLockedUntil: nextEsicLockedUntil,
      bankAccountNumber: bankClean,
      bankAccountLast4: bankClean ? bankClean.slice(-4) : draft.bankAccountLast4,
      ifscCode: ifscClean,
    };
    onSave(cleaned, leavePol, insCfg);
  };
  const renderFieldStatus = (value: string, valid: boolean, okMsg: string, errMsg: string) => {
    if (!value) return null;
    return (
      <div className={`mt-1 flex items-center gap-1 text-[10px] font-semibold ${valid ? 'text-emerald-400' : 'text-rose-400'}`}>
        {valid ? <CheckCircle2 className="w-3 h-3 shrink-0" /> : <AlertCircle className="w-3 h-3 shrink-0" />}
        <span>{valid ? okMsg : errMsg}</span>
      </div>
    );
  };
  const fieldLabelCls = `block text-[10px] font-bold mb-1 ${muted}`;
  return (
    <Modal
      title={isEditing ? `Edit Core Team Profile — ${draft.fullName || draft.empCode}` : 'Onboard Core Team Member (360°)'}
      subtitle="Full Associate-parity salary rules, MW/HRA compliance, Leave & Insurance provisions (isolated from Client Billing)"
      onClose={onClose}
      dark={dark}
      maxW="max-w-4xl"
    >
      <div className="space-y-4 text-xs">
        {/* 6 Clean Profile Tabs — Exact Associate 360° Parity */}
        <div className={`flex flex-wrap gap-1.5 border-b pb-2.5 ${bdr}`}>
          {(
            [
              ['personal', 'Personal & Role'],
              ['leaves_insurance', 'Insurance & Benefits'],
              ['family', `Family & Nominee (${draft.familyMembers.length})`],
              ['salary', 'Salary Structure'],
              ['kyc', 'Bank & KYC'],
            ] as [CoreProfileTab, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer transition ${
                tab === k ? 'bg-indigo-600 text-white shadow-sm' : `border ${bdr} ${muted} hover:text-indigo-400`
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {/* Core Payroll Lock Guard Banner (Exact Associate 360° Parity) */}
        {isEditing && draft.status !== 'Pre-Joining' && draft.status !== 'Onboarding' && isCoreCycleLocked && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
              activeUser.role === 'Super Admin'
                ? 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                : 'border-cyan-500/45 bg-cyan-500/10 text-cyan-200'
            }`}
          >
            {activeUser.role === 'Super Admin'
              ? `Core Payroll Locked (${activeCycle}) — Super Admin Override Active. All profile & salary fields editable.`
              : `Core Payroll Locked (${activeCycle}) — Personal, Family, KYC Vault & Kit remain editable; Salary & Bank edits require Super Admin or unlocking the cycle.`}
          </div>
        )}
        {/* Live DNR Watchlist Screening Banner (Exact Associate 360° Parity) */}
        {dnrHit && (
          <div className="rounded-xl border border-rose-500/50 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-extrabold text-rose-300">
                DO-NOT-REHIRE (DNR) MATCH DETECTED — {dnrHit.fullName}
              </div>
              <div className="text-[11px] mt-0.5">
                Matches DNR Watchlist (Flagged {dnrHit.flaggedOn}): <strong>{dnrHit.reason}</strong>. Verify with Compliance before onboarding.
              </div>
            </div>
          </div>
        )}
        {/* 2-Card Onboarding Mode Selector for New Core Team Hires (Exact Associate 360° Parity) */}
        {!isEditing && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setDraft((p) => ({ ...p, status: 'Pre-Joining', empCode: '' }))}
              className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                draft.status === 'Pre-Joining'
                  ? 'border-violet-500 bg-violet-500/15 text-violet-200'
                  : `${bdr} ${muted} hover:border-violet-500/50`
              }`}
            >
              <div className="font-extrabold text-xs">1. Pre-Joining / Offer Phase (Recommended)</div>
              <div className="text-[10px] opacity-85 mt-0.5">
                Holds APP Ref until Day-1 • Zero APX Employee IDs wasted on no-shows
              </div>
            </button>
            <button
              type="button"
              onClick={() => setDraft((p) => ({ ...p, status: 'Active' }))}
              className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                draft.status !== 'Pre-Joining'
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                  : `${bdr} ${muted} hover:border-emerald-500/50`
              }`}
            >
              <div className="font-extrabold text-xs">2. Direct Day-1 Confirmed Joiner</div>
              <div className="text-[10px] opacity-85 mt-0.5">
                Mints APX101+ ID immediately &amp; unlocks Payroll, Attendance &amp; Letters
              </div>
            </button>
          </div>
        )}
        {/* ================================================================
            TAB 1: PERSONAL & ROLE
           ================================================================ */}
        {tab === 'personal' && (
          <div className="space-y-3">
            <details open className={`rounded-xl border overflow-hidden ${bdr}`}>
              <summary className={`px-3.5 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-400 cursor-pointer select-none flex items-center justify-between ${dark ? 'bg-slate-900/60' : 'bg-slate-50/80'}`}>
                <span>1. Identity, Employee Code &amp; Name</span>
                <span className={`font-sans normal-case font-semibold text-[10px] ${muted}`}>Click to collapse/expand</span>
              </summary>
              <div className="p-3.5 grid gap-3 sm:grid-cols-3">
            <div>
              <label className={fieldLabelCls}>First Name (As per Aadhaar Card) *</label>
              <input
                value={nameParts.firstName}
                onChange={(e) => {
                  const next = { ...nameParts, firstName: e.target.value };
                  setNameParts(next);
                  setDraft({ ...draft, fullName: composeFullName(next) });
                }}
                placeholder="e.g. Pooja"
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Middle Name *</label>
              <input
                value={nameParts.middleName}
                onChange={(e) => {
                  const next = { ...nameParts, middleName: e.target.value };
                  setNameParts(next);
                  setDraft({ ...draft, fullName: composeFullName(next) });
                }}
                placeholder="e.g. Rajesh"
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Last Name *</label>
              <input
                value={nameParts.lastName}
                onChange={(e) => {
                  const next = { ...nameParts, lastName: e.target.value };
                  setNameParts(next);
                  setDraft({ ...draft, fullName: composeFullName(next) });
                }}
                placeholder="e.g. Gupta"
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            {missingMidOrLast && (
              <div className="sm:col-span-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-200">
                <span>
                  {nameApproved ? (
                    <strong className="text-emerald-300">✓ Name Exception Approved by Super Admin ({nameApprovalRec?.approvedBy})</strong>
                  ) : (
                    <>
                      <strong>Super Admin Approval Required:</strong> Middle Name or Last Name is missing. Direct Day-1 onboarding requires Super Admin approval.
                    </>
                  )}
                </span>
                {!nameApproved && (
                  activeUser.role === 'Super Admin' ? (
                    <button
                      type="button"
                      onClick={() => {
                        approveNameException(draft.id, nameParts, activeUser.fullName, getTodayIso());
                        toast('Name Exception Approved', 'Super Admin approval stamped for this Core Team member.');
                      }}
                      className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                    >
                      Approve as Super Admin
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const flg = raiseFlag({
                          channel: 'Internal Flag',
                          category: 'BGV / Document Discrepancy',
                          priority: 'High',
                          title: `[Core Team] Name Exception Approval: ${composeFullName(nameParts) || 'New Hire'}`,
                          description: `Missing Middle Name (${nameParts.middleName || 'Empty'}) or Last Name (${nameParts.lastName || 'Empty'}). Requested Super Admin approval.`,
                          assignedToRole: 'Super Admin',
                          linkedModule: 'coreTeam',
                          linkedEntityRef: draft.empCode || draft.applicationRef || draft.id,
                          linkedEntityName: composeFullName(nameParts),
                          clientName: 'Apxio Internal',
                        });
                        markNameExceptionRequested(draft.id, nameParts, flg.ticketNo, getTodayIso());
                      }}
                      className="rounded-lg bg-amber-600 hover:bg-amber-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                    >
                      Request Super Admin Approval
                    </button>
                  )
                )}
              </div>
            )}
            <div>
              <label className={fieldLabelCls}>
                {draft.status === 'Pre-Joining'
                  ? 'Employee Code (Minted on Day-1)'
                  : activeUser.role === 'Super Admin'
                  ? 'Employee Code (Auto / Super Admin Custom)'
                  : 'Employee Code (Auto-Allotted)'}
              </label>
              <input
                value={draft.status === 'Pre-Joining' ? '' : draft.empCode}
                disabled={draft.status === 'Pre-Joining' || activeUser.role !== 'Super Admin'}
                placeholder={draft.status === 'Pre-Joining' ? 'Auto-assigned on Day-1 (APX101+)' : 'Auto (APX101+)'}
                onChange={(e) => {
                  if (activeUser.role !== 'Super Admin') return;
                  setDraft({ ...draft, empCode: e.target.value.toUpperCase() });
                }}
                className={`w-full rounded-xl border px-3 py-2 font-mono disabled:opacity-60 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Gender</label>
              <select
                value={draft.gender}
                onChange={(e) => {
                  const g = e.target.value as Gender;
                  setDraft({ ...draft, gender: g });
                }}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
              </div>
            </details>
            <details open className={`rounded-xl border overflow-hidden ${bdr}`}>
              <summary className={`px-3.5 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-400 cursor-pointer select-none flex items-center justify-between ${dark ? 'bg-slate-900/60' : 'bg-slate-50/80'}`}>
                <span>2. Department, Role, Reporting, Dates &amp; HQ Location</span>
                <span className={`font-sans normal-case font-semibold text-[10px] ${muted}`}>Click to collapse/expand</span>
              </summary>
              <div className="p-3.5 grid gap-3 sm:grid-cols-3">
            <div>
              <label className={fieldLabelCls}>Department</label>
              <select
                value={draft.department || 'HR Ops'}
                onChange={(e) => setDraft({ ...draft, department: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {departmentOptions.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={fieldLabelCls}>Designation / Role *</label>
              <input
                value={draft.role}
                onChange={(e) => setDraft({ ...draft, role: e.target.value })}
                placeholder="e.g. HR Lead"
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Reporting Manager *</label>
              <select
                value={useCustomManager ? CUSTOM_MANAGER_SENTINEL : (isPresetManager ? draft.clientManager : managerOptions[0]?.value ?? '')}
                onChange={(e) => {
                  if (e.target.value === CUSTOM_MANAGER_SENTINEL) {
                    setUseCustomManager(true);
                    setDraft({ ...draft, clientManager: '' });
                  } else {
                    setUseCustomManager(false);
                    setDraft({ ...draft, clientManager: e.target.value });
                  }
                }}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                <optgroup label="Leadership & Approvers">
                  {managerOptions
                    .filter((o) => o.group === 'Leadership & Approvers')
                    .map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                </optgroup>
                {managerOptions.some((o) => o.group === 'Core Team Leads') && (
                  <optgroup label="Core Team Leads">
                    {managerOptions
                      .filter((o) => o.group === 'Core Team Leads')
                      .map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                  </optgroup>
                )}
                <option value={CUSTOM_MANAGER_SENTINEL}>Other / Custom Manager...</option>
              </select>
              {useCustomManager && (
                <input
                  value={draft.clientManager}
                  onChange={(e) => setDraft({ ...draft, clientManager: e.target.value })}
                  placeholder="Enter custom manager name & title..."
                  className={`w-full mt-1.5 rounded-xl border px-3 py-1.5 text-xs ${inp}`}
                />
              )}
            </div>
            <div>
              <label className={fieldLabelCls}>Lifecycle Status</label>
              <select
                value={draft.status}
                onChange={(e) => setDraft({ ...draft, status: e.target.value as Associate['status'] })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={fieldLabelCls}>Date of Joining (DOJ) *</label>
              <DatePicker
                value={draft.joiningDate}
                onChange={(iso) => setDraft({ ...draft, joiningDate: iso })}
                dark={dark}
                placeholder="Select DOJ..."
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Date of Birth (DOB)</label>
              <DatePicker
                value={draft.dob || ''}
                onChange={(iso) => setDraft({ ...draft, dob: iso })}
                dark={dark}
                placeholder="Select DOB..."
                clearable
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Office Location</label>
              <input
                value={draft.location}
                onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                placeholder="Mumbai HQ"
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Work State (PT / LWF / MW)</label>
              <select
                value={draft.state}
                onChange={(e) => setDraft({ ...draft, state: e.target.value as IndianState })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {STATES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={fieldLabelCls}>Skill Level (State Minimum Wage)</label>
              <select
                value={draft.skillLevel}
                onChange={(e) => setDraft({ ...draft, skillLevel: e.target.value as SkillLevel })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              >
                {(['Unskilled', 'Semi-Skilled', 'Skilled', 'Highly Skilled'] as SkillLevel[]).map((sk) => (
                  <option key={sk} value={sk}>{sk}</option>
                ))}
              </select>
            </div>
              </div>
            </details>
            <details open className={`rounded-xl border overflow-hidden ${bdr}`}>
              <summary className={`px-3.5 py-2.5 text-[11px] font-extrabold uppercase tracking-wider text-cyan-400 cursor-pointer select-none flex items-center justify-between ${dark ? 'bg-slate-900/60' : 'bg-slate-50/80'}`}>
                <span>3. Contact, Guardian &amp; Residential Address</span>
                <span className={`font-sans normal-case font-semibold text-[10px] ${muted}`}>Click to collapse/expand</span>
              </summary>
              <div className="p-3.5 grid gap-3 sm:grid-cols-3">
            <div>
              <label className={fieldLabelCls}>Mobile Number (10 Digits) *</label>
              <input
                maxLength={10}
                value={draft.mobileNumber || ''}
                onChange={(e) => setDraft({ ...draft, mobileNumber: digitsOnly(e.target.value, 10) })}
                placeholder="10-digit mobile number"
                className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
              />
              {renderFieldStatus(
                draft.mobileNumber || '',
                mobileCheck.valid,
                'Valid 10-digit mobile number',
                mobileCheck.message || 'Must be 10 digits'
              )}
            </div>
            <div>
              <label className={fieldLabelCls}>Work Email</label>
              <input
                type="text"
                value={draft.email || ''}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                placeholder="name@apxio.in"
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div>
              <label className={fieldLabelCls}>Father / Spouse Name</label>
              <input
                value={draft.fatherOrSpouseName || ''}
                onChange={(e) => setDraft({ ...draft, fatherOrSpouseName: e.target.value })}
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
            <div className="sm:col-span-3">
              <label className={fieldLabelCls}>Residential Address</label>
              <input
                value={draft.residentialAddress || ''}
                onChange={(e) => setDraft({ ...draft, residentialAddress: e.target.value })}
                placeholder="Flat, Street, City, State - Pincode"
                className={`w-full rounded-xl border px-3 py-2 ${inp}`}
              />
            </div>
              </div>
            </details>
          </div>
        )}
        {/* ================================================================
            TAB 2: DETAILED SALARY STRUCTURE (100% ASSOCIATE CALCULATOR PARITY)
           ================================================================ */}
        {tab === 'salary' && (
          <div className="space-y-4">
            {/* Salary Auto-Builder */}
            <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/10 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-extrabold text-indigo-300 flex items-center gap-1.5">
                  <Wand2 className="w-4 h-4" /> Salary Auto-Builder (CTC / Gross / NTH • Auto-Complies with MW &amp; MH/WB HRA)
                </span>
                <span className="font-mono text-[10px] text-cyan-300">
                  EPF Cap: {inr(epfCeiling)} (₹{Math.round(epfCeiling * 0.12)}) • MW ({draft.state}/{draft.skillLevel}): {inr(minWageFloor)}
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
                    onValueChange={(v) => setCtcBuilderTarget(Math.max(0, v || 0))}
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
                      onValueChange={(v) =>
                        setCtcBuilderPct(Math.max(51, Math.min(100, v || 51)))
                      }
                      className={`w-16 rounded-lg border px-2 py-1 font-mono text-center font-bold ${inp}`}
                    />
                  </div>
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="button"
                    onClick={applyCtcAutoBuilder}
                    className="w-full rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                  >
                    Build Structure
                  </button>
                </div>
              </div>
            </div>
            {/* Statutory Settings & Provisions */}
            <div className={`rounded-xl border p-3.5 space-y-2.5 ${bdr}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-inherit">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-cyan-400">
                  Statutory Settings &amp; Core Team CTC Provisions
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
                  {effectiveEsicLockDisplay
                    ? `ESIC Auto-Locked till ${effectiveEsicLockDisplay}`
                    : `ESIC N/A (>${inr(esicLimit)})`}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-cyan-300">
                    <span>Statutory Gratuity (Mandatory by Law)</span>
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] text-emerald-400">
                      CoSS Sec. 53 Active
                    </span>
                  </div>
                  <select
                    aria-label="Core Team Gratuity Provisioning Mode"
                    value={
                      draft.gratuityProvisionMode ??
                      (draft.includeMonthlyGratuity ? 'monthly_ctc_bill' : 'actuals_on_exit')
                    }
                    onChange={(e) => {
                      const mode = e.target.value as 'monthly_ctc_bill' | 'actuals_on_exit' | 'agency_reserve';
                      setDraft({
                        ...draft,
                        gratuityProvisionMode: mode,
                        includeMonthlyGratuity: mode !== 'actuals_on_exit',
                      });
                    }}
                    className={`w-full rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold ${inp}`}
                  >
                    <option value="monthly_ctc_bill">Monthly Provision (4.81% in CTC)</option>
                    <option value="actuals_on_exit">At-Actuals on Exit (F&amp;F Settlement)</option>
                    <option value="agency_reserve">Agency Reserve Only (Internal JV Accrual)</option>
                  </select>
                </div>
                {statutoryBonusEligible ? (
                  <label className="inline-flex items-start gap-2 cursor-pointer font-semibold text-emerald-400">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={Boolean(draft.includeMonthlyBonus)}
                      onChange={(e) => setDraft({ ...draft, includeMonthlyBonus: e.target.checked })}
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
                        checked={Boolean(draft.includeContractualExGratia)}
                        onChange={(e) =>
                          setDraft({ ...draft, includeContractualExGratia: e.target.checked })
                        }
                      />
                      Show Optional Contractual Ex-Gratia (8.33% of Basic)
                    </label>
                  </div>
                )}
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.pfOnActuals}
                    onChange={(e) => setDraft({ ...draft, pfOnActuals: e.target.checked })}
                  />
                  PF on Actuals <span className={`text-[10px] ${muted}`}>(else {inr(epfCeiling)} cap)</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.epsEligible}
                    onChange={(e) => setDraft({ ...draft, epsEligible: e.target.checked })}
                  />
                  <span>
                    EPS 8.33% Mandatory{' '}
                    <span className={`text-[10px] ${muted}`}>(uncheck only if exempt / age ≥ 58)</span>
                  </span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer text-cyan-300">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.lwwApplicable)}
                    onChange={(e) => setDraft({ ...draft, lwwApplicable: e.target.checked })}
                  />
                  LWW Provision Applicable
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer text-amber-300">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.isInternationalWorker)}
                    onChange={(e) => setDraft({ ...draft, isInternationalWorker: e.target.checked })}
                  />
                  International Worker (IW — Uncapped PF)
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.isPwd)}
                    onChange={(e) => setDraft({ ...draft, isPwd: e.target.checked })}
                  />
                  Person with Disability (₹25k ESIC Ceiling)
                </label>
                <div className="inline-flex items-center gap-2">
                  <span className="font-semibold text-indigo-300">Voluntary PF (VPF %):</span>
                  <NumberInput
                    min={0}
                    max={100}
                    step={1}
                    value={draft.vpfPercent ?? 0}
                    onValueChange={(v) =>
                      setDraft({ ...draft, vpfPercent: Math.min(100, Math.max(0, v || 0)) })
                    }
                    className={`w-16 rounded-lg border px-2 py-0.5 font-mono font-bold text-center ${inp}`}
                  />
                </div>
                <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-cyan-400">
                      ESIC Contribution Period Lock (Auto-Managed)
                    </div>
                    <div className={`text-[10px] ${muted}`}>
                      {effectiveEsicLockDisplay
                        ? `Auto-locked till ${effectiveEsicLockDisplay} (Apr–Sep / Oct–Mar statutory rule)`
                        : 'Not applicable (wages above ESIC ceiling)'}
                    </div>
                  </div>
                  <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                </div>
              </div>
            </div>
            {/* Direct Component Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={fieldLabelCls}>Basic + DA (₹/mo)</label>
                <NumberInput
                  value={draft.salaryStructure.basic}
                  onValueChange={(v) =>
                    setDraft((p) => {
                      const nextStruct = { ...p.salaryStructure, basic: Math.max(0, v || 0) };
                      return { ...p, monthlyGross: sumStructure(nextStruct), salaryStructure: nextStruct };
                    })
                  }
                  allowDecimal={false}
                  className={`w-full rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>House Rent Allowance — HRA (₹/mo)</label>
                <NumberInput
                  value={draft.salaryStructure.hra}
                  onValueChange={(v) =>
                    setDraft((p) => {
                      const nextStruct = { ...p.salaryStructure, hra: Math.max(0, v || 0) };
                      return { ...p, monthlyGross: sumStructure(nextStruct), salaryStructure: nextStruct };
                    })
                  }
                  allowDecimal={false}
                  className={`w-full rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Special Allowance (₹/mo)</label>
                <NumberInput
                  value={draft.salaryStructure.specialAllowance}
                  onValueChange={(v) =>
                    setDraft((p) => {
                      const nextStruct = {
                        ...p.salaryStructure,
                        specialAllowance: Math.max(0, v || 0),
                      };
                      return { ...p, monthlyGross: sumStructure(nextStruct), salaryStructure: nextStruct };
                    })
                  }
                  allowDecimal={false}
                  className={`w-full rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                />
              </div>
            </div>
            {/* Custom Allowances */}
            <div className="space-y-2">
              <div className="flex justify-between items-center font-bold">
                <span>Custom Allowances (Meal / Conveyance / Shift)</span>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((p) => {
                      const nextStruct = {
                        ...p.salaryStructure,
                        customComponents: [
                          ...p.salaryStructure.customComponents,
                          { id: `cc-${Date.now()}`, name: 'Meal Allowance', amount: 2_200 },
                        ],
                      };
                      return { ...p, monthlyGross: sumStructure(nextStruct), salaryStructure: nextStruct };
                    })
                  }
                  className="rounded-lg bg-indigo-500/15 px-2.5 py-1 text-indigo-400 cursor-pointer"
                >
                  + Add Component
                </button>
              </div>
              {draft.salaryStructure.customComponents.map((cc) => (
                <div key={cc.id} className="flex gap-2 items-center">
                  <input
                    value={cc.name}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        salaryStructure: {
                          ...p.salaryStructure,
                          customComponents: p.salaryStructure.customComponents.map((x) =>
                            x.id === cc.id ? { ...x, name: e.target.value } : x
                          ),
                        },
                      }))
                    }
                    className={`flex-1 rounded-lg border px-2.5 py-1.5 ${inp}`}
                  />
                  <NumberInput
                    value={cc.amount}
                    allowDecimal={false}
                    onValueChange={(v) =>
                      setDraft((p) => {
                        const nextStruct = {
                          ...p.salaryStructure,
                          customComponents: p.salaryStructure.customComponents.map((x) =>
                            x.id === cc.id ? { ...x, amount: Math.max(0, v || 0) } : x
                          ),
                        };
                        return { ...p, monthlyGross: sumStructure(nextStruct), salaryStructure: nextStruct };
                      })
                    }
                    className={`w-28 rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((p) => {
                        const nextStruct = {
                          ...p.salaryStructure,
                          customComponents: p.salaryStructure.customComponents.filter(
                            (x) => x.id !== cc.id
                          ),
                        };
                        return { ...p, monthlyGross: sumStructure(nextStruct), salaryStructure: nextStruct };
                      })
                    }
                    className="text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            {/* Detailed Live Salary Breakup Table (Monthly & Annual) */}
            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              <div className={`px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2 ${bdr} ${dark ? 'bg-slate-900/80' : 'bg-slate-50'}`}>
                <span className="font-extrabold text-xs">
                  Detailed Salary Breakup — Gross • Net Take-Home (NTH) • Employer CTC
                </span>
                <span className="font-mono text-[10px] text-emerald-400 font-bold">
                  Basic {liveBasicPctCtc}% of CTC • {draft.state} ({draft.skillLevel})
                </span>
              </div>
              <div className="overflow-x-auto"><table className="w-full text-left text-[11px] font-mono">
                <thead className={`border-b font-sans ${bdr} ${muted}`}>
                  <tr>
                    <th className="px-3.5 py-2">Component</th>
                    <th className="px-3 py-2 text-right">Monthly (₹)</th>
                    <th className="px-3.5 py-2 text-right">Annual (₹)</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  <tr>
                    <td className="px-3.5 py-1.5 font-sans">Basic + DA (State MW Floor: {inr(minWageFloor)})</td>
                    <td className="px-3 py-1.5 text-right">{inr(livePreviewPr.basic)}</td>
                    <td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.basic * 12)}</td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-1.5 font-sans">House Rent Allowance (HRA)</td>
                    <td className="px-3 py-1.5 text-right">{inr(livePreviewPr.hra)}</td>
                    <td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.hra * 12)}</td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-1.5 font-sans">Special Allowance</td>
                    <td className="px-3 py-1.5 text-right">{inr(livePreviewPr.specialAllowance)}</td>
                    <td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.specialAllowance * 12)}</td>
                  </tr>
                  {livePreviewPr.customComponents.map((cc) => (
                    <tr key={cc.id}>
                      <td className="px-3.5 py-1.5 font-sans">{cc.name}</td>
                      <td className="px-3 py-1.5 text-right">{inr(cc.amount)}</td>
                      <td className="px-3.5 py-1.5 text-right">{inr(cc.amount * 12)}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-800/30 font-extrabold">
                    <td className="px-3.5 py-2 font-sans">Total Monthly Gross (A)</td>
                    <td className="px-3 py-2 text-right">{inr(livePreviewPr.earnedGross)}</td>
                    <td className="px-3.5 py-2 text-right">{inr(livePreviewPr.earnedGross * 12)}</td>
                  </tr>
                  <tr className="text-rose-300">
                    <td className="px-3.5 py-1.5 font-sans">Less: Employee EPF (12% on {inr(livePreviewPr.pfWage)})</td>
                    <td className="px-3 py-1.5 text-right">-{inr(livePreviewPr.epfEmployee)}</td>
                    <td className="px-3.5 py-1.5 text-right">-{inr(livePreviewPr.epfEmployee * 12)}</td>
                  </tr>
                  {(livePreviewPr.vpfEmployee ?? 0) > 0 && (
                    <tr className="text-indigo-300">
                      <td className="px-3.5 py-1.5 font-sans">Less: Voluntary PF (VPF {draft.vpfPercent ?? 0}%)</td>
                      <td className="px-3 py-1.5 text-right">-{inr(livePreviewPr.vpfEmployee ?? 0)}</td>
                      <td className="px-3.5 py-1.5 text-right">-{inr((livePreviewPr.vpfEmployee ?? 0) * 12)}</td>
                    </tr>
                  )}
                  {livePreviewPr.esicEmployee > 0 && (
                    <tr className="text-rose-300">
                      <td className="px-3.5 py-1.5 font-sans">Less: Employee ESIC (0.75% on {inr(livePreviewPr.esicWage)})</td>
                      <td className="px-3 py-1.5 text-right">-{inr(livePreviewPr.esicEmployee)}</td>
                      <td className="px-3.5 py-1.5 text-right">-{inr(livePreviewPr.esicEmployee * 12)}</td>
                    </tr>
                  )}
                  <tr className="text-rose-300">
                    <td className="px-3.5 py-1.5 font-sans">
                      Less: Professional Tax ({draft.state}{livePreviewPr.ptNote ? ` — ${livePreviewPr.ptNote}` : ''})
                    </td>
                    <td className="px-3 py-1.5 text-right">-{inr(livePreviewPr.professionalTax)}</td>
                    <td className="px-3.5 py-1.5 text-right">-{inr(livePreviewPr.professionalTax * 12)}</td>
                  </tr>
                  {livePreviewPr.lwfEmployee > 0 && (
                    <tr className="text-rose-300">
                      <td className="px-3.5 py-1.5 font-sans">Less: Employee LWF ({activeCycle})</td>
                      <td className="px-3 py-1.5 text-right">-₹{livePreviewPr.lwfEmployee}</td>
                      <td className="px-3.5 py-1.5 text-right">-₹{livePreviewPr.lwfEmployee}</td>
                    </tr>
                  )}
                  {livePreviewPr.tdsEstimated > 0 && (
                    <tr className="text-rose-300">
                      <td className="px-3.5 py-1.5 font-sans">Less: Est. Income Tax TDS (115BAC)</td>
                      <td className="px-3 py-1.5 text-right">-{inr(livePreviewPr.tdsEstimated)}</td>
                      <td className="px-3.5 py-1.5 text-right">-{inr(livePreviewPr.tdsEstimated * 12)}</td>
                    </tr>
                  )}
                  <tr className="bg-emerald-500/10 text-emerald-400 font-extrabold">
                    <td className="px-3.5 py-2 font-sans">Estimated Net Take-Home Pay (NTH = A − B)</td>
                    <td className="px-3 py-2 text-right">{inr(livePreviewPr.netTakeHome)}</td>
                    <td className="px-3.5 py-2 text-right">{inr(livePreviewPr.netTakeHome * 12)}</td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-1.5 font-sans">
                      Employer EPF (12% — EPS {inr(livePreviewPr.epsEmployer)} + Diff {inr(livePreviewPr.epfDiffEmployer)})
                    </td>
                    <td className="px-3 py-1.5 text-right">{inr(livePreviewPr.epfEmployer)}</td>
                    <td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.epfEmployer * 12)}</td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-1.5 font-sans">Employer EDLI &amp; Admin Charges (1%)</td>
                    <td className="px-3 py-1.5 text-right">{inr(livePreviewPr.edliAndAdmin)}</td>
                    <td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.edliAndAdmin * 12)}</td>
                  </tr>
                  {livePreviewPr.esicEmployer > 0 && (
                    <tr>
                      <td className="px-3.5 py-1.5 font-sans">Employer ESIC (3.25% on {inr(livePreviewPr.esicWage)})</td>
                      <td className="px-3 py-1.5 text-right">{inr(livePreviewPr.esicEmployer)}</td>
                      <td className="px-3.5 py-1.5 text-right">{inr(livePreviewPr.esicEmployer * 12)}</td>
                    </tr>
                  )}
                  {livePreviewPr.lwfEmployer > 0 && (
                    <tr>
                      <td className="px-3.5 py-1.5 font-sans">Employer LWF ({activeCycle})</td>
                      <td className="px-3 py-1.5 text-right">₹{livePreviewPr.lwfEmployer}</td>
                      <td className="px-3.5 py-1.5 text-right">₹{livePreviewPr.lwfEmployer}</td>
                    </tr>
                  )}
                  <tr className="text-fuchsia-300 bg-fuchsia-500/5">
                    <td className="px-3.5 py-1.5 font-sans font-semibold">
                      Insurance Benefits ({insSummary.tags.join(' + ') || 'None Mapped'})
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
                  {(livePreviewPr.lwwProvision ?? 0) > 0 && (
                    <tr className="text-indigo-300">
                      <td className="px-3.5 py-1.5 font-sans font-semibold">
                        Leave With Wages (LWW) Provision
                      </td>
                      <td className="px-3 py-1.5 text-right font-bold">{inr(livePreviewPr.lwwProvision ?? 0)}</td>
                      <td className="px-3.5 py-1.5 text-right">{inr((livePreviewPr.lwwProvision ?? 0) * 12)}</td>
                    </tr>
                  )}
                  <tr className="bg-cyan-500/10 text-cyan-300 font-extrabold">
                    <td className="px-3.5 py-2 font-sans">Total Cost to Company (CTC = A + C)</td>
                    <td className="px-3 py-2 text-right">{inr(livePreviewPr.totalEmployerCTC)}</td>
                    <td className="px-3.5 py-2 text-right">{inr(livePreviewPr.totalEmployerCTC * 12)}</td>
                  </tr>
                </tbody>
              </table></div>
            </div>
            {/* Live Compliance Guardrail Alerts */}
            {belowMinWage && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-400 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Code on Wages Violation: Basic+DA ({inr(draft.salaryStructure.basic)}) is below {draft.state}{' '}
                {draft.skillLevel} Minimum Wage ({inr(minWageFloor)}).
              </div>
            )}
            {belowMandatoryHra && stateHraAct && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-300 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Mandatory State HRA Alert ({stateHraAct.actName}): HRA ({inr(draft.salaryStructure.hra)}) must be ≥ {inr(mandatoryHra)}.
              </div>
            )}
            {below51Ctc && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-400 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                CTC Policy Alert: Basic ({inr(draft.salaryStructure.basic)}) is {liveBasicPctCtc}% of CTC (Policy requires ≥51% of CTC).
              </div>
            )}
          </div>
        )}
        {/* ================================================================
            TAB 3: HQ-GOVERNED INSURANCE & LEAVE POLICY (LOCKED READ-ONLY)
            Exact parity with Associate 360° Insurance & Benefits + all leave rules
           ================================================================ */}
        {tab === 'leaves_insurance' && (() => {
          const employerLabel = agencyProfile.legalName || agencyProfile.tradeName || 'Apxio HQ';
          const policyModeLabel = hqLeavePolicy?.mode ?? 'State S&E Act';
          const matchedOffice =
            agencyOffices.find(
              (o) =>
                Boolean(draft.location) &&
                o.officeLabel.trim().toLowerCase() === draft.location.trim().toLowerCase()
            ) ?? agencyOffices.find((o) => o.state === draft.state);
          const officeScopeText = matchedOffice
            ? `${matchedOffice.officeLabel} (${draft.state})`
            : draft.state;
          const insItems = [
            insCfg.gmcEnabled && {
              title: 'Group Medical Cover (GMC)',
              detail: `${insCfg.gmcSumInsured} ${insCfg.gmcCoverageType} • Cashless hospitalization cover from DOJ`,
              monthly: Math.max(0, Math.round(insCfg.gmcPremium || 0)),
            },
            insCfg.gpaEnabled && {
              title: 'Group Personal Accident (GPA)',
              detail: '24×7 accidental death & permanent disability protection',
              monthly: Math.max(0, Math.round(insCfg.gpaPremium || 0)),
            },
            insCfg.ecEnabled && !isEsicApplicable && {
              title: 'Employee Compensation (EC)',
              detail: 'Statutory workplace injury cover (non-ESIC staff only)',
              monthly: Math.max(0, Math.round(insCfg.ecPremium || 0)),
            },
            insCfg.gtlEnabled && {
              title: 'Group Term Life (GTL)',
              detail: 'Group term life insurance benefit for nominated family members',
              monthly: Math.max(0, Math.round(insCfg.gtlPremium || 0)),
            },
          ].filter(Boolean) as { title: string; detail: string; monthly: number }[];
          const approvedUsage = getCoreUnifiedLeaveUsage(leaveEntries, leavesMap, draft.id);
          const clQuota = leavePol.clApplicable ? leavePol.casualLeaves : 0;
          const slQuota = leavePol.slApplicable ? leavePol.sickLeaves : 0;
          const elQuota = leavePol.elApplicable ? leavePol.earnedLeaves : 0;
          const optQuota = leavePol.optApplicable !== false ? leavePol.optionalLeaves ?? 2 : 0;
          const oplQuota = leavePol.oplApplicable !== false ? leavePol.otherPaidLeaves ?? 0 : 0;
          const mlQuotaDays = leavePol.mlApplicable ? leavePol.maternityWeeks * 7 : 0;
          const ptlQuotaDays = leavePol.ptlApplicable ? leavePol.paternityLeaves : 0;
          const clUsed = approvedUsage.CL;
          const slUsed = approvedUsage.SL;
          const elUsed = approvedUsage.EL;
          const optUsed = approvedUsage.OPT;
          const coUsed = approvedUsage.CO;
          const mlUsed = approvedUsage.ML;
          const ptlUsed = approvedUsage.PTL;
          const oplUsed = approvedUsage.OPL;
          const lopUsed = approvedUsage.LOP;
          const clBal = leavePol.clApplicable ? Math.max(0, clQuota - clUsed) : 0;
          const slBal = leavePol.slApplicable ? Math.max(0, slQuota - slUsed) : 0;
          const elBal = leavePol.elApplicable ? Math.max(0, elQuota - elUsed) : 0;
          const optBal = leavePol.optApplicable !== false ? Math.max(0, optQuota - optUsed) : 0;
          const oplBal = oplQuota > 0 ? Math.max(0, oplQuota - oplUsed) : 0;
          const mlBal = leavePol.mlApplicable ? Math.max(0, mlQuotaDays - mlUsed) : 0;
          const ptlBal = leavePol.ptlApplicable ? Math.max(0, ptlQuotaDays - ptlUsed) : 0;
          const totalAnnualQuota = clQuota + slQuota + elQuota + optQuota + oplQuota;
          const totalAnnualBal = clBal + slBal + elBal + optBal + oplBal;
          const isDefaultFallback = !hqInsurancePolicy || !hqLeavePolicy;
          const leaveCards: Array<{
            label: string;
            primary: string;
            primaryCls: string;
            subRight: string;
            desc: string;
            disabled?: boolean;
          }> = [
            {
              label: 'Casual Leave (CL)',
              primary: leavePol.clApplicable ? `${clBal}d` : 'N/A',
              primaryCls: leavePol.clApplicable ? 'text-emerald-400' : muted,
              subRight: leavePol.clApplicable ? `Used ${clUsed} / ${clQuota}d` : 'Not Applicable',
              desc: 'Personal / urgent absence (non-encashable)',
              disabled: !leavePol.clApplicable,
            },
            {
              label: 'Sick Leave (SL)',
              primary: leavePol.slApplicable ? `${slBal}d` : 'N/A',
              primaryCls: leavePol.slApplicable ? 'text-emerald-400' : muted,
              subRight: leavePol.slApplicable ? `Used ${slUsed} / ${slQuota}d` : 'Not Applicable',
              desc:
                (leavePol.slMedicalCertAfterDays ?? 0) > 0
                  ? `Medical recovery (cert after ${leavePol.slMedicalCertAfterDays}d)`
                  : 'Medical / health recovery leave',
              disabled: !leavePol.slApplicable,
            },
            {
              label: 'Earned Leave (EL)',
              primary: leavePol.elApplicable ? `${elBal}d` : 'N/A',
              primaryCls: leavePol.elApplicable ? 'text-emerald-400' : muted,
              subRight: leavePol.elApplicable ? `Used ${elUsed} / ${elQuota}d` : 'Not Applicable',
              desc: `Accrued privilege leave (CF≤${leavePol.maxCarryForwardEl}d, LE≤${leavePol.maxEncashmentDays}d)`,
              disabled: !leavePol.elApplicable,
            },
            {
              label: 'Optional Leave (OPT)',
              primary: leavePol.optApplicable !== false ? `${optBal}d` : 'N/A',
              primaryCls: leavePol.optApplicable !== false ? 'text-amber-400' : muted,
              subRight: leavePol.optApplicable !== false ? `Used ${optUsed} / ${optQuota}d` : 'Not Applicable',
              desc: 'Restricted / optional festival holiday balance',
              disabled: leavePol.optApplicable === false,
            },
            {
              label: 'Comp-Off (CO)',
              primary: leavePol.coApplicable ? `${coUsed}d` : 'N/A',
              primaryCls: leavePol.coApplicable ? 'text-cyan-400' : muted,
              subRight: leavePol.coApplicable ? 'YTD approved' : 'Disabled',
              desc: 'Earned from weekly-off / holiday work',
              disabled: !leavePol.coApplicable,
            },
            draft.gender === 'Female'
              ? {
                  label: 'Maternity Leave (ML)',
                  primary: leavePol.mlApplicable ? `${mlBal}d` : 'N/A',
                  primaryCls: leavePol.mlApplicable ? 'text-fuchsia-400' : muted,
                  subRight: leavePol.mlApplicable
                    ? `Used ${mlUsed} / ${mlQuotaDays}d (${leavePol.maternityWeeks}w)`
                    : 'Not Applicable',
                  desc: 'Statutory Maternity Benefit Act leave',
                  disabled: !leavePol.mlApplicable,
                }
              : {
                  label: 'Paternity Leave (PTL)',
                  primary: leavePol.ptlApplicable ? `${ptlBal}d` : 'N/A',
                  primaryCls: leavePol.ptlApplicable ? 'text-indigo-400' : muted,
                  subRight: leavePol.ptlApplicable ? `Used ${ptlUsed} / ${ptlQuotaDays}d` : 'Not Applicable',
                  desc: 'Parental support leave per HQ policy',
                  disabled: !leavePol.ptlApplicable,
                },
            {
              label: 'Other Paid Leave (OPL)',
              primary:
                leavePol.oplApplicable === false
                  ? 'N/A'
                  : oplQuota > 0
                  ? `${oplBal}d`
                  : `${oplUsed}d`,
              primaryCls: leavePol.oplApplicable === false ? muted : 'text-violet-400',
              subRight:
                leavePol.oplApplicable === false
                  ? 'Disabled'
                  : oplQuota > 0
                  ? `Used ${oplUsed} / ${oplQuota}d`
                  : 'YTD approved (no cap)',
              desc: 'Special approved paid leave (with note)',
              disabled: leavePol.oplApplicable === false,
            },
            {
              label: 'Loss of Pay (LOP)',
              primary: `${lopUsed}d`,
              primaryCls: 'text-amber-400',
              subRight: 'YTD unpaid days',
              desc: 'Unpaid absence days (deducted in payroll)',
            },
          ];
          const monthlyCaps = [
            ['CL / mo', leavePol.maxClPerMonth ?? 0],
            ['SL / mo', leavePol.maxSlPerMonth ?? 0],
            ['EL / mo', leavePol.maxElPerMonth ?? 0],
            ['OPT / mo', leavePol.maxOptPerMonth ?? 0],
            ['CO / mo', leavePol.maxCoPerMonth ?? 0],
            ['OPL / mo', leavePol.maxOplPerMonth ?? 0],
          ] as const;
          const cardBoxCls = dark
            ? 'bg-slate-950/60 border-cyan-500/20'
            : 'bg-white/80 border-cyan-200';
          return (
            <div className="space-y-4">
              {isDefaultFallback && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-[11px] text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    Showing baseline defaults until saved under{' '}
                    <strong>Integrations &amp; Data Vault → HQ &amp; Office Addresses → Insurance &amp; Leave Policy</strong>.
                  </span>
                </div>
              )}
              {/* CARD 1: HQ-GOVERNED GROUP INSURANCE (MATCHES ASSOCIATE 360°) */}
              <div className="rounded-2xl border border-fuchsia-500/35 bg-fuchsia-500/10 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-sm text-fuchsia-300 flex items-center gap-1.5">
                      <HeartPulse className="w-4 h-4 text-fuchsia-400" />
                      HQ-Governed Group Insurance — {employerLabel}
                    </div>
                    <p className={`text-[11px] mt-0.5 ${muted}`}>
                      100% Employer-Funded Benefit • Auto-synced from HQ &amp; Office Addresses • ₹0 deducted from Take-Home
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-fuchsia-500/40 bg-fuchsia-500/15 px-2.5 py-0.5 text-[10px] font-bold text-fuchsia-300">
                    <Lock className="w-3 h-3" /> Locked (HQ Policy)
                  </span>
                </div>
                {insItems.length === 0 ? (
                  <div className={`rounded-xl border p-3 text-xs ${bdr} ${muted}`}>
                    No group insurance policies are currently enabled under{' '}
                    <strong>HQ &amp; Office Addresses → Insurance &amp; Leave Policy</strong>.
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
                {insSummary.ecSuppressedByEsic && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                    <strong>EC Auto-Excluded:</strong> Member is covered under ESIC (≤{inr(esicLimit)} or active ESIC lock), so Employees&apos; Compensation (EC/WC) is suppressed to avoid double coverage.
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-fuchsia-500/20 text-xs">
                  <span className={`text-[11px] ${muted}`}>
                    Effective from DOJ (<strong className="font-mono">{draft.joiningDate}</strong>) • Included in Employer CTC
                  </span>
                  <span className="font-mono font-extrabold text-sm text-fuchsia-300">
                    Total: {inr(insSummary.total)}/mo ({inr(insSummary.total * 12)}/yr)
                  </span>
                </div>
              </div>
              {/* CARD 2: STANDARD LEAVE ENTITLEMENT, LIVE BALANCE & ALL RULES */}
              <div className="rounded-2xl border border-cyan-500/35 bg-cyan-500/10 p-4 space-y-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-sm text-cyan-300 flex items-center gap-1.5">
                      <CalendarDays className="w-4 h-4 text-cyan-400" />
                      Standard Leave Entitlement, Live Balance &amp; Rules — {employerLabel}
                    </div>
                    <p className={`text-[11px] mt-0.5 ${muted}`}>
                      Policy Basis: <strong>{policyModeLabel}</strong> • {officeScopeText} • Synced with Core Attendance, ESS &amp; F&amp;F EL Encashment
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-bold text-cyan-300">
                    <Lock className="w-3 h-3" /> Locked (HQ Policy)
                  </span>
                </div>
                {/* Live Balances Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {leaveCards.map((lc) => (
                    <div
                      key={lc.label}
                      className={`rounded-xl border p-3 space-y-1 ${cardBoxCls} ${lc.disabled ? 'opacity-60' : ''}`}
                    >
                      <div className="font-bold text-xs">{lc.label}</div>
                      <div className="flex items-baseline justify-between gap-1 font-mono">
                        <span className={`text-lg font-extrabold ${lc.primaryCls}`}>{lc.primary}</span>
                        <span className={`text-[10px] text-right ${muted}`}>{lc.subRight}</span>
                      </div>
                      <div className={`text-[10px] leading-snug ${muted}`}>{lc.desc}</div>
                    </div>
                  ))}
                </div>
                {/* Other Leave Rules & Policy Caps */}
                <div className={`rounded-xl border p-3.5 space-y-3 ${cardBoxCls}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-cyan-300">
                      Other Leave Rules &amp; Caps ({policyModeLabel} • {draft.state})
                    </span>
                    <span className={`text-[10px] ${muted}`}>
                      Edit centrally in Integrations &amp; Data Vault → HQ &amp; Office Addresses
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px]">
                    <div className={`rounded-lg border px-2.5 py-2 ${bdr}`}>
                      <div className={`text-[10px] ${muted}`}>Max EL Carry-Forward</div>
                      <div className="font-mono font-extrabold text-emerald-400 mt-0.5">
                        {leavePol.maxCarryForwardEl} Days
                      </div>
                    </div>
                    <div className={`rounded-lg border px-2.5 py-2 ${bdr}`}>
                      <div className={`text-[10px] ${muted}`}>Max LE (Encashment)</div>
                      <div className="font-mono font-extrabold text-emerald-400 mt-0.5">
                        {leavePol.maxEncashmentDays} Days
                      </div>
                    </div>
                    <div className={`rounded-lg border px-2.5 py-2 ${bdr}`}>
                      <div className={`text-[10px] ${muted}`}>LE Payout Schedule</div>
                      <div className="font-bold mt-0.5">
                        {leavePol.encashmentMode === 'JANUARY_PAYROLL'
                          ? 'Annual Jan Payroll'
                          : 'At Exit (F&F)'}
                      </div>
                    </div>
                    <div className={`rounded-lg border px-2.5 py-2 ${bdr}`}>
                      <div className={`text-[10px] ${muted}`}>Sandwich Rule</div>
                      <div className={`font-bold mt-0.5 ${leavePol.sandwichRuleEnabled ? 'text-amber-300' : muted}`}>
                        {leavePol.sandwichRuleEnabled ? 'Active (WO/H Counted)' : 'Off'}
                      </div>
                    </div>
                    <div className={`rounded-lg border px-2.5 py-2 ${bdr}`}>
                      <div className={`text-[10px] ${muted}`}>Max Consecutive CL</div>
                      <div className="font-mono font-bold mt-0.5">
                        {(leavePol.maxConsecutiveCl ?? 0) > 0 ? `${leavePol.maxConsecutiveCl} Days` : 'No Limit'}
                      </div>
                    </div>
                    <div className={`rounded-lg border px-2.5 py-2 ${bdr}`}>
                      <div className={`text-[10px] ${muted}`}>EL Advance Notice</div>
                      <div className="font-mono font-bold mt-0.5">
                        {(leavePol.minNoticeDaysEl ?? 0) > 0 ? `${leavePol.minNoticeDaysEl} Days` : 'No Limit'}
                      </div>
                    </div>
                    <div className={`rounded-lg border px-2.5 py-2 ${bdr}`}>
                      <div className={`text-[10px] ${muted}`}>SL Medical Cert After</div>
                      <div className="font-mono font-bold mt-0.5">
                        {(leavePol.slMedicalCertAfterDays ?? 0) > 0
                          ? `${leavePol.slMedicalCertAfterDays} Days`
                          : 'Not Required'}
                      </div>
                    </div>
                    <div className={`rounded-lg border px-2.5 py-2 ${bdr}`}>
                      <div className={`text-[10px] ${muted}`}>Gender Leave Rule</div>
                      <div className="font-mono font-bold mt-0.5">
                        {draft.gender === 'Female'
                          ? leavePol.mlApplicable
                            ? `ML ${leavePol.maternityWeeks}w`
                            : 'ML N/A'
                          : leavePol.ptlApplicable
                          ? `PTL ${leavePol.paternityLeaves}d`
                          : 'PTL N/A'}
                      </div>
                    </div>
                  </div>
                  {/* Monthly Capping Strip */}
                  <div className="pt-2 border-t border-inherit space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                      Monthly Capping Per Leave Type
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-[11px]">
                      {monthlyCaps.map(([capLabel, capVal]) => (
                        <div key={capLabel} className={`rounded-lg border px-2.5 py-1.5 ${bdr}`}>
                          <div className={`text-[10px] ${muted}`}>{capLabel}</div>
                          <div
                            className={`font-mono font-bold mt-0.5 ${
                              capVal > 0 ? 'text-amber-300' : muted
                            }`}
                          >
                            {capVal > 0 ? `≤ ${capVal}d/mo` : 'No Limit'}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-cyan-500/20 text-[11px]">
                  <span className={muted}>
                    OSH Code 2020: Annual EL eligibility triggers after <strong>180 working days</strong>
                  </span>
                  <span className="font-mono font-extrabold text-cyan-300">
                    Total Balance: {totalAnnualBal} / {totalAnnualQuota} Days
                  </span>
                </div>
              </div>
            </div>
          );
        })()}
        {/* ================================================================
            TAB 4: BANK & KYC (CHECKLISTS MOVED TO LETTER STUDIO & VAULT)
           ================================================================ */}
        {tab === 'kyc' && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className={`text-[10px] font-bold ${muted}`}>PAN Number (5L-4D-1L, 4th=P)</label>
                  <span className="inline-flex items-center gap-1.5">
                    {draft.panNumber && (
                      <PiiValue
                        kind="pan"
                        value={draft.panNumber}
                        className="text-[10px]"
                        onReveal={() => logAudit(activeUser.fullName, `Revealed PAN in Core 360° modal for ${draft.fullName}`)}
                      />
                    )}
                    <span className={`font-mono text-[10px] font-bold ${panClean && panCheck.valid ? 'text-emerald-400' : muted}`}>
                      {draft.panNumber.length}/10
                    </span>
                  </span>
                </div>
                <input
                  maxLength={10}
                  value={draft.panNumber}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      panNumber: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10),
                    })
                  }
                  placeholder="ABCPK1234F"
                  className={`w-full rounded-xl border px-3 py-2 font-mono uppercase ${inp}`}
                />
                {renderFieldStatus(
                  panClean,
                  panCheck.valid,
                  'Valid Individual PAN',
                  'Invalid PAN (e.g. ABCPK1234F — 4th char must be P)'
                )}
              </div>
              <div>
                <label className={fieldLabelCls}>Masked Aadhaar (DPDP Safe)</label>
                <input
                  value={draft.aadhaarMasked}
                  onChange={(e) => setDraft({ ...draft, aadhaarMasked: e.target.value })}
                  placeholder="XXXX-XXXX-XXXX"
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>EPF UAN (12 Numeric Digits)</label>
                <input
                  maxLength={12}
                  value={draft.uanNumber}
                  onChange={(e) => setDraft({ ...draft, uanNumber: digitsOnly(e.target.value, 12) })}
                  placeholder="101482910384"
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
                {renderFieldStatus(
                  uanClean,
                  uanCheck.valid,
                  'Valid 12-digit UAN',
                  `UAN must be 12 digits (${uanClean.length}/12)`
                )}
              </div>
              <div>
                <label className={fieldLabelCls}>EPF Member ID</label>
                <input
                  value={draft.pfMemberId || ''}
                  onChange={(e) => setDraft({ ...draft, pfMemberId: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>ESIC IP Number (blank if exempt)</label>
                <input
                  maxLength={10}
                  value={draft.esicNumber || ''}
                  onChange={(e) =>
                    setDraft({ ...draft, esicNumber: digitsOnly(e.target.value, 10) || null })
                  }
                  placeholder="10-digit IP number"
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Bank Account No. (9–18 Digits)</label>
                <input
                  maxLength={18}
                  value={draft.bankAccountNumber || ''}
                  onChange={(e) => {
                    const clean = digitsOnly(e.target.value, 18);
                    setDraft({
                      ...draft,
                      bankAccountNumber: clean,
                      bankAccountLast4: clean.slice(-4),
                    });
                  }}
                  placeholder="50100284719284"
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
                {renderFieldStatus(
                  bankClean,
                  bankCheck.valid,
                  'Valid Bank Account Number',
                  `Must be 9–18 digits (${bankClean.length} entered)`
                )}
              </div>
              <div>
                <label className={fieldLabelCls}>IFSC Code (11 Alphanumeric)</label>
                <input
                  maxLength={11}
                  value={draft.ifscCode}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      ifscCode: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 11),
                    })
                  }
                  placeholder="HDFC0000060"
                  className={`w-full rounded-xl border px-3 py-2 font-mono uppercase ${inp}`}
                />
                {renderFieldStatus(
                  ifscClean,
                  ifscCheck.valid,
                  'Valid IFSC Code',
                  'IFSC must be 11 chars (4 letters + 0 + 6 alphanumeric)'
                )}
              </div>
            </div>
            <div className={`rounded-xl border border-dashed p-3 text-[11px] ${bdr} ${muted}`}>
              <strong>Document &amp; Joining Kit Checklists:</strong> Track KYC/BGV document uploads &amp; verification inside{' '}
              <strong>Letter Studio &amp; Vault → Document Vault</strong>, and track the 5 statutory Joining Kit forms inside{' '}
              <strong>Letter Studio &amp; Vault → Joining Kit &amp; Absconding 3-7-9</strong>.
            </div>
          </div>
        )}
        {/* ================================================================
            TAB 5: FAMILY & NOMINEES
           ================================================================ */}
        {tab === 'family' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-bold text-[11px] flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-400" /> Family Dependents & Statutory Nominees (EPF Form 2 / Gratuity Form III)
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  totalNomineePct === 100
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-amber-500/15 text-amber-400'
                }`}
              >
                Nominee Share Total: {totalNomineePct}%
              </span>
            </div>
            {draft.familyMembers.length > 0 && (
              <div className="space-y-1.5">
                {draft.familyMembers.map((fm) => (
                  <div
                    key={fm.id}
                    className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${bdr}`}
                  >
                    <div>
                      <span className="font-bold">{fm.name}</span>{' '}
                      <span className={muted}>
                        ({fm.relationship} • DOB: {fm.dob})
                      </span>
                      {fm.isNominee && (
                        <span className="ml-2 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-400">
                          Nominee {fm.nomineePercent}%
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          familyMembers: p.familyMembers.filter((x) => x.id !== fm.id),
                        }))
                      }
                      className="text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className={`rounded-xl border p-3 grid gap-2 sm:grid-cols-5 items-end ${bdr}`}>
              <div>
                <label className={fieldLabelCls}>Name</label>
                <input
                  value={famForm.name}
                  onChange={(e) => setFamForm({ ...famForm, name: e.target.value })}
                  className={`w-full rounded-lg border px-2.5 py-1.5 text-xs ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Relation</label>
                <select
                  value={famForm.relationship}
                  onChange={(e) =>
                    setFamForm({ ...famForm, relationship: e.target.value as FamilyMember['relationship'] })
                  }
                  className={`w-full rounded-lg border px-2.5 py-1.5 text-xs ${inp}`}
                >
                  {(['Spouse', 'Father', 'Mother', 'Child', 'Sibling'] as const).map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={fieldLabelCls}>DOB</label>
                <DatePicker
                  value={famForm.dob}
                  onChange={(iso) => setFamForm({ ...famForm, dob: iso })}
                  dark={dark}
                  placeholder="DOB..."
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Nominee %</label>
                <NumberInput
                  value={famForm.nomineePercent}
                  onValueChange={(v) => setFamForm({ ...famForm, nomineePercent: v, isNominee: v > 0 })}
                  min={0}
                  max={100}
                  allowDecimal={false}
                  className={`w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs ${inp}`}
                />
              </div>
              <button
                type="button"
                onClick={addFamilyMember}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          </div>
        )}
        {/* Footer */}
        <div className={`flex justify-end gap-2 border-t pt-3 ${bdr}`}>
          <button
            type="button"
            onClick={onClose}
            className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-50 px-5 py-2 font-bold text-white shadow cursor-pointer"
          >
            {isEditing
              ? 'Save Changes'
              : draft.status === 'Pre-Joining'
              ? 'Save to Pre-Joining Queue'
              : 'Onboard & Mint APX ID'}
          </button>
        </div>
      </div>
    </Modal>
  );
};