import React, { useMemo, useState } from 'react';
import {
  Trash2,
  Layers,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  FileCheck,
  FileSpreadsheet,
  FileText,
  Flag,
  LayoutGrid,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Table2,
  Upload,
  UserCheck,
  Wallet,
} from 'lucide-react';
import type { FnfRecord } from '../../types/hrms.types';
import { addWorkingDaysIso, getTodayIso } from '../../config/statutory.config';
import { computeFnfTwoClockSla } from '../../engine/fnfSla.engine';
import { buildFnfFilename } from '../../engine/fileNaming';
import { consumeDeepLinkSubTab } from '../../utils/deepLinkNav';
import { downloadFile, inr } from '../../engine/formatters';
import {
  autoFetchFnf,
  buildRecoveryDemandNoticeText,
  calcFnf,
  evaluateSourcingClawback,
  fnfStatementText,
  isFnfEligibleForSettlement,
  isSixDeptNocComplete,
} from '../../engine/fnf.engine';
import { renderAutoFilledLetter } from '../../engine/documents.engine';
import { buildBrandedFnfHtml, buildBrandedLetterHtml, openBrandedPrintWindow } from '../../engine/brandedPrint.engine';
import { getThemeClasses, useWorkspace } from '../../store/WorkspaceContext';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { DatePicker } from '../../components/ui/DatePicker';
import { KpiCard } from '../../components/ui/KpiCard';
import { Modal } from '../../components/ui/Modal';
import { PageInfoPopover } from '../../components/ui/PageInfoPopover';
import { StatusPill } from '../../components/ui/StatusPill';
import { useFnfActions } from './useFnfActions';
import {
  useIssuedAssets,
  useResignations,
  addDaysToIso,
  useReplacementCases,
} from '../../services/ops.store';
import { useRequisitions } from '../../services/requisitions.store';
import { buildFnfNetPaySheet } from '../../engine/netPaySheet.engine';
import { NetPaySheetReviewModal } from '../../components/ui/NetPaySheetReviewModal';
import { SelectedStreamInvoiceModal } from '../billing/SelectedStreamInvoiceModal';
import { NumberInput } from '../../components/ui/NumberInput';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { SmartBulkUploadModal } from '../../components/ui/SmartBulkUploadModal';
import { isCoreTeamApprover } from '../../config/rbac.config';
import { CoreTeamFnfPanel } from '../coreTeam/CoreTeamOpsPanels';
import {
  FNF_BULK_SCHEMA,
  parseBoolCell,
  parseDateCell,
  parseNumCell,
} from '../../engine/flexibleCsv.engine';

type FnfTabKey = 'all' | 'resignations' | 'replacements' | 'track1' | 'noc' | 'settled';

const NOC_DEPARTMENTS: {
  key: 'clientNocCleared' | 'assetCleared' | 'idCardReturned' | 'opsCleared' | 'financeCleared' | 'hrCleared';
  label: string;
  desc: string;
}[] = [
  { key: 'clientNocCleared', label: '1. Client Reporting Manager (KT)', desc: 'Knowledge transfer & handover sign-off' },
  { key: 'assetCleared', label: '2. IT Assets (Laptop / Charger)', desc: 'Hardware returned in working condition' },
  { key: 'idCardReturned', label: '3. Admin / Security (ID & Badges)', desc: 'Client access badge & Apxio ID returned' },
  { key: 'opsCleared', label: '4. Operations (Uniforms / Keys)', desc: 'Field kit, uniforms, lockers & site keys' },
  { key: 'financeCleared', label: '5. Finance (Advances / Imprest)', desc: 'Salary advances, imprest & expense claims reconciled' },
  { key: 'hrCleared', label: '6. HR / Compliance (Notice Status)', desc: 'Notice served/waived/buyout & exit formalities' },
];

const getNocClearedCount = (rec: FnfRecord): number => {
  const flags = [
    rec.clientNocCleared,
    rec.assetCleared,
    rec.idCardReturned,
    rec.opsCleared ?? true,
    rec.financeCleared ?? true,
    rec.hrCleared ?? true,
  ];
  return flags.filter(Boolean).length;
};

