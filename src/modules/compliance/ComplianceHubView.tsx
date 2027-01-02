import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  FolderArchive,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  IndianState,
  MinWagesTable,
  SkillLevel,
} from '../../types/hrms.types';
import {
  CYCLE_META,
  DEFAULT_MIN_WAGES_TABLE,
  LWF_RULES,
  MANDATORY_HRA_RULES,
  SKILL_LEVELS,
  STATES,
  getEpfoCeiling,
  getMandatoryHra,
  getTodayIso,
  parseCycle,
} from '../../config/statutory.config';
import { downloadFile, inr } from '../../engine/formatters';
import {
  buildEpfoEcrV2,
  buildEsicPortalCsv,
  buildLwfFormA1Csv,
  buildPrincipalEmployerAuditPack,
  buildStatePtCsv,
  buildTds24QCsv,
} from '../../engine/exporters.engine';
import { solveSalaryCalculation } from '../../engine/salaryCalculator.engine';
import { calcSuggestedBillRate, computePayroll } from '../../engine/payroll.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { useSalaryRevisionApprovals } from '../../services/approvals.store';
import { useMasterRules } from '../../services/masterRules.store';
import { evaluateHealthCheckupDueList, evaluateIsmwEligibleList } from '../../engine/nlcOshwc.engine';
import { ClraLicencesPanel } from './ClraLicencesPanel';
import { shouldShowClraTab } from '../../engine/essBulkExport.engine';
import { ComplianceFormTemplatesCard } from '../../components/shared/ComplianceFormTemplatesCard';
import { ComplianceRadarAndUpdatesPanel } from '../../components/shared/ComplianceRadarAndUpdatesPanel';
import { DpdpPrivacyPanel } from '../backup/DpdpPrivacyPanel';
import { consumeDeepLinkSubTab } from '../../utils/deepLinkNav';
import { InsuranceDeskPanel } from './InsuranceDeskPanel';
import { LiveCompliancePanel } from './LiveCompliancePanel';
import { useCoreTeamCycleContext } from '../coreTeam/useCoreTeamCycleContext';
import { useInternalStaff } from '../../services/internalStaff.store';
import { useConsultants } from '../../services/consultants.store';
import { buildConsultantPayoutCsv, computeConsultantPayout } from '../../engine/internalAndConsultant.engine';
import { NumberInput } from '../../components/ui/NumberInput';
export const ComplianceHubView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    currentCycleStatus,
    clients,
    setAssociates,
    resolvedAssociates,
    payrollRows,
    fnfLwdMap,
    compliance,
    setCompliance,
    minWagesConfig,
    setMinWagesConfig,
    agencyProfile,
    activeUser,
    raiseFlag,
    logAudit,
    effectivePermissions,
    toast,
  } = useWorkspace();
  const { card, bdr, muted, inp } = getThemeClasses(dark);
  const canSeeCompliance = effectivePermissions.canManageCompliance;
  const {
    resolvedMembers: coreResolvedMembers,
    payrollRows: corePayrollRows,
    fnfLwdMap: coreFnfLwdMap,
  } = useCoreTeamCycleContext();
  const { updateBundle: updateCoreStaffBundle } = useInternalStaff();
  const { advisors } = useConsultants();
  const [compScope, setCompScope] = useState<'all' | 'associates' | 'coreTeam'>('all');
  const scopedMembers = useMemo(() => {
    if (compScope === 'associates') return resolvedAssociates;
    if (compScope === 'coreTeam') return coreResolvedMembers;
    return [...resolvedAssociates, ...coreResolvedMembers];
  }, [compScope, resolvedAssociates, coreResolvedMembers]);
  const scopedPayrollRows = useMemo(() => {
    if (compScope === 'associates') return payrollRows;
    if (compScope === 'coreTeam') return corePayrollRows;
    return [...payrollRows, ...corePayrollRows];
  }, [compScope, payrollRows, corePayrollRows]);
  const scopedFnfLwdMap = useMemo(() => {
    if (compScope === 'associates') return fnfLwdMap;
    if (compScope === 'coreTeam') return coreFnfLwdMap;
    const merged = new Map<string, string>(fnfLwdMap);
    coreFnfLwdMap.forEach((v, k) => merged.set(k, v));
    return merged;
  }, [compScope, fnfLwdMap, coreFnfLwdMap]);
  const scopeLabel =
    compScope === 'all'
      ? 'Combined (Associates + Core Team)'
      : compScope === 'coreTeam'
      ? 'Core Team'
      : 'External Associates';
  const [hubTab, setHubTab] = useState<'radar' | 'exports' | 'wages' | 'lwf_challans' | 'dpdp' | 'clra' | 'insurance'>(() => {
    const dl = consumeDeepLinkSubTab('compliance');
    if (
      dl === 'radar' ||
      dl === 'exports' ||
      dl === 'wages' ||
      dl === 'lwf_challans' ||
      dl === 'dpdp' ||
      dl === 'clra' ||
      dl === 'insurance'
    ) {
      return dl;
    }
    return 'radar';
  });
  const [auditPackClientId, setAuditPackClientId] = useState<string>(clients[0]?.id ?? '');
  const [showAllStates, setShowAllStates] = useState(false);
  const [stateSearch, setStateSearch] = useState('');
  const [mwBulkOpen, setMwBulkOpen] = useState(false);
  const [shortfallModalOpen, setShortfallModalOpen] = useState(false);
  const [shortfallSearch, setShortfallSearch] = useState('');
  const [shortfallStateFilter, setShortfallStateFilter] = useState<'ALL' | IndianState>('ALL');
  const [shortfallPage, setShortfallPage] = useState(1);
  const [confirmAutoFixAll, setConfirmAutoFixAll] = useState(false);
  const [shortfallFixMode, setShortfallFixMode] = useState<'keep_ctc' | 'keep_gross' | 'keep_nth' | 'top_up'>('keep_ctc');
  const [requireClientApproval, setRequireClientApproval] = useState<boolean>(true);
  const { revisions: pendingSalRevList, enqueueSalaryRevisions } = useSalaryRevisionApprovals();
  const { rules: masterRules } = useMasterRules();
  const pendingClientRevCount = pendingSalRevList.filter((r) => r.status === 'Pending Client Approval').length;
  const [challanScope, setChallanScope] = useState<'cycle' | 'all'>('cycle');
  const [challanStatusFilter, setChallanStatusFilter] = useState<'ALL' | 'Pending' | 'Filed'>('ALL');
  const [challanSearch, setChallanSearch] = useState('');
  const [challanPage, setChallanPage] = useState(1);
  const [mwBulkCsv, setMwBulkCsv] = useState(
    STATES.map((st) => {
      const row = minWagesConfig.table[st] ?? DEFAULT_MIN_WAGES_TABLE[st];
      return `${st},${row.Unskilled},${row['Semi-Skilled']},${row.Skilled},${row['Highly Skilled']}`;
    }).join('\n')
  );
  const epfCeiling = getEpfoCeiling(activeCycle);
  const deployedStates = new Set<IndianState>(scopedMembers.map((a) => a.state));
  const visibleStates = STATES.filter((st) => {
    if (stateSearch.trim()) {
      return st.toLowerCase().includes(stateSearch.toLowerCase());
    }
    if (showAllStates || deployedStates.size === 0) return true;
    return deployedStates.has(st);
  });
  const runPortalExport = (res: ReturnType<typeof buildEpfoEcrV2>, label: string): void => {
    downloadFile(res.filename, res.content, res.mimeType);
    logAudit(activeUser.fullName, `Exported statutory file: ${label} (${res.filename}, ${res.rowCount} rows)`);
    if (res.warnings.length > 0) {
      toast(`${label} Exported (${res.warnings.length} Warnings)`, res.warnings[0], 'warning');
    } else {
      toast(`${label} Exported`, `${res.rowCount} validated rows downloaded.`);
    }
  };
  const impactedAssociates = scopedMembers
    .filter((a) => a.status !== 'Pre-Joining')
    .map((a) => {
      const basicDa = a.salaryStructure.basic;
      const floor = (minWagesConfig.table[a.state] ?? DEFAULT_MIN_WAGES_TABLE[a.state])[a.skillLevel];
      const mandHra = getMandatoryHra(a.state, basicDa);
      const hraShortfall = Math.max(0, mandHra - a.salaryStructure.hra);
      return {
        asc: a,
        basicDa,
        floor,
        shortfall: Math.max(0, floor - basicDa),
        mandHra,
        hraShortfall,
      };
    })
    .filter((x) => x.shortfall > 0 || x.hraShortfall > 0);
  const impactedStateSummary = useMemo(() => {
    const map = new Map<IndianState, number>();
    impactedAssociates.forEach((x) => {
      map.set(x.asc.state, (map.get(x.asc.state) ?? 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [impactedAssociates]);
  const filteredShortfalls = useMemo(() => {
    const q = shortfallSearch.trim().toLowerCase();
    return impactedAssociates.filter((x) => {
      if (shortfallStateFilter !== 'ALL' && x.asc.state !== shortfallStateFilter) return false;
      if (!q) return true;
      return `${x.asc.empCode} ${x.asc.fullName} ${x.asc.clientName} ${x.asc.state} ${x.asc.skillLevel}`
        .toLowerCase()
        .includes(q);
    });
  }, [impactedAssociates, shortfallSearch, shortfallStateFilter]);
  const SHORTFALL_PAGE_SIZE = 20;
  const shortfallTotalPages = Math.max(1, Math.ceil(filteredShortfalls.length / SHORTFALL_PAGE_SIZE));
  const safeShortfallPage = Math.min(shortfallPage, shortfallTotalPages);
  const pagedShortfalls = filteredShortfalls.slice(
    (safeShortfallPage - 1) * SHORTFALL_PAGE_SIZE,
    safeShortfallPage * SHORTFALL_PAGE_SIZE
  );
  const exportShortfallCsv = (): void => {
    if (impactedAssociates.length === 0) return;
    const headers = [
      'EmpCode',
      'FullName',
      'Client',
      'State',
      'SkillLevel',
      'CurrentBasic',
      'RequiredMW',
      'BasicShortfall',
      'CurrentHRA',
      'RequiredHRA',
      'HraShortfall',
    ];
    const lines = [
      headers.join(','),
      ...impactedAssociates.map((x) =>
        [
          x.asc.empCode,
          `"${x.asc.fullName.replace(/"/g, '""')}"`,
          `"${x.asc.clientName.replace(/"/g, '""')}"`,
          `"${x.asc.state}"`,
          `"${x.asc.skillLevel}"`,
          x.basicDa,
          x.floor,
          x.shortfall,
          x.asc.salaryStructure.hra,
          x.mandHra,
          x.hraShortfall,
        ].join(',')
      ),
    ];
    downloadFile(
      `Apxio_Wage_HRA_Shortfalls_${activeCycle.replace(/\s+/g, '_')}.csv`,
      lines.join('\r\n'),
      'text/csv'
    );
    toast('Shortfall Audit Exported', `Downloaded ${impactedAssociates.length} flagged associate row(s).`);
  };
  const autoFixShortfallAssociates = (targetIds: string[]): void => {
    const idSet = new Set(targetIds);
    const fixMap = new Map(
      impactedAssociates.filter((x) => idSet.has(x.asc.id)).map((x) => [x.asc.id, x])
    );
    if (fixMap.size === 0) return;
    const modeLabels: Record<typeof shortfallFixMode, string> = {
      keep_ctc: 'Keep CTC Same',
      keep_gross: 'Keep Gross Same',
      keep_nth: 'Keep Net Take-Home Same',
      top_up: 'Top-Up Salary',
    };
    let floorLiftedCount = 0;
    const immediateUpdates = new Map<
      string,
      { basic: number; hra: number; specialAllowance: number; monthlyGross: number; monthlyBillRate: number }
    >();
    const queuedForClient: Parameters<typeof enqueueSalaryRevisions>[0] = [];
    const queuedForInternalApproval: Array<{
      member: (typeof scopedMembers)[number];
      newBasic: number;
      newHra: number;
      newSpecial: number;
      newGross: number;
    }> = [];
    const coreIdSet = new Set(coreResolvedMembers.map((m) => m.id));
    scopedMembers.forEach((a) => {
      const hit = fixMap.get(a.id);
      if (!hit) return;
      const isCoreMember = coreIdSet.has(a.id) || a.clientId === 'INTERNAL';
      const cli = isCoreMember ? null : (clients.find((c) => c.id === a.clientId) ?? null);
      const customComps = a.salaryStructure.customComponents ?? [];
      const customSum = customComps.reduce((s, c) => s + (c.amount || 0), 0);
      let nextBasic = Math.max(a.salaryStructure.basic, hit.floor);
      let nextHra = Math.max(a.salaryStructure.hra, getMandatoryHra(a.state, nextBasic));
      let nextSpecial = a.salaryStructure.specialAllowance;
      let nextGross = nextBasic + nextHra + nextSpecial + customSum;
      if (shortfallFixMode === 'keep_gross') {
        const neededDelta =
          (nextBasic - a.salaryStructure.basic) + (nextHra - a.salaryStructure.hra);
        const absorbable = Math.min(a.salaryStructure.specialAllowance, Math.max(0, neededDelta));
        nextSpecial = Math.max(0, a.salaryStructure.specialAllowance - absorbable);
        nextGross = nextBasic + nextHra + nextSpecial + customSum;
        if (nextGross > a.monthlyGross) floorLiftedCount += 1;
      } else if (shortfallFixMode === 'keep_ctc' || shortfallFixMode === 'keep_nth') {
        const currPay = computePayroll(a, activeCycle, fnfLwdMap.get(a.id), minWagesConfig.table);
        const targetAmt =
          shortfallFixMode === 'keep_ctc' ? currPay.totalEmployerCTC : currPay.netTakeHome;
        const solved = solveSalaryCalculation({
          mode: shortfallFixMode === 'keep_ctc' ? 'ctc' : 'net',
          inputAmount: targetAmt,
          client: cli,
          state: a.state,
          skillLevel: a.skillLevel,
          engagementType: a.engagementType,
          gender: a.gender,
          pfOnActuals: a.pfOnActuals,
          epsEligible: a.epsEligible,
          lwfApplicable: a.lwfApplicable,
          includeConveyanceExclusion: false,
          basicBasis: 'gross',
          basicPercent: 51,
          enforceMinWageOnBasic: true,
          enforceMandatoryHra: true,
          includeBonus833: false,
          includeGratuity481: false,
          isPwd: Boolean(a.isPwd),
          cycle: activeCycle,
          minWagesTable: minWagesConfig.table,
          agencyState: agencyProfile.state,
        });
        nextBasic = Math.max(solved.payroll.basic, hit.floor);
        nextHra = Math.max(solved.payroll.hra, getMandatoryHra(a.state, nextBasic));
        nextSpecial = Math.max(0, solved.monthlyGross - nextBasic - nextHra - customSum);
        nextGross = nextBasic + nextHra + nextSpecial + customSum;
        if (shortfallFixMode === 'keep_ctc' && solved.effectiveEmployerCtc > currPay.totalEmployerCTC + 100) {
          floorLiftedCount += 1;
        }
      }
      const nextAsc = {
        ...a,
        monthlyGross: nextGross,
        salaryStructure: {
          ...a.salaryStructure,
          basic: nextBasic,
          hra: nextHra,
          specialAllowance: nextSpecial,
        },
      };
      const nextBill = cli
        ? shortfallFixMode === 'keep_ctc' && floorLiftedCount === 0
          ? a.monthlyBillRate
          : Math.max(
              a.monthlyBillRate,
              calcSuggestedBillRate(
                nextAsc,
                cli,
                activeCycle,
                fnfLwdMap.get(a.id),
                minWagesConfig.table
              )
            )
        : a.monthlyBillRate;
      const billIncreased = !isCoreMember && nextBill > a.monthlyBillRate;
      const coreCostIncreased = isCoreMember && nextGross > a.monthlyGross;
      if (requireClientApproval && coreCostIncreased) {
        queuedForInternalApproval.push({
          member: a,
          newBasic: nextBasic,
          newHra: nextHra,
          newSpecial: nextSpecial,
          newGross: nextGross,
        });
      } else if (requireClientApproval && billIncreased) {
        queuedForClient.push({
          clientId: a.clientId,
          clientName: a.clientName,
          associateId: a.id,
          empCode: a.empCode || a.applicationRef || 'EMP',
          associateName: a.fullName,
          state: a.state,
          skillLevel: a.skillLevel,
          effectiveCycle: activeCycle,
          modeLabel: modeLabels[shortfallFixMode],
          reason: `Statutory Minimum Wage / Mandatory HRA Revision (${activeCycle})`,
          requestedBy: activeUser.fullName,
          oldBasic: a.salaryStructure.basic,
          oldHra: a.salaryStructure.hra,
          oldSpecial: a.salaryStructure.specialAllowance,
          oldGross: a.monthlyGross,
          oldBillRate: a.monthlyBillRate,
          newBasic: nextBasic,
          newHra: nextHra,
          newSpecial: nextSpecial,
          newGross: nextGross,
          newBillRate: nextBill,
          billRateDelta: nextBill - a.monthlyBillRate,
        });
      } else {
        immediateUpdates.set(a.id, {
          basic: nextBasic,
          hra: nextHra,
          specialAllowance: nextSpecial,
          monthlyGross: nextGross,
          monthlyBillRate: nextBill,
        });
      }
    });
    if (immediateUpdates.size > 0) {
      setAssociates((prev) =>
        prev.map((a) => {
          const upd = immediateUpdates.get(a.id);
          if (!upd) return a;
          return {
            ...a,
            monthlyGross: upd.monthlyGross,
            monthlyBillRate: upd.monthlyBillRate,
            salaryStructure: {
              ...a.salaryStructure,
              basic: upd.basic,
              hra: upd.hra,
              specialAllowance: upd.specialAllowance,
            },
          };
        })
      );
      updateCoreStaffBundle((prev) => ({
        ...prev,
        staff: prev.staff.map((m) => {
          const upd = immediateUpdates.get(m.id);
          if (!upd) return m;
          return {
            ...m,
            monthlyGross: upd.monthlyGross,
            salaryStructure: {
              ...m.salaryStructure,
              basic: upd.basic,
              hra: upd.hra,
              specialAllowance: upd.specialAllowance,
            },
          };
        }),
      }));
    }
    if (queuedForClient.length > 0) {
      enqueueSalaryRevisions(queuedForClient);
    }
    if (queuedForInternalApproval.length > 0) {
      queuedForInternalApproval.forEach(({ member, newBasic, newHra, newSpecial, newGross }) => {
        raiseFlag({
          channel: 'Internal Flag',
          category: 'Salary / Budget Exception Needed',
          priority: 'Urgent',
          title: `Core Team MW/HRA Salary Revision Approval: ${member.fullName} (${member.empCode || member.applicationRef || 'CORE'})`,
          description: `Mode: ${modeLabels[shortfallFixMode]} (${activeCycle}) • Basic ${inr(member.salaryStructure.basic)} → ${inr(newBasic)}, HRA ${inr(member.salaryStructure.hra)} → ${inr(newHra)}, Special ${inr(member.salaryStructure.specialAllowance)} → ${inr(newSpecial)}, Gross ${inr(member.monthlyGross)} → ${inr(newGross)} (+${inr(newGross - member.monthlyGross)}). Routed for Super Admin / HR Head approval before applying.`,
          assignedToRole: 'HR Head',
          linkedModule: 'coreTeam',
          linkedEntityRef: member.empCode || member.id,
          linkedEntityName: member.fullName,
          clientName: 'Apxio Internal',
        });
      });
    }
    logAudit(
      activeUser.fullName,
      `MW/HRA Auto-Fix (${modeLabels[shortfallFixMode]}): applied ${immediateUpdates.size} immediately, routed ${queuedForClient.length} to Client Portal, routed ${queuedForInternalApproval.length} Core Team revision(s) to Super Admin / HR Head (${activeCycle})`
    );
    setConfirmAutoFixAll(false);
    const totalRouted = queuedForClient.length + queuedForInternalApproval.length;
    toast(
      queuedForInternalApproval.length > 0 && queuedForClient.length === 0
        ? `Routed ${queuedForInternalApproval.length} to Super Admin / HR Head`
        : totalRouted > 0
        ? `Routed ${totalRouted} Revision(s) for Approval`
        : `Shortfalls Fixed (${modeLabels[shortfallFixMode]})`,
      queuedForInternalApproval.length > 0 && queuedForClient.length === 0
        ? `Raised ${queuedForInternalApproval.length} Urgent approval flag(s) to Super Admin / HR Head in Support & Escalations${
            immediateUpdates.size > 0 ? ` • applied ${immediateUpdates.size} cost-neutral fix(es) immediately.` : '.'
          }`
        : totalRouted > 0
        ? `${immediateUpdates.size} applied immediately • ${queuedForClient.length} routed to Client Portal & ${queuedForInternalApproval.length} Core Team routed to Super Admin / HR Head.`
        : floorLiftedCount > 0
        ? `Updated ${immediateUpdates.size} member(s). Note: ${floorLiftedCount} required minimum statutory floor lift.`
        : `Restructured ${immediateUpdates.size} member(s) cleanly under "${modeLabels[shortfallFixMode]}" mode.`
    );
  };
  const isChallanForCycle = (act: string, dueDate: string, cycle: string): boolean => {
    if (act.toLowerCase().includes(cycle.toLowerCase())) return true;
    const { monthIndex, year } = parseCycle(cycle);
    const dueMonth = monthIndex === 12 ? 1 : monthIndex + 1;
    const dueYear = monthIndex === 12 ? year + 1 : year;
    const prefix = `${dueYear}-${String(dueMonth).padStart(2, '0')}`;
    return Boolean(dueDate && dueDate.startsWith(prefix));
  };
  const filteredChallans = useMemo(() => {
    const q = challanSearch.trim().toLowerCase();
    return compliance.filter((c) => {
      if (challanScope === 'cycle' && !isChallanForCycle(c.act, c.dueDate, activeCycle)) return false;
      if (challanStatusFilter !== 'ALL' && c.status !== challanStatusFilter) return false;
      if (!q) return true;
      return `${c.act} ${c.jurisdiction} ${c.dueDate} ${c.challanRef}`.toLowerCase().includes(q);
    });
  }, [compliance, challanScope, activeCycle, challanStatusFilter, challanSearch]);
  const CHALLAN_PAGE_SIZE = 15;
  const challanTotalPages = Math.max(1, Math.ceil(filteredChallans.length / CHALLAN_PAGE_SIZE));
  const safeChallanPage = Math.min(challanPage, challanTotalPages);
  const pagedChallans = filteredChallans.slice(
    (safeChallanPage - 1) * CHALLAN_PAGE_SIZE,
    safeChallanPage * CHALLAN_PAGE_SIZE
  );
  const updateSingleWage = (st: IndianState, sk: SkillLevel, rawVal: string): void => {
    const val = Math.max(0, Math.round(Number(rawVal) || 0));
    if (val <= 0) return;
    setMinWagesConfig((prev) => ({
      ...prev,
      lastUpdatedBy: `${activeUser.fullName} (Inline)`,
      table: {
        ...prev.table,
        [st]: { ...(prev.table[st] ?? DEFAULT_MIN_WAGES_TABLE[st]), [sk]: val },
      },
    }));
    logAudit(activeUser.fullName, `Updated Minimum Wage (${st} • ${sk}) to ${inr(val)}`);
  };
  const simulateGazetteVdaCheck = (): void => {
    const draftTable = {} as MinWagesTable;
    STATES.forEach((st) => {
      const curr = minWagesConfig.table[st] ?? DEFAULT_MIN_WAGES_TABLE[st];
      draftTable[st] = {
        Unskilled: Math.round(curr.Unskilled * 1.045),
        'Semi-Skilled': Math.round(curr['Semi-Skilled'] * 1.045),
        Skilled: Math.round(curr.Skilled * 1.045),
        'Highly Skilled': Math.round(curr['Highly Skilled'] * 1.045),
      };
    });
    setMinWagesConfig((prev) => ({
      ...prev,
      pendingDraft: {
        table: draftTable,
        effectiveDate: '2027-04-01',
        gazetteRef: 'PAN-INDIA-VDA-APR-2027-REV',
        sourceNote: 'Staged +4.5% Half-Yearly VDA Revision (Isolated Draft — Requires Manager Approval)',
      },
    }));
    toast(
      'Staged VDA Draft Ready',
      'Review the pending Apr 2027 VDA update below and click Activate to apply safely.'
    );
  };
  const renderCompScopeSwitch = () => (
    <div
      className={`inline-flex flex-wrap items-center gap-1 rounded-2xl border p-1 mb-2 ${
        dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
      }`}
    >
      {(
        [
          ['all', `All Employees — Combined Filing (${resolvedAssociates.length + coreResolvedMembers.length})`],
          ['associates', `External Associates (${resolvedAssociates.length})`],
          ['coreTeam', `Core Team Only (${coreResolvedMembers.length})`],
        ] as const
      ).map(([k, lbl]) => (
        <button
          key={k}
          type="button"
          onClick={() => {
            setCompScope(k);
            if (!shouldShowClraTab(k) && hubTab === 'clra') {
              setHubTab('exports');
            }
          }}
          className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
            compScope === k
              ? 'bg-indigo-600 text-white shadow-sm'
              : `${muted} hover:text-indigo-400`
          }`}
        >
          {lbl}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">
            Statutory Compliance Hub
          </h1>
          <PageInfoPopover
            dark={dark}
            summary={`2026 Labour Codes • EPF Cap ${inr(epfCeiling)} (₹${Math.round(epfCeiling * 0.12)}) • ≥51% CTC Basic • MH/WB HRA`}
            items={[
              '1-Click Principal Employer Monthly Compliance Audit Packs & Portal-Ready ECR v2.0 / ESIC / PT / TDS 24Q exports',
              'Calendar-aware Pan-India LWF Form A-1 Register & editable State Minimum Wages / VDA Master',
              '4-Mode Minimum Wage & HRA Auto-Fix (Keep CTC, Keep Gross, Keep Net, or Top-Up) — use Topbar Calculator for instant quotes',
              'Automatic Code on Wages Sec 2(y), MH/WB 5% Mandatory HRA & ESIC cliff guardrails',
            ]}
          />
        </div>
        {renderCompScopeSwitch()}
      </div>
      <div className="flex flex-wrap items-center justify-start gap-2">
        <div className={`flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar items-center gap-1 rounded-xl border p-1 max-w-full ${bdr}`}>
          {canSeeCompliance && (
            <>
              <button
                type="button"
                onClick={() => setHubTab('radar')}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  hubTab === 'radar'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : muted
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" /> Live Radar &amp; Gazette
              </button>
              <button
                type="button"
                onClick={() => setHubTab('exports')}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  hubTab === 'exports'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : muted
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" /> Registers &amp; Form Templates
              </button>
              <button
                type="button"
                onClick={() => setHubTab('wages')}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  hubTab === 'wages'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : muted
                }`}
              >
                <Scale className="w-3.5 h-3.5" /> Min Wages &amp; VDA
                {impactedAssociates.length > 0 && (
                  <span className="rounded-full bg-rose-500 px-1.5 py-0.2 text-[9px] font-extrabold text-white">
                    {impactedAssociates.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setHubTab('lwf_challans')}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  hubTab === 'lwf_challans'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : muted
                }`}
              >
                <FileText className="w-3.5 h-3.5" /> Statutory Filings
              </button>
              <button
                type="button"
                onClick={() => setHubTab('dpdp')}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  hubTab === 'dpdp'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : muted
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" /> DPDP &amp; Breach Console
              </button>
              {shouldShowClraTab(compScope) && (
                <button
                  type="button"
                  onClick={() => setHubTab('clra')}
                  className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    hubTab === 'clra'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : muted
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" /> CLRA Licences
                </button>
              )}
              <button
                type="button"
                onClick={() => setHubTab('insurance')}
                className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  hubTab === 'insurance'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : muted
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" /> Insurance Desk (GMC / TPA)
              </button>
            </>
          )}
        </div>
      </div>
      {/* ====================================================================
          TAB 1: COMPLIANCE, LWF & EDITABLE MINIMUM WAGES
         ==================================================================== */}
      {!canSeeCompliance && (
        <div className={`rounded-2xl border border-dashed p-10 text-center text-xs ${card} ${muted}`}>
          Statutory Compliance Hub is restricted to Compliance &amp; Super Admin roles. Use the <strong>Calculator icon</strong> in the top bar for instant salary quotes.
        </div>
      )}
      {canSeeCompliance && hubTab === 'radar' && (
        <div className="space-y-5">
          <ComplianceRadarAndUpdatesPanel
            dark={dark}
            cycle={activeCycle}
            filings={compliance}
            associates={scopedMembers}
            payrollRows={scopedPayrollRows}
            onToast={(title, desc) => toast(title, desc)}
          />
        </div>
      )}
      {canSeeCompliance && hubTab === 'dpdp' && (
        <div className={`rounded-2xl border p-4 ${card}`}>
          <DpdpPrivacyPanel dark={dark} />
        </div>
      )}
      {canSeeCompliance && hubTab === 'exports' && (
        <div className="space-y-5">
          <ComplianceFormTemplatesCard
            dark={dark}
            onToast={(title, desc) => toast(title, desc)}
          />
          <div className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 ${card}`}>
            <div className="space-y-1">
              <div className="text-sm font-extrabold flex items-center gap-2 text-indigo-400">
                <FolderArchive className="w-4 h-4" /> Principal Employer Monthly Compliance Audit Pack
              </div>
              <p className={`text-xs ${muted}`}>
                1-Click bundle for client invoice clearance: Form B Wage Register, Attendance Muster, Filtered EPFO ECR v2.0, ESIC &amp; Bank Proof.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {clients.length === 0 ? (
                <span className={`text-xs font-semibold ${muted}`}>Onboard a client to generate Audit Packs</span>
              ) : (
                <>
                  <select
                    value={clients.some((c) => c.id === auditPackClientId) ? auditPackClientId : clients[0].id}
                    onChange={(e) => setAuditPackClientId(e.target.value)}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold outline-none ${inp}`}
                  >
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  <button
                    onClick={() => {
                      const cli = clients.find((c) => c.id === auditPackClientId) ?? clients[0];
                      const pack = buildPrincipalEmployerAuditPack(
                        cli,
                        resolvedAssociates,
                        payrollRows,
                        compliance,
                        activeCycle,
                        currentCycleStatus,
                        agencyProfile
                      );
                      downloadFile(pack.filename, pack.content, pack.mimeType);
                      logAudit(activeUser.fullName, `Exported Principal Employer Audit Pack for ${cli.name} (${activeCycle}: ${pack.filename})`);
                      toast('Audit Pack Downloaded', `Generated compliance pack for ${cli.name} (${activeCycle}).`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Download Audit Pack
                  </button>
                </>
              )}
            </div>
          </div>
          {(() => {
            const activePool = scopedMembers.filter((a) => a.status !== 'Pre-Joining' && a.category !== 'NAPS Apprentice');
            const uanOk = activePool.filter((a) => (a.uanNumber || '').replace(/\D/g, '').length === 12).length;
            const panOk = activePool.filter((a) => /^[A-Z]{5}[0-9]{4}[A-Z]$/.test((a.panNumber || '').trim().toUpperCase())).length;
            const esicPool = activePool.filter((a) => Boolean(a.esicNumber));
            const esicOk = esicPool.filter((a) => (a.esicNumber || '').replace(/\D/g, '').length >= 10).length;
            const healthDue = evaluateHealthCheckupDueList({ associates: scopedMembers, todayIso: getTodayIso(), rules: masterRules });
            const ismwEligible = evaluateIsmwEligibleList({ associates: scopedMembers, homeState: agencyProfile.state, rules: masterRules });
            const activeCount = activePool.length;
            const grcRequired = activeCount >= masterRules.oshwcFlags.grcWorkerThreshold;
            const standingOrdersReq = activeCount >= masterRules.oshwcFlags.standingOrderWorkerThreshold;
            return (
              <div className={`rounded-2xl border px-4 py-2.5 flex flex-wrap items-center gap-2 text-[11px] font-mono ${card}`}>
                <span className={`font-sans font-extrabold mr-1 ${muted}`}>Pre-Export Readiness:</span>
                <span className={`rounded-full px-2.5 py-0.5 font-bold ${uanOk === activePool.length ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-300'}`}>
                  UAN Ready: {uanOk}/{activePool.length}
                </span>
                <span className={`rounded-full px-2.5 py-0.5 font-bold ${panOk === activePool.length ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-300'}`}>
                  PAN Ready: {panOk}/{activePool.length}
                </span>
                <span className={`rounded-full px-2.5 py-0.5 font-bold ${esicOk === esicPool.length ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-300'}`}>
                  ESIC IP Ready: {esicOk}/{esicPool.length}
                </span>
                <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 font-bold text-indigo-300">
                  OSH Health ({masterRules.regulatoryOps.annualHealthCheckMinAge}+): {healthDue.length}
                </span>
                <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 font-bold text-cyan-300">
                  ISMW (≤{inr(masterRules.oshwcFlags.ismwWageCeilingInr)}): {ismwEligible.length}
                </span>
                <span className={`rounded-full px-2.5 py-0.5 font-bold ${grcRequired ? 'bg-amber-500/15 text-amber-300' : 'bg-slate-500/15 text-slate-400'}`}>
                  GRC (≥{masterRules.oshwcFlags.grcWorkerThreshold}): {grcRequired ? 'Active' : 'Exempt'}
                </span>
                <span className={`rounded-full px-2.5 py-0.5 font-bold ${standingOrdersReq ? 'bg-amber-500/15 text-amber-300' : 'bg-slate-500/15 text-slate-400'}`}>
                  Standing Orders (≥{masterRules.oshwcFlags.standingOrderWorkerThreshold}): {standingOrdersReq ? 'Required' : 'Exempt'}
                </span>
              </div>
            );
          })()}
          <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${card}`}>
            <div>
              <div className="text-sm font-extrabold">
                Portal-Ready Statutory Upload Files ({activeCycle} • {scopeLabel})
              </div>
              <p className={`text-xs ${muted}`}>
                Single-entity employer filings (EPFO ECR v2.0, ESIC 6-col, State PT, TDS 24Q) + Independent Advisor TDS 26Q (Sec. 194J)
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => runPortalExport(buildEpfoEcrV2(scopedPayrollRows, scopedMembers, activeCycle), `EPFO ECR v2.0 — ${scopeLabel}`)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
              >
                <Download className="w-3.5 h-3.5 text-cyan-400" /> EPFO ECR v2.0 (.txt)
              </button>
              <button
                onClick={() =>
                  runPortalExport(buildEsicPortalCsv(scopedPayrollRows, scopedMembers, activeCycle, scopedFnfLwdMap), `ESIC 6-Col — ${scopeLabel}`)
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" /> ESIC 6-Col (.csv)
              </button>
              <button
                onClick={() => runPortalExport(buildStatePtCsv(scopedPayrollRows, scopedMembers, activeCycle), `State PT — ${scopeLabel}`)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
              >
                <Download className="w-3.5 h-3.5 text-amber-400" /> State PT (.csv)
              </button>
              <button
                onClick={() => runPortalExport(buildTds24QCsv(scopedPayrollRows, scopedMembers, activeCycle), `TDS 24Q — ${scopeLabel}`)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
              >
                <Download className="w-3.5 h-3.5 text-fuchsia-400" /> TDS 24Q (.csv)
              </button>
              <button
                onClick={() => {
                  const activeAdvisors = advisors.filter((a) => a.status !== 'Exited');
                  if (activeAdvisors.length === 0) {
                    toast('No Active Advisors', 'Add independent advisors under Advisors to export 194J / 26Q.', 'warning');
                    return;
                  }
                  const previews = activeAdvisors.map((a) => computeConsultantPayout(a, activeCycle));
                  const csv = buildConsultantPayoutCsv(previews, activeCycle);
                  downloadFile(`TDS_26Q_194J_${csv.filename}`, csv.content, 'text/csv;charset=utf-8;');
                  logAudit(activeUser.fullName, `Exported Advisor TDS 26Q (194J) sheet (${activeCycle}, ${previews.length} advisors)`);
                  toast('TDS 26Q (194J) Exported', `${previews.length} independent advisor(s) downloaded.`);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
              >
                <Download className="w-3.5 h-3.5 text-indigo-400" /> TDS 26Q / 194J (Advisors)
              </button>
            </div>
          </div>
          <LiveCompliancePanel dark={dark} scopedAssociates={scopedMembers} scopedPayrollRows={scopedPayrollRows} scopeLabel={scopeLabel} />
        </div>
      )}
      {/* TAB 2: MINIMUM WAGES & VDA MASTER */}
      {canSeeCompliance && hubTab === 'wages' && (
        <div className="space-y-4">
          <div className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 text-xs ${card}`}>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAllStates(false)}
                className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                  !showAllStates ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                }`}
              >
                Active Deployment States ({deployedStates.size})
              </button>
              <button
                type="button"
                onClick={() => setShowAllStates(true)}
                className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                  showAllStates ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                }`}
              >
                All India ({STATES.length} States &amp; UTs)
              </button>
            </div>
            <input
              value={stateSearch}
              onChange={(e) => setStateSearch(e.target.value)}
              placeholder="Search any state / UT..."
              className={`w-56 rounded-lg border px-2.5 py-1.5 outline-none ${inp}`}
            />
          </div>
          <div className={`rounded-2xl border p-5 space-y-4 ${card}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-sm font-extrabold text-amber-400">
                  Editable Minimum Wages &amp; VDA Master (Checked Against Basic + DA)
                </div>
                <p className={`text-xs ${muted}`}>
                  Active Gazette: <strong className="font-mono">{minWagesConfig.gazetteRef}</strong> • Effective:{' '}
                  <strong className="font-mono">{minWagesConfig.effectiveDate}</strong> • Updated by:{' '}
                  {minWagesConfig.lastUpdatedBy}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={simulateGazetteVdaCheck}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 px-3 py-1.5 text-xs font-bold text-amber-400 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Check Gazette VDA Feed (Staged)
                </button>
                <button
                  onClick={() => setMwBulkOpen(true)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-400" /> Bulk CSV Update
                </button>
              </div>
            </div>
            {minWagesConfig.pendingDraft && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-extrabold text-amber-300">
                    Pending Staged VDA Update: {minWagesConfig.pendingDraft.gazetteRef} (Effective{' '}
                    {minWagesConfig.pendingDraft.effectiveDate})
                  </div>
                  <div className={muted}>{minWagesConfig.pendingDraft.sourceNote}</div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setMinWagesConfig((prev) => ({ ...prev, pendingDraft: null }))}
                    className={`rounded-lg border px-3 py-1.5 font-bold cursor-pointer ${bdr}`}
                  >
                    Discard
                  </button>
                  <button
                    onClick={() => {
                      const draft = minWagesConfig.pendingDraft!;
                      setMinWagesConfig({
                        table: draft.table,
                        effectiveDate: draft.effectiveDate,
                        gazetteRef: draft.gazetteRef,
                        lastUpdatedBy: `${activeUser.fullName} (Gazette Sync)`,
                        pendingDraft: null,
                      });
                      logAudit(activeUser.fullName, `Activated Staged Gazette VDA Update (${draft.gazetteRef}, effective ${draft.effectiveDate})`);
                      toast('Minimum Wages Activated', `Applied ${draft.gazetteRef} across Payroll, Associate 360° & Calculator.`);
                    }}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 font-bold text-white cursor-pointer"
                  >
                    Review &amp; Activate
                  </button>
                </div>
              </div>
            )}
            {impactedAssociates.length > 0 ? (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-rose-400 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {impactedAssociates.length} Associate(s) Flagged for Minimum Wage or Mandatory State HRA Shortfall
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={exportShortfallCsv}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${bdr} text-rose-200 hover:bg-rose-500/20`}
                    >
                      <Download className="w-3 h-3" /> Export CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShortfallPage(1);
                        setShortfallModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1 text-[11px] font-bold text-white cursor-pointer"
                    >
                      Inspect Shortfalls ({impactedAssociates.length})
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                  <span className={`font-sans ${muted}`}>By State:</span>
                  {impactedStateSummary.slice(0, 8).map(([st, cnt]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setShortfallStateFilter(st);
                        setShortfallPage(1);
                        setShortfallModalOpen(true);
                      }}
                      className="rounded bg-rose-500/20 hover:bg-rose-500/30 px-2 py-0.5 text-rose-200 font-bold cursor-pointer"
                    >
                      {st}: {cnt}
                    </button>
                  ))}
                  {impactedStateSummary.length > 8 && (
                    <span className={muted}>+{impactedStateSummary.length - 8} more state(s)</span>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400 font-semibold">
                ✓ All confirmed associates meet their State Basic+DA Minimum Wage &amp; Mandatory HRA floors.
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="py-2 pr-3">State</th>
                    {SKILL_LEVELS.map((sk) => (
                      <th key={sk} className="py-2 px-2">{sk} (₹/mo)</th>
                    ))}
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {visibleStates.map((st) => {
                    const row = minWagesConfig.table[st] ?? DEFAULT_MIN_WAGES_TABLE[st];
                    return (
                      <tr key={st}>
                        <td className="py-2 pr-3 font-bold">
                          {st}{' '}
                          {MANDATORY_HRA_RULES[st] && (
                            <span className="ml-1 rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-400">
                              +5% Min HRA
                            </span>
                          )}
                        </td>
                        {SKILL_LEVELS.map((sk) => (
                          <td key={sk} className="py-2 px-2">
                            <NumberInput
                              min={5000}
                              step={100}
                              value={row[sk]}
                              onValueChange={(__num) => updateSingleWage(st, sk, String(__num))}
                              className={`w-24 rounded-lg border px-2 py-1 font-mono ${inp}`}
                            />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {/* TAB 4: CLRA LABOUR LICENCE & SITE HEADCOUNT COMPLIANCE */}
      {canSeeCompliance && shouldShowClraTab(compScope) && hubTab === 'clra' && <ClraLicencesPanel dark={dark} scopedAssociates={scopedMembers} compScope={compScope} scopeLabel={scopeLabel} />}
      {canSeeCompliance && hubTab === 'insurance' && <InsuranceDeskPanel dark={dark} />}
      {/* TAB 3: LWF REGISTER & STATUTORY CHALLAN FILINGS */}
      {canSeeCompliance && hubTab === 'lwf_challans' && (
        <div className="space-y-4">
          <div className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 text-xs ${card}`}>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAllStates(false)}
                className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                  !showAllStates ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                }`}
              >
                Active Deployment States ({deployedStates.size})
              </button>
              <button
                type="button"
                onClick={() => setShowAllStates(true)}
                className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                  showAllStates ? 'bg-indigo-600 text-white' : `border ${bdr} ${muted}`
                }`}
              >
                All India ({STATES.length} States &amp; UTs)
              </button>
            </div>
            <input
              value={stateSearch}
              onChange={(e) => setStateSearch(e.target.value)}
              placeholder="Search any state / UT..."
              className={`w-56 rounded-lg border px-2.5 py-1.5 outline-none ${inp}`}
            />
          </div>
          <div className={`rounded-2xl border p-5 space-y-3 ${card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-extrabold text-cyan-400">
                  State-Wise LWF Compliance &amp; Form A-1 Register ({activeCycle})
                </div>
                <p className={`text-xs ${muted}`}>
                  Calendar-aware Pan-India LWF rules with Muster-Roll &amp; NAPS Apprentice exemptions.
                </p>
              </div>
              <button
                onClick={() => runPortalExport(buildLwfFormA1Csv(scopedPayrollRows, activeCycle), `LWF Form A-1 — ${scopeLabel}`)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export LWF Form A-1 (.csv)
              </button>
            </div>
            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              <div className="max-h-80 overflow-y-auto overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`sticky top-0 z-10 border-b ${bdr} ${dark ? 'bg-slate-900' : 'bg-slate-100'} ${muted}`}>
                    <tr>
                      <th className="px-3.5 py-2.5">State / UT</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Rate (EE / ER)</th>
                      <th className="px-3 py-2.5 text-center">Eligible Staff</th>
                      <th className="px-3 py-2.5 text-right">Total Payable</th>
                      <th className="px-3.5 py-2.5">Due Schedule</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                    {visibleStates.map((st) => {
                      const rule = LWF_RULES[st];
                      const stRows = scopedPayrollRows.filter((r) => r.state === st);
                      const activeInCycle = rule.months.includes(CYCLE_META[activeCycle].monthIndex);
                      const eeSum = stRows.reduce((s, r) => s + r.lwfEmployee, 0);
                      const erSum = stRows.reduce((s, r) => s + r.lwfEmployer, 0);
                      const totalSum = eeSum + erSum;
                      const eligibleCount = stRows.filter((r) => r.lwfEmployee > 0 || r.lwfEmployer > 0).length;
                      return (
                        <tr key={st} className="hover:bg-indigo-500/5">
                          <td className="px-3.5 py-2 font-bold">{st}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                activeInCycle ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-500/15 text-slate-400'
                              }`}
                            >
                              {activeInCycle ? 'Due This Cycle' : rule.freq}
                            </span>
                          </td>
                          <td className={`px-3 py-2 font-mono text-[11px] ${muted}`}>
                            EE ₹{rule.ee} / ER ₹{rule.er}
                          </td>
                          <td className="px-3 py-2 text-center font-mono">
                            {eligibleCount}/{stRows.length}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-extrabold text-cyan-400">
                            ₹{totalSum.toFixed(totalSum % 1 === 0 ? 0 : 2)}
                            <span className={`ml-1 font-normal text-[10px] ${muted}`}>
                              (EE ₹{eeSum} + ER ₹{erSum})
                            </span>
                          </td>
                          <td className={`px-3.5 py-2 text-[10px] ${muted}`}>{rule.dueLabel}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <div className={`rounded-2xl border overflow-hidden ${card}`}>
            <div className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2.5 ${bdr}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold text-indigo-400">
                  Statutory Challan Filings ({filteredChallans.length})
                </span>
                <div className={`inline-flex rounded-lg border p-0.5 text-[11px] ${bdr}`}>
                  <button
                    type="button"
                    onClick={() => {
                      setChallanScope('cycle');
                      setChallanPage(1);
                    }}
                    className={`rounded-lg px-2.5 py-1 font-bold cursor-pointer ${
                      challanScope === 'cycle' ? 'bg-indigo-600 text-white' : muted
                    }`}
                  >
                    {activeCycle} Only
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChallanScope('all');
                      setChallanPage(1);
                    }}
                    className={`rounded-lg px-2.5 py-1 font-bold cursor-pointer ${
                      challanScope === 'all' ? 'bg-indigo-600 text-white' : muted
                    }`}
                  >
                    All History ({compliance.length})
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className={`w-3.5 h-3.5 absolute left-2.5 top-2 ${muted}`} />
                  <input
                    value={challanSearch}
                    onChange={(e) => {
                      setChallanSearch(e.target.value);
                      setChallanPage(1);
                    }}
                    placeholder="Search Act, State or TRRN..."
                    className={`w-48 rounded-lg border pl-8 pr-2.5 py-1 text-xs outline-none ${inp}`}
                  />
                </div>
                <select
                  aria-label="Filter Challan Status"
                  value={challanStatusFilter}
                  onChange={(e) => {
                    setChallanStatusFilter(e.target.value as 'ALL' | 'Pending' | 'Filed');
                    setChallanPage(1);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs outline-none ${inp}`}
                >
                  <option value="ALL">All Statuses</option>
                  <option value="Pending">Pending</option>
                  <option value="Filed">Filed</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={`border-b ${bdr} ${muted}`}>
                  <tr>
                    <th className="px-4 py-3">Act</th>
                    <th className="px-4 py-3">Jurisdiction</th>
                    <th className="px-4 py-3">Due</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Ref</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                  {pagedChallans.length === 0 ? (
                    <tr>
                      <td colSpan={6} className={`px-4 py-8 text-center ${muted}`}>
                        {challanScope === 'cycle'
                          ? `No statutory challans recorded for ${activeCycle}. Switch to "All History" to view other cycles.`
                          : 'No matching statutory challan filings found.'}
                      </td>
                    </tr>
                  ) : (
                    pagedChallans.map((c) => (
                      <tr key={c.id} className="hover:bg-indigo-500/5">
                        <td className="px-4 py-3 font-bold">{c.act}</td>
                        <td className="px-4 py-3">{c.jurisdiction}</td>
                        <td className="px-4 py-3 font-mono">{c.dueDate}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold">{inr(c.amount)}</td>
                        <td className="px-4 py-3 font-mono">{c.challanRef}</td>
                        <td className="px-4 py-3 text-right">
                          {c.status === 'Filed' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Filed
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                const trrn = `TRRN-${Math.floor(100000 + Math.random() * 899999)}`;
                                setCompliance((p) =>
                                  p.map((x) =>
                                    x.id === c.id
                                      ? { ...x, status: 'Filed', challanRef: trrn }
                                      : x
                                  )
                                );
                                logAudit(activeUser.fullName, `Marked statutory challan Filed: ${c.act} (${c.jurisdiction}, Ref: ${trrn})`);
                              }}
                              className="rounded bg-indigo-500/15 px-2.5 py-1 font-bold text-indigo-400 cursor-pointer"
                            >
                              Mark Filed
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {challanTotalPages > 1 && (
              <div className={`px-4 py-2.5 border-t flex items-center justify-between text-[11px] ${bdr}`}>
                <span className={muted}>
                  Showing {(safeChallanPage - 1) * CHALLAN_PAGE_SIZE + 1}–
                  {Math.min(safeChallanPage * CHALLAN_PAGE_SIZE, filteredChallans.length)} of{' '}
                  {filteredChallans.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeChallanPage <= 1}
                    onClick={() => setChallanPage((p) => Math.max(1, p - 1))}
                    className={`rounded-lg border px-2.5 py-1 font-bold disabled:opacity-40 cursor-pointer ${bdr}`}
                  >
                    Prev
                  </button>
                  <span className="font-mono px-1">
                    {safeChallanPage} / {challanTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeChallanPage >= challanTotalPages}
                    onClick={() => setChallanPage((p) => Math.min(challanTotalPages, p + 1))}
                    className={`rounded-lg border px-2.5 py-1 font-bold disabled:opacity-40 cursor-pointer ${bdr}`}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {mwBulkOpen && (
        <Modal
          title="Bulk Update State Minimum Wages (CSV)"
          subtitle="State, Unskilled, Semi-Skilled, Skilled, Highly Skilled (Strict Positive-Number Validation)"
          onClose={() => setMwBulkOpen(false)}
          dark={dark}
        >
          <textarea
            rows={7}
            value={mwBulkCsv}
            onChange={(e) => setMwBulkCsv(e.target.value)}
            className={`w-full rounded-xl border p-3 font-mono outline-none ${inp}`}
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setMwBulkOpen(false)} className={`rounded-xl border px-4 py-2 cursor-pointer ${bdr}`}>Cancel</button>
            <button
              onClick={() => {
                const nextTable: MinWagesTable = { ...minWagesConfig.table };
                let validRows = 0;
                const errors: string[] = [];
                mwBulkCsv
                  .split('\n')
                  .map((l) => l.trim())
                  .filter((l) => l && !l.toLowerCase().startsWith('state,'))
                  .forEach((line, idx) => {
                    const [stRaw, u, ss, sk, hs] = line.split(',').map((s) => s.trim());
                    if (!STATES.includes(stRaw as IndianState)) {
                      errors.push(`Line ${idx + 1}: Unknown state "${stRaw}"`);
                      return;
                    }
                    const nums = [Number(u), Number(ss), Number(sk), Number(hs)];
                    if (nums.some((n) => !Number.isFinite(n) || n < 5000)) {
                      errors.push(`Line ${idx + 1}: Invalid wage numbers for ${stRaw}`);
                      return;
                    }
                    nextTable[stRaw as IndianState] = {
                      Unskilled: Math.round(nums[0]),
                      'Semi-Skilled': Math.round(nums[1]),
                      Skilled: Math.round(nums[2]),
                      'Highly Skilled': Math.round(nums[3]),
                    };
                    validRows += 1;
                  });
                if (errors.length > 0 || validRows === 0) {
                  toast('Validation Failed — Active Table Kept Safe', errors[0] ?? 'No valid rows found.', 'warning');
                  return;
                }
                setMinWagesConfig((prev) => ({
                  ...prev,
                  table: nextTable,
                  lastUpdatedBy: `${activeUser.fullName} (Bulk CSV)`,
                }));
                logAudit(activeUser.fullName, `Bulk updated Minimum Wages via CSV (${validRows} state rows)`);
                setMwBulkOpen(false);
                toast('Minimum Wages Updated', `Validated & applied ${validRows} state rows.`);
              }}
              className="rounded-xl bg-indigo-600 px-4 py-2 font-bold text-white cursor-pointer"
            >
              Validate &amp; Apply
            </button>
          </div>
        </Modal>
      )}
      {shortfallModalOpen && (
        <Modal
          title={`Minimum Wage & Mandatory HRA Shortfalls (${filteredShortfalls.length})`}
          subtitle="Paginated enterprise audit list — filter by state or export CSV for bulk salary revision"
          onClose={() => setShortfallModalOpen(false)}
          dark={dark}
          maxW="max-w-4xl"
        >
          <div className="space-y-3 text-xs">
            {/* 4-Mode Restructure Selector */}
            <div className={`rounded-xl border p-3 space-y-2 ${bdr}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-extrabold text-indigo-400">
                  Auto-Fix Restructure Mode:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['keep_ctc', 'Keep CTC Same'],
                      ['keep_gross', 'Keep Gross Same'],
                      ['keep_nth', 'Keep Net (NTH) Same'],
                      ['top_up', 'Top-Up Salary'],
                    ] as const
                  ).map(([m, lbl]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setShortfallFixMode(m);
                        setConfirmAutoFixAll(false);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer transition ${
                        shortfallFixMode === m
                          ? 'bg-emerald-600 text-white shadow'
                          : `border ${bdr} ${muted} hover:text-indigo-400`
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className={`text-[10px] ${muted}`}>
                {shortfallFixMode === 'keep_ctc' &&
                  'Budget-Neutral: Re-solves at current Employer CTC by shifting Special Allowance into Basic & Mandatory HRA (keeps Client Bill Rate unchanged unless current CTC is mathematically below the statutory floor).'}
                {shortfallFixMode === 'keep_gross' &&
                  'Gross-Neutral: Shifts Special Allowance into Basic & Mandatory HRA first; tops up Gross only if Special Allowance hits ₹0 and Gross is still below MW + HRA.'}
                {shortfallFixMode === 'keep_nth' &&
                  'Take-Home Protected: Re-solves so the associate’s in-hand Net Pay does not drop even if higher Basic increases Employee EPF.'}
                {shortfallFixMode === 'top_up' &&
                  'Statutory Pass-Through: Keeps Special Allowance untouched and adds the full MW / Mandatory HRA shortfall on top of Gross, CTC & Client Bill Rate.'}
              </div>
              <label className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-inherit cursor-pointer">
                <span className="inline-flex items-center gap-2 font-semibold text-cyan-400">
                  <input
                    type="checkbox"
                    checked={requireClientApproval}
                    onChange={(e) => setRequireClientApproval(e.target.checked)}
                  />
                  Route cost-increasing revisions for formal approval before applying (Client Portal for Associates • Super Admin / HR Head for Core Team)
                </span>
                {pendingClientRevCount > 0 && (
                  <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                    {pendingClientRevCount} Pending Client Sign-Off
                  </span>
                )}
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className={`w-3.5 h-3.5 absolute left-2.5 top-2 ${muted}`} />
                  <input
                    value={shortfallSearch}
                    onChange={(e) => {
                      setShortfallSearch(e.target.value);
                      setShortfallPage(1);
                    }}
                    placeholder="Search ID, Name, Client..."
                    className={`w-56 rounded-lg border pl-8 pr-2.5 py-1.5 text-xs outline-none ${inp}`}
                  />
                </div>
                <select
                  aria-label="Filter Shortfalls by State"
                  value={shortfallStateFilter}
                  onChange={(e) => {
                    setShortfallStateFilter(e.target.value as 'ALL' | IndianState);
                    setShortfallPage(1);
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inp}`}
                >
                  <option value="ALL">All States ({impactedAssociates.length})</option>
                  {impactedStateSummary.map(([st, cnt]) => (
                    <option key={st} value={st}>
                      {st} ({cnt})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {filteredShortfalls.length > 0 && (
                  confirmAutoFixAll ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => autoFixShortfallAssociates(filteredShortfalls.map((x) => x.asc.id))}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                      >
                        Confirm Fix {filteredShortfalls.length}?
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAutoFixAll(false)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${bdr}`}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmAutoFixAll(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Auto-Fix All ({filteredShortfalls.length})
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={exportShortfallCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </button>
              </div>
            </div>
            <div className={`rounded-xl border overflow-hidden ${bdr}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b ${bdr} ${muted}`}>
                    <tr>
                      <th className="px-3 py-2.5">Associate</th>
                      <th className="px-3 py-2.5">Client &amp; State</th>
                      <th className="px-3 py-2.5 text-right">Basic vs MW</th>
                      <th className="px-3 py-2.5 text-right">HRA vs Min</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'} font-mono`}>
                    {pagedShortfalls.map((item) => (
                      <tr key={item.asc.id}>
                        <td className="px-3 py-2 font-sans">
                          <div className="font-bold">{item.asc.fullName}</div>
                          <div className={`font-mono text-[10px] ${muted}`}>
                            {item.asc.empCode} • {item.asc.skillLevel}
                          </div>
                        </td>
                        <td className="px-3 py-2 font-sans">
                          <div className="font-semibold">{item.asc.clientName}</div>
                          <div className={`text-[10px] ${muted}`}>{item.asc.state}</div>
                        </td>
                        <td className="px-3 py-2 text-right">
                          {item.shortfall > 0 ? (
                            <span className="text-rose-400 font-bold">
                              {inr(item.basicDa)} &lt; {inr(item.floor)} (-{inr(item.shortfall)})
                            </span>
                          ) : (
                            <span className="text-emerald-400">OK</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {item.hraShortfall > 0 ? (
                            <span className="text-amber-300 font-bold">
                              {inr(item.asc.salaryStructure.hra)} &lt; {inr(item.mandHra)}
                            </span>
                          ) : (
                            <span className="text-emerald-400">OK</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-sans">
                          <button
                            type="button"
                            onClick={() => autoFixShortfallAssociates([item.asc.id])}
                            className="rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 px-2.5 py-1 text-[10px] font-bold text-emerald-300 cursor-pointer"
                          >
                            Auto-Fix
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            {shortfallTotalPages > 1 && (
              <div className="flex items-center justify-between text-[11px]">
                <span className={muted}>
                  Page {safeShortfallPage} of {shortfallTotalPages} ({filteredShortfalls.length} rows)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeShortfallPage <= 1}
                    onClick={() => setShortfallPage((p) => Math.max(1, p - 1))}
                    className={`rounded-lg border px-2.5 py-1 font-bold disabled:opacity-40 cursor-pointer ${bdr}`}
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={safeShortfallPage >= shortfallTotalPages}
                    onClick={() => setShortfallPage((p) => Math.min(shortfallTotalPages, p + 1))}
                    className={`rounded-lg border px-2.5 py-1 font-bold disabled:opacity-40 cursor-pointer ${bdr}`}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}
    </>
  );
};