export const FnfSettlementView: React.FC<{ dark: boolean }> = ({ dark }) => {
  const {
    activeCycle,
    clients,
    associates,
    claims,
    fnfs,
    setFnfs,
    invoices,
    setNotes,
    letterTemplates,
    minWagesConfig,
    advances,
    leavesMap,
    getClientBillingOffice,
    activeUser,
    mintNoteNo,
    mintRequisitionCode,
    logAudit,
    effectivePermissions,
    toast,
  } = useWorkspace();
  const { initiateFnfExit, settleFnfCases, raiseRecoveryFlag } = useFnfActions();
  const { getPendingAssetsForAssociate } = useIssuedAssets();
  const { card, bdr, muted, inp } = getThemeClasses(dark);

  const confirmedAssociates = associates.filter(
    (a) => a.status !== 'Pre-Joining' && a.status !== 'Exited'
  );
  const exitPool = confirmedAssociates.length > 0 ? confirmedAssociates : associates;

  const [fnfScope, setFnfScope] = useState<'associates' | 'coreTeam'>('associates');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [fnfTab, setFnfTab] = useState<FnfTabKey>(() => {
    const dl = consumeDeepLinkSubTab('fnf');
    if (dl === 'all' || dl === 'resignations' || dl === 'replacements' || dl === 'track1' || dl === 'noc' || dl === 'settled') {
      return dl;
    }
    return 'all';
  });
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 180);
  const [clientFilter, setClientFilter] = useState('ALL');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [selFnfIds, setSelFnfIds] = useState<string[]>([]);
  const [selInvModalOpen, setSelInvModalOpen] = useState(false);

  const twoClockSlaSummary = useMemo(() => {
    const todayIso = getTodayIso();
    let wageBreached = 0;
    let wageDueSoon = 0;
    let gratuityBreached = 0;
    let gratuityDueSoon = 0;
    fnfs.forEach((rec) => {
      const sla = computeFnfTwoClockSla({
        exitDateIso: rec.lastWorkingDay,
        todayIso,
        wagesSettled: Boolean(rec.earnedWagesSettled || rec.status === 'Settled'),
        gratuityApplicable: Boolean(rec.gratuityApplicable),
        gratuitySettled: rec.status === 'Settled',
      });
      if (sla.wageClockStatus === 'BREACHED') wageBreached += 1;
      else if (sla.wageClockStatus === 'DUE_SOON') wageDueSoon += 1;
      if (sla.gratuityClockStatus === 'BREACHED') gratuityBreached += 1;
      else if (sla.gratuityClockStatus === 'DUE_SOON') gratuityDueSoon += 1;
    });
    return { wageBreached, wageDueSoon, gratuityBreached, gratuityDueSoon };
  }, [fnfs]);

  const handleBulkDeleteFnfs = (): void => {
    if (selFnfIds.length === 0) return;
    const selected = fnfs.filter((f) => selFnfIds.includes(f.id));
    const deletable = selected.filter((f) => f.status !== 'Settled' && !f.billedInvoiceNo);
    const skipped = selected.length - deletable.length;
    if (deletable.length === 0) {
      toast(
        'Cannot Delete Settled / Billed F&F',
        'Settled or already-billed F&F records are preserved for statutory audit compliance.',
        'warning'
      );
      return;
    }
    const delSet = new Set(deletable.map((f) => f.id));
    setFnfs((prev) => prev.filter((f) => !delSet.has(f.id)));
    logAudit(
      activeUser.fullName,
      `Deleted ${deletable.length} unsettled F&F case(s): ${deletable.map((f) => f.empCode || f.fullName).join(', ')}`
    );
    toast(
      'F&F Cases Deleted',
      skipped > 0
        ? `Deleted ${deletable.length} F&F case(s); protected ${skipped} Settled/Billed case(s).`
        : `Deleted ${deletable.length} F&F case(s).`,
      'warning'
    );
    setSelFnfIds([]);
  };

  const [editFnfId, setEditFnfId] = useState<string | null>(null);
  const [viewFnfId, setViewFnfId] = useState<string | null>(null);
  const [nocModalId, setNocModalId] = useState<string | null>(null);
  const [exParteReason, setExParteReason] = useState<string>('');
  const [exParteRef, setExParteRef] = useState<string>('');
  const [initFnfOpen, setInitFnfOpen] = useState(false);
  const [bulkFnf, setBulkFnf] = useState<{ open: boolean; csv: string }>({ open: false, csv: '' });
  const [fnfSheetOpen, setFnfSheetOpen] = useState(false);
  const [smartFnfBulkOpen, setSmartFnfBulkOpen] = useState(false);
  const { resignations, updateResignations } = useResignations();
  const { replacements, updateReplacements } = useReplacementCases();
  const { updateRequisitions } = useRequisitions();
  const [linkRepModalId, setLinkRepModalId] = useState<string | null>(null);
  const [linkRepAscId, setLinkRepAscId] = useState<string>('');

  const startFreeReplacement = (
    rec: FnfRecord,
    cli: typeof clients[number],
    tenureDays: number
  ): void => {
    const existing = replacements.find((r) => r.replacesAssociateId === rec.associateId);
    if (existing) {
      setFnfTab('replacements');
      toast('Replacement Already Open', `Tracking case already exists for ${rec.fullName}.`, 'warning');
      return;
    }
    const asc = associates.find((a) => a.id === rec.associateId);
    const today = getTodayIso();
    const gDays = cli.replacementGuaranteeDays;
    updateReplacements((prev) => [
      {
        id: `rep-${Date.now()}`,
        replacesAssociateId: rec.associateId,
        replacesEmpCode: rec.empCode,
        replacesName: rec.fullName,
        fnfId: rec.id,
        clientId: cli.id,
        clientName: cli.name,
        role: asc?.role ?? 'Staffing Associate',
        tenureDays,
        guaranteeDays: gDays,
        guaranteeDeadline: addDaysToIso(today, Math.max(15, gDays)),
        openedOn: today,
        status: 'Open',
      },
      ...prev,
    ]);
    // Auto-create an Urgent Free-Replacement REQ in ATS Tracker so recruiters start immediately
    const reqCode = mintRequisitionCode(today);
    updateRequisitions((prev) => [
      {
        id: `req-rep-${Date.now()}`,
        reqCode,
        clientId: cli.id,
        clientName: cli.name,
        roleTitle: asc?.role ?? 'Staffing Associate',
        location: asc?.location ?? cli.workLocations[0]?.label ?? 'Client Site',
        openings: 1,
        budgetMonthlyCtc: Math.round((asc?.monthlyGross ?? 25_000) * 1.15),
        budgetNote: `Free Replacement for ${rec.fullName} (${rec.empCode}) — exited at ${tenureDays}d (< ${gDays}d guarantee)`,
        priority: 'Urgent',
        targetDate: addDaysToIso(today, 15),
        status: 'Open',
        isFreeReplacement: true,
        replacesEmpCode: rec.empCode,
        createdOn: today,
      },
      ...prev,
    ]);
    logAudit(
      activeUser.fullName,
      `Auto-raised Urgent Free Replacement REQ ${reqCode} in ATS for early exit ${rec.fullName} (${rec.empCode})`
    );
    setFnfTab('replacements');
    toast(
      `Free Replacement REQ ${reqCode} Created`,
      `Opened in ATS Hiring Requests & Replacement Pipeline for ${rec.fullName} (${cli.name}).`
    );
  };
  const [selResignIds, setSelResignIds] = useState<string[]>([]);

  const pendingResignList = useMemo(
    () =>
      resignations.filter(
        (r) =>
          r.status !== 'F&F Created' &&
          r.status !== 'Revoked' &&
          r.status !== 'Client Rejected' &&
          (clientFilter === 'ALL' || r.clientId === clientFilter)
      ),
    [resignations, clientFilter]
  );

  const convertResignationsToFnf = (ids: string[]): void => {
    const chosen = resignations.filter(
      (r) =>
        ids.includes(r.id) &&
        r.status !== 'F&F Created' &&
        (r.status === 'Client Approved' || activeUser.role === 'Super Admin')
    );
    if (chosen.length === 0) {
      toast(
        'No Eligible Resignations',
        'Wait for Client Approval (or switch to Super Admin to override).',
        'warning'
      );
      return;
    }
    const createdIds = new Map<string, string>();
    chosen.forEach((req) => {
      const cc = req.clientClearance;
      const lwd = cc?.confirmedLwd || req.proposedLwd || getTodayIso();
      const auto = autoFetchFnf(
        req.associateId,
        lwd,
        associates,
        clients,
        claims,
        minWagesConfig.table,
        advances,
        leavesMap
      );
      const fnfId = `fnf-res-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const newRec: FnfRecord = {
        id: fnfId,
        associateId: req.associateId,
        empCode: req.empCode,
        fullName: req.associateName,
        clientName: req.clientName,
        exitReason: cc?.exitReason ?? req.exitReason,
        exitMode: cc?.exitMode ?? 'Clean Exit',
        lastWorkingDay: lwd,
        workedDaysInExitMonth: cc?.workedDaysInExitMonth ?? auto.worked,
        unavailedLeaveDays: cc?.overrideUnavailedEl ? cc.unavailedLeaveDays : auto.accruedEL,
        leaveAutoFetched: !cc?.overrideUnavailedEl,
        noticeShortfallDays: cc?.noticeShortfallDays ?? 0,
        noticeRecoveryWaived: cc?.noticeRecoveryWaived ?? true,
        additionalRecovery: cc?.additionalRecovery ?? 0,
        additionalRecoveryReason: cc?.additionalRecoveryReason ?? '',
        unpaidAdvanceRecovery: auto.unpaidAdvances,
        bonusApplicable: cc?.bonusApplicable ?? auto.bonusApp,
        bonusAmount: (cc?.bonusApplicable ?? auto.bonusApp) ? auto.bonusAmt : 0,
        gratuityApplicable: cc?.gratuityApplicable ?? auto.gratApp,
        yearsOfService: auto.years,
        pendingReimbursements: auto.linkedReimb,
        earnedWagesDueDate: auto.earnedWagesDueStr,
        earnedWagesSettled: false,
        fnfDueDate: auto.dueStr,
        assetCleared: cc?.assetCleared ?? false,
        clientNocCleared: cc?.clientNocCleared ?? false,
        idCardReturned: cc?.idCardReturned ?? false,
        opsCleared: cc?.opsCleared ?? false,
        financeCleared: auto.unpaidAdvances === 0,
        hrCleared: true,
        status: 'In Progress',
      };
      initiateFnfExit(newRec);
      createdIds.set(req.id, fnfId);
    });

    updateResignations((prev) =>
      prev.map((r) =>
        createdIds.has(r.id) ? { ...r, status: 'F&F Created', linkedFnfId: createdIds.get(r.id) } : r
      )
    );
    setSelResignIds([]);
    setFnfTab('all');
    toast(
      'Bulk F&F Cases Created',
      `Converted ${createdIds.size} approved resignation(s) into Two-Track F&F records.`
    );
  };

  const [fnfInitForm, setFnfInitForm] = useState({
    associateId: exitPool[0]?.id ?? '',
    exitReason: 'Resignation' as FnfRecord['exitReason'],
    exitMode: 'Clean Exit' as NonNullable<FnfRecord['exitMode']>,
    lastWorkingDay: getTodayIso(),
    noticeShortfallDays: 0,
    additionalRecovery: 0,
    additionalRecoveryReason: '',
  });

  const baseFilteredFnfs = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const selectedClientName =
      clientFilter !== 'ALL' ? clients.find((c) => c.id === clientFilter)?.name : null;

    return fnfs.filter((f) => {
      if (selectedClientName && f.clientName !== selectedClientName) return false;
      if (!q) return true;
      return `${f.fullName} ${f.empCode} ${f.clientName} ${f.id} ${f.exitReason} ${f.lastWorkingDay}`
        .toLowerCase()
        .includes(q);
    });
  }, [fnfs, debouncedSearch, clientFilter, clients]);

  const visibleFnfs = useMemo(() => {
    return baseFilteredFnfs.filter((f) => {
      if (fnfTab === 'track1') return !f.earnedWagesSettled && f.status !== 'Settled';
      if (fnfTab === 'noc') return !isSixDeptNocComplete(f);
      if (fnfTab === 'settled') return f.status === 'Settled';
      return true;
    });
  }, [baseFilteredFnfs, fnfTab]);

  const totalPages = Math.max(1, Math.ceil(visibleFnfs.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedFnfs = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return visibleFnfs.slice(start, start + pageSize);
  }, [visibleFnfs, safePage, pageSize]);

  const totalFnfPayout = fnfs.reduce((s, rec) => s + Math.max(0, calcFnf(rec, associates).net), 0);
  const totalRecoverableFromEx = fnfs.reduce(
    (s, rec) => s + Math.abs(Math.min(0, calcFnf(rec, associates).net)),
    0
  );
  const track1DueCount = fnfs.filter((r) => !r.earnedWagesSettled && r.status !== 'Settled').length;
  const track1DueAmount = fnfs
    .filter((r) => !r.earnedWagesSettled && r.status !== 'Settled')
    .reduce((s, r) => s + calcFnf(r, associates).track1NetWages, 0);
  const pendingNocCount = fnfs.filter((r) => !isSixDeptNocComplete(r)).length;

  const allPagedSelected =
    pagedFnfs.length > 0 && pagedFnfs.every((r) => selFnfIds.includes(r.id));

  const patchFnfRecord = (id: string, patch: Partial<FnfRecord>): void => {
    setFnfs((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const issueClawbackCreditNote = (
    rec: FnfRecord,
    cli: NonNullable<ReturnType<typeof evaluateSourcingClawback>['client']>,
    tenureDays: number
  ): void => {
    const targetInv = invoices.find((i) => i.clientId === cli.id);
    if (!targetInv) {
      toast(
        'No Linked Invoice Found',
        `Generate a Client Invoice for ${cli.name} first before issuing a Clawback Credit Note.`,
        'warning'
      );
      return;
    }
    const isSez = targetInv.gstType === 'SEZ-LUT (0%)';
    const gstRate = isSez ? 0 : 18;
    const gstAmt = Math.round((cli.onboardingFee * gstRate) / 100);
    const noteNo = mintNoteNo('CN', activeCycle, cli.state || cli.gstin);
    setNotes((p) => [
      {
        id: `cn-claw-${Date.now()}`,
        noteNo,
        type: 'CN',
        invoiceId: targetInv.id,
        invoiceNo: targetInv.invoiceNo,
        clientId: cli.id,
        clientName: cli.name,
        category: targetInv.category,
        issueDate: getTodayIso(),
        reason: `Onboarding Fee Clawback — Early Attrition (${rec.fullName}, ${tenureDays}d < ${cli.replacementGuaranteeDays}d)`,
        taxableAmount: cli.onboardingFee,
        gstType: targetInv.gstType,
        gstRate,
        gstAmount: gstAmt,
        totalAmount: cli.onboardingFee + gstAmt,
        irnStatus: 'IRN Generated',
        poNumber: targetInv.poNumber,
      },
      ...p,
    ]);
    toast(
      'Clawback Credit Note Issued',
      `${noteNo} (${inr(cli.onboardingFee + gstAmt)}) added to Client Billing.`
    );
  };

  const openInitiateExitModal = (): void => {
    if (exitPool.length === 0) {
      toast(
        'No Active Associates to Exit',
        'Onboard at least one Associate in Associate 360° before initiating an F&F settlement.',
        'warning'
      );
      return;
    }
    setFnfInitForm((f) => ({
      ...f,
      associateId: exitPool.some((a) => a.id === f.associateId) ? f.associateId : exitPool[0].id,
      lastWorkingDay: getTodayIso(),
    }));
    setInitFnfOpen(true);
  };

  const fieldLabelCls = `block text-[11px] font-bold mb-1 ${dark ? 'text-slate-300' : 'text-slate-700'}`;

  const renderScopeSwitch = () => (
    <div
      className={`inline-flex items-center gap-1 rounded-2xl border p-1 mb-2 ${
        dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
      }`}
    >
      <button
        type="button"
        onClick={() => setFnfScope('associates')}
        className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
          fnfScope === 'associates'
            ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow'
            : `${muted} hover:text-indigo-400`
        }`}
      >
        External Associates ({fnfs.length})
      </button>
      <button
        type="button"
        onClick={() => setFnfScope('coreTeam')}
        className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
          fnfScope === 'coreTeam'
            ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow'
            : `${muted} hover:text-indigo-400`
        }`}
      >
        Core Team F&amp;F (Internal)
      </button>
    </div>
  );

  if (fnfScope === 'coreTeam') {
    return (
      <CoreTeamFnfPanel
        dark={dark}
        canApprove={isCoreTeamApprover(activeUser)}
        headerSlot={renderScopeSwitch()}
      />
    );
  }

  return (
    <>
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Full &amp; Final (F&amp;F) Settlement</h1>
          <PageInfoPopover
            dark={dark}
            summary="Two-Track exit settlement, 6-Dept NOC & replacement guarantee desk"
            items={[
              'Track 1 (2-working-day earned wages) separated cleanly from Track 2 terminal dues & recoveries',
              'Auto-fetches live Leave Tracker EL, sweeps unpaid salary advances & guards exit-month double pay',
              '6-Department NOC gate unlocks Clean Relieving (T16) or Factual Service Certificate (T17)',
              '1-click Free Replacement REQ auto-creation in ATS & Onboarding Fee Clawback CN on early attrition',
            ]}
          />
        </div>
      </div>

      {/* Two-Clock Statutory SLA Strip (Code on Wages Sec 17(2) & Gratuity 30-Day Clock) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div
          className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 ${
            twoClockSlaSummary.wageBreached > 0
              ? 'border-rose-500/40 bg-rose-500/10'
              : twoClockSlaSummary.wageDueSoon > 0
              ? 'border-amber-500/40 bg-amber-500/10'
              : card
          }`}
        >
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-cyan-400">
              Clock 1 • 2-Working-Day Wage SLA (Sec 17(2))
            </div>
            <div className={`text-xs mt-0.5 ${muted}`}>
              {twoClockSlaSummary.wageBreached > 0
                ? `${twoClockSlaSummary.wageBreached} breached • ${twoClockSlaSummary.wageDueSoon} due within 24h`
                : twoClockSlaSummary.wageDueSoon > 0
                ? `${twoClockSlaSummary.wageDueSoon} earned-wage payout(s) due within 24h`
                : 'All active exits within 2-working-day statutory wage clock'}
            </div>
          </div>
          <span
            className={`font-mono text-xs font-extrabold px-2.5 py-1 rounded-full ${
              twoClockSlaSummary.wageBreached > 0
                ? 'bg-rose-500/20 text-rose-300'
                : twoClockSlaSummary.wageDueSoon > 0
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-emerald-500/15 text-emerald-400'
            }`}
          >
            {twoClockSlaSummary.wageBreached > 0 ? 'BREACHED' : twoClockSlaSummary.wageDueSoon > 0 ? 'DUE SOON' : 'ON TRACK'}
          </span>
        </div>
        <div
          className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 ${
            twoClockSlaSummary.gratuityBreached > 0
              ? 'border-rose-500/40 bg-rose-500/10'
              : twoClockSlaSummary.gratuityDueSoon > 0
              ? 'border-amber-500/40 bg-amber-500/10'
              : card
          }`}
        >
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-400">
              Clock 2 • 30-Day Gratuity Settlement Clock
            </div>
            <div className={`text-xs mt-0.5 ${muted}`}>
              {twoClockSlaSummary.gratuityBreached > 0
                ? `${twoClockSlaSummary.gratuityBreached} breached • ${twoClockSlaSummary.gratuityDueSoon} due within 5d`
                : twoClockSlaSummary.gratuityDueSoon > 0
                ? `${twoClockSlaSummary.gratuityDueSoon} gratuity payout(s) due within 5 days`
                : 'All eligible gratuity payouts on track'}
            </div>
          </div>
          <span
            className={`font-mono text-xs font-extrabold px-2.5 py-1 rounded-full ${
              twoClockSlaSummary.gratuityBreached > 0
                ? 'bg-rose-500/20 text-rose-300'
                : twoClockSlaSummary.gratuityDueSoon > 0
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-emerald-500/15 text-emerald-400'
            }`}
          >
            {twoClockSlaSummary.gratuityBreached > 0 ? 'BREACHED' : twoClockSlaSummary.gratuityDueSoon > 0 ? 'DUE SOON' : 'ON TRACK'}
          </span>
        </div>
      </div>

      {/* Balanced Scope & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {renderScopeSwitch()}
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
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                viewMode === 'cards' ? 'bg-indigo-600 text-white shadow' : muted
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Cards
            </button>
          </div>

          <ActionMenu
            label={selFnfIds.length > 0 ? `Batch Studio (${selFnfIds.length})` : 'Batch Studio'}
            icon={<Layers className="w-3.5 h-3.5 text-cyan-400" />}
            dark={dark}
            items={[
              {
                label: 'Import New F&F Cases (CSV)',
                subtitle: 'Create or upsert exit settlements via Smart Bulk Upload',
                icon: <Upload className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () => setSmartFnfBulkOpen(true),
              },
              {
                label: 'Bulk Update F&F (CSV)',
                subtitle: 'Batch-edit LWD, EL days, recoveries & status',
                icon: <Upload className="w-3.5 h-3.5 text-cyan-400" />,
                onClick: () =>
                  setBulkFnf({
                    open: true,
                    csv: fnfs
                      .map(
                        (r) =>
                          `${r.id},${r.lastWorkingDay},${r.workedDaysInExitMonth},${r.unavailedLeaveDays},${r.noticeShortfallDays},${r.additionalRecovery},${r.additionalRecoveryReason || 'None'},${r.bonusApplicable ? 'Yes' : 'No'},${r.bonusAmount},${r.gratuityApplicable ? 'Yes' : 'No'},${r.status}`
                      )
                      .join('\n'),
                  }),
              },
              {
                label: 'Export Master Register (.csv)',
                subtitle: `${visibleFnfs.length} visible settlement case(s)`,
                icon: <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />,
                onClick: () => {
                  if (visibleFnfs.length === 0) {
                    toast('No F&F Records', 'Nothing to export for current filter.', 'warning');
                    return;
                  }
                  const rows = visibleFnfs.map((r) => {
                    const c = calcFnf(r, associates);
                    const earnedDue = r.earnedWagesDueDate ?? addWorkingDaysIso(r.lastWorkingDay, 2);
                    return `${r.id},${r.empCode},"${r.fullName}","${r.clientName}","${r.exitReason}","${r.exitMode ?? 'Clean Exit'}",${r.lastWorkingDay},${earnedDue},${r.earnedWagesSettled ? 'Paid' : 'Due'},${c.track1NetWages},${c.track2TerminalNet},${r.workedDaysInExitMonth},${r.unavailedLeaveDays},${c.salary},${c.leave},${c.bonus},${c.gratuity},${c.reimb},${c.epf},${c.pt},${c.notice},${c.advanceRecovery},${c.addl},${c.net},${getNocClearedCount(r)}/6,${r.status}`;
                  });
                  downloadFile(
                    `Apxio_FnF_Master_Register_${activeCycle.replace(' ', '_')}.csv`,
                    [
                      'FnfId,EmpCode,AssociateName,Client,ExitReason,ExitMode,LWD,Track1DueDate,Track1Status,Track1NetWages,Track2TerminalNet,WorkedDays,UnavailedEL,ProratedSalary,LeaveEncashment,Bonus,Gratuity,Reimb,ExitEPF,ExitPT,NoticeRecovery,AdvanceRecovery,AddlRecovery,NetFnfPayable,NOC_Cleared,Status',
                      ...rows,
                    ].join('\n')
                  );
                  toast('F&F Master CSV Downloaded', `Exported ${visibleFnfs.length} F&F settlement records.`);
                },
              },
              {
                label: 'Bulk Statements Bundle (.txt)',
                subtitle: 'Download selected or all visible F&F statements',
                icon: <Download className="w-3.5 h-3.5 text-indigo-400" />,
                onClick: () => {
                  const target = selFnfIds.length ? fnfs.filter((f) => selFnfIds.includes(f.id)) : visibleFnfs;
                  if (target.length === 0) {
                    toast('No F&F Records', 'No statements available to download.', 'warning');
                    return;
                  }
                  downloadFile(
                    `Apxio_Bulk_FnF_Statements_${target.length}_Associates.txt`,
                    target.map((r) => fnfStatementText(r, associates, getClientBillingOffice(clients.find((c) => c.name === r.clientName)?.id))).join('\n\n'),
                    'text/plain'
                  );
                  toast('Bulk F&F Statements Downloaded', `Packaged ${target.length} detailed F&F statements.`);
                },
              },
              {
                label: 'F&F Bank NEFT Batch (.csv)',
                subtitle: 'Full Bank A/C upload sheet for positive Approved/Settled exits',
                icon: <Wallet className="w-3.5 h-3.5 text-amber-400" />,
                onClick: () => {
                  const ready = fnfs.filter(
                    (r) =>
                      (r.status === 'Approved' || r.status === 'Settled') &&
                      calcFnf(r, associates).net > 0
                  );
                  if (ready.length === 0) {
                    toast('No Payable F&F Payouts', 'Approve at least one positive F&F payout first.', 'warning');
                    return;
                  }
                  const rows = ready.map((rec) => {
                    const asc = associates.find((a) => a.id === rec.associateId);
                    const c = calcFnf(rec, associates);
                    const acc =
                      (asc?.bankAccountNumber ?? '').replace(/\D/g, '').length >= 9
                        ? asc!.bankAccountNumber
                        : `XXXX${asc?.bankAccountLast4 ?? '0000'}`;
                    return `${rec.id},${rec.empCode},"${rec.fullName}",${acc},${asc?.ifscCode ?? ''},${c.net},${rec.status}`;
                  });
                  downloadFile(
                    `Apxio_FnF_NEFT_Batch_${activeCycle.replace(' ', '_')}.csv`,
                    ['FnfId,EmpCode,AssociateName,BankAccountNumber,IFSC,NetFnfPayableINR,Status', ...rows].join('\n')
                  );
                  toast('F&F NEFT Batch Exported', `${ready.length} settlements ready for bank disbursement.`);
                },
              },
              {
                label: selFnfIds.length > 0 ? `Delete Selected (${selFnfIds.length})` : 'Delete Selected (Select rows first)',
                subtitle: 'Removes unsettled & unbilled F&F drafts safely',
                icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" />,
                disabled: selFnfIds.length === 0,
                onClick: handleBulkDeleteFnfs,
              },
            ]}
          />

          <button
            type="button"
            onClick={() => setSmartFnfBulkOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${bdr}`}
          >
            <Upload className="w-3.5 h-3.5 text-cyan-400" /> Bulk F&amp;F CSV
          </button>
          <button
            type="button"
            disabled={visibleFnfs.length === 0 || clients.length === 0}
            onClick={() => setFnfSheetOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
              visibleFnfs.length === 0 || clients.length === 0 ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
            } ${bdr}`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-fuchsia-400" /> F&amp;F NetPay Sheet
          </button>
          <button
            type="button"
            onClick={openInitiateExitModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Initiate Exit
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Track 1: 2-Day Wages Due"
          value={inr(track1DueAmount)}
          sub={`${track1DueCount} exit(s) pending 2-working-day payout`}
          accent={track1DueCount > 0 ? 'text-cyan-400' : 'text-emerald-400'}
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Total Net F&F Payable"
          value={inr(totalFnfPayout)}
          sub={`${fnfs.length} total exit case(s)`}
          accent="text-emerald-400"
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Recoverable (Negative F&F)"
          value={inr(totalRecoverableFromEx)}
          sub={
            totalRecoverableFromEx > 0
              ? 'Issue Recovery Demand Notice'
              : 'No negative buyout dues'
          }
          accent={totalRecoverableFromEx > 0 ? 'text-rose-400' : 'text-emerald-400'}
          cardCls={card}
          mutedCls={muted}
        />
        <KpiCard
          label="Pending 6-Dept NOC"
          value={`${pendingNocCount} Cases`}
          sub="Template 14 No Dues Clearances"
          accent={pendingNocCount > 0 ? 'text-amber-400' : 'text-emerald-400'}
          cardCls={card}
          mutedCls={muted}
        />
      </div>

      {/* Unified Segmented Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className={`inline-flex flex-wrap items-center gap-1 rounded-xl border p-1 ${
            dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          {(
            [
              ['all', `All Cases (${baseFilteredFnfs.length})`],
              [
                'track1',
                `Track-1 Due (2d) (${
                  baseFilteredFnfs.filter((r) => !r.earnedWagesSettled && r.status !== 'Settled').length
                })`,
              ],
              ['resignations', `Resignations (${pendingResignList.length})`],
              ['replacements', `Replacements (${replacements.length})`],
              ['noc', `Pending 6-Dept NOC (${baseFilteredFnfs.filter((r) => !isSixDeptNocComplete(r)).length})`],
              ['settled', `Settled (${baseFilteredFnfs.filter((r) => r.status === 'Settled').length})`],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setFnfTab(k);
                setPage(1);
                setSelFnfIds([]);
              }}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                fnfTab === k ? 'bg-indigo-600 text-white shadow-sm' : `${muted} hover:text-indigo-400`
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* Search & Client Filter Bar */}
      <div className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3.5 ${card}`}>
        <div className="relative flex-1 min-w-[220px]">
          <Search className={`w-4 h-4 absolute left-3 top-2.5 ${muted}`} />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search Associate Name, EmpCode, Client, Exit Reason or LWD..."
            className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs outline-none ${inp}`}
          />
        </div>
        <select
          value={clientFilter}
          onChange={(e) => {
            setClientFilter(e.target.value);
            setPage(1);
          }}
          className={`rounded-xl border px-3 py-2 text-xs outline-none ${inp}`}
        >
          <option value="ALL">All Clients ({fnfs.length})</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Free-Replacement Guarantee Pipeline */}
      {fnfTab === 'replacements' && (
        <div className={`rounded-2xl border p-4 space-y-3 text-xs ${card}`}>
          <div>
            <div className="font-extrabold text-cyan-400">
              Free-Replacement Guarantee Pipeline ({replacements.length})
            </div>
            <div className={`text-[10px] ${muted}`}>
              Tracks Sourcing exits within client replacement guarantee days until the replacement associate confirms Day-1.
            </div>
          </div>
          {replacements.length === 0 ? (
            <div className={`rounded-xl border border-dashed p-6 text-center ${bdr} ${muted}`}>
              No free-replacement cases open. Click <strong>Start Free Replacement</strong> on any Sourcing Early Attrition F&amp;F case.
            </div>
          ) : (
            <div className="space-y-2">
              {replacements.map((rep) => (
                <div key={rep.id} className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                  <div>
                    <div className="font-bold flex flex-wrap items-center gap-1.5">
                      <span>Replaces: {rep.replacesName} ({rep.replacesEmpCode})</span>
                      <span className="text-indigo-400">• {rep.role}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                        rep.status === 'Closed - Day 1 Confirmed'
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : rep.status === 'Expired / CN Issued'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}>
                        {rep.status}
                      </span>
                    </div>
                    <div className={`font-mono text-[10px] mt-0.5 ${muted}`}>
                      {rep.clientName} • Exited at {rep.tenureDays}d (&lt;{rep.guaranteeDays}d guar.) • Deadline: {rep.guaranteeDeadline}
                      {rep.replacementName ? ` • Replacement: ${rep.replacementName} (${rep.replacementEmpCode})` : ''}
                    </div>
                  </div>
                  {rep.status !== 'Closed - Day 1 Confirmed' && rep.status !== 'Expired / CN Issued' && (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const candidatePool = associates.filter(
                            (a) => a.clientId === rep.clientId && a.status !== 'Pre-Joining' && a.status !== 'Exited' && a.id !== rep.replacesAssociateId
                          );
                          setLinkRepAscId(candidatePool[0]?.id ?? '');
                          setLinkRepModalId(rep.id);
                        }}
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                      >
                        Link Day-1 Replacement &amp; Close
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          updateReplacements((prev) =>
                            prev.map((x) => (x.id === rep.id ? { ...x, status: 'Expired / CN Issued' } : x))
                          );
                          toast('Marked CN / Expired', `Closed replacement case for ${rep.replacesName}.`, 'warning');
                        }}
                        className="rounded-lg bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-[10px] font-bold text-rose-300 cursor-pointer"
                      >
                        Mark CN Issued
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Pending Resignations Queue (ESS -> Client Portal -> Agency F&F) */}
      {fnfTab === 'resignations' && (
        <div className={`rounded-2xl border p-4 space-y-3 text-xs ${card}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-extrabold text-amber-300">
                Pending Resignations &amp; Revocations ({pendingResignList.length})
              </div>
              <div className={`text-[10px] ${muted}`}>
                Client-approved exits carry full LWD/Worked Days/Recoveries/NOC inputs directly into F&amp;F. Super Admin can override pending approvals.
              </div>
            </div>
            {selResignIds.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    updateResignations((prev) =>
                      prev.map((r) =>
                        selResignIds.includes(r.id) && r.status === 'Pending Client Review'
                          ? { ...r, status: 'Client Approved' }
                          : r
                      )
                    );
                    toast('Bulk Approved', `Marked ${selResignIds.length} resignation(s) approved.`);
                  }}
                  className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                >
                  Bulk Mark Approved
                </button>
                <button
                  type="button"
                  onClick={() => convertResignationsToFnf(selResignIds)}
                  className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-bold text-white cursor-pointer"
                >
                  Bulk Create F&amp;F ({selResignIds.length})
                </button>
              </div>
            )}
          </div>
          {pendingResignList.length === 0 ? (
            <div className={`rounded-xl border border-dashed p-6 text-center ${bdr} ${muted}`}>
              No pending resignations from Associate ESS or Client Portal.
            </div>
          ) : (
            <div className="space-y-2">
              {pendingResignList.map((req) => {
                const canCreate = req.status === 'Client Approved' || activeUser.role === 'Super Admin';
                return (
                  <div key={req.id} className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 ${bdr}`}>
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={selResignIds.includes(req.id)}
                        onChange={(e) =>
                          setSelResignIds((prev) =>
                            e.target.checked ? [...prev, req.id] : prev.filter((id) => id !== req.id)
                          )
                        }
                        className="mt-1 cursor-pointer"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold">{req.associateName}</span>
                          <span className="font-mono text-[10px] text-indigo-400">({req.empCode})</span>
                          <span className={muted}>• {req.clientName}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                            req.status === 'Client Approved'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : req.status === 'Revocation Requested'
                              ? 'bg-cyan-500/15 text-cyan-300'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}>
                            {req.status}
                          </span>
                        </div>
                        <div className={`font-mono text-[10px] mt-0.5 ${muted}`}>
                          LWD: {req.clientClearance?.confirmedLwd || req.proposedLwd} • {req.exitReason} • {req.noticeNote}
                          {req.clientClearance ? ` • Worked ${req.clientClearance.workedDaysInExitMonth}d • Addl Rec ₹${req.clientClearance.additionalRecovery}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {req.status === 'Revocation Requested' ? (
                        <button
                          type="button"
                          onClick={() => {
                            updateResignations((prev) =>
                              prev.map((r) => (r.id === req.id ? { ...r, status: 'Revoked' } : r))
                            );
                            toast('Revocation Approved', `${req.associateName} restored to active employment.`);
                          }}
                          className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                        >
                          Approve Revoke
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!canCreate}
                          onClick={() => convertResignationsToFnf([req.id])}
                          className={`rounded-lg px-2.5 py-1 text-[10px] font-bold text-white ${
                            canCreate ? 'bg-emerald-600 hover:bg-emerald-500 cursor-pointer' : 'bg-slate-700 opacity-50 cursor-not-allowed'
                          }`}
                        >
                          {req.status === 'Client Approved' ? 'Create F&F' : 'Override & Create F&F'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Bulk Action Bar */}
      {selFnfIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-500/40 bg-indigo-600/10 px-4 py-3 text-xs">
          <div className="font-bold text-blue-400">
            {selFnfIds.length} F&amp;F case{selFnfIds.length > 1 ? 's' : ''} selected
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setFnfs((p) =>
                  p.map((r) => (selFnfIds.includes(r.id) ? { ...r, earnedWagesSettled: true } : r))
                );
                toast('Track-1 Wages Paid', `Marked 2-working-day earned wages paid for ${selFnfIds.length} exit(s).`);
              }}
              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-bold text-white cursor-pointer"
            >
              Mark Track-1 Paid
            </button>
            <button
              type="button"
              onClick={() => {
                setFnfs((p) =>
                  p.map((r) =>
                    selFnfIds.includes(r.id)
                      ? {
                          ...r,
                          assetCleared: true,
                          clientNocCleared: true,
                          idCardReturned: true,
                          opsCleared: true,
                          financeCleared: true,
                          hrCleared: true,
                        }
                      : r
                  )
                );
                toast('6-Dept NOC Cleared', `Cleared all 6 departments for ${selFnfIds.length} exit(s).`);
              }}
              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-bold text-white cursor-pointer"
            >
              Clear All 6 NOCs
            </button>
            <button
              type="button"
              onClick={() => {
                setFnfs((p) => p.map((r) => (selFnfIds.includes(r.id) ? { ...r, status: 'Approved' } : r)));
                toast('Bulk Approved', `Marked ${selFnfIds.length} F&F cases Approved.`);
                setSelFnfIds([]);
              }}
              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-bold text-white cursor-pointer"
            >
              Approve
            </button>
            <button
              type="button"
              onClick={() => {
                settleFnfCases(selFnfIds);
                setSelFnfIds([]);
              }}
              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 font-bold text-white cursor-pointer"
            >
              Settle &amp; Mark Exited
            </button>
            <button
              type="button"
              onClick={() => setSelInvModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-1.5 font-bold text-white shadow cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Raise Draft Invoice + NetPay Sheet ({selFnfIds.length})
            </button>
            <button
              type="button"
              onClick={handleBulkDeleteFnfs}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 font-bold text-white cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete ({selFnfIds.length})
            </button>
          </div>
        </div>
      )}

      {/* 0-F&F CLEAN SLATE EMPTY STATE */}
      {fnfs.length === 0 ? (
        <div className={`rounded-2xl border border-dashed p-12 text-center space-y-3 ${card}`}>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
            <UserCheck className="w-6 h-6" />
          </div>
          <div className="text-base font-extrabold">No F&amp;F Settlement Cases Yet</div>
          <p className={`text-xs max-w-md mx-auto ${muted}`}>
            Initiate an associate exit to auto-fetch live Leave Tracker EL, sweep unpaid Advances,
            and track 2-working-day wages + 6-department No Dues clearances.
          </p>
          <button
            type="button"
            onClick={openInitiateExitModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-xs font-bold text-white shadow cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Initiate First Exit
          </button>
        </div>
      ) : viewMode === 'table' ? (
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
                        setSelFnfIds(e.target.checked ? pagedFnfs.map((r) => r.id) : [])
                      }
                    />
                  </th>
                  <th className="px-3 py-3.5">Associate, Client &amp; Alerts</th>
                  <th className="px-3 py-3.5">Exit &amp; LWD</th>
                  <th className="px-3 py-3.5">Track 1: 2-Day Wages</th>
                  <th className="px-3 py-3.5 text-right">Track 2: Terminal / Rec.</th>
                  <th className="px-3 py-3.5 text-right">Net F&amp;F</th>
                  <th className="px-3 py-3.5">6-Dept NOC</th>
                  <th className="px-3 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? 'divide-slate-800/50' : 'divide-slate-200'}`}>
                {pagedFnfs.length === 0 ? (
                  <tr>
                    <td colSpan={9} className={`px-4 py-10 text-center ${muted}`}>
                      No F&amp;F cases match the selected tab and search filters.
                    </td>
                  </tr>
                ) : (
                  pagedFnfs.map((rec) => {
                    const c = calcFnf(rec, associates);
                    const nocCount = getNocClearedCount(rec);
                    const nocDone = isFnfEligibleForSettlement(rec);
                    const claw = evaluateSourcingClawback(rec, associates, clients);
                    const earnedDue = rec.earnedWagesDueDate ?? addWorkingDaysIso(rec.lastWorkingDay, 2);
                    const track1Paid = Boolean(rec.earnedWagesSettled || rec.status === 'Settled');
                    const isFte = claw.associate?.isFixedTerm !== false;
                    const isNegativeRecovery = c.net < 0;

                    return (
                      <tr key={rec.id} className="hover:bg-indigo-500/5">
                        <td className="pl-4 py-3.5">
                          <input
                            type="checkbox"
                            checked={selFnfIds.includes(rec.id)}
                            onChange={(e) =>
                              setSelFnfIds((p) =>
                                e.target.checked ? [...p, rec.id] : p.filter((x) => x !== rec.id)
                              )
                            }
                          />
                        </td>

                        <td className="px-3 py-3.5">
                          <div className="font-bold leading-snug">
                            {rec.fullName}{' '}
                            <span className="font-mono font-normal text-indigo-400">({rec.empCode})</span>
                          </div>
                          <div className={`text-[11px] mt-0.5 ${muted}`}>
                            {rec.clientName}
                            {rec.billedInvoiceNo && (
                              <span className="ml-1.5 font-mono text-emerald-400">• Billed: {rec.billedInvoiceNo}</span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {claw.isTransfer && (
                              <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[9px] font-bold text-teal-400">
                                Transfer • No Clawback
                              </span>
                            )}
                            {claw.withinGuarantee && claw.client && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startFreeReplacement(rec, claw.client!, claw.tenureDays)}
                                  className="inline-flex items-center gap-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300 cursor-pointer"
                                >
                                  + Replacement REQ
                                </button>
                                <button
                                  type="button"
                                  onClick={() => issueClawbackCreditNote(rec, claw.client!, claw.tenureDays)}
                                  className="inline-flex items-center gap-1 rounded bg-amber-500/20 hover:bg-amber-500/30 px-1.5 py-0.5 text-[9px] font-bold text-amber-300 cursor-pointer"
                                >
                                  <AlertTriangle className="w-2.5 h-2.5" /> Clawback CN ({inr(claw.client.onboardingFee)})
                                </button>
                              </>
                            )}
                            {rec.exitMode && rec.exitMode !== 'Clean Exit' && (
                              <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-400">
                                {rec.exitMode} (T17 Cert.)
                              </span>
                            )}
                            {isNegativeRecovery && effectivePermissions.canRaiseFlags && (
                              <button
                                type="button"
                                onClick={() => raiseRecoveryFlag(rec, Math.abs(c.net))}
                                className="inline-flex items-center gap-1 rounded bg-rose-600/20 hover:bg-rose-600/30 px-1.5 py-0.5 text-[9px] font-bold text-rose-300 cursor-pointer"
                                title="Escalate Negative F&F Recovery to Finance"
                              >
                                <Flag className="w-2.5 h-2.5" /> Flag Recovery
                              </button>
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-3.5 font-mono">
                          <div className="font-bold">{rec.lastWorkingDay}</div>
                          <div className={`font-sans text-[10px] ${muted}`}>
                            {rec.exitReason} • {rec.yearsOfService}y ({isFte ? 'FTE 1y' : 'Perm 5y'})
                          </div>
                        </td>

                        <td className="px-3 py-3.5 font-mono">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-cyan-400">{inr(c.track1NetWages)}</span>
                            <button
                              type="button"
                              onClick={() => {
                                patchFnfRecord(rec.id, { earnedWagesSettled: !track1Paid });
                                toast(
                                  !track1Paid ? 'Track-1 Wages Paid' : 'Track-1 Reopened',
                                  `${rec.fullName}: 2-working-day earned wages marked ${!track1Paid ? 'Paid' : 'Due'}.`
                                );
                              }}
                              className={`rounded-full px-2 py-0.5 font-sans text-[9px] font-bold cursor-pointer ${
                                track1Paid
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                              }`}
                            >
                              {track1Paid ? 'Paid' : 'Mark Paid'}
                            </button>
                          </div>
                          <div className={`font-sans text-[10px] mt-0.5 ${muted}`}>
                            2-Day Due: <span className="font-mono">{earnedDue}</span>
                          </div>
                        </td>

                        <td className="px-3 py-3.5 text-right font-mono">
                          <div className="text-emerald-400 font-semibold">
                            +{inr(c.leave + c.bonus + c.gratuity + c.reimb)}
                          </div>
                          <div className="text-[10px] text-rose-400">
                            -{inr(c.notice + c.addl + c.advanceRecovery)} Rec.
                          </div>
                        </td>

                        <td className="px-3 py-3.5 text-right font-mono">
                          <div className={`font-extrabold ${isNegativeRecovery ? 'text-rose-400' : 'text-emerald-400'}`}>
                            {inr(c.net)}
                          </div>
                          {isNegativeRecovery && (
                            <div className="font-sans text-[9px] font-bold text-rose-300">
                              Recoverable
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-3.5">
                          <button
                            type="button"
                            onClick={() => setNocModalId(rec.id)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] font-bold cursor-pointer ${
                              nocDone
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                                : 'border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
                            }`}
                          >
                            <ShieldCheck className="w-3 h-3" /> {nocCount}/6 NOC
                          </button>
                        </td>

                        <td className="px-3 py-3.5">
                          <StatusPill status={rec.status} />
                        </td>

                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <ActionMenu
                              label="Docs"
                              icon={<FileText className="w-3 h-3 text-indigo-400" />}
                              dark={dark}
                              items={[
                                {
                                  label: 'View Two-Track Statement',
                                  subtitle: 'Full earnings, recoveries & 6-dept NOC',
                                  icon: <FileText className="w-3.5 h-3.5 text-indigo-400" />,
                                  onClick: () => setViewFnfId(rec.id),
                                },
                                {
                                  label: 'Official PDF (F&F Statement)',
                                  subtitle: 'Official Apxio Letterhead, Signature & Seal',
                                  icon: <Printer className="w-3.5 h-3.5 text-cyan-400" />,
                                  onClick: () =>
                                    openBrandedPrintWindow(
                                      buildBrandedFnfHtml({
                                        record: rec,
                                        associates,
                                        agency: getClientBillingOffice(clients.find((c) => c.name === rec.clientName)?.id),
                                      })
                                    ),
                                },
                                {
                                  label: 'Download Statement (.txt)',
                                  subtitle: buildFnfFilename({ empCode: rec.empCode, fullName: rec.fullName, lwdIso: rec.lastWorkingDay, ext: 'txt' }),
                                  icon: <Download className="w-3.5 h-3.5 text-emerald-400" />,
                                  onClick: () => {
                                    downloadFile(
                                      buildFnfFilename({ empCode: rec.empCode, fullName: rec.fullName, lwdIso: rec.lastWorkingDay, ext: 'txt' }),
                                      fnfStatementText(rec, associates, getClientBillingOffice(clients.find((c) => c.name === rec.clientName)?.id)),
                                      'text/plain'
                                    );
                                    toast('Statement Exported', `Downloaded F&F statement for ${rec.fullName}.`);
                                  },
                                },
                                ...(isNegativeRecovery
                                  ? [
                                      {
                                        label: 'Download Recovery Demand Notice (.txt)',
                                        subtitle: `Formal demand for ${inr(Math.abs(c.net))} recoverable`,
                                        icon: <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />,
                                        onClick: () => {
                                          downloadFile(
                                            buildFnfFilename({ empCode: rec.empCode, fullName: rec.fullName, lwdIso: rec.lastWorkingDay, isRecoveryNotice: true, ext: 'txt' }),
                                            buildRecoveryDemandNoticeText(rec, associates, getClientBillingOffice(clients.find((c) => c.name === rec.clientName)?.id)),
                                            'text/plain'
                                          );
                                          toast('Recovery Notice Downloaded', `Saved formal demand for ${rec.fullName}.`);
                                        },
                                      },
                                    ]
                                  : []),
                                {
                                  label:
                                    rec.exitMode && rec.exitMode !== 'Clean Exit'
                                      ? 'Factual Service Certificate (T17)'
                                      : 'Print Clean Relieving Letter (T16)',
                                  subtitle: nocDone
                                    ? rec.exParteNocClosed
                                      ? 'Ex-Parte Closed (Factual Cert. T17 Only)'
                                      : '6/6 NOCs verified'
                                    : `Locked — ${nocCount}/6 NOCs cleared`,
                                  icon: <FileCheck className="w-3.5 h-3.5 text-cyan-400" />,
                                  disabled: !nocDone || !claw.associate,
                                  onClick: () => {
                                    if (!claw.associate) return;
                                    const letter = renderAutoFilledLetter(
                                      letterTemplates.relieving,
                                      claw.associate,
                                      clients,
                                      fnfs,
                                      activeCycle,
                                      minWagesConfig.table,
                                      getClientBillingOffice(claw.associate.clientId)
                                    );
                                    openBrandedPrintWindow(
                                      buildBrandedLetterHtml({
                                        letterKey: 'relieving',
                                        renderedText: letter,
                                        associate: claw.associate,
                                        cycle: activeCycle,
                                        agency: getClientBillingOffice(claw.associate.clientId),
                                        fnfLwd: rec.lastWorkingDay,
                                        minWagesTable: minWagesConfig.table,
                                      })
                                    );
                                  },
                                },
                              ]}
                            />

                            <button
                              type="button"
                              onClick={() => setEditFnfId(rec.id)}
                              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 p-1.5 text-white cursor-pointer"
                              title="Update Detailed F&F"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>

                            {rec.status !== 'Settled' && (
                              <button
                                type="button"
                                disabled={!nocDone}
                                onClick={() => settleFnfCases([rec.id])}
                                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white ${
                                  nocDone
                                    ? 'bg-emerald-600 hover:bg-emerald-500 cursor-pointer'
                                    : 'bg-slate-700 opacity-40 cursor-not-allowed'
                                }`}
                                title={
                                  nocDone
                                    ? 'Settle F&F, Mark Associate Exited, Settle Advances & Guard Payroll'
                                    : 'Clear all 6 NOCs first'
                                }
                              >
                                Settle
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
                {visibleFnfs.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
                {Math.min(safePage * pageSize, visibleFnfs.length)}
              </strong>{' '}
              of <strong className="font-mono">{visibleFnfs.length}</strong> exit case
              {visibleFnfs.length === 1 ? '' : 's'}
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
        </div>
      ) : (
        /* OPTIONAL CARDS VIEW */
        <div className="space-y-4">
          {pagedFnfs.map((rec) => {
            const c = calcFnf(rec, associates);
            const nocDone = isFnfEligibleForSettlement(rec);
            const nocCount = getNocClearedCount(rec);
            const claw = evaluateSourcingClawback(rec, associates, clients);
            const earnedDue = rec.earnedWagesDueDate ?? addWorkingDaysIso(rec.lastWorkingDay, 2);

            return (
              <div key={rec.id} className={`rounded-2xl border p-5 space-y-4 ${card}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-base">{rec.fullName}</span>
                      <span className="font-mono text-xs text-indigo-400">{rec.empCode}</span>
                      <StatusPill status={rec.status} />
                      <span className="inline-flex items-center gap-1 rounded-md bg-cyan-500/15 px-2 py-0.5 text-[10px] font-bold text-cyan-400">
                        <Clock className="w-3 h-3" /> Track-1 (2d): {earnedDue} ({rec.earnedWagesSettled ? 'Paid' : 'Due'})
                      </span>
                    </div>
                    <div className={`text-xs mt-0.5 ${muted}`}>
                      {rec.clientName} • {rec.exitReason} • LWD: <strong className="font-mono">{rec.lastWorkingDay}</strong> • Tenure: {rec.yearsOfService} yrs
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setNocModalId(rec.id)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${
                        nocDone ? 'border-emerald-500/40 text-emerald-400' : 'border-amber-500/40 text-amber-400'
                      }`}
                    >
                      6-Dept NOC ({nocCount}/6)
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditFnfId(rec.id)}
                      className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                    >
                      Update
                    </button>
                    {rec.status !== 'Settled' && (
                      <button
                        type="button"
                        disabled={!nocDone}
                        onClick={() => settleFnfCases([rec.id])}
                        className={`rounded-xl px-3 py-1.5 text-xs font-bold text-white ${
                          nocDone ? 'bg-emerald-600 hover:bg-emerald-500 cursor-pointer' : 'bg-slate-700 opacity-40 cursor-not-allowed'
                        }`}
                      >
                        Settle
                      </button>
                    )}
                  </div>
                </div>

                <div className={`grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-6 gap-3 rounded-xl border p-3.5 text-xs font-mono ${bdr}`}>
                  <div>
                    <div className={`font-sans text-[10px] ${muted}`}>Track 1 Wages (2d)</div>
                    <div className="font-bold text-cyan-400 mt-0.5">{inr(c.track1NetWages)}</div>
                  </div>
                  <div>
                    <div className={`font-sans text-[10px] ${muted}`}>Leave ({rec.unavailedLeaveDays}d EL)</div>
                    <div className="font-bold mt-0.5">+{inr(c.leave)}</div>
                  </div>
                  <div>
                    <div className={`font-sans text-[10px] ${muted}`}>Bonus / Gratuity</div>
                    <div className="font-bold text-indigo-400 mt-0.5">+{inr(c.bonus + c.gratuity)}</div>
                  </div>
                  <div>
                    <div className={`font-sans text-[10px] ${muted}`}>Reimbursements</div>
                    <div className="font-bold text-emerald-400 mt-0.5">+{inr(c.reimb)}</div>
                  </div>
                  <div>
                    <div className={`font-sans text-[10px] ${muted}`}>Total Recoveries</div>
                    <div className="font-bold text-rose-400 mt-0.5">-{inr(c.recoveries)}</div>
                  </div>
                  <div>
                    <div className={`font-sans text-[10px] ${muted}`}>Net F&amp;F</div>
                    <div className={`font-extrabold text-sm mt-0.5 ${c.net >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {inr(c.net)}
                    </div>
                  </div>
                </div>

                {claw.withinGuarantee && claw.client && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300">
                    <span className="font-bold">
                      Sourcing Early Attrition ({claw.tenureDays}d &lt; {claw.client.replacementGuaranteeDays}d Guarantee)
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => startFreeReplacement(rec, claw.client!, claw.tenureDays)}
                        className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                      >
                        Start Free Replacement
                      </button>
                      <button
                        type="button"
                        onClick={() => issueClawbackCreditNote(rec, claw.client!, claw.tenureDays)}
                        className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-extrabold text-slate-950 cursor-pointer"
                      >
                        Issue Clawback CN ({inr(claw.client.onboardingFee)})
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 6-DEPARTMENT NO DUES MODAL */}
      {nocModalId && (() => {
        const rec = fnfs.find((f) => f.id === nocModalId);
        if (!rec) return null;
        const clearedCount = getNocClearedCount(rec);
        return (
          <Modal
            title={`6-Department No Dues Clearance — ${rec.fullName}`}
            subtitle={`Template 14 Sign-Off • ${rec.empCode} • ${rec.clientName} • ${clearedCount}/6 Cleared`}
            onClose={() => setNocModalId(null)}
            dark={dark}
            maxW="max-w-lg"
          >
            {(() => {
             const { pending, totalRecoveryValue } = getPendingAssetsForAssociate(rec.associateId);
             if (pending.length === 0) return null;
             return (
               <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
                 <div className="font-extrabold text-amber-300 flex items-center gap-1.5">
                   <AlertTriangle className="w-4 h-4 shrink-0" />
                   {pending.length} Unreturned / Damaged Asset(s) — Value {inr(totalRecoveryValue)}
                 </div>
                 <div className="space-y-0.5 text-[11px] font-mono text-amber-200">
                   {pending.map((a) => (
                     <div key={a.id}>
                       • {a.itemName} ({a.serialOrTagNo}) — {inr(a.assetValue)} [{a.status}]
                     </div>
                   ))}
                 </div>
                 <button
                   type="button"
                   onClick={() => {
                     patchFnfRecord(rec.id, {
                       additionalRecovery: totalRecoveryValue,
                       additionalRecoveryReason: `Unreturned Assets: ${pending
                         .map((a) => `${a.itemName} (${a.serialOrTagNo})`)
                         .join(', ')}`,
                     });
                     toast(
                       'Asset Recovery Swept to F&F',
                       `Added ${inr(totalRecoveryValue)} into Additional Recovery for ${rec.fullName}.`,
                       'warning'
                     );
                   }}
                   className="rounded-lg bg-amber-500 hover:bg-amber-400 px-3 py-1 text-[11px] font-extrabold text-slate-950 cursor-pointer"
                 >
                   Sweep {inr(totalRecoveryValue)} into F&amp;F Recovery
                 </button>
               </div>
             );
           })()}
            <div className="space-y-3">
              <div>
                <label className={fieldLabelCls}>Exit Mode (Clean Relieving T16 vs. Factual Service Cert. T17)</label>
                <select
                  value={rec.exitMode ?? 'Clean Exit'}
                  onChange={(e) =>
                    patchFnfRecord(rec.id, {
                      exitMode: e.target.value as NonNullable<FnfRecord['exitMode']>,
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-bold ${inp}`}
                >
                  <option value="Clean Exit">Clean Exit (Eligible for Template 16 Clean Relieving)</option>
                  <option value="Absconding">Absconding / Voluntary Abandonment (Template 17 Factual Cert. Only)</option>
                  <option value="Termination">Termination / Disciplinary Exit (Template 17 Factual Cert.)</option>
                </select>
              </div>

              <div className="space-y-2">
                {NOC_DEPARTMENTS.map((dept) => {
                  const checked =
                    dept.key === 'opsCleared' || dept.key === 'financeCleared' || dept.key === 'hrCleared'
                      ? rec[dept.key] ?? true
                      : rec[dept.key];
                  return (
                    <label
                      key={dept.key}
                      className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer ${
                        checked ? 'border-emerald-500/40 bg-emerald-500/5' : bdr
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => patchFnfRecord(rec.id, { [dept.key]: e.target.checked })}
                        className="mt-0.5"
                      />
                      <span className="flex-1">
                        <span className="block font-bold">{dept.label}</span>
                        <span className={`block text-[10px] ${muted}`}>{dept.desc}</span>
                      </span>
                      {checked && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />}
                    </label>
                  );
                })}
              </div>

              {(rec.exitMode === 'Termination' || rec.exitMode === 'Absconding') && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5 text-xs">
                  <div className="font-extrabold text-amber-300">
                    Ex-Parte NOC Closure ({rec.exitMode}) — Unlocks 2-Working-Day Wage Settlement
                  </div>
                  <p className={`text-[11px] ${muted}`}>
                    Use when Client refuses KT/NOC sign-off on a disciplinary or abandonment exit. Unlocks F&amp;F settlement (after deducting recorded asset/notice recoveries) while keeping <strong>Template 16 Clean Relieving permanently locked</strong> (Template 17 Factual Cert. only).
                  </p>
                  {rec.exParteNocClosed ? (
                    <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-300 space-y-1">
                      <div className="font-bold">✓ Ex-Parte NOC Closed by {rec.exParteNocBy || 'HR Head'} on {rec.exParteNocOn || getTodayIso()}</div>
                      <div>Reason: {rec.exParteNocReason}</div>
                      {rec.exParteNocRef && <div>Ref: {rec.exParteNocRef}</div>}
                    </div>
                  ) : (activeUser.role === 'Super Admin' || activeUser.role === 'HR Head') ? (
                    <div className="space-y-2">
                      <input
                        value={exParteReason}
                        onChange={(e) => setExParteReason(e.target.value)}
                        placeholder="Mandatory justification (e.g. Client refused KT after misconduct / 9th-day abandonment closure)..."
                        className={`w-full rounded-xl border px-3 py-1.5 text-xs ${inp}`}
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={exParteRef}
                          onChange={(e) => setExParteRef(e.target.value)}
                          placeholder="Optional Client Email / Ticket Ref"
                          className={`flex-1 rounded-xl border px-3 py-1.5 text-xs ${inp}`}
                        />
                        <button
                          type="button"
                          disabled={!exParteReason.trim()}
                          onClick={() => {
                            patchFnfRecord(rec.id, {
                              exParteNocClosed: true,
                              exParteNocReason: exParteReason.trim(),
                              exParteNocRef: exParteRef.trim() || undefined,
                              exParteNocBy: `${activeUser.fullName} (${activeUser.role})`,
                              exParteNocOn: getTodayIso(),
                            });
                            logAudit(
                              activeUser.fullName,
                              `Recorded Ex-Parte NOC Closure for ${rec.fullName} (${rec.empCode}, ${rec.exitMode}): ${exParteReason.trim()}`
                            );
                            toast(
                              'Ex-Parte NOC Closed',
                              `${rec.fullName} unlocked for F&F Settlement (Template 17 Factual Cert. only).`
                            );
                            setExParteReason('');
                            setExParteRef('');
                          }}
                          className="rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
                        >
                          Approve Ex-Parte Closure
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] font-bold text-amber-300">
                      Restricted to HR Head or Super Admin for Ex-Parte NOC override.
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-inherit">
                <button
                  type="button"
                  onClick={() => {
                    patchFnfRecord(rec.id, {
                      clientNocCleared: true,
                      assetCleared: true,
                      idCardReturned: true,
                      opsCleared: true,
                      financeCleared: true,
                      hrCleared: true,
                    });
                    toast('All 6 NOCs Cleared', `${rec.fullName} cleared for final F&F settlement.`);
                  }}
                  className="rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-2 font-bold text-emerald-400 cursor-pointer"
                >
                  Mark All 6 Cleared
                </button>
                <button
                  type="button"
                  onClick={() => setNocModalId(null)}
                  className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-5 py-2 font-bold text-white cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {/* UPDATE DETAILED F&F MODAL (SYNCED TO LIVE `leavesMap` & `advances`) */}
      {editFnfId && (() => {
        const rec = fnfs.find((f) => f.id === editFnfId);
        if (!rec) return null;
        const c = calcFnf(rec, associates);
        return (
          <Modal
            title={`Update Detailed F&F — ${rec.fullName} (${rec.empCode})`}
            subtitle={`${rec.clientName} • Live Two-Track recalculation + Leave Tracker & Advance Auto-Fetch`}
            onClose={() => setEditFnfId(null)}
            dark={dark}
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={fieldLabelCls}>Last Working Day (LWD)</label>
                <DatePicker
                  value={rec.lastWorkingDay}
                  onChange={(iso) => {
                    const d = new Date(`${iso}T00:00:00`);
                    const worked = Number.isNaN(d.getDate())
                      ? rec.workedDaysInExitMonth
                      : Math.min(31, Math.max(1, d.getDate()));
                    patchFnfRecord(rec.id, {
                      lastWorkingDay: iso,
                      workedDaysInExitMonth: worked,
                      earnedWagesDueDate: addWorkingDaysIso(iso, 2),
                    });
                  }}
                  dark={dark}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Worked Days (Exit Month)</label>
                <NumberInput
                  min={0}
                  max={31}
                  value={rec.workedDaysInExitMonth}
                  onValueChange={(__num) =>
                    patchFnfRecord(rec.id, {
                      workedDaysInExitMonth: Math.min(31, Math.max(0, __num || 0)),
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>
                  Leave Balance (EL){' '}
                  <button
                    type="button"
                    onClick={() => {
                      const d = autoFetchFnf(
                        rec.associateId,
                        rec.lastWorkingDay,
                        associates,
                        clients,
                        claims,
                        minWagesConfig.table,
                        advances,
                        leavesMap
                      );
                      patchFnfRecord(rec.id, {
                        unavailedLeaveDays: d.accruedEL,
                        yearsOfService: d.years,
                        gratuityApplicable: d.gratApp,
                        unpaidAdvanceRecovery: d.unpaidAdvances,
                        leaveAutoFetched: true,
                      });
                      toast(
                        `Auto-Fetched (${d.leaveSource})`,
                        `Synced ${d.accruedEL} EL days, ${inr(d.unpaidAdvances)} unpaid advances & ${d.years} yrs tenure.`
                      );
                    }}
                    className="text-cyan-400 underline ml-1 cursor-pointer"
                  >
                    Sync Live
                  </button>
                </label>
                <NumberInput
                  min={0}
                  max={60}
                  value={rec.unavailedLeaveDays}
                  onValueChange={(__num) =>
                    patchFnfRecord(rec.id, {
                      unavailedLeaveDays: Math.max(0, __num || 0),
                      leaveAutoFetched: false,
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>

              <div>
                <label className={fieldLabelCls}>Notice Shortfall Days</label>
                <NumberInput
                  min={0}
                  max={90}
                  value={rec.noticeShortfallDays}
                  onValueChange={(__num) =>
                    patchFnfRecord(rec.id, { noticeShortfallDays: Math.max(0, __num || 0) })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
                <label className="inline-flex items-center gap-1.5 mt-1.5 cursor-pointer text-[11px]">
                  <input
                    type="checkbox"
                    checked={rec.noticeRecoveryWaived}
                    onChange={(e) => patchFnfRecord(rec.id, { noticeRecoveryWaived: e.target.checked })}
                  />
                  Waive Notice Recovery
                </label>
              </div>
              <div>
                <label className={fieldLabelCls}>Unpaid Advance / Imprest (₹)</label>
                <NumberInput
                  min={0}
                  value={rec.unpaidAdvanceRecovery ?? 0}
                  onValueChange={(__num) =>
                    patchFnfRecord(rec.id, {
                      unpaidAdvanceRecovery: Math.max(0, __num || 0),
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>
              <div>
                <label className={fieldLabelCls}>Additional Recovery (₹)</label>
                <NumberInput
                  min={0}
                  step={100}
                  value={rec.additionalRecovery}
                  onValueChange={(__num) =>
                    patchFnfRecord(rec.id, { additionalRecovery: Math.max(0, __num || 0) })
                  }
                  className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                />
              </div>

              <div className="sm:col-span-3">
                <label className={fieldLabelCls}>Recovery Remarks</label>
                <input
                  type="text"
                  value={rec.additionalRecoveryReason}
                  onChange={(e) => patchFnfRecord(rec.id, { additionalRecoveryReason: e.target.value })}
                  placeholder="e.g. Asset Damage / Badge Replacement"
                  className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                />
              </div>

              <div className={`rounded-xl border p-3 ${bdr}`}>
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rec.bonusApplicable}
                    onChange={(e) => patchFnfRecord(rec.id, { bonusApplicable: e.target.checked })}
                  />
                  Bonus Applicable
                </label>
                <NumberInput
                  min={0}
                  disabled={!rec.bonusApplicable}
                  value={rec.bonusAmount}
                  onValueChange={(__num) =>
                    patchFnfRecord(rec.id, { bonusAmount: Math.max(0, __num || 0) })
                  }
                  className={`w-full mt-2 rounded-lg border px-2.5 py-1.5 font-mono ${inp} ${
                    !rec.bonusApplicable ? 'opacity-40' : ''
                  }`}
                />
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rec.gratuityApplicable}
                    onChange={(e) => patchFnfRecord(rec.id, { gratuityApplicable: e.target.checked })}
                  />
                  Gratuity (FTE 1-Yr)
                </label>
                <div className={`mt-2 text-[11px] ${muted}`}>
                  Tenure: <strong className="font-mono">{rec.yearsOfService} yrs</strong> •{' '}
                  <span className="text-indigo-400 font-mono">{inr(c.gratuity)}</span>
                </div>
              </div>
              <div className={`rounded-xl border p-3 ${bdr}`}>
                <label className={fieldLabelCls}>Linked Reimbursements (₹)</label>
                <NumberInput
                  min={0}
                  value={rec.pendingReimbursements}
                  onValueChange={(__num) =>
                    patchFnfRecord(rec.id, {
                      pendingReimbursements: Math.max(0, __num || 0),
                    })
                  }
                  className={`w-full rounded-lg border px-2.5 py-1.5 font-mono ${inp}`}
                />
              </div>
            </div>

            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 flex flex-wrap items-center justify-between gap-2 font-mono">
              <span>Track 1 (2d Wages): <strong className="text-cyan-400">{inr(c.track1NetWages)}</strong></span>
              <span>Track 2 Terminal: <strong>{inr(c.track2TerminalNet)}</strong></span>
              <span className={`text-sm font-extrabold ${c.net >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {c.net >= 0 ? `Net Payable: ${inr(c.net)}` : `Recoverable: ${inr(Math.abs(c.net))}`}
              </span>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setEditFnfId(null);
                  toast('F&F Updated', `Saved Two-Track F&F adjustments for ${rec.fullName}.`);
                }}
                className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
              >
                Save F&amp;F Changes
              </button>
            </div>
          </Modal>
        );
      })()}

      {/* DETAILED TWO-TRACK STATEMENT MODAL */}
      {viewFnfId && (() => {
        const rec = fnfs.find((f) => f.id === viewFnfId);
        if (!rec) return null;
        const c = calcFnf(rec, associates);
        const earnedDue = rec.earnedWagesDueDate ?? addWorkingDaysIso(rec.lastWorkingDay, 2);
        return (
          <Modal
            title="Two-Track Full & Final Settlement Statement"
            subtitle={`${rec.fullName} (${rec.empCode}) • ${rec.clientName} • LWD ${rec.lastWorkingDay}`}
            onClose={() => setViewFnfId(null)}
            dark={dark}
            maxW="max-w-xl"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className={`rounded-xl border p-3.5 space-y-2 ${bdr}`}>
                <div className="font-extrabold text-emerald-400">Earnings &amp; Terminal Dues</div>
                <div className="flex justify-between font-mono"><span>Salary ({rec.workedDaysInExitMonth}d)</span><span>{inr(c.salary)}</span></div>
                <div className="flex justify-between font-mono"><span>Leave Encashment ({rec.unavailedLeaveDays}d)</span><span>{inr(c.leave)}</span></div>

                <div className="flex justify-between font-mono"><span>Statutory Bonus</span><span>{inr(c.bonus)}</span></div>
                <div className="flex justify-between font-mono"><span>Pro-Rata Gratuity{c.gratuityCapped ? ' (₹20L Cap)' : ''}</span><span>{inr(c.gratuity)}</span></div>
                <div className="flex justify-between font-mono"><span>Linked Reimbursements</span><span>{inr(c.reimb)}</span></div>
                <div className="flex justify-between font-mono font-extrabold pt-2 border-t border-inherit">
                  <span>Total Earnings</span><span className="text-emerald-400">{inr(c.earnings)}</span>
                </div>
              </div>
              <div className={`rounded-xl border p-3.5 space-y-2 ${bdr}`}>
                <div className="font-extrabold text-rose-400">Recoveries &amp; Statutory</div>
                <div className="flex justify-between font-mono"><span>Exit EPF (12%)</span><span>-{inr(c.epf)}</span></div>
                {c.vpf > 0 && <div className="flex justify-between font-mono text-indigo-300"><span>Exit VPF</span><span>-{inr(c.vpf)}</span></div>}
                <div className="flex justify-between font-mono"><span>Exit Professional Tax</span><span>-{inr(c.pt)}</span></div>
                {c.tds > 0 && <div className="flex justify-between font-mono text-amber-300"><span>Exit TDS (Sec 192)</span><span>-{inr(c.tds)}</span></div>}
                <div className="flex justify-between font-mono"><span>Notice Pay ({rec.noticeShortfallDays}d)</span><span>-{inr(c.notice)}</span></div>

                <div className="flex justify-between font-mono"><span>Unpaid Advances</span><span>-{inr(c.advanceRecovery)}</span></div>
                <div className="flex justify-between font-mono"><span>Additional Recovery</span><span>-{inr(c.addl)}</span></div>
                <div className="flex justify-between font-mono font-extrabold pt-2 border-t border-inherit">
                  <span>Total Recoveries</span><span className="text-rose-400">-{inr(c.recoveries)}</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4 space-y-1.5 font-mono">
              <div className="flex justify-between text-xs text-cyan-400">
                <span className="font-sans font-semibold">Track 1 — Earned Wages (Due {earnedDue})</span>
                <strong>{inr(c.track1NetWages)}</strong>
              </div>
              <div className="flex justify-between text-xs">
                <span className="font-sans font-semibold">Track 2 — Terminal Dues / (Recoveries)</span>
                <strong>{inr(c.track2TerminalNet)}</strong>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-indigo-500/20">
                <span className="font-sans font-bold text-sm">
                  {c.net >= 0 ? 'Net F&F Settlement Payable' : 'Net Recoverable From Ex-Associate'}
                </span>
                <span className={`text-lg font-extrabold ${c.net >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {inr(Math.abs(c.net))}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              {c.net < 0 && (
                <button
                  type="button"
                  onClick={() => {
                    downloadFile(
                      `Apxio_Recovery_Notice_${rec.empCode}.txt`,
                      buildRecoveryDemandNoticeText(rec, associates, getClientBillingOffice(clients.find((c) => c.name === rec.clientName)?.id)),
                      'text/plain'
                    );
                    toast('Recovery Demand Downloaded', `Saved formal recovery demand for ${rec.fullName}.`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-3.5 py-2 font-bold text-white cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5" /> Recovery Demand (.txt)
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  openBrandedPrintWindow(
                    buildBrandedFnfHtml({
                      record: rec,
                      associates,
                      agency: getClientBillingOffice(clients.find((c) => c.name === rec.clientName)?.id),
                    })
                  )
                }

                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 font-bold text-white shadow cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Official PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadFile(
                    `Apxio_FnF_${rec.empCode}.txt`,
                    fnfStatementText(rec, associates, getClientBillingOffice(clients.find((c) => c.name === rec.clientName)?.id)),
                    'text/plain'
                  );
                  toast('Statement Downloaded', `Saved ${rec.empCode} F&F statement.`);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 font-bold cursor-pointer ${bdr}`}
              >
                <Download className="w-3.5 h-3.5" /> Download (.txt)
              </button>
            </div>
          </Modal>
        );
      })()}

      {/* INITIATE EXIT / F&F MODAL (LIVE LEAVE TRACKER + AUTO STATUS UPDATE) */}
      {initFnfOpen && (() => {
        const preview = autoFetchFnf(
          fnfInitForm.associateId,
          fnfInitForm.lastWorkingDay,
          associates,
          clients,
          claims,
          minWagesConfig.table,
          advances,
          leavesMap
        );
        return (
          <Modal
            title="Initiate Associate Exit & Two-Track F&F"
            subtitle="Pulls live Leave Tracker EL, sweeps active Advances & updates Associate status automatically"
            onClose={() => setInitFnfOpen(false)}
            dark={dark}
            maxW="max-w-xl"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!preview.asc) return;
                if (fnfs.some((f) => f.associateId === preview.asc?.id)) {
                  toast('Already Initiated', `${preview.asc.fullName} already has an F&F case.`, 'warning');
                  return;
                }
                const created: FnfRecord = {
                  id: `fnf-${Date.now()}`,
                  associateId: preview.asc.id,
                  empCode: preview.asc.empCode,
                  fullName: preview.asc.fullName,
                  clientName: preview.asc.clientName,
                  exitReason: fnfInitForm.exitReason,
                  exitMode: fnfInitForm.exitMode,
                  lastWorkingDay: fnfInitForm.lastWorkingDay,
                  workedDaysInExitMonth: preview.worked,
                  unavailedLeaveDays: preview.accruedEL,
                  leaveAutoFetched: true,
                  noticeShortfallDays: Math.max(0, Number(fnfInitForm.noticeShortfallDays) || 0),
                  noticeRecoveryWaived: false,
                  additionalRecovery: Math.max(0, Number(fnfInitForm.additionalRecovery) || 0),
                  additionalRecoveryReason: fnfInitForm.additionalRecoveryReason.trim(),
                  unpaidAdvanceRecovery: preview.unpaidAdvances,
                  bonusApplicable: preview.bonusApp,
                  bonusAmount: preview.bonusAmt,
                  gratuityApplicable: preview.gratApp,
                  yearsOfService: preview.years,
                  pendingReimbursements: preview.linkedReimb,
                  earnedWagesDueDate: preview.earnedWagesDueStr,
                  earnedWagesSettled: false,
                  fnfDueDate: preview.dueStr,
                  assetCleared: false,
                  clientNocCleared: false,
                  idCardReturned: false,
                  opsCleared: false,
                  financeCleared: false,
                  hrCleared: false,
                  status: 'In Progress',
                };
                initiateFnfExit(created);
                setInitFnfOpen(false);
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className={fieldLabelCls}>Select Associate *</label>
                  <select
                    value={fnfInitForm.associateId}
                    onChange={(e) => setFnfInitForm({ ...fnfInitForm, associateId: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    {exitPool.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.fullName} ({a.empCode || a.applicationRef}) — {a.engagementType} • {a.clientName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>Exit Reason</label>
                  <select
                    value={fnfInitForm.exitReason}
                    onChange={(e) =>
                      setFnfInitForm({ ...fnfInitForm, exitReason: e.target.value as FnfRecord['exitReason'] })
                    }
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    <option>Resignation</option>
                    <option>Contract Completion</option>
                    <option>Client Ramp-Down</option>
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>Exit Mode (Relieving vs. Factual Cert.)</label>
                  <select
                    value={fnfInitForm.exitMode}
                    onChange={(e) =>
                      setFnfInitForm({
                        ...fnfInitForm,
                        exitMode: e.target.value as NonNullable<FnfRecord['exitMode']>,
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    <option value="Clean Exit">Clean Exit (Template 16)</option>
                    <option value="Absconding">Absconding (Template 17)</option>
                    <option value="Termination">Termination (Template 17)</option>
                  </select>
                </div>
                <div>
                  <label className={fieldLabelCls}>Last Working Day (LWD) *</label>
                  <DatePicker
                    value={fnfInitForm.lastWorkingDay}
                    onChange={(iso) => setFnfInitForm({ ...fnfInitForm, lastWorkingDay: iso })}
                    dark={dark}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Notice Shortfall Days</label>
                  <NumberInput
                    min={0}
                    value={fnfInitForm.noticeShortfallDays}
                    onValueChange={(__num) =>
                      setFnfInitForm({
                        ...fnfInitForm,
                        noticeShortfallDays: Math.max(0, __num || 0),
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Additional Recovery (₹)</label>
                  <NumberInput
                    min={0}
                    value={fnfInitForm.additionalRecovery}
                    onValueChange={(__num) =>
                      setFnfInitForm({
                        ...fnfInitForm,
                        additionalRecovery: Math.max(0, __num || 0),
                      })
                    }
                    className={`w-full rounded-xl border px-3 py-2 font-mono ${inp}`}
                  />
                </div>
                <div>
                  <label className={fieldLabelCls}>Recovery Remarks</label>
                  <input
                    type="text"
                    placeholder="e.g. Advance / Asset Damage"
                    value={fnfInitForm.additionalRecoveryReason}
                    onChange={(e) => setFnfInitForm({ ...fnfInitForm, additionalRecoveryReason: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3 space-y-1">
                <div className="font-bold text-cyan-400">2026 Auto-Fetched Balances &amp; Live Links</div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                  <div>Effective DOJ: {preview.effectiveJoinIso}</div>
                  <div>Tenure: {preview.years} yrs ({preview.serviceDays}d)</div>
                  <div>Track-1 Wages Due (2d): {preview.earnedWagesDueStr}</div>
                  <div>Gratuity: {preview.gratApp ? `Eligible (${preview.isFixedTerm ? 'FTE ≥1y' : '≥5y'})` : 'Not Eligible'}</div>
                  <div className="text-emerald-400">
                    EL Balance: {preview.accruedEL}d ({preview.leaveSource})
                  </div>
                  <div className={preview.unpaidAdvances > 0 ? 'text-amber-300 font-bold' : ''}>
                    Unpaid Advances: {inr(preview.unpaidAdvances)}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setInitFnfOpen(false)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
                <button type="submit" className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer">
                  Create Two-Track F&amp;F
                </button>
              </div>
            </form>
          </Modal>
        );
      })()}

      {/* BULK F&F CSV MODAL */}
      {bulkFnf.open && (
        <Modal
          title="Bulk F&F Updation (CSV)"
          subtitle="FnfId, LWD, WorkedDays, EL_Days, NoticeDays, AddlRecovery, Reason, Bonus(Yes/No), BonusAmt, Gratuity(Yes/No), Status"
          onClose={() => setBulkFnf({ ...bulkFnf, open: false })}
          dark={dark}
        >
          <div>
            <label className={fieldLabelCls}>CSV F&amp;F Update Rows</label>
            <textarea
              rows={6}
              value={bulkFnf.csv}
              onChange={(e) => setBulkFnf({ ...bulkFnf, csv: e.target.value })}
              className={`w-full rounded-xl border p-3 font-mono outline-none ${inp}`}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBulkFnf({ ...bulkFnf, open: false })} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
            <button
              type="button"
              onClick={() => {
                const lines = bulkFnf.csv.split('\n').map((l) => l.trim()).filter((l) => l && !l.toLowerCase().startsWith('fnfid,'));
                const validStatuses: FnfRecord['status'][] = ['In Progress', 'Approved', 'Settled'];
                const patchMap = new Map<string, Partial<FnfRecord>>();
                lines.forEach((line) => {
                  const [idRaw, lwd, wd, el, nd, ar, reason, bApp, bAmt, gApp, st] = line.split(',').map((s) => s.trim());
                  if (!idRaw) return;
                  patchMap.set(idRaw, {
                    lastWorkingDay: lwd || undefined,
                    workedDaysInExitMonth: wd !== '' ? Math.min(31, Math.max(0, Number(wd) || 0)) : undefined,
                    unavailedLeaveDays: el !== '' ? Math.max(0, Number(el) || 0) : undefined,
                    noticeShortfallDays: nd !== '' ? Math.max(0, Number(nd) || 0) : undefined,
                    additionalRecovery: ar !== '' ? Math.max(0, Number(ar) || 0) : undefined,
                    additionalRecoveryReason: reason === 'None' ? '' : reason,
                    bonusApplicable: bApp ? bApp.toLowerCase().startsWith('y') : undefined,
                    bonusAmount: bAmt !== '' ? Math.max(0, Number(bAmt) || 0) : undefined,
                    gratuityApplicable: gApp ? gApp.toLowerCase().startsWith('y') : undefined,
                    status: validStatuses.includes(st as FnfRecord['status']) ? (st as FnfRecord['status']) : undefined,
                  });
                });
                let updated = 0;
                const newlySettledIds: string[] = [];
                setFnfs((p) =>
                  p.map((rec) => {
                    const patch = patchMap.get(rec.id);
                    if (!patch) return rec;
                    updated += 1;
                    const nextStatus = patch.status ?? rec.status;
                    if (nextStatus === 'Settled' && rec.status !== 'Settled') {
                      newlySettledIds.push(rec.id);
                    }
                    return {
                      ...rec,
                      lastWorkingDay: patch.lastWorkingDay ?? rec.lastWorkingDay,
                      workedDaysInExitMonth: patch.workedDaysInExitMonth ?? rec.workedDaysInExitMonth,
                      unavailedLeaveDays: patch.unavailedLeaveDays ?? rec.unavailedLeaveDays,
                      noticeShortfallDays: patch.noticeShortfallDays ?? rec.noticeShortfallDays,
                      additionalRecovery: patch.additionalRecovery ?? rec.additionalRecovery,
                      additionalRecoveryReason: patch.additionalRecoveryReason ?? rec.additionalRecoveryReason,
                      bonusApplicable: patch.bonusApplicable ?? rec.bonusApplicable,
                      bonusAmount: patch.bonusAmount ?? rec.bonusAmount,
                      gratuityApplicable: patch.gratuityApplicable ?? rec.gratuityApplicable,
                      status: nextStatus === 'Settled' ? rec.status : nextStatus,
                    };
                  })
                );
                if (newlySettledIds.length > 0) {
                  window.setTimeout(() => settleFnfCases(newlySettledIds), 0);
                }
                setBulkFnf({ ...bulkFnf, open: false });
                toast(
                  'Bulk F&F Updated',
                  `Applied updates to ${updated} F&F records${newlySettledIds.length > 0 ? ` (${newlySettledIds.length} routed through full exit settlement wires)` : ''}.`
                );
              }}
              className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2 font-bold text-white cursor-pointer"
            >
              Apply Bulk Updates
            </button>
          </div>
        </Modal>
      )}
      {linkRepModalId && (() => {
        const rep = replacements.find((r) => r.id === linkRepModalId);
        if (!rep) return null;
        const pool = associates.filter(
          (a) => a.clientId === rep.clientId && a.status !== 'Pre-Joining' && a.status !== 'Exited' && a.id !== rep.replacesAssociateId
        );
        return (
          <Modal
            title={`Link Day-1 Replacement — ${rep.replacesName}`}
            subtitle={`${rep.clientName} • Closes free-replacement guarantee exposure`}
            onClose={() => setLinkRepModalId(null)}
            dark={dark}
            maxW="max-w-md"
          >
            <div className="space-y-3 text-xs">
              {pool.length === 0 ? (
                <div className={`rounded-xl border border-dashed p-4 text-center ${bdr} ${muted}`}>
                  Confirm Day-1 joining for the replacement candidate in ATS / Associate 360° under {rep.clientName} first.
                </div>
              ) : (
                <>
                  <select
                    value={linkRepAscId || pool[0].id}
                    onChange={(e) => setLinkRepAscId(e.target.value)}
                    className={`w-full rounded-xl border px-3 py-2 ${inp}`}
                  >
                    {pool.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.fullName} ({a.empCode}) — DOJ {a.joiningDate}
                      </option>
                    ))}
                  </select>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setLinkRepModalId(null)} className={`rounded-xl border px-4 py-2 font-bold cursor-pointer ${bdr}`}>Cancel</button>
                    <button
                      type="button"
                      onClick={() => {
                        const chosen = pool.find((a) => a.id === (linkRepAscId || pool[0].id));
                        if (!chosen) return;
                        updateReplacements((prev) =>
                          prev.map((x) =>
                            x.id === rep.id
                              ? {
                                  ...x,
                                  replacementAssociateId: chosen.id,
                                  replacementEmpCode: chosen.empCode,
                                  replacementName: chosen.fullName,
                                  closedOn: getTodayIso(),
                                  status: 'Closed - Day 1 Confirmed',
                                }
                              : x
                          )
                        );
                        setLinkRepModalId(null);
                        toast('Replacement Closed', `Linked ${chosen.fullName} (${chosen.empCode}) as replacement.`);
                      }}
                      className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 font-bold text-white cursor-pointer"
                    >
                      Confirm &amp; Close
                    </button>
                  </div>
                </>
              )}
            </div>
          </Modal>
        );
      })()}
      {fnfSheetOpen && (() => {
        const targetCli =
          (clientFilter !== 'ALL' ? clients.find((c) => c.id === clientFilter) : undefined) ??
          clients.find((c) => c.name === visibleFnfs[0]?.clientName) ??
          clients[0];
        if (!targetCli) return null;
        const scopedFnfs = clientFilter !== 'ALL'
          ? visibleFnfs
          : visibleFnfs.filter((f) => f.clientName === targetCli.name);
        const isSez = targetCli.workLocations.length > 0 && targetCli.workLocations.every((l) => l.isSezLut);
        const sheet = buildFnfNetPaySheet({
          invoiceId: 'preview-fnf',
          invoiceNo: `PREVIEW-FNF-${activeCycle.replace(/\s+/g, '')}`,
          client: targetCli,
          cycle: activeCycle,
          fnfs: scopedFnfs.length > 0 ? scopedFnfs : visibleFnfs,
          associates,
          gstType: isSez ? 'SEZ-LUT (0%)' : targetCli.state === getClientBillingOffice(targetCli.id).state ? 'CGST+SGST' : 'IGST',
          gstRate: isSez ? 0 : 18,
          generatedBy: activeUser.fullName,
          agency: getClientBillingOffice(targetCli.id),
        });
        return (
          <NetPaySheetReviewModal
            sheet={sheet}
            agencyProfile={getClientBillingOffice(targetCli.id)}
            viewerMode="agency"
            isSuperAdmin={activeUser.role === 'Super Admin'}
            canViewMargins={effectivePermissions.viewCommercialMargins}
            dark={dark}
            onClose={() => setFnfSheetOpen(false)}
          />
        );
      })()}
      {smartFnfBulkOpen && (
        <SmartBulkUploadModal
          dark={dark}
          title="Smart Bulk F&F Upload & Update (CSV / Excel TSV)"
          subtitle="Required: EmpCode • Include FnfId to update existing F&F cases (blank cells leave existing values untouched)"
          filePrefix="Apxio_FnF_Settlement"
          schema={FNF_BULK_SCHEMA}
          exportCurrentRows={visibleFnfs.map((r) => ({
            FnfId: r.id,
            EmpCode: r.empCode,
            LastWorkingDay: r.lastWorkingDay,
            ExitReason: r.exitReason,
            ExitMode: r.exitMode ?? 'Clean Exit',
            WorkedDays: r.workedDaysInExitMonth,
            UnavailedLeaveDays: r.unavailedLeaveDays,
            NoticeShortfallDays: r.noticeShortfallDays,
            NoticeRecoveryWaived: r.noticeRecoveryWaived ? 'true' : 'false',
            AdditionalRecovery: r.additionalRecovery,
            AdditionalRecoveryReason: r.additionalRecoveryReason ?? '',
            BonusApplicable: r.bonusApplicable ? 'true' : 'false',
            BonusAmount: r.bonusAmount,
            GratuityApplicable: r.gratuityApplicable ? 'true' : 'false',
            YearsOfService: r.yearsOfService,
            PendingReimbursements: r.pendingReimbursements,
            AssetCleared: r.assetCleared ? 'true' : 'false',
            ClientNocCleared: r.clientNocCleared ? 'true' : 'false',
            IdCardReturned: r.idCardReturned ? 'true' : 'false',
            OpsCleared: r.opsCleared ? 'true' : 'false',
            FinanceCleared: r.financeCleared ? 'true' : 'false',
            HrCleared: r.hrCleared ? 'true' : 'false',
            Status: r.status,
          }))}
          onEvaluateRow={(row, mode) => {
            const v = row.values;
            const fnfId = v.FnfId?.trim();
            const empCode = (v.EmpCode ?? '').toLowerCase();
            const existing = fnfId
              ? fnfs.find((f) => f.id === fnfId)
              : empCode
              ? fnfs.find((f) => f.empCode.toLowerCase() === empCode && f.status !== 'Settled')
              : undefined;
            const asc = existing
              ? associates.find((a) => a.id === existing.associateId)
              : associates.find((a) => a.empCode.toLowerCase() === empCode);

            if (existing) {
              if (mode === 'create') {
                return {
                  rowNumber: row.rowNumber,
                  action: 'skip',
                  status: 'warning',
                  primaryLabel: existing.fullName,
                  secondaryLabel: `${existing.id} • ${existing.empCode}`,
                  changedFields: [],
                  notes: ['Skipped (Create-Only mode)'],
                };
              }
              return {
                rowNumber: row.rowNumber,
                action: 'update',
                status: 'valid',
                primaryLabel: existing.fullName,
                secondaryLabel: `${existing.id} • ${existing.empCode}`,
                changedFields: Object.keys(v).filter((k) => k !== 'FnfId' && k !== 'EmpCode'),
                notes: [],
              };
            }

            if (mode === 'update') {
              return {
                rowNumber: row.rowNumber,
                action: 'skip',
                status: 'warning',
                primaryLabel: v.EmpCode || `Row ${row.rowNumber}`,
                secondaryLabel: fnfId || 'No FnfId',
                changedFields: [],
                notes: ['Skipped (Update-Only mode; case not found)'],
              };
            }

            const notes: string[] = [];
            let blocked = false;
            if (!asc) {
              blocked = true;
              notes.push(`EmpCode "${v.EmpCode || ''}" not found`);
            }
            return {
              rowNumber: row.rowNumber,
              action: 'create',
              status: blocked ? 'blocked' : 'valid',
              primaryLabel: asc?.fullName || v.EmpCode || `Row ${row.rowNumber}`,
              secondaryLabel: `${asc?.empCode || '—'} • ${asc?.clientName || '—'}`,
              changedFields: Object.keys(v),
              notes,
            };
          }}
          onCommit={(rows, mode) => {
            let created = 0;
            let updated = 0;
            const nextFnfs = [...fnfs];

            rows.forEach((row, idx) => {
              const v = row.values;
              const fnfId = v.FnfId?.trim();
              const empCode = (v.EmpCode ?? '').toLowerCase();
              const exIdx = fnfId
                ? nextFnfs.findIndex((f) => f.id === fnfId)
                : empCode
                ? nextFnfs.findIndex((f) => f.empCode.toLowerCase() === empCode && f.status !== 'Settled')
                : -1;

              const lwd = parseDateCell(v.LastWorkingDay);
              const worked = parseNumCell(v.WorkedDays);
              const elDays = parseNumCell(v.UnavailedLeaveDays);
              const noticeDays = parseNumCell(v.NoticeShortfallDays);
              const noticeWaived = parseBoolCell(v.NoticeRecoveryWaived);
              const addRec = parseNumCell(v.AdditionalRecovery);
              const bonusApp = parseBoolCell(v.BonusApplicable);
              const bonusAmt = parseNumCell(v.BonusAmount);
              const gratApp = parseBoolCell(v.GratuityApplicable);
              const yos = parseNumCell(v.YearsOfService);
              const pendReimb = parseNumCell(v.PendingReimbursements);
              const assetCl = parseBoolCell(v.AssetCleared);
              const clientCl = parseBoolCell(v.ClientNocCleared);
              const idCl = parseBoolCell(v.IdCardReturned);
              const opsCl = parseBoolCell(v.OpsCleared);
              const finCl = parseBoolCell(v.FinanceCleared);
              const hrCl = parseBoolCell(v.HrCleared);

              if (exIdx >= 0 && mode !== 'create') {
                const cur = nextFnfs[exIdx];
                nextFnfs[exIdx] = {
                  ...cur,
                  ...(lwd ? { lastWorkingDay: lwd } : {}),
                  ...(v.ExitReason ? { exitReason: v.ExitReason as FnfRecord['exitReason'] } : {}),
                  ...(v.ExitMode ? { exitMode: v.ExitMode as FnfRecord['exitMode'] } : {}),
                  ...(worked !== undefined ? { workedDaysInExitMonth: Math.max(0, worked) } : {}),
                  ...(elDays !== undefined ? { unavailedLeaveDays: Math.max(0, elDays), leaveAutoFetched: false } : {}),
                  ...(noticeDays !== undefined ? { noticeShortfallDays: Math.max(0, noticeDays) } : {}),
                  ...(noticeWaived !== undefined ? { noticeRecoveryWaived: noticeWaived } : {}),
                  ...(addRec !== undefined ? { additionalRecovery: Math.max(0, addRec) } : {}),
                  ...(v.AdditionalRecoveryReason !== undefined ? { additionalRecoveryReason: v.AdditionalRecoveryReason } : {}),
                  ...(bonusApp !== undefined ? { bonusApplicable: bonusApp } : {}),
                  ...(bonusAmt !== undefined ? { bonusAmount: Math.max(0, bonusAmt) } : {}),
                  ...(gratApp !== undefined ? { gratuityApplicable: gratApp } : {}),
                  ...(yos !== undefined ? { yearsOfService: Math.max(0, yos) } : {}),
                  ...(pendReimb !== undefined ? { pendingReimbursements: Math.max(0, pendReimb) } : {}),
                  ...(assetCl !== undefined ? { assetCleared: assetCl } : {}),
                  ...(clientCl !== undefined ? { clientNocCleared: clientCl } : {}),
                  ...(idCl !== undefined ? { idCardReturned: idCl } : {}),
                  ...(opsCl !== undefined ? { opsCleared: opsCl } : {}),
                  ...(finCl !== undefined ? { financeCleared: finCl } : {}),
                  ...(hrCl !== undefined ? { hrCleared: hrCl } : {}),
                  ...(v.Status ? { status: v.Status as FnfRecord['status'] } : {}),
                };
                updated += 1;
              } else if (exIdx < 0 && mode !== 'update') {
                const asc = associates.find((a) => a.empCode.toLowerCase() === empCode);
                if (!asc) return;
                const effLwd = lwd || getTodayIso();
                const auto = autoFetchFnf(asc.id, effLwd, associates, clients, claims, minWagesConfig.table, advances, leavesMap);
                nextFnfs.unshift({
                  id: `fnf-b-${Date.now()}-${idx}`,
                  associateId: asc.id,
                  empCode: asc.empCode,
                  fullName: asc.fullName,
                  clientName: asc.clientName,
                  exitReason: (v.ExitReason as FnfRecord['exitReason']) || 'Resignation',
                  exitMode: (v.ExitMode as FnfRecord['exitMode']) || 'Clean Exit',
                  lastWorkingDay: effLwd,
                  workedDaysInExitMonth: worked !== undefined ? Math.max(0, worked) : auto.worked,
                  unavailedLeaveDays: elDays !== undefined ? Math.max(0, elDays) : auto.accruedEL,
                  leaveAutoFetched: elDays === undefined,
                  noticeShortfallDays: noticeDays !== undefined ? Math.max(0, noticeDays) : 0,
                  noticeRecoveryWaived: noticeWaived ?? true,
                  additionalRecovery: addRec !== undefined ? Math.max(0, addRec) : 0,
                  additionalRecoveryReason: v.AdditionalRecoveryReason ?? '',
                  unpaidAdvanceRecovery: auto.unpaidAdvances,
                  bonusApplicable: bonusApp ?? auto.bonusApp,
                  bonusAmount: bonusAmt !== undefined ? Math.max(0, bonusAmt) : auto.bonusAmt,
                  gratuityApplicable: gratApp ?? auto.gratApp,
                  yearsOfService: yos !== undefined ? Math.max(0, yos) : auto.years,
                  pendingReimbursements: pendReimb !== undefined ? Math.max(0, pendReimb) : auto.linkedReimb,
                  earnedWagesDueDate: auto.earnedWagesDueStr,
                  earnedWagesSettled: false,
                  fnfDueDate: auto.dueStr,
                  assetCleared: assetCl ?? false,
                  clientNocCleared: clientCl ?? false,
                  idCardReturned: idCl ?? false,
                  opsCleared: opsCl ?? false,
                  financeCleared: finCl ?? false,
                  hrCleared: hrCl ?? true,
                  status: (v.Status as FnfRecord['status']) || 'In Progress',
                });
                created += 1;
              }
            });

            setFnfs(nextFnfs);
            setSmartFnfBulkOpen(false);
            toast('Bulk F&F Applied', `${created} created • ${updated} updated.`);
          }}
          onClose={() => setSmartFnfBulkOpen(false)}
        />
      )}

      {selInvModalOpen && (
        <SelectedStreamInvoiceModal
          dark={dark}
          stream="F&F"
          selectedFnfs={fnfs.filter((f) => selFnfIds.includes(f.id))}
          onClose={() => setSelInvModalOpen(false)}
          onSuccess={() => {
            setSelInvModalOpen(false);
            setSelFnfIds([]);
          }}
        />
      )}
    </>
  );
};